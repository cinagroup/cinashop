import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppVariables, Env, WechatCallbackOutboxMessage } from '../src/env';
import type { Container } from '../src/lib/di';
import { wechatCallbackEvent, wechatCallbackOutbox, wechatCallbackWatermark, wechatUser, type WechatCallbackEvent, type WechatCallbackOutbox } from '../src/models/schema';
import { callbackServeOfficial } from '../src/controllers/api/v1/WechatController';
import { SystemConfigService } from '../src/services/system/SystemConfigService';
import { decryptWechatCallback, encryptWechatReply, wechatEncryptedXmlValue, wechatXmlText, wechatCallbackSha } from '../src/services/wechat/WechatCallbackCrypto';
import { WechatAuthService } from '../src/services/wechat/WechatAuthService';
import { WechatCallbackService } from '../src/services/wechat/WechatCallbackService';
import * as config from '../src/services/wechat/OfficialAccountRuntimeConfig';
import * as projection from '../src/services/wechat/SeckillQrCallbackNews';
import * as delivery from '../src/services/wechat/SeckillQrCallbackDelivery';

vi.mock('../src/services/wechat/SeckillQrCallbackDelivery', () => ({
  persistSeckillQrScanInTx: vi.fn(), processSeckillQrScanDelivery: vi.fn(), dispatchPendingSeckillQrScans: vi.fn(),
  processSeckillFirstFollowNotice: vi.fn(), dispatchPendingSeckillFirstFollowNotices: vi.fn(),
}));

const appId = 'fixture-official', token = 'fixture-token';
const key = Buffer.alloc(32, 0x2c).toString('base64').slice(0, -1);
const origin = 'https://shop.example.test', time = 1_800_000_000;
const article = { title: '活动', description: '', image: '', url: origin + '/pages/activity/goods_details/index?id=21' };
type State = { event?: WechatCallbackEvent; outbox?: WechatCallbackOutbox; subscriptions?: number[]; watermark?: string };
type Table = typeof wechatCallbackEvent | typeof wechatCallbackOutbox | typeof wechatCallbackWatermark | typeof wechatUser;

function query<T>(read: () => T) {
  const chain = {
    leftJoin: () => chain, innerJoin: () => chain, where: () => chain, limit: () => chain, for: () => chain,
    onConflictDoNothing: () => chain, onConflictDoUpdate: () => chain, returning: () => chain,
    then: (resolve: (value: T) => unknown, reject: (error: unknown) => unknown) => Promise.resolve().then(read).then(resolve, reject),
  };
  return chain;
}

function database(state: State) {
  return {
    select: (fields?: Record<string, unknown>) => ({ from: (table: Table) => query(() => {
      const { event, outbox } = state;
      if (table === wechatCallbackOutbox) return outbox ? [outbox] : [];
      if (table === wechatUser) return [{ uid: 63 }];
      if (table === wechatCallbackWatermark) return [];
      if (table !== wechatCallbackEvent) throw Error('unexpected read');
      if (!event) return [];
      if (fields && 'outboxReplay' in fields) return [{ ...event, eventId: event.id, reply: event.replyPayload,
        outboxId: outbox?.id ?? null, outboxReplay: outbox?.replayKey ?? null }];
      if (fields?.id) return []; // No other active event in this single-event fixture.
      return [event];
    }) }),
    execute: async () => [],
    insert: (table: Table) => ({ values: (values: Record<string, unknown>) => query(() => {
      if (table === wechatCallbackWatermark) {
        state.watermark = String(values.projectionType);
        return [];
      }
      if (table === wechatCallbackEvent && !state.event) {
        state.event = { ...values, id: 11, attemptCount: 0 } as WechatCallbackEvent;
        return [{ id: 11 }];
      }
      if (table === wechatCallbackOutbox && !state.outbox) {
        state.outbox = { ...values, id: 22, attemptCount: 0 } as WechatCallbackOutbox;
      }
      return [];
    }) }),
    update: (table: Table) => ({ set: (values: Record<string, unknown>) => query(() => {
      if (table === wechatUser) {
        (state.subscriptions ??= []).push(Number(values.subscribe));
        return [{ id: 63 }];
      }
      if (table !== wechatCallbackEvent && table !== wechatCallbackOutbox) throw Error('unexpected write');
      const row = table === wechatCallbackEvent ? state.event : state.outbox;
      Object.assign(row!, values);
      return [{ id: row!.id }];
    }) }),
  };
}

function fixture(type: 'scan' | 'subscribe' = 'scan', scene = type === 'scan' ? '8' : 'qrscene_8') {
  const state: State = {};
  let stagedState: State | undefined;
  const container = { db: { ...database(state), async transaction<T>(run: (tx: ReturnType<typeof database>) => Promise<T>) {
    const staged = structuredClone(state);
    stagedState = staged;
    try {
      const result = await run(database(staged));
      Object.assign(state, staged);
      return result;
    } finally { stagedState = undefined; }
  } } } as unknown as Container;
  const env = { SECKILL_QR_CALLBACK_SITE_ORIGIN: origin, PUBLIC_H5_ORIGIN: origin } as Env;
  const caller = new Hono<{ Bindings: Env; Variables: AppVariables }>();
  caller.use('*', async (c, next) => { c.set('container', container); await next(); });
  caller.post('/api/wechat/serve', callbackServeOfficial);
  const project = vi.spyOn(projection, 'readSeckillQrCallbackNews').mockResolvedValue({
    appId, eventType: type, eventTime: time, recipient: 'scanner', ticketIssuedAt: time - 4, article,
  });
  const service = new WechatCallbackService(container, env);
  const dispatch = vi.spyOn(WechatCallbackService.prototype, 'dispatchById').mockResolvedValue({ claimed: 1, enqueued: 1 });
  const generic = vi.spyOn(WechatCallbackService.prototype as unknown as {
    resolveReply(): Promise<Record<string, unknown>>;
  }, 'resolveReply').mockResolvedValue({ type: 'text', content: 'original generic reply' });
  const xml = '<xml><ToUserName>official</ToUserName><FromUserName>scanner</FromUserName><MsgType>event</MsgType><Event>' +
    type + '</Event><EventKey>' + scene + '</EventKey><CreateTime>' + time + '</CreateTime><Ticket>fixture-ticket</Ticket></xml>';
  async function plain() {
    const timestamp = String(time), nonce = 'nonce';
    const signature = await wechatCallbackSha('SHA-1', [token, timestamp, nonce].sort().join(''));
    const params = new URLSearchParams({ timestamp, nonce, signature });
    return caller.request('/api/wechat/serve?' + params, {
      method: 'POST', headers: { 'content-type': 'application/xml' }, body: xml,
    }, env, { waitUntil: () => {} } as unknown as ExecutionContext);
  }
  async function post(invalid = false) {
    const body = await encryptWechatReply(xml, token, key, appId, String(time), 'nonce');
    const params = new URLSearchParams({ timestamp: String(time), nonce: 'nonce',
      msg_signature: invalid ? '0'.repeat(40) : wechatXmlText(body, 'MsgSignature')! });
    const response = await caller.request('/api/wechat/serve?' + params, {
      method: 'POST', headers: { 'content-type': 'application/xml', origin: 'https://untrusted.example' }, body,
    }, env, { waitUntil: () => {} } as unknown as ExecutionContext);
    const result = await response.text();
    return { status: response.status, body: response.ok ? decryptWechatCallback(wechatEncryptedXmlValue(result), key, appId) : result };
  }
  function address(): WechatCallbackOutboxMessage {
    return { action: 'processWechatCallbackOutbox', eventId: state.event!.id, outboxId: state.outbox!.id, replayKey: state.event!.replayKey };
  }
  return { state, staged: () => stagedState, env, service, address, project, dispatch, generic, post, plain };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(config, 'readOfficialAccountCallbackConfig').mockResolvedValue({ appId, token, aesKey: key, mode: 2, authority: 'deployment' });
});
afterEach(() => vi.restoreAllMocks());

describe('public encrypted seckill scan callback and authenticated outbox', () => {
  it.each(['scan', 'subscribe'] as const)('persists %s once and returns its first encrypted transfer reply after expiry', async type => {
    const f = fixture(type);
    vi.mocked(delivery.persistSeckillQrScanInTx).mockImplementation(async (_tx, event, news) => {
      expect(f.staged()?.event).toBe(event);
      expect(f.staged()?.outbox?.eventId).toBe(event.id);
      expect(f.state.event).toBeUndefined();
      expect(news).toMatchObject({ ticketIssuedAt: time - 4, recipient: 'scanner' });
    });
    const first = await f.post();
    expect(first.status).toBe(200);
    expect(wechatXmlText(first.body, 'MsgType')).toBe('transfer_customer_service');
    expect(wechatXmlText(first.body, 'ToUserName')).toBe('scanner');
    expect(first.body).not.toContain('<Articles>');
    expect(f.project.mock.calls[0]?.[4]).toBe(origin);
    expect(f.state.event?.replyPayload).toEqual({ type: 'transfer', seckillQrScan: true });
    f.project.mockRejectedValue(Error('expired ticket'));
    expect(await f.post()).toEqual(first);
    expect(f.project).toHaveBeenCalledTimes(1);
    expect(delivery.persistSeckillQrScanInTx).toHaveBeenCalledTimes(1);
    expect(delivery.processSeckillQrScanDelivery).not.toHaveBeenCalled();
    expect(f.generic).not.toHaveBeenCalled();
    expect(f.dispatch.mock.calls).toEqual([[22], [22]]);
  });

  it('rejects unauthenticated input before lookup or storage and rolls back incomplete receipts before acknowledgement', async () => {
    const f = fixture();
    expect((await f.post(true)).status).toBe(400);
    expect(f.project).not.toHaveBeenCalled();
    vi.mocked(delivery.persistSeckillQrScanInTx).mockRejectedValueOnce(Error('write failed'));
    expect((await f.post()).status).toBe(400);
    expect(f.state).toEqual({});
    expect(f.dispatch).not.toHaveBeenCalled();
    expect((await f.post()).status).toBe(200);
    expect(f.dispatch).toHaveBeenCalledTimes(1);
  });

  it.each(['absent site', 'unrelated scene', 'unknown ticket'])('preserves the previous callback reply for %s', async kind => {
    const f = fixture('scan', kind === 'unrelated scene' ? 'goods_123' : '8');
    if (kind === 'absent site') delete f.env.SECKILL_QR_CALLBACK_SITE_ORIGIN;
    f.project.mockResolvedValue(null);
    expect(wechatXmlText((await f.post()).body, 'Content')).toBe('original generic reply');
    expect(f.project).toHaveBeenCalledTimes(kind === 'unknown ticket' ? 1 : 0);
    expect(delivery.persistSeckillQrScanInTx).not.toHaveBeenCalled();
    expect(f.state.event?.replyPayload).toEqual({ type: 'text', content: 'original generic reply' });
  });

  it('leaves signed plaintext compatibility events with the ordinary callback even for a matching scene', async () => {
    const f = fixture();
    vi.mocked(config.readOfficialAccountCallbackConfig).mockResolvedValue({ appId, token, aesKey: key, mode: 1, authority: 'database' });
    const response = await f.plain();
    expect(response.status).toBe(200);
    expect(wechatXmlText(await response.text(), 'Content')).toBe('original generic reply');
    expect(f.project).not.toHaveBeenCalled();
    expect(delivery.persistSeckillQrScanInTx).not.toHaveBeenCalled();
  });

  it('completes a dedicated scan using the recorded count without updating unrelated QR tables', async () => {
    const f = fixture();
    await f.post();
    expect(await f.service.processMessage(f.address())).toBe('completed');
    expect(f.state.watermark).toBe('scan');
    expect(f.state.event?.status).toBe('APPLIED');
    expect(delivery.processSeckillFirstFollowNotice).not.toHaveBeenCalled();
    expect(delivery.processSeckillQrScanDelivery).toHaveBeenCalledTimes(1);
  });

  it('passes only the claimed encrypted subscribe receipt to subscriber registration', async () => {
    const f = fixture('subscribe');
    await f.post();
    vi.spyOn(SystemConfigService.prototype, 'get').mockResolvedValue('1');
    const auth = vi.spyOn(WechatAuthService.prototype, 'reconcileOfficialSubscriber').mockImplementation(async (subject, receipt) => {
      expect(subject).toBe('scanner');
      expect(receipt).toEqual({ eventId: f.address().eventId, replayKey: f.address().replayKey,
        leaseToken: f.state.outbox!.leaseToken, appId });
      expect(receipt?.leaseToken).toMatch(/^[a-f0-9-]{36}$/);
      return { uid: 63, profile: { openid: subject, unionid: '', nickname: '', avatar: '', sex: 0,
        language: '', city: '', province: '', country: '', subscribe: 1, subscribeTime: time } };
    });
    await expect(f.service.processMessage(f.address())).resolves.toBe('completed');
    await expect(f.service.processMessage(f.address())).resolves.toBe('already-completed');
    expect(auth).toHaveBeenCalledTimes(1);
  });

  it('only delivers after primary projection, recovers after completed/dead, and checks the replay address', async () => {
    const f = fixture('subscribe');
    await f.post();
    const message = f.address();
    const creationSetting = vi.spyOn(SystemConfigService.prototype, 'get').mockResolvedValue('0');
    vi.mocked(delivery.processSeckillQrScanDelivery).mockImplementationOnce(async () => {
      expect(f.state.outbox!.status).toBe('COMPLETED');
      expect(f.state.watermark).toBe('follow');
      expect(f.state.subscriptions).toEqual([1]);
      throw Error('send interrupted');
    });
    await expect(f.service.processMessage(message)).rejects.toThrow('send interrupted');
    expect(delivery.processSeckillFirstFollowNotice).toHaveBeenCalledOnce();
    vi.mocked(delivery.processSeckillFirstFollowNotice).mockRejectedValueOnce(Error('lottery interrupted'));
    await expect(f.service.processMessage(message)).rejects.toThrow('lottery interrupted');
    await expect(f.service.processMessage(message)).resolves.toBe('already-completed');
    f.state.outbox!.status = 'DEAD';
    await expect(f.service.processMessage(message)).resolves.toBe('dead');
    await expect(f.service.processMessage({ ...message, replayKey: 'wrong' })).rejects.toThrow('queue_message_mismatch');
    expect(creationSetting).toHaveBeenCalledTimes(1);
    expect(f.state.subscriptions).toEqual([1]);
    expect(delivery.processSeckillQrScanDelivery).toHaveBeenCalledTimes(4);
    expect(delivery.processSeckillFirstFollowNotice).toHaveBeenCalledTimes(4);
    f.state.event!.replyPayload = { type: 'transfer' };
    await expect(f.service.processMessage(message)).resolves.toBe('dead');
    expect(delivery.processSeckillQrScanDelivery).toHaveBeenCalledTimes(4);
    expect(delivery.processSeckillFirstFollowNotice).toHaveBeenCalledTimes(4);
  });

  it('recovers pending dedicated receipts on full dispatch only', async () => {
    const f = fixture();
    vi.spyOn(f.service as unknown as { dispatchCallbackOutboxes(): Promise<{claimed: number; enqueued: number}> },
      'dispatchCallbackOutboxes').mockResolvedValue({ claimed: 2, enqueued: 1 });
    vi.mocked(delivery.dispatchPendingSeckillQrScans).mockResolvedValue(3);
    vi.mocked(delivery.dispatchPendingSeckillFirstFollowNotices).mockResolvedValue(2);
    expect(await f.service.dispatchPending(1, 22)).toEqual({ claimed: 2, enqueued: 1 });
    expect(delivery.dispatchPendingSeckillQrScans).not.toHaveBeenCalled();
    expect(delivery.dispatchPendingSeckillFirstFollowNotices).not.toHaveBeenCalled();
    expect(await f.service.dispatchPending()).toEqual({ claimed: 7, enqueued: 6 });
  });
});
