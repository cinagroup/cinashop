import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { systemLog, articleContent, systemAdmin, systemArticle, systemConfig, systemRole, user, wechatCallbackEvent as event,
  wechatCallbackWatermark as mark, wechatNewsCategory as news, wechatUser as binding } from '@/models/schema';
import { normalizeWechatCallback } from '@/services/wechat/WechatCallbackCrypto';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const full = 'wechat_push.manage,wechat_content.manage,user.manage', appId = 'wx-fixture', at = 1700000000;
const tables = [systemLog, systemArticle, articleContent, news, user, binding, systemConfig, event, mark];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
function follow(uid: number) {
  const fromUser = 'private-user-' + uid, subjectKeyHash = hash('follow:' + fromUser);
  return { id: uid, source: 'official' as const, appId, fromUser, subjectKeyHash, payload: {}, replyPayload: {},
    eventKey: hash('event-' + uid), replayKey: crypto.randomUUID(), payloadHash: hash('payload'),
    eventTime: at, sequenceRank: 10, status: 'APPLIED' as const, msgType: 'event', eventType: 'subscribe' };
}

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async orig => ({ ...await orig<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
let key: string, sent: unknown[], profile: (uid: number) => Promise<unknown>, reply: () => Response | Promise<Response>;
const provider = vi.fn<typeof fetch>(async (url, init) => {
  const path = new URL(String(url));
  if (path.origin !== 'https://api.weixin.qq.com') throw Error();
  if (path.pathname === '/cgi-bin/token') return Response.json({ access_token: 'test-token', expires_in: 7200 });
  if (path.searchParams.get('access_token') !== 'test-token' || init?.method !== 'POST') throw Error();
  const body = JSON.parse(String(init.body));
  if (path.pathname === '/cgi-bin/user/info/batchget') {
    const uid = Number(body.user_list[0].openid.slice(-1));
    return Response.json({ user_info_list: [await profile(uid)] });
  }
  if (path.pathname !== '/cgi-bin/message/custom/send') throw Error();
  sent.push(body);
  return reply();
});
const selection = { id: '21', user_ids: '2,1' };
async function call(mode = 'preview', data: unknown = selection, role: string | null = full, extra = {}) {
  const res = await f.request('/adminapi/app/wechat/push', role, 'POST',
    typeof data === 'string' ? data : JSON.stringify(data), { 'Idempotency-Key': key, 'X-Admin-Confirmed': 'wechat-push-' + mode, ...extra });
  expect(res.headers.get('cache-control')).toContain('no-store');
  const result = await res.json<{status:number;data:{request_id:string;plan:string;article:unknown}}>();
  expect(JSON.stringify(result)).not.toMatch(/private-|test-token|union-|wx-fixture/);
  return result;
}
async function preview() {
  const result = await call();
  expect(result).toMatchObject({ status: 200, data: { request_id: key, recipients: 2, article: { id: 11, title: 'Title 11' } } });
  return { ...selection, plan: result.data.plan, index: 0 };
}
describe('POST /adminapi/app/wechat/push', () => {
  beforeAll(async () => {
    vi.stubGlobal('fetch', provider);
    f = await adminLegacyHttp(tables, [full, 'wechat_content.manage', 'user.manage', '397', full + ',397', 'wechat_content.manage,user.manage', full + ',order.view']);
    session.mockReturnValue(f.session);
    Object.assign(f.env, { PUBLIC_H5_ORIGIN: 'https://shop.example.com' });
  }, 30000);
  afterAll(async () => { vi.unstubAllGlobals(); await f?.close(); });
  beforeEach(async () => {
    key = crypto.randomUUID();
    sent = [];
    reply = () => Response.json({ errcode: 0, errmsg: 'ok' });
    profile = async uid => ({ openid: 'private-user-' + uid, subscribe: 1, subscribe_time: at, unionid: 'union-' + uid });
    provider.mockClear();
    await f.exec('TRUNCATE system_log, system_article, wechat_news_category, "user", wechat_user, system_config, wechat_callback_event, wechat_callback_watermark RESTART IDENTITY');
    await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id, 8100));
    await f.db.update(systemAdmin).set({ divisionId: 0 }).where(eq(systemAdmin.id, 8100));
    await f.db.insert(systemConfig).values([{ menuName: 'wechat_appid', value: JSON.stringify(appId) },
      { menuName: 'wechat_appsecret', value: '"private-secret"' }]);
    await f.db.insert(systemArticle).values([11, 12].map(id => ({ id, title: 'Title ' + id,
      content: '<p>Body</p>', imageInput: '/uploads/cover.png' })));
    await f.db.insert(news).values({ id: 21, newId: '11,12', status: 1 });
    const users = [1, 2], events = await Promise.all(users.map(async uid => {
      const sample = follow(uid);
      const callback = await normalizeWechatCallback(`<xml><ToUserName>gh-fixture</ToUserName>
        <FromUserName>${sample.fromUser}</FromUserName><CreateTime>${at}</CreateTime>
        <MsgType>event</MsgType><Event>subscribe</Event></xml>`, 'official', appId);
      return { ...sample, subjectKeyHash: hash(callback.subjectKey), sequenceRank: callback.sequenceRank,
        eventTime: callback.eventTime, eventType: callback.eventType, payload: { ...callback.payload } };
    }));
    await f.db.insert(user).values(users.map(uid => ({ uid, userType: 'h5' })));
    await f.db.insert(binding).values(users.map(uid => ({ uid, openid: follow(uid).fromUser,
      userType: 'wechat', unionid: 'union-' + uid, subscribeTime: at })));
    await f.db.insert(event).values(events);
    await f.db.insert(mark).values(events.map(e => ({ source: e.source, projectionType: 'follow',
      subjectKeyHash: hash(JSON.stringify(['wechat-callback-account-v1', appId, e.subjectKeyHash])),
      lastEventId: e.id, lastEventTime: at, lastEventKey: e.eventKey, lastSequenceRank: 10 })));
  });


  it('previews locally and sends only the first article in UID order once per step', async () => {
    const body = await preview();
    expect((await call('send', { ...body, index: 1 })).status).not.toBe(200);
    expect(provider).not.toHaveBeenCalled();
    expect(await call('send', body)).toMatchObject({ status: 200, data: { accepted: 1, total: 2, state: 'accepted' } });
    expect(sent).toEqual([{ msgtype: 'news', touser: 'private-user-1', news: { articles: [{
      title: 'Title 11', description: '', url: 'https://shop.example.com/#/pages/article/detail?id=11',
      picurl: 'https://shop.example.com/uploads/cover.png' }] } }]);
    const count = provider.mock.calls.length;
    expect((await call('send', body)).status).toBe(200);
    expect((await call('send', { ...body, user_ids: '2' })).status).not.toBe(200);
    expect(provider).toHaveBeenCalledTimes(count);
    expect(await call('send', { ...body, index: 1 })).toMatchObject({ status: 200, data: { accepted: 2 } });
    await f.db.delete(binding);
    expect(await call('check', {})).toMatchObject({ status: 200, data: { accepted: 2, total: 2 } });
    expect(sent).toHaveLength(2);
    const logs = await f.db.select().from(systemLog);
    expect(logs).toHaveLength(4);
    expect(JSON.stringify(logs)).not.toMatch(/private-|Title 11|union-|test-token|wx-fixture/);
  });

  it('rejects numeric and partial permissions, speculative requests and malformed input before any provider call', async () => {
    for (const role of [null,'397',full + ',397','wechat_content.manage','user.manage','wechat_content.manage,user.manage'])
      expect((await call('preview', selection, role)).status).not.toBe(200);
    for (const data of [{}, { ...selection, user_ids: '' }, { ...selection, openid: 'x' }, { ...selection, user_ids: '1,1' },
      '{"id":"21","id":"21","user_ids":"1"}']) expect((await call('preview', data)).status).not.toBe(200);
    for (const headers of [{ Origin: 'https://other.example.com' }, { purpose: 'prefetch' }, { 'X-Admin-Confirmed': '' }])
      expect((await call('preview', selection, full, headers)).status).not.toBe(200);
    const body = await preview();
    expect((await call('send', { ...body, plan: '1000000000.' + 'f'.repeat(64) })).status).not.toBe(200);
    await f.db.update(systemArticle).set({ title: 'changed' });
    expect((await call('send', body)).status).not.toBe(200);
    await f.db.update(systemArticle).set({ imageInput: 'https://untrusted.example.com/a.png' });
    expect((await call()).status).not.toBe(200);
    expect(provider).not.toHaveBeenCalled();
  });

  it('stops before reservation on a stale remote profile or revocation during the profile read', async () => {
    const body = await preview();
    const good = profile;
    for (const patch of [{ subscribe: 0 }, { openid: 'other' }, { subscribe_time: at - 1 }, { unionid: '' }]) {
      profile = async uid => Object.assign({}, await good(uid), patch);
      expect((await call('send', body)).status).not.toBe(200);
    }
    profile = async uid => {
      await f.db.update(systemRole).set({ rules: 'user.manage' }).where(eq(systemRole.id, 8100));
      return good(uid);
    };
    expect((await call('send', body)).status).not.toBe(200);
    expect(sent).toEqual([]);
    expect(await f.db.select().from(systemLog)).toEqual([]);
  });

  it('exposes a reservation while the provider is in flight without holding the transaction or resending', async () => {
    const body = await preview();
    let release!: () => void;
    reply = () => new Promise<Response>(resolve => { release = () => resolve(Response.json({ errcode: 0 })); });
    const first = call('send', body);
    try {
      await vi.waitFor(() => expect(release).toBeTypeOf('function'), { timeout: 4000 });
      expect(await call('check', {})).toMatchObject({ status: 200, data: { state: 'pending', accepted: 0 } });
      expect((await call('send', body)).status).not.toBe(200);
      expect(sent).toHaveLength(1);
    } finally { release?.(); }
    expect(await first).toMatchObject({ status: 200, data: { state: 'accepted', accepted: 1 } });
  });

  it('keeps an unrepeatable pending receipt when the operator loses authority during submission', async () => {
    const body = await preview();
    const rules = (rules: string) => f.db.update(systemRole).set({ rules }).where(eq(systemRole.id, 8100));
    reply = async () => {
      await rules('user.manage');
      return Response.json({ errcode: 0 });
    };
    expect((await call('send', body)).status).not.toBe(200);
    await rules(full);
    const other = full + ',order.view';
    expect((await call('check', {}, other)).status).not.toBe(200);
    expect((await call('send', body, other)).status).not.toBe(200);
    expect(await call('check', {})).toMatchObject({ status: 200, data: { state: 'pending', accepted: 0 } });
    expect((await call('send', body)).status).not.toBe(200);
    key = crypto.randomUUID();
    expect((await call('send', await preview())).status).not.toBe(200);
    expect(sent).toHaveLength(1);
  });

  it.each(['rejected','duplicate','timeout'])('retains a partial receipt on %s and never retries an ambiguous delivery', async failure => {
    const body = await preview();
    expect((await call('send',body)).status).toBe(200);
    reply = () => {
      if (failure === 'timeout') throw Error('private-failure');
      if (failure === 'duplicate') return new Response('{"errcode":1,"errcode":0}');
      return Response.json({ errcode: 45015, errmsg: 'private-reason' });
    };
    const next = { ...body, index: 1 };
    for (let i = 0; i < 2; i++) expect((await call('send', next)).status).not.toBe(200);
    expect(await call('check', {})).toMatchObject({ status: 200, data: {
      state: failure === 'rejected' ? 'rejected' : 'unknown', accepted: 1, total: 2 } });
    key = crypto.randomUUID();
    expect((await call('send', await preview())).status).not.toBe(200);
    if (failure !== 'rejected') {
      const single = { ...selection, user_ids: '2' };
      const { plan } = (await call('preview', single)).data;
      expect((await call('send', { ...single, plan, index: 0 })).status).not.toBe(200);
    }
    expect(sent).toHaveLength(2);
  });
});
