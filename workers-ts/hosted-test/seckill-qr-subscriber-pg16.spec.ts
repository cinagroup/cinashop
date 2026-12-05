import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import { v2Routes } from '../src/routes/v2';
import { errorHandler } from '../src/middleware/error';
import { createToken, md5 } from '../src/utils/jwt';
import type { AppVariables, Env, WechatCallbackOutboxMessage } from '../src/env';
import type { Container, DbClient } from '../src/lib/di';
import { decryptWechatCallback, encryptWechatReply, wechatEncryptedXmlValue, wechatXmlText } from '../src/services/wechat/WechatCallbackCrypto';
import { LotteryService } from '../src/services/activity/LotteryService';
import { WechatCallbackService } from '../src/services/wechat/WechatCallbackService';
import { openHostedQrDatabase } from './qr-pg16-database';

const site = 'https://fixture.invalid';
const now = () => Math.floor(Date.now() / 1000);
let container: Container;
let db: DbClient['$client'];

beforeAll(async () => {
  container = await openHostedQrDatabase();
  db = container.db.$client;
});
beforeEach(async () => {
  await db`TRUNCATE public.lottery_invitation_qr_v1, public.wechat_callback_outbox, public.wechat_callback_watermark,
    public.seckill_qr_first_follow_notice_v1, public.seckill_qr_scan_delivery_v1, public.wechat_callback_event, public.seckill_default_qr_ticket_v1,
    public.luck_lottery_record, public.luck_prize, public.luck_lottery,
    public.user_spread, public.user_friends, public.wechat_user, public."user", public.system_config`;
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => { if (db) await db.end({ timeout: 5 }); });

interface NewsMessage {
  touser: string;
  msgtype: string;
  news: { articles: { title: string; description: string; picurl: string; url: string }[] };
}

async function storefront(storeOwned = false) {
  const appId = 'wx' + randomBytes(8).toString('hex');
  const appSecret = randomBytes(16).toString('hex');
  const token = randomBytes(8).toString('hex');
  // The callback configuration accepts exactly 43 alphanumeric Base64 characters.
  // A final A supplies canonical padding bits for the 32-byte decoded key.
  const aesKey = randomBytes(21).toString('hex') + 'A';
  const accessToken = randomUUID();
  const openid = 'o' + randomBytes(13).toString('hex');
  const storeId = storeOwned ? (await db`INSERT INTO public.system_store (name,is_store,is_show,is_del)
    VALUES ('扫码门店',1,1,0) RETURNING id`)[0].id as number : 0;
  const ownerType = storeOwned ? 1 : 0;
  const [product] = await db`INSERT INTO public.store_product (store_name,is_verify,type,relation_id)
    VALUES ('基础商品',1,${ownerType},${storeId}) RETURNING id`;
  const [activity] = await db`INSERT INTO public.store_seckill (product_id,store_name,info,image,type,relation_id)
    VALUES (${product.id},'限时商品','秒杀详情','/static/seckill.png',${ownerType},${storeId}) RETURNING id`;
  await db`INSERT INTO public.system_config (menu_name,value) VALUES
    ('wechat_appid',${JSON.stringify(appId)}),('wechat_appsecret',${JSON.stringify(appSecret)}),('create_wechat_user','1')`;

  const kv = new Map<string, string>();
  const queue: WechatCallbackOutboxMessage[] = [];
  const env = {
    PUBLIC_H5_ORIGIN: site, SECKILL_QR_CALLBACK_SITE_ORIGIN: site, APP_KEY: randomUUID(),
    WECHAT_OFFICIAL_CALLBACK_TOKEN: token, WECHAT_OFFICIAL_CALLBACK_AES_KEY: aesKey,
    CONFIG_KV: {
      get: async (key: string) => kv.get(key) ?? null,
      put: async (key: string, value: string) => { kv.set(key, value); },
    },
    ORDER_QUEUE: { sendBatch: async (messages: { body: WechatCallbackOutboxMessage }[]) => {
      queue.push(...messages.map(message => message.body));
    } },
  } as unknown as Env;
  const service = new WechatCallbackService(container, env);

  const provider = {
    openid, unionid: '', sends: [] as NewsMessage[], issued: [] as {ticket: string; scene: string}[],
    qrResponse: (ticket: string): Response => Response.json({ticket, url:'https://fixture.invalid/code', expire_seconds:300}),
    respond: async (_message: NewsMessage): Promise<Response> => Response.json({ errcode: 0, errmsg: 'ok' }),
  };
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    expect(url.origin).toBe('https://api.weixin.qq.com');
    if (request.method === 'GET' && url.pathname === '/cgi-bin/token') {
      expect(url.searchParams.get('appid')).toBe(appId);
      expect(url.searchParams.get('secret')).toBe(appSecret);
      return Response.json({ access_token: accessToken, expires_in: 7200 });
    }
    expect(url.searchParams.get('access_token')).toBe(accessToken);
    if (request.method === 'POST' && url.pathname === '/cgi-bin/qrcode/create') {
      const body = await request.json() as { action_info: {scene: {scene_str: string}} };
      expect(body).toEqual({action_name: 'QR_STR_SCENE', expire_seconds: 2592000,
        action_info: {scene: {scene_str: expect.stringMatching(/^lottery1_[a-f0-9-]{36}$/u)}}});
      const issued = {ticket: randomUUID(), scene: body.action_info.scene.scene_str};
      provider.issued.push(issued);
      return provider.qrResponse(issued.ticket);
    }
    if (request.method === 'GET' && url.pathname === '/cgi-bin/user/info') {
      expect(url.searchParams.get('openid')).toBe(openid);
      return Response.json({ openid: provider.openid, unionid: provider.unionid, subscribe: 1, nickname: '扫码访客', subscribe_time: now() });
    }
    if (request.method === 'POST' && url.pathname === '/cgi-bin/message/custom/send') {
      const message = await request.json() as NewsMessage;
      provider.sends.push(message);
      return provider.respond(message);
    }
    throw Error('Unexpected provider request in the hosted QR fixture.');
  });

  async function subscribe(referrer: number, eventTime: number) {
    const ticket = randomUUID();
    const thirdType = 'seckill-' + activity.id + '-' + referrer + '-10-1';
    await db`INSERT INTO public.seckill_default_qr_ticket_v1
      (app_id,third_type,third_id,activity_id,base_product_id,owner_type,owner_relation_id,
       request_time,request_status,ticket,qrcode_url,display_url,provider_ttl,issued_at,created_at)
      VALUES (${appId},${thirdType},${referrer},${activity.id},${product.id},${ownerType},${storeId},'10','1',${ticket},
        'https://fixture.invalid/code',${'https://mp.weixin.qq.com/cgi-bin/showqrcode?ticket=' + ticket},1200,${eventTime - 15},${eventTime - 15})`;
    const message = '<xml><ToUserName>official</ToUserName><FromUserName>' + openid + '</FromUserName>' +
      '<MsgType>event</MsgType><Event>subscribe</Event><EventKey>qrscene_' + referrer + '</EventKey>' +
      '<CreateTime>' + eventTime + '</CreateTime><Ticket>' + ticket + '</Ticket></xml>';
    return dispatch(message, eventTime, true);
  }

  async function unsubscribe(eventTime: number) {
    const message = '<xml><ToUserName>official</ToUserName><FromUserName>' + openid + '</FromUserName>' +
      '<MsgType>event</MsgType><Event>unsubscribe</Event><CreateTime>' + eventTime + '</CreateTime></xml>';
    return dispatch(message, eventTime, false);
  }

  async function dispatch(message: string, eventTime: number, transfer: boolean) {
    const nonce = randomBytes(6).toString('hex');
    const encrypted = await encryptWechatReply(message, token, aesKey, appId, String(eventTime), nonce);
    const query = { signature: '', msgSignature: wechatXmlText(encrypted, 'MsgSignature')!, timestamp: String(eventTime), nonce };
    const first = await service.receiveOfficial(query, encrypted);
    const duplicate = await service.receiveOfficial(query, encrypted);
    expect(duplicate).toMatchObject({ eventId: first.eventId, replayKey: first.replayKey, duplicate: true });
    if (transfer) {
      expect(wechatXmlText(decryptWechatCallback(wechatEncryptedXmlValue(first.responseBody), aesKey, appId), 'MsgType'))
        .toBe('transfer_customer_service');
    }
    expect(await service.dispatchById(first.outboxId)).toEqual({ claimed: 1, enqueued: 1 });
    const address = queue.shift();
    expect(address).toMatchObject({ eventId: first.eventId, outboxId: first.outboxId, replayKey: first.replayKey });
    if (!address) throw Error('Missing queued address.');
    return address;
  }
  async function lotteryEvent(issued: {ticket: string; scene: string}, kind: 'subscribe' | 'scan', eventTime = now()) {
    const eventKey = (kind === 'subscribe' ? 'qrscene_' : '') + issued.scene;
    const message = '<xml><ToUserName>official</ToUserName><FromUserName>' + openid + '</FromUserName>' +
      '<MsgType>event</MsgType><Event>' + kind + '</Event><EventKey>' + eventKey + '</EventKey>' +
      '<CreateTime>' + eventTime + '</CreateTime><Ticket>' + issued.ticket + '</Ticket></xml>';
    const nonce = randomBytes(6).toString('hex');
    const envelope = await encryptWechatReply(message, token, aesKey, appId, String(eventTime), nonce);
    const query = {signature: '', msgSignature: wechatXmlText(envelope, 'MsgSignature')!, timestamp: String(eventTime), nonce};
    const result = await service.receiveOfficial(query, envelope);
    return {...result, xml: decryptWechatCallback(wechatEncryptedXmlValue(result.responseBody), aesKey, appId)};
  }
  return { activityId: activity.id as number, env, openid, provider, queue, service, subscribe, unsubscribe, lotteryEvent };
}

async function newReferrer() {
  const [row] = await db`INSERT INTO public."user" DEFAULT VALUES RETURNING uid`;
  return row.uid as number;
}

async function relation(openid: string) {
  return db`SELECT u.uid,u.spread_uid,u.spread_time,p.spread_count,w.subscribe,
    (SELECT count(*)::int FROM public.user_spread s WHERE s.uid=u.uid AND s.spread_uid=p.uid) AS history,
    (SELECT count(*)::int FROM public.user_friends f WHERE f.uid=u.uid AND f.friends_uid=p.uid) AS friends
    FROM public.wechat_user w JOIN public."user" u ON w.uid=u.uid
    JOIN public."user" p ON u.spread_uid=p.uid WHERE w.openid=${openid}`;
}

describe.sequential('first-subscribe registration through encrypted HTTP and queue processing on PostgreSQL 16', () => {
  it('registers the scanner, links only the first inviter and sends the projected product article', async () => {
    const f = await storefront(true);
    const first = await newReferrer(), other = await newReferrer(), time = now() - 4;
    const address = await f.subscribe(first, time);
    expect(await f.service.processMessage(address)).toBe('completed');
    expect(await f.service.processMessage(address)).toBe('already-completed');
    const [original] = await relation(f.openid);
    expect(original).toMatchObject({ spread_uid: first, spread_time: expect.any(Number), spread_count: 1, subscribe: 1, history: 1, friends: 1 });
    expect(original.spread_time).toBeGreaterThanOrEqual(time);
    expect(f.provider.sends).toEqual([{ touser: f.openid, msgtype: 'news', news: { articles: [{
      title: '限时商品', description: '秒杀详情', picurl: site + '/static/seckill.png',
      url: site + '/pages/activity/goods_details/index?type=1&id=' + f.activityId + '&spid=' + first + '&time=10&status=1',
    }] } }]);
    const next = await f.subscribe(other, time + 1);
    expect(await f.service.processMessage(next)).toBe('completed');
    expect(await relation(f.openid)).toEqual([original]);
    expect(await db`SELECT spread_count FROM public."user" WHERE uid=${other}`).toEqual([{ spread_count: 0 }]);
    expect(f.provider.sends).toHaveLength(2);
    expect(await db`SELECT scan_count::int AS scans FROM public.seckill_default_qr_ticket_v1 ORDER BY third_id`)
      .toEqual([{ scans: 1 }, { scans: 1 }]);
  });

  it.each(['unconfirmed scanner', 'friend write fails'] as const)('retries registration atomically when %s', async fault => {
    const f = await storefront(), inviter = await newReferrer();
    const address = await f.subscribe(inviter, now() - 2);
    if (fault === 'unconfirmed scanner') f.provider.openid = 'different-scanner';
    else await db`ALTER TABLE public.user_friends ADD CONSTRAINT qr_fixture_friend_failure CHECK (false) NOT VALID`;
    try {
      await expect(f.service.processMessage(address)).rejects.toThrow();
    } finally {
      f.provider.openid = f.openid;
      if (fault === 'friend write fails') await db`ALTER TABLE public.user_friends DROP CONSTRAINT qr_fixture_friend_failure`;
    }
    expect(await db`SELECT uid,spread_count FROM public."user"`).toEqual([{ uid: inviter, spread_count: 0 }]);
    expect(await db`SELECT uid FROM public.user_spread`).toHaveLength(0);
    expect(await db`SELECT uid FROM public.user_friends`).toHaveLength(0);
    expect(await db`SELECT uid FROM public.wechat_user`).toHaveLength(0);
    expect(f.provider.sends).toHaveLength(0);
    // Make the same failed queue entry due without sleeping through its backoff.
    expect(await db`UPDATE public.wechat_callback_outbox SET available_time=0
      WHERE id=${address.outboxId} AND status='FAILED' RETURNING id`).toHaveLength(1);
    expect(await f.service.processMessage(address)).toBe('completed');
    expect(await relation(f.openid)).toMatchObject([{ spread_uid: inviter, spread_count: 1, history: 1, friends: 1 }]);
    expect(f.provider.sends).toHaveLength(1);
  });
});

async function existingRoutineMember(unionid: string, prior: number, since: number) {
  const [row] = await db`INSERT INTO public."user" (spread_uid,spread_time,user_type)
    VALUES (${prior},${since},'routine') RETURNING uid`;
  const uid = row.uid as number;
  await db`INSERT INTO public.wechat_user(uid,openid,unionid,user_type)
    VALUES (${uid},${'mini-' + randomUUID()},${unionid},'routine')`;
  if (prior) {
    await db`UPDATE public."user" SET spread_count=1 WHERE uid=${prior}`;
    await db`INSERT INTO public.user_spread(uid,spread_uid,spread_time) VALUES (${uid},${prior},${since})`;
    await db`INSERT INTO public.user_friends(uid,friends_uid,add_time) VALUES (${uid},${prior},${since})`;
  }
  return uid;
}

describe.sequential('first official binding for a previously registered routine member', () => {
  it.each([
    { name: 'no previous referrer', mode: 1, prior: false, age: 0, binds: true },
    { name: 'permanent relationship', mode: 1, prior: true, age: 5, binds: false },
    { name: 'time-limited relationship still active', mode: 2, prior: true, age: 1, binds: false },
    { name: 'time-limited relationship expired', mode: 2, prior: true, age: 5, binds: true },
    { name: 'temporary relationship', mode: 3, prior: true, age: 1, binds: true },
    { name: 'temporary relationship with referral binding disabled', mode: 3, prior: true, age: 1, allUsers: 2, binds: false },
  ])('applies the referral policy on encrypted subscription for $name', async ({ mode, prior, age, allUsers = 1, binds }) => {
    const f = await storefront();
    f.provider.unionid = 'u' + randomBytes(12).toString('hex');
    const inviter = await newReferrer(), old = prior ? await newReferrer() : 0;
    const eventTime = now() - 3, since = eventTime - age * 86400;
    const uid = await existingRoutineMember(f.provider.unionid, old, since);
    await db`INSERT INTO public.system_config(menu_name,value) VALUES
      ('store_brokerage_binding_status',${String(mode)}),('brokerage_bindind',${String(allUsers)}),('store_brokerage_binding_time','3')`;
    const address = await f.subscribe(inviter, eventTime);
    expect(await f.service.processMessage(address)).toBe('completed');
    expect(await f.service.processMessage(address)).toBe('already-completed');
    const identities = await db`SELECT uid,user_type,unionid FROM public.wechat_user WHERE uid=${uid} ORDER BY user_type`;
    expect(identities).toEqual(['routine','wechat'].map(user_type => ({ uid, user_type, unionid: f.provider.unionid })));
    const [active] = await relation(f.openid);
    expect(active).toMatchObject({ uid, spread_uid: binds ? inviter : old, subscribe: 1, history: 1, friends: 1 });
    if (binds) expect(active.spread_time).toBeGreaterThanOrEqual(eventTime);
    else expect(active.spread_time).toBe(since);
    expect(await db`SELECT spread_count FROM public."user" WHERE uid=${inviter}`)
      .toEqual([{ spread_count: binds ? 1 : 0 }]);
    if (old) {
      expect(await db`SELECT spread_count FROM public."user" WHERE uid=${old}`).toEqual([{ spread_count: 1 }]);
      expect(await db`SELECT uid FROM public.user_spread WHERE uid=${uid} AND spread_uid=${old}`).toHaveLength(1);
    }
    expect(await db`SELECT uid FROM public."user"`).toHaveLength(prior ? 3 : 2);
    expect(f.provider.sends).toHaveLength(1);
    if (mode === 3 && binds) {
      const secondInviter = await newReferrer();
      const verifiedUnionid = f.provider.unionid;
      f.provider.unionid = '';
      const repeat = await f.subscribe(secondInviter, eventTime + 1);
      expect(await f.service.processMessage(repeat)).toBe('completed');
      expect(await relation(f.openid)).toEqual([active]);
      expect(await db`SELECT unionid FROM public.wechat_user WHERE openid=${f.openid}`).toEqual([{ unionid: verifiedUnionid }]);
      expect(await db`SELECT spread_count FROM public."user" WHERE uid=${secondInviter}`).toEqual([{ spread_count: 0 }]);
      f.provider.unionid = 'u' + randomBytes(12).toString('hex');
      const conflicting = await f.subscribe(await newReferrer(), eventTime + 2);
      await expect(f.service.processMessage(conflicting)).rejects.toThrow();
      expect(await db`SELECT unionid FROM public.wechat_user WHERE openid=${f.openid}`).toEqual([{ unionid: verifiedUnionid }]);
      expect(await relation(f.openid)).toEqual([active]);
      expect(f.provider.sends).toHaveLength(2);
    }
  });

  it('rejects an overlength provider union ID without touching the stored member or delivering the article', async () => {
    const f = await storefront();
    const unionid = randomBytes(15).toString('hex');
    const uid = await existingRoutineMember(unionid, 0, 0), inviter = await newReferrer();
    f.provider.unionid = unionid + 'x';
    const address = await f.subscribe(inviter, now() - 3);
    await expect(f.service.processMessage(address)).rejects.toThrow();
    expect(await db`SELECT user_type FROM public.wechat_user WHERE uid=${uid}`).toEqual([{ user_type: 'routine' }]);
    expect(await db`SELECT spread_uid FROM public."user" WHERE uid=${uid}`).toEqual([{ spread_uid: 0 }]);
    expect(await db`SELECT uid FROM public.user_spread`).toHaveLength(0);
    expect(await db`SELECT uid FROM public.user_friends`).toHaveLength(0);
    expect(f.provider.sends).toHaveLength(0);
    f.provider.unionid = unionid;
    expect(await db`UPDATE public.wechat_callback_outbox SET available_time=0
      WHERE id=${address.outboxId} AND status='FAILED' RETURNING id`).toHaveLength(1);
    expect(await f.service.processMessage(address)).toBe('completed');
    expect(await relation(f.openid)).toMatchObject([{ uid, spread_uid: inviter, spread_count: 1 }]);
  });

  it('rolls back the official identity and referral together, then completes the same delivery on retry', async () => {
    const f = await storefront();
    f.provider.unionid = 'u' + randomBytes(12).toString('hex');
    const inviter = await newReferrer(), uid = await existingRoutineMember(f.provider.unionid, 0, 0);
    const address = await f.subscribe(inviter, now() - 3);
    await db`ALTER TABLE public.user_friends ADD CONSTRAINT qr_existing_friend_failure CHECK (false) NOT VALID`;
    try {
      await expect(f.service.processMessage(address)).rejects.toThrow();
    } finally {
      await db`ALTER TABLE public.user_friends DROP CONSTRAINT qr_existing_friend_failure`;
    }
    expect(await db`SELECT user_type FROM public.wechat_user WHERE uid=${uid}`).toEqual([{ user_type: 'routine' }]);
    expect(await db`SELECT spread_uid FROM public."user" WHERE uid=${uid}`).toEqual([{ spread_uid: 0 }]);
    expect(await db`SELECT spread_count FROM public."user" WHERE uid=${inviter}`).toEqual([{ spread_count: 0 }]);
    expect(await db`SELECT uid FROM public.user_spread WHERE uid=${uid}`).toHaveLength(0);
    expect(f.provider.sends).toHaveLength(0);
    expect(await db`UPDATE public.wechat_callback_outbox SET available_time=0
      WHERE id=${address.outboxId} AND status='FAILED' RETURNING id`).toHaveLength(1);
    expect(await f.service.processMessage(address)).toBe('completed');
    expect(await relation(f.openid)).toMatchObject([{ uid, spread_uid: inviter, spread_count: 1, history: 1, friends: 1 }]);
    expect(f.provider.sends).toHaveLength(1);
  });
});

async function activeReferralLottery(term: number, increment: number, cap: number) {
  const [row] = await db`INSERT INTO public.luck_lottery(name,factor,lottery_num_term,spread_num,lottery_num)
    VALUES ('首次关注',5,${term},${increment},${cap}) RETURNING id`;
  return row.id as number;
}

async function chances(uid: number) {
  const [member] = await db`SELECT spread_lottery FROM public."user" WHERE uid=${uid}`;
  return member.spread_lottery as number;
}

describe.sequential('verified first follow credits the referral lottery used by the draw service', () => {
  it('selects the active factor-five lottery, credits once, and consumes the same balance in a draw', async () => {
    const f = await storefront(), inviter = await newReferrer(), time = now() - 4;
    await db`INSERT INTO public.luck_lottery(name,factor,start_time,end_time,spread_num,lottery_num)
      VALUES ('较早场次',5,${time - 30},${time + 300},1,20)`;
    const id = await activeReferralLottery(2, 2, 5);
    await db`INSERT INTO public.luck_lottery(name,factor,start_time,end_time,status,is_del,spread_num,lottery_num)
      VALUES ('未开始',5,${time + 600},${time + 900},1,0,4,20),('禁用',5,0,0,0,0,4,20),
      ('已删除',5,0,0,1,1,4,20),('其他活动',1,0,0,1,0,4,20)`;
    await db`INSERT INTO public.luck_prize(lottery_id,name,type,chance,total) VALUES (${id},'谢谢参与',1,1,-1)`;
    const address = await f.subscribe(inviter, time);
    expect(await f.service.processMessage(address)).toBe('completed');
    expect(await f.service.processMessage(address)).toBe('already-completed');
    const lottery = new LotteryService(container);
    expect(await lottery.info(inviter, 5)).toMatchObject({ id, lottery_num: 3 });
    const draw = await lottery.draw(inviter, { id });
    expect(draw.lottery_record_id).toBeGreaterThan(0);
    expect(await db`SELECT uid,lottery_id,type FROM public.luck_lottery_record WHERE id=${draw.lottery_record_id}`)
      .toEqual([{ uid: inviter, lottery_id: id, type: 1 }]);
    const other = await newReferrer();
    expect(await f.service.processMessage(await f.subscribe(other, time + 1))).toBe('completed');
    expect(await chances(inviter)).toBe(2);
    expect(await chances(other)).toBe(1);
  });

  it.each([
    { term: 1, increment: 2, cap: 5, initial: 4, expected: 5 },
    { term: 2, increment: 2, cap: 5, initial: 1, expected: 1 },
    { term: 1, increment: 2, cap: 2, initial: 1, expected: 1 },
  ])('keeps a permanent relationship and evaluates the scene inviter using term $term and cap $cap',
    async ({ term, increment, cap, initial, expected }) => {
      const f = await storefront(), inviter = await newReferrer(), old = await newReferrer();
      f.provider.unionid = 'u' + randomBytes(12).toString('hex');
      const uid = await existingRoutineMember(f.provider.unionid, old, now());
      await db`UPDATE public."user" SET spread_lottery=${initial} WHERE uid=${inviter}`;
      await activeReferralLottery(term, increment, cap);
      const address = await f.subscribe(inviter, now() - 2);
      expect(await f.service.processMessage(address)).toBe('completed');
      expect(await relation(f.openid)).toMatchObject([{ uid, spread_uid: old }]);
      expect(await chances(inviter)).toBe(expected);
      expect(await chances(old)).toBe(1);
    });

  it.each([true, false])('uses the stored inviter on an existing binding, previously unsubscribed = %s', async previouslyFollowed => {
    const f = await storefront(), original = await newReferrer(), scene = await newReferrer(), time = now() - 5;
    const [scanner] = await db`INSERT INTO public."user"(spread_uid,spread_time) VALUES (${original},${time}) RETURNING uid`;
    await db`INSERT INTO public.wechat_user(uid,openid,user_type,subscribe,subscribe_time)
      VALUES (${scanner.uid},${f.openid},'wechat',0,0)`;
    if (previouslyFollowed) {
      const ended = await f.unsubscribe(time);
      expect(await f.service.processMessage(ended)).toBe('completed');
      expect(await db`SELECT subscribe FROM public.wechat_user WHERE openid=${f.openid}`).toEqual([{ subscribe: 0 }]);
      // Historical Worker deployments used zero when persisting this signed event.
      await db`UPDATE public.wechat_user SET subscribe_time=0 WHERE openid=${f.openid}`;
    }
    await activeReferralLottery(2, 2, 5);
    const address = await f.subscribe(scene, time + 1);
    expect(await f.service.processMessage(address)).toBe('completed');
    expect(await f.service.processMessage(address)).toBe('already-completed');
    expect(await chances(original)).toBe(previouslyFollowed ? 1 : 3);
    expect(await chances(scene)).toBe(1);
    expect(await db`SELECT subscriber_uid FROM public.seckill_qr_first_follow_notice_v1`)
      .toEqual(previouslyFollowed ? [] : [{ subscriber_uid: scanner.uid }]);
    const [binding] = await db`SELECT subscribe,subscribe_time FROM public.wechat_user WHERE openid=${f.openid}`;
    expect(binding.subscribe).toBe(1);
    expect(binding.subscribe_time).toBeGreaterThan(0);
  });

  it('rolls back registration on a failed lottery credit and credits once when the same receipt is retried', async () => {
    const f = await storefront(), inviter = await newReferrer();
    await activeReferralLottery(2, 2, 5);
    const address = await f.subscribe(inviter, now() - 2);
    await db`ALTER TABLE public."user" ADD CONSTRAINT qr_fixture_lottery_credit CHECK (spread_lottery <= 1) NOT VALID`;
    try {
      await expect(f.service.processMessage(address)).rejects.toThrow();
    } finally {
      await db`ALTER TABLE public."user" DROP CONSTRAINT qr_fixture_lottery_credit`;
    }
    expect(await db`SELECT uid,spread_count FROM public."user"`).toEqual([{ uid: inviter, spread_count: 0 }]);
    expect(await db`SELECT uid FROM public.wechat_user`).toHaveLength(0);
    expect(await chances(inviter)).toBe(1);
    expect(f.provider.sends).toHaveLength(0);
    expect(await db`UPDATE public.wechat_callback_outbox SET available_time=0
      WHERE id=${address.outboxId} AND status='FAILED' RETURNING id`).toHaveLength(1);
    expect(await f.service.processMessage(address)).toBe('completed');
    expect(await f.service.processMessage(address)).toBe('already-completed');
    expect(await chances(inviter)).toBe(3);
    expect(f.provider.sends.map(message => message.news.articles[0].title)).toEqual(['限时商品', '首次关注']);
    expect(await db`SELECT state FROM public.seckill_qr_first_follow_notice_v1`).toEqual([{ state: 'accepted' }]);
  });
});

describe.sequential('independent first-follow news receipts on PostgreSQL 16', () => {
  it('sends the selected lottery to a new scanner even with a zero inviter', async () => {
    const f = await storefront();
    const id = await activeReferralLottery(2, 1, 3);
    await db`UPDATE public.luck_lottery SET image='/static/lottery.png' WHERE id=${id}`;
    const address = await f.subscribe(0, now() - 2);
    expect(await f.service.processMessage(address)).toBe('completed');
    const [scanner] = await db`SELECT u.uid,u.spread_uid FROM public."user" u
      JOIN public.wechat_user w ON w.uid=u.uid WHERE w.openid=${f.openid}`;
    expect(scanner.spread_uid).toBe(0);
    expect(f.provider.sends.map(message => message.news.articles[0].title)).toEqual(['限时商品', '首次关注']);
    expect(f.provider.sends[1]).toEqual({ touser: f.openid, msgtype: 'news', news: { articles: [{
      title: '首次关注', description: '首次关注', picurl: site + '/static/lottery.png',
      url: site + '/pages/goods/lottery/grids/index?type=5&spread=' + scanner.uid + '&spid=' + scanner.uid,
    }] } });
    expect(await db`SELECT subscriber_uid,lottery_id,state FROM public.seckill_qr_first_follow_notice_v1`)
      .toEqual([{ subscriber_uid: scanner.uid, lottery_id: id, state: 'accepted' }]);
    expect(await f.service.processMessage(address)).toBe('already-completed');
    expect(f.provider.sends).toHaveLength(2);
  });

  it('recovers a preparation failure using the original snapshot with competing consumers', async () => {
    const f = await storefront(), inviter = await newReferrer();
    const id = await activeReferralLottery(2, 1, 3);
    const [credential] = await db`SELECT value FROM public.system_config WHERE menu_name='wechat_appsecret'`;
    f.provider.respond = async message => {
      if (message.news.articles[0].title === '限时商品') {
        await db`UPDATE public.system_config SET value='""' WHERE menu_name='wechat_appsecret'`;
      }
      return Response.json({ errcode: 0 });
    };
    const address = await f.subscribe(inviter, now() - 2);
    await expect(f.service.processMessage(address)).rejects.toThrow();
    expect(await db`SELECT d.state AS product,n.state AS notice,n.attempt IS NULL AS unreserved
      FROM public.seckill_qr_scan_delivery_v1 d JOIN public.seckill_qr_first_follow_notice_v1 n USING(event_id)`)
      .toEqual([{ product: 'accepted', notice: 'pending', unreserved: true }]);
    await db`UPDATE public.system_config SET value=${credential.value} WHERE menu_name='wechat_appsecret'`;
    await db`UPDATE public.luck_lottery SET name='修改后的活动',status=0 WHERE id=${id}`;
    expect(await f.service.dispatchPending()).toEqual({ claimed: 1, enqueued: 1 });
    expect(f.queue).toEqual([address]);
    const recover = f.queue[0];
    expect(await Promise.all([f.service.processMessage(recover), f.service.processMessage(recover)]))
      .toEqual(['already-completed', 'already-completed']);
    expect(f.provider.sends.map(message => message.news.articles[0].title)).toEqual(['限时商品', '首次关注']);
    expect(await db`SELECT state FROM public.seckill_qr_first_follow_notice_v1`).toEqual([{ state: 'accepted' }]);
  });

  it.each([
    ['限时商品', 'unknown', 'accepted'],
    ['首次关注', 'accepted', 'unknown'],
  ])('retains an uncertain submission of %s without retrying either submission', async (uncertain, product, notice) => {
    const f = await storefront(), inviter = await newReferrer();
    await activeReferralLottery(2, 1, 3);
    f.provider.respond = async message => {
      if (message.news.articles[0].title === uncertain) throw Error('No provider response after submission');
      return Response.json({ errcode: 0 });
    };
    const address = await f.subscribe(inviter, now() - 2);
    expect(await f.service.processMessage(address)).toBe('completed');
    expect(await db`SELECT d.state AS product,n.state AS notice FROM public.seckill_qr_scan_delivery_v1 d
      JOIN public.seckill_qr_first_follow_notice_v1 n USING(event_id)`).toEqual([{ product, notice }]);
    expect(await f.service.processMessage(address)).toBe('already-completed');
    expect(await f.service.dispatchPending()).toEqual({ claimed: 0, enqueued: 0 });
    expect(f.provider.sends.map(message => message.news.articles[0].title)).toEqual(['限时商品', '首次关注']);
  });

  it('keeps the 0207 product delivery and inviter award working until the notice table is installed', async () => {
    const f = await storefront(), inviter = await newReferrer();
    await activeReferralLottery(2, 2, 5);
    const address = await f.subscribe(inviter, now() - 2);
    await db`ALTER TABLE public.seckill_qr_first_follow_notice_v1 RENAME TO qr_fixture_before_0208`;
    try {
      expect(await f.service.processMessage(address)).toBe('completed');
      expect(await chances(inviter)).toBe(3);
      expect(await f.service.processMessage(address)).toBe('already-completed');
      expect(await f.service.dispatchPending()).toEqual({ claimed: 0, enqueued: 0 });
      expect(f.provider.sends.map(message => message.news.articles[0].title)).toEqual(['限时商品']);
    } finally {
      await db`ALTER TABLE public.qr_fixture_before_0208 RENAME TO seckill_qr_first_follow_notice_v1`;
    }
  });
});

it('checks the current official follow before an authenticated invitation draw can consume a chance', async () => {
  const f = await storefront(), scanner = await newReferrer(), other = await newReferrer(), time = now() - 5;
  await db`INSERT INTO public.wechat_user(uid,openid,user_type,subscribe) VALUES (${scanner},${f.openid},'wechat',1)`;
  const id = await activeReferralLottery(2, 1, 8);
  await db`INSERT INTO public.luck_prize(lottery_id,name,type,chance,total) VALUES (${id},'谢谢参与',1,1,-1)`;
  await db`UPDATE public."user" SET spread_lottery=3 WHERE uid IN (${scanner},${other})`;
  const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
  app.use('*', async (c, next) => { c.set('container', container); await next(); });
  app.onError(errorHandler);
  app.route('/api/v2', v2Routes);
  const key = randomUUID();
  async function draw(uid: number, form = 'wechat', type = 5) {
    const [member] = await db`SELECT pwd FROM public."user" WHERE uid=${uid}`;
    const { token } = await createToken(uid, 'api', md5(member.pwd), key);
    return app.request('/api/v2/lottery', { method: 'POST',
      headers: { Authorization: token, 'Form-type': form },
      body: JSON.stringify({ id, type, uid: scanner, subscribe: 1 }),
    }, { APP_KEY: key } as Env);
  }
  async function expectBlocked(uid: number, remaining: number, count: number) {
    const response = await draw(uid);
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ status:503, data:null });
    expect(await chances(uid)).toBe(remaining);
    expect(await db`SELECT id FROM public.luck_lottery_record WHERE uid=${uid}`).toHaveLength(count);
  }
  await expectBlocked(scanner,3,0); // imported flag lacks an account-bound event
  expect(await f.service.processMessage(await f.subscribe(0,time))).toBe('completed');
  await expectBlocked(other,3,0);
  expect(await (await draw(scanner)).json()).toMatchObject({status:200,data:{lottery_record_id:expect.any(Number)}});
  expect(await chances(scanner)).toBe(2);
  const [account] = await db`SELECT value FROM public.system_config WHERE menu_name='wechat_appid'`;
  await db`UPDATE public.system_config SET value='"wxrotated"' WHERE menu_name='wechat_appid'`;
  await expectBlocked(scanner,2,1);
  await db`UPDATE public.system_config SET value=${account.value} WHERE menu_name='wechat_appid'`;
  const ended = await f.unsubscribe(time + 1);
  await expectBlocked(scanner,2,1); // signed unsubscribe received, projection still pending
  expect(await f.service.processMessage(ended)).toBe('completed');
  await expectBlocked(scanner,2,1);
  expect(await (await draw(scanner,'h5')).json()).toMatchObject({status:200});
  expect(await chances(scanner)).toBe(1);
});


function invitationDraw(env: Env) {
  const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
  app.use('*', async (c, next) => { c.set('container', container); await next(); });
  app.onError(errorHandler);
  app.route('/api/v2', v2Routes);
  return async (uid: number, id: number) => {
    const [member] = await db`SELECT pwd FROM public."user" WHERE uid=${uid}`;
    const {token} = await createToken(uid, 'api', md5(member.pwd), env.APP_KEY);
    return app.request('/api/v2/lottery', {method: 'POST', headers: {Authorization: token, 'Form-type':'wechat'},
      body: JSON.stringify({id, type:5, uid: uid+1})}, env);
  };
}

it('publishes an owner ticket from the registered draw and admits its encrypted first follow exactly once', async () => {
  const f = await storefront(), inviter = await newReferrer();
  const draw = invitationDraw(f.env), id = await activeReferralLottery(2, 2, 8);
  await db`INSERT INTO public.luck_prize(lottery_id,name,type,chance,total) VALUES (${id},'谢谢参与',1,1,-1)`;
  const concurrent = await Promise.all([draw(inviter,0), draw(inviter,0)]);
  expect(concurrent.map(response => response.status)).toContain(200);
  expect(concurrent.every(response => [200,503].includes(response.status))).toBe(true);
  const response = await draw(inviter,0);
  expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  expect(f.provider.issued).toHaveLength(1);
  const issued = f.provider.issued[0];
  expect(await response.json()).toEqual({status:200, msg:'请先关注公众号',
    data:{code:'subscribe',url:'https://mp.weixin.qq.com/cgi-bin/showqrcode?ticket=' + issued.ticket}});
  expect(await db`SELECT id FROM public.luck_lottery_record`).toHaveLength(0);
  const before = await chances(inviter);
  const other = await newReferrer();
  expect((await draw(other,0)).status).toBe(200);
  const another = f.provider.issued[1];
  expect(another.scene).not.toBe(issued.scene);
  await expect(f.lotteryEvent({...issued, ticket: another.ticket},'subscribe')).rejects.toThrow();
  const time = now();
  const received = await f.lotteryEvent(issued, 'subscribe', time);
  expect(wechatXmlText(received.xml,'MsgType')).toBe('news');
  expect(wechatXmlText(received.xml,'Url')).toBe(site + '/pages/goods/lottery/grids/index?type=5&spread=' + inviter + '&spid=' + inviter);
  const duplicate = await f.lotteryEvent(issued,'subscribe',time);
  expect(duplicate).toMatchObject({eventId:received.eventId,replayKey:received.replayKey,duplicate:true});
  expect(await chances(inviter)).toBe(before);
  expect(await f.service.dispatchById(received.outboxId)).toEqual({claimed:1,enqueued:1});
  const address = f.queue.shift()!;
  expect(await f.service.processMessage(address)).toBe('completed');
  expect(await f.service.processMessage(address)).toBe('already-completed');
  expect(await relation(f.openid)).toMatchObject([{spread_uid:inviter,subscribe:1,history:1}]);
  expect(await chances(inviter)).toBe(before+2);
  expect(await db`SELECT scans::int AS scans FROM public.lottery_invitation_qr_v1 WHERE uid=${inviter}`).toEqual([{scans:1}]);
  // Scanning a member's invitation never gives the issuer the scanner's follow state.
  expect(await (await draw(inviter,id)).json()).toMatchObject({data:{code:'subscribe'}});
  const [scanner] = await db`SELECT uid FROM public.wechat_user WHERE openid=${f.openid}`;
  await db`UPDATE public."user" SET spread_lottery=1 WHERE uid=${scanner.uid}`;
  expect(await (await draw(scanner.uid,id)).json()).toMatchObject({data:{lottery_record_id:expect.any(Number)}});
  expect(await db`SELECT uid FROM public.luck_lottery_record`).toEqual([{uid:scanner.uid}]);
});

it('rejects stale tickets after expiry or credential changes and fences an old callback before projection', async () => {
  const f = await storefront(), owner = await newReferrer(), draw = invitationDraw(f.env);
  expect((await draw(owner,0)).status).toBe(200);
  const old = f.provider.issued[0];
  await db`UPDATE public.lottery_invitation_qr_v1 SET reserved_at=reserved_at-400,issued_at=issued_at-400 WHERE uid=${owner}`;
  await expect(f.lotteryEvent(old,'scan')).rejects.toThrow();
  expect((await draw(owner,0)).status).toBe(200);
  const current = f.provider.issued[1];
  await expect(f.lotteryEvent(old,'scan')).rejects.toThrow();
  const scan = await f.lotteryEvent(current,'scan');
  expect(wechatXmlText(scan.xml,'MsgType')).toBe('news');
  const follow = await f.lotteryEvent(current,'subscribe');
  expect(await f.service.dispatchById(follow.outboxId)).toEqual({claimed:1,enqueued:1});
  const address = f.queue.shift()!;
  await db`UPDATE public.system_config SET value=value WHERE menu_name='wechat_appsecret'`;
  await expect(f.service.processMessage(address)).rejects.toThrow();
  expect(await db`SELECT uid FROM public.wechat_user`).toEqual([]);
  // A new immutable event cannot inherit the previous generation's account authority.
  await expect(f.lotteryEvent(current,'scan',now()+1)).rejects.toThrow();
  expect((await draw(owner,0)).status).toBe(200);
  expect(f.provider.issued).toHaveLength(3);
  expect(await db`SELECT id FROM public.luck_lottery_record`).toHaveLength(0);
});


it('starts no provider work without 0209 and keeps an unacknowledged generation unusable', async () => {
  const f = await storefront(), owner = await newReferrer(), draw = invitationDraw(f.env);
  await db`ALTER TABLE public.lottery_invitation_qr_v1 RENAME TO lottery_fixture_before_0209`;
  try {
    expect((await draw(owner,0)).status).toBe(503);
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    await db`ALTER TABLE public.lottery_fixture_before_0209 RENAME TO lottery_invitation_qr_v1`;
  }
  const good = f.provider.qrResponse;
  f.provider.qrResponse = () => { throw Error('synthetic lost acknowledgement'); };
  expect((await draw(owner,0)).status).toBe(503);
  expect((await draw(owner,0)).status).toBe(503);
  expect(f.provider.issued).toHaveLength(1);
  await expect(f.lotteryEvent(f.provider.issued[0],'scan')).rejects.toThrow();
  await db`UPDATE public.lottery_invitation_qr_v1 SET reserved_at=reserved_at-90 WHERE uid=${owner}`;
  f.provider.qrResponse = good;
  expect((await draw(owner,0)).status).toBe(200);
  expect(f.provider.issued).toHaveLength(2);
  expect(f.provider.issued[1].scene).not.toBe(f.provider.issued[0].scene);
  await expect(f.lotteryEvent(f.provider.issued[0],'subscribe')).rejects.toThrow();
  expect(await db`SELECT id FROM public.wechat_callback_event`).toHaveLength(0);
  expect(await db`SELECT id FROM public.luck_lottery_record`).toHaveLength(0);
});
