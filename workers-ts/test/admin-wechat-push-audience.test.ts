import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { articleContent, systemAdmin, systemArticle, systemConfig, systemRole, user, wechatCallbackEvent as event,
  wechatCallbackWatermark as mark, wechatNewsCategory as news, wechatUser as binding } from '@/models/schema';
import { reviewWechatPushAudience } from '@/services/admin/AdminWechatPushAudience';
import { AuthException, HttpApiException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { normalizeWechatCallback } from '@/services/wechat/WechatCallbackCrypto';
import { md5 } from '@/utils/jwt';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const full = 'wechat_content.manage,user.manage', appId = 'wx-fixture', at = 1700000000;
const input = 'id=21&user_ids=2%2C1';
const tables = [systemArticle, articleContent, news, user, binding, systemConfig, event, mark];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>, authVersion: string;
function review(body = input, id = 8100) {
  return reviewWechatPushAudience(f.session.container, { id, authVersion, expiresAt: Math.floor(Date.now()/1000) + 300 },
    f.env, new URLSearchParams(body));
}
function follow(uid: number) {
  const fromUser = 'private-user-' + uid, subjectKeyHash = hash('follow:' + fromUser);
  return { id: uid, source: 'official' as const, appId, fromUser, subjectKeyHash, payload: {}, replyPayload: {},
    eventKey: hash('event-' + uid), replayKey: crypto.randomUUID(), payloadHash: hash('payload'),
    eventTime: at, sequenceRank: 10, status: 'APPLIED' as const, msgType: 'event', eventType: 'subscribe' };
}

describe('local review of a selected WeChat news audience', () => {
  beforeAll(async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(Error('no external delivery')));
    f = await adminLegacyHttp(tables, [full, 'wechat_content.manage', 'user.manage', '397', full + ',397']);
    const [admin] = await f.db.select().from(systemAdmin).where(eq(systemAdmin.id, 8100));
    authVersion = md5(admin.pwd);
  }, 30000);
  afterAll(async () => { vi.unstubAllGlobals(); await f?.close(); });
  afterEach(() => { expect(fetch).not.toHaveBeenCalled(); });
  beforeEach(async () => {
    await f.exec('TRUNCATE system_article, wechat_news_category, "user", wechat_user, system_config, wechat_callback_event, wechat_callback_watermark RESTART IDENTITY');
    await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id, 8100));
    await f.db.update(systemAdmin).set({ divisionId: 0 }).where(eq(systemAdmin.id, 8100));
    await f.db.insert(systemConfig).values([{ menuName: 'wechat_appid', value: JSON.stringify(appId) },
      { menuName: 'wechat_appsecret', value: '"private-secret"' }]);
    await f.db.insert(systemArticle).values([11, 12].map(id => ({ id, title: 'Title ' + id,
      content: '<p>Body</p>', imageInput: '/static/cover.png' })));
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

  it('binds the reviewed content and exact audience without exposing identities or invoking delivery', async () => {
    await f.db.insert(binding).values({ uid: 1, openid: 'mini', userType: 'routine', unionid: 'union-1' });
    const result = await review();
    expect(result).toEqual({ group: 21, articles: 2, recipients: 2, stamp: expect.stringMatching(/^[a-f0-9]{64}$/) });
    expect(await review('user_ids=1,2&id=21')).toEqual(result);
    expect((await review('id=21&user_ids=1')).stamp).not.toBe(result.stamp);
    await f.db.update(systemArticle).set({ title: 'Changed' }).where(eq(systemArticle.id, 12));
    const changed = await review();
    expect(changed.stamp).not.toBe(result.stamp);
    await f.db.update(systemConfig).set({ value: '"new-secret"' }).where(eq(systemConfig.menuName, 'wechat_appsecret'));
    expect((await review()).stamp).not.toBe(changed.stamp);
  });

  it('never broadens empty, malformed, duplicate, excessive or ambiguous selections', async () => {
    for (const value of ['', '1,1', '01', '1,', '2,,1', '-2', '1.0', '2147483648', '1,+2', 'all',
      Array.from({ length: 101 }, (_, i) => i+1).join(',')]) {
      await expect(review('id=21&user_ids=' + value)).rejects.toBeInstanceOf(ValidateException);
    }
    for (const value of ['id=21', 'id=0&user_ids=1', input + '&id=21', input + '&user_ids=2', input + '&openid=x']) {
      await expect(review(value)).rejects.toBeInstanceOf(ValidateException);
    }
  });

  it('requires live platform privileges and observes revocation', async () => {
    for (const id of [8101, 8102, 8103, 8104]) await expect(review(input, id)).rejects.toBeInstanceOf(AuthException);
    await review();
    await f.db.update(systemAdmin).set({ divisionId: 9 }).where(eq(systemAdmin.id, 8100));
    await expect(review()).rejects.toBeInstanceOf(AuthException);
    await f.db.update(systemAdmin).set({ divisionId: 0 }).where(eq(systemAdmin.id, 8100));
    await f.db.update(systemRole).set({ rules: 'user.manage' }).where(eq(systemRole.id, 8100));
    await expect(review()).rejects.toBeInstanceOf(AuthException);
  });

  it('refuses inactive, incomplete and cross-catalogue groups', async () => {
    await f.db.update(news).set({ status: 0 });
    await expect(review()).rejects.toBeInstanceOf(ValidateException);
    await f.db.update(news).set({ status: 1 });
    await f.db.update(systemArticle).set({ imageInput: '' }).where(eq(systemArticle.id, 11));
    await expect(review()).rejects.toBeInstanceOf(ValidateException);
    await f.db.update(systemArticle).set({ merId: 4 }).where(eq(systemArticle.id, 11));
    await expect(review()).rejects.toThrow('找不到可操作的本地图文');
  });

  it('requires the configured account, a matching applied callback and its scoped watermark', async () => {
    await f.db.update(mark).set({ lastEventKey: hash('stale') }).where(eq(mark.lastEventId, 1));
    await expect(review()).rejects.toBeInstanceOf(HttpApiException);
    await f.db.update(mark).set({ lastEventKey: follow(1).eventKey }).where(eq(mark.lastEventId, 1));
    await f.db.update(systemConfig).set({ value: '"wx-other"' }).where(eq(systemConfig.menuName, 'wechat_appid'));
    await expect(review()).rejects.toBeInstanceOf(HttpApiException);
    await f.db.delete(systemConfig);
    await expect(review()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it.each([{ status: 0 }, { isDel: 1 }, { deleteTime: new Date() }, { divisionId: 8 }, { userType: 'store' }])(
    'rejects the entire selection for an unavailable member %j', async patch => {
      await f.db.update(user).set(patch).where(eq(user.uid, 1));
      await expect(review()).rejects.toThrow('收件人绑定或关注状态无法确认');
    });

  it.each([{ subscribe: 0 }, { subscribeTime: at + 1 }, { isDel: 1 }, { userType: 'routine' }, { unionid: 'union-2' }])(
    'rejects an uncertain binding %j', async patch => {
      await f.db.update(binding).set(patch).where(eq(binding.uid, 1));
      await expect(review()).rejects.toThrow('收件人绑定或关注状态无法确认');
    });

  it('does not choose between duplicate bindings or silently skip a missing member', async () => {
    await expect(review('id=21&user_ids=1,3')).rejects.toBeInstanceOf(HttpApiException);
    await f.db.insert(binding).values({ uid: 1, userType: 'wechat', openid: 'second', subscribeTime: at });
    await expect(review()).rejects.toBeInstanceOf(HttpApiException);
    await expect(review('id=21&user_ids=1,3')).rejects.toBeInstanceOf(HttpApiException);
  });

  it('allows an old superseded leave but rejects cross-account or unprocessed history', async () => {
    const prior = { ...follow(1), id: 3, eventKey: hash('prior'), eventTime: at - 1,
      eventType: 'unsubscribe', sequenceRank: 100, status: 'SUPERSEDED' as const };
    await f.db.insert(event).values(prior);
    await expect(review()).resolves.toMatchObject({ recipients: 2 });
    await f.db.update(event).set({ appId: 'other' }).where(eq(event.id, 3));
    await expect(review()).rejects.toBeInstanceOf(HttpApiException);
    await f.db.update(event).set({ appId, status: 'PROCESSING' }).where(eq(event.id, 3));
    await expect(review()).rejects.toBeInstanceOf(HttpApiException);
  });

  it('rejects a later unsubscribe even when the membership row and watermark are stale', async () => {
    await f.db.insert(event).values({ ...follow(1), id: 3, eventKey: hash('later'), eventTime: at + 1,
      eventType: 'unsubscribe', sequenceRank: 100 });
    await expect(review()).rejects.toBeInstanceOf(HttpApiException);
  });

  it.each(['RECEIVED', 'PROCESSING', 'FAILED', 'DEAD', 'APPLIED'] as const)(
    'blocks a competing same-second unsubscribe in state %s', async status => {
      await f.db.insert(event).values({ ...follow(1), id: 3, eventKey: hash('leave'), eventType: 'unsubscribe',
        sequenceRank: 100, status });
      await expect(review()).rejects.toThrow('收件人绑定或关注状态无法确认');
    });
});
