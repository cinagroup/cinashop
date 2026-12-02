import { createHash, randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env, WechatCallbackOutboxMessage } from '../src/env';
import { createContainerFromDb, createDbFromConnectionString, withTx, type Container, type DbClient } from '../src/lib/di';
import { wechatCallbackEvent, wechatCallbackOutbox } from '../src/models/schema/wechat_callback';
import {
  dispatchPendingSeckillQrScans, persistSeckillQrScanInTx, processSeckillQrScanDelivery,
} from '../src/services/wechat/SeckillQrCallbackDelivery';
import { decryptWechatCallback, encryptWechatReply, wechatEncryptedXmlValue, wechatXmlText } from '../src/services/wechat/WechatCallbackCrypto';
import { WechatCallbackService } from '../src/services/wechat/WechatCallbackService';
import { readSeckillQrCallbackNews, readPersistedSeckillQrCallbackNews, type SeckillQrCallbackNews } from '../src/services/wechat/SeckillQrCallbackNews';
import { prepareSeckillQrNewsSend, type SeckillQrNewsSendResult } from '../src/services/wechat/SeckillQrNewsSender';

vi.mock('../src/services/wechat/SeckillQrCallbackNews', async original => ({
  ...await original<typeof import('../src/services/wechat/SeckillQrCallbackNews')>(),
  readSeckillQrCallbackNews: vi.fn(),
  readPersistedSeckillQrCallbackNews: vi.fn(),
}));
vi.mock('../src/services/wechat/SeckillQrNewsSender', () => ({ prepareSeckillQrNewsSend: vi.fn() }));

const site = 'https://fixture.invalid';
const queue = vi.fn(async (_messages: { body: WechatCallbackOutboxMessage; contentType: string }[]) => {});
const env = { SECKILL_QR_CALLBACK_SITE_ORIGIN: site, ORDER_QUEUE: { sendBatch: queue } } as unknown as Env;
const project = vi.mocked(readPersistedSeckillQrCallbackNews);
const prepare = vi.mocked(prepareSeckillQrNewsSend);
const projections = new Map<number, SeckillQrCallbackNews>();
let container: Container;
let pg: DbClient['$client'];
let disposableVerified = false;
const seconds = () => Math.floor(Date.now() / 1000);

beforeAll(async () => {
  if (process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted') {
    throw Error('This integration suite requires the disposable GitHub-hosted job.');
  }
  const db = createDbFromConnectionString(
    'postgresql://qr_fixture:qr_fixture@127.0.0.1:5432/cinashop_qr_hosted', 5,
    { searchPath: 'public,pg_temp', applicationName: 'qr_hosted_test' },
  );
  container = createContainerFromDb(db);
  pg = db.$client;
  const [identity] = await pg`SELECT current_database() AS db, current_user AS role,
    current_setting('server_version_num')::integer / 10000 AS major`;
  expect(identity).toEqual({ db: 'cinashop_qr_hosted', role: 'qr_fixture', major: 16 });
  disposableVerified = true;
});

beforeEach(async () => {
  if (!disposableVerified) throw Error('Disposable database identity was not verified');
  await pg`TRUNCATE public.wechat_callback_outbox, public.wechat_callback_watermark,
    public.seckill_qr_scan_delivery_v1, public.wechat_callback_event, public.seckill_default_qr_ticket_v1`;
  projections.clear();
  vi.mocked(readSeckillQrCallbackNews).mockReset();
  queue.mockReset();
  prepare.mockReset();
  project.mockReset().mockImplementation(async (_container, _env, event) => projections.get(event.id) ?? null);
});

afterEach(() => vi.restoreAllMocks());
afterAll(async () => { if (pg) await pg.end({ timeout: 5 }); });

async function issueTicket({ scene = 17, issuedAt = seconds() - 20, ttl = 1200 } = {}) {
  const ticket = {
    appId: 'app-' + randomUUID(), bearer: 'synthetic-' + randomUUID(), scene, issuedAt, expiresAt: issuedAt + ttl,
  };
  const thirdType = 'seckill-41-' + scene + '-10-1';
  const display = 'https://mp.weixin.qq.com/cgi-bin/showqrcode?ticket=' + ticket.bearer;
  await pg`INSERT INTO public.seckill_default_qr_ticket_v1
    (app_id,third_type,third_id,activity_id,base_product_id,owner_type,owner_relation_id,
     request_time,request_status,ticket,qrcode_url,display_url,provider_ttl,issued_at,created_at)
    VALUES (${ticket.appId},${thirdType},${scene},41,42,0,0,'10','1',${ticket.bearer},
      'https://fixture.invalid/code',${display},${ttl},${issuedAt},${issuedAt})`;
  return ticket;
}

type Ticket = Awaited<ReturnType<typeof issueTicket>>;

async function addCallback(tx: DbClient, ticket: Ticket, {
  type = 'scan', scene = type === 'scan' ? String(ticket.scene) : 'qrscene_' + ticket.scene,
  eventTime = seconds(), issuedAt = ticket.issuedAt, replayKey = randomUUID(),
}: { type?: 'scan' | 'subscribe'; scene?: string; eventTime?: number; issuedAt?: number; replayKey?: string } = {}) {
  const hash = createHash('sha256').update(replayKey).digest('hex');
  const recipient = 'scanner-' + replayKey;
  const [event] = await tx.insert(wechatCallbackEvent).values({
    source: 'official', appId: ticket.appId, eventKey: hash, replayKey, payloadHash: hash, subjectKeyHash: hash,
    fromUser: recipient, msgType: 'event', eventType: type, eventTime,
    payload: { fromUser: recipient, ticket: ticket.bearer, eventKey: scene },
    replyPayload: { type: 'transfer', seckillQrScan: true },
  }).returning();
  const [outbox] = await tx.insert(wechatCallbackOutbox).values({ eventId: event.id, replayKey }).returning();
  const news: SeckillQrCallbackNews = { appId: ticket.appId, recipient, eventType: type, eventTime, ticketIssuedAt: issuedAt,
    article: { title: '限时秒杀', description: '', url: site + '/goods', image: '' } };
  const address: WechatCallbackOutboxMessage = { action: 'processWechatCallbackOutbox', eventId: event.id,
    replayKey, outboxId: outbox.id };
  await persistSeckillQrScanInTx(tx, event, news);
  projections.set(event.id, news);
  return { event, news, address };
}

async function scanCount(ticket: Ticket) {
  const [row] = await pg`SELECT scan_count::integer AS count FROM public.seckill_default_qr_ticket_v1
    WHERE app_id=${ticket.appId} AND ticket=${ticket.bearer}`;
  return row.count;
}

async function receipt(eventId: number) {
  const [row] = await pg`SELECT state,attempt,provider_code FROM public.seckill_qr_scan_delivery_v1 WHERE event_id=${eventId}`;
  return row;
}

async function totals() {
  const [row] = await pg`SELECT (SELECT count(*)::integer FROM public.wechat_callback_event) AS events,
    (SELECT count(*)::integer FROM public.wechat_callback_outbox) AS outboxes,
    (SELECT count(*)::integer FROM public.seckill_qr_scan_delivery_v1) AS receipts`;
  return row;
}

const processAddress = (address: WechatCallbackOutboxMessage) => processSeckillQrScanDelivery(container, env, address);

describe.sequential('production QR callback delivery on PostgreSQL 16', () => {
  it('authenticates an encrypted callback, deduplicates its reply, dispatches and consumes the original outbox', async () => {
    const ticket = await issueTicket();
    const token = 'fixture-token';
    const aesKey = Buffer.alloc(32, 0x2c).toString('base64').slice(0, -1);
    const service = new WechatCallbackService(container, {
      ...env, WECHAT_OFFICIAL_CALLBACK_TOKEN: token, WECHAT_OFFICIAL_CALLBACK_AES_KEY: aesKey,
    });
    await pg`INSERT INTO public.system_config (menu_name,value) VALUES ('wechat_appid',${JSON.stringify(ticket.appId)})`;
    const eventTime = seconds();
    const news: SeckillQrCallbackNews = {
      appId: ticket.appId, recipient: 'fixture-scanner', eventType: 'scan', eventTime, ticketIssuedAt: ticket.issuedAt,
      article: { title: '限时秒杀', description: '', url: site + '/goods', image: '' },
    };
    vi.mocked(readSeckillQrCallbackNews).mockResolvedValue(news);
    const message = '<xml><ToUserName>official</ToUserName><FromUserName>fixture-scanner</FromUserName>' +
      '<MsgType>event</MsgType><Event>SCAN</Event><EventKey>' + ticket.scene + '</EventKey><CreateTime>' +
      eventTime + '</CreateTime><Ticket>' + ticket.bearer + '</Ticket></xml>';
    const outer = await encryptWechatReply(message, token, aesKey, ticket.appId, String(eventTime), 'fixture-nonce');
    const query = { signature: '', msgSignature: wechatXmlText(outer, 'MsgSignature')!, timestamp: String(eventTime), nonce: 'fixture-nonce' };
    await expect(service.receiveOfficial({ ...query, msgSignature: '0'.repeat(40) }, outer)).rejects.toThrow();
    expect(await totals()).toEqual({ events: 0, outboxes: 0, receipts: 0 });
    expect(readSeckillQrCallbackNews).not.toHaveBeenCalled();

    const first = await service.receiveOfficial(query, outer);
    expect(first.duplicate).toBe(false);
    const response = decryptWechatCallback(wechatEncryptedXmlValue(first.responseBody), aesKey, ticket.appId);
    expect(wechatXmlText(response, 'MsgType')).toBe('transfer_customer_service');
    expect(wechatXmlText(response, 'ToUserName')).toBe(news.recipient);
    vi.mocked(readSeckillQrCallbackNews).mockRejectedValue(Error('projection unavailable'));
    const replay = await service.receiveOfficial(query, outer);
    expect(replay).toMatchObject({ eventId: first.eventId, outboxId: first.outboxId, replayKey: first.replayKey, duplicate: true });
    expect(decryptWechatCallback(wechatEncryptedXmlValue(replay.responseBody), aesKey, ticket.appId)).toBe(response);
    expect(readSeckillQrCallbackNews).toHaveBeenCalledOnce();
    expect(await totals()).toEqual({ events: 1, outboxes: 1, receipts: 1 });
    expect(await scanCount(ticket)).toBe(1);
    expect(await service.dispatchById(first.outboxId)).toEqual({ claimed: 1, enqueued: 1 });
    const [batch] = queue.mock.calls[0];
    const address: WechatCallbackOutboxMessage = { action: 'processWechatCallbackOutbox',
      eventId: first.eventId, outboxId: first.outboxId, replayKey: first.replayKey };
    expect(batch).toEqual([{ body: address, contentType: 'json' }]);

    projections.set(first.eventId, news);
    const send = vi.fn(async () => ({ outcome: 'accepted' } as const));
    prepare.mockResolvedValue(send);
    expect(await service.processMessage(batch[0].body)).toBe('completed');
    expect(await service.processMessage(batch[0].body)).toBe('already-completed');
    const [persisted] = await pg`SELECT e.status AS event,o.status AS outbox FROM public.wechat_callback_event e
      JOIN public.wechat_callback_outbox o ON o.event_id=e.id WHERE e.id=${first.eventId}`;
    expect(persisted).toEqual({ event: 'APPLIED', outbox: 'COMPLETED' });
    expect(await receipt(first.eventId)).toEqual({ state: 'accepted', attempt: expect.any(String), provider_code: null });
    expect(await scanCount(ticket)).toBe(1);
    expect(send).toHaveBeenCalledOnce();
  });

  it('rolls back the event, outbox, receipt and count together, then admits and counts the retry once', async () => {
    const ticket = await issueTicket();
    const retry = { replayKey: randomUUID(), eventTime: seconds() };
    await expect(withTx(container, async tx => {
      await addCallback(tx, ticket, retry);
      throw Error('rollback after receipt');
    })).rejects.toThrow('rollback after receipt');
    expect(await totals()).toEqual({ events: 0, outboxes: 0, receipts: 0 });
    expect(await scanCount(ticket)).toBe(0);

    const first = await withTx(container, tx => addCallback(tx, ticket, retry));
    await withTx(container, tx => persistSeckillQrScanInTx(tx, first.event, first.news));
    expect(await totals()).toEqual({ events: 1, outboxes: 1, receipts: 1 });
    expect(await scanCount(ticket)).toBe(1);
    expect(await receipt(first.event.id)).toEqual({ state: 'pending', attempt: null, provider_code: null });
  });

  it('counts distinct concurrent subscribers on the same zero-scene ticket', async () => {
    const ticket = await issueTicket({ scene: 0 });
    await Promise.all([1, 2].map(() => withTx(container, tx => addCallback(tx, ticket, { type: 'subscribe' }))));
    expect(await scanCount(ticket)).toBe(2);
    expect(await totals()).toEqual({ events: 2, outboxes: 2, receipts: 2 });
  });

  it.each(['wrong scene', 'zero scan', 'wrong issuance', 'expired'] as const)('rolls back a %s admission', async reason => {
    const ticket = await issueTicket({ scene: reason === 'zero scan' ? 0 : 17, ttl: reason === 'expired' ? 5 : 1200 });
    const options = reason === 'wrong scene' ? { scene: '999' }
      : reason === 'wrong issuance' ? { issuedAt: ticket.issuedAt - 1 } : { eventTime: ticket.issuedAt + 1 };
    await expect(withTx(container, tx => addCallback(tx, ticket, options))).rejects.toThrow('seckill_qr_scan_storage_unavailable');
    expect(await totals()).toEqual({ events: 0, outboxes: 0, receipts: 0 });
    expect(await scanCount(ticket)).toBe(0);
  });

  it('lets only one racing consumer submit, after its reservation is externally visible', async () => {
    const ticket = await issueTicket();
    const { event, address } = await withTx(container, tx => addCallback(tx, ticket));
    const send = vi.fn(async () => {
      expect(await receipt(event.id)).toEqual({ state: 'sending', attempt: expect.any(String), provider_code: null });
      return { outcome: 'accepted' } as const;
    });
    let release!: () => void;
    const bothPrepared = new Promise<void>(resolve => { release = resolve; });
    prepare.mockImplementation(async () => {
      if (prepare.mock.calls.length === 2) release();
      await bothPrepared;
      return send;
    });
    await processAddress({ ...address, replayKey: randomUUID() });
    await processAddress({ ...address, outboxId: address.outboxId + 100 });
    expect(project).not.toHaveBeenCalled();
    await Promise.all([processAddress(address), processAddress(address)]);
    await processAddress(address);
    expect(prepare).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledTimes(1);
    expect(await receipt(event.id)).toEqual({ state: 'accepted', attempt: expect.any(String), provider_code: null });
    expect(await scanCount(ticket)).toBe(1);
  });

  it.each(['unknown', 'rejected', 'throws'] as const)('retains the original attempt across %s redelivery', async outcome => {
    const ticket = await issueTicket();
    const { event, address } = await withTx(container, tx => addCallback(tx, ticket));
    const send = vi.fn(async (): Promise<SeckillQrNewsSendResult> => {
      if (outcome === 'throws') throw Error('transport disconnected');
      return outcome === 'rejected' ? { outcome, code: 45015 } : { outcome };
    });
    prepare.mockResolvedValue(send);
    await processAddress(address);
    const original = await receipt(event.id);
    expect(original).toEqual({ state: outcome === 'throws' ? 'unknown' : outcome, attempt: expect.any(String),
      provider_code: outcome === 'rejected' ? 45015 : null });
    await processAddress(address);
    expect(await dispatchPendingSeckillQrScans(container, env)).toBe(0);
    expect(await receipt(event.id)).toEqual(original);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('releases a definitely unsent attempt and allows one subsequent accepted send', async () => {
    const ticket = await issueTicket();
    const { event, address } = await withTx(container, tx => addCallback(tx, ticket));
    prepare.mockResolvedValueOnce(async () => ({ outcome: 'not_submitted' }));
    const send = vi.fn(async () => ({ outcome: 'accepted' } as const));
    prepare.mockResolvedValue(send);
    await expect(processAddress(address)).rejects.toThrow('not_submitted');
    expect(await receipt(event.id)).toEqual({ state: 'pending', attempt: null, provider_code: null });
    await processAddress(address);
    await processAddress(address);
    expect(await receipt(event.id)).toEqual({ state: 'accepted', attempt: expect.any(String), provider_code: null });
    expect(send).toHaveBeenCalledOnce();
  });

  it('recovers an expired queue lease with an opaque address, including for a completed generic outbox', async () => {
    const ticket = await issueTicket();
    const { address } = await withTx(container, tx => addCallback(tx, ticket));
    await pg`UPDATE public.wechat_callback_outbox SET status='COMPLETED' WHERE id=${address.outboxId}`;
    queue.mockRejectedValueOnce(Error('temporary queue failure'));
    await expect(dispatchPendingSeckillQrScans(container, env)).rejects.toThrow('temporary queue failure');
    expect(await dispatchPendingSeckillQrScans(container, env)).toBe(0);

    const later = seconds() + 301;
    vi.spyOn(Date, 'now').mockReturnValue(later * 1000);
    const results = await Promise.all([dispatchPendingSeckillQrScans(container, env), dispatchPendingSeckillQrScans(container, env)]);
    expect(results.sort()).toEqual([0, 1]);
    expect(queue).toHaveBeenCalledTimes(2);
    for (const [batch] of queue.mock.calls) expect(batch).toEqual([{ body: address, contentType: 'json' }]);
    expect(await receipt(address.eventId)).toEqual({ state: 'pending', attempt: null, provider_code: null });
  });

  it('skips a receipt that expires between admission and queue processing', async () => {
    const ticket = await issueTicket();
    const { event, address } = await withTx(container, tx => addCallback(tx, ticket));
    vi.spyOn(Date, 'now').mockReturnValue((ticket.expiresAt + 1) * 1000);
    await processAddress(address);
    await processAddress(address);
    expect(await receipt(event.id)).toEqual({ state: 'skipped', attempt: null, provider_code: null });
    expect(project).not.toHaveBeenCalled();
    expect(prepare).not.toHaveBeenCalled();
    expect(await scanCount(ticket)).toBe(1);
  });
});
