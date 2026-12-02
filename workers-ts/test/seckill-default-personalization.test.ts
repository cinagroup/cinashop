import { Hono } from 'hono';
import { drizzle } from 'drizzle-orm/pg-proxy';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '../src/env';
import { seckillDetail } from '../src/controllers/api/v1/UserActivityController';
import { SeckillSkuCatalogService } from '../src/services/activity/SeckillSkuCatalogService';
import { StoreProductReplyDao } from '../src/dao/product/ReplyDaos';

// The controller, ActivityService, withTx, detail-design reader, ReplyService,
// schedule and media policies execute unchanged. Only the transaction transport
// and result rows are synthetic. The reply DAO generates real list/stats SQL.
// This does not prove PostgreSQL isolation
// or the authentication middleware's credential validation.
vi.mock('@/lib/di', async (load) => {
  const original = await load<typeof import('../src/lib/di')>();
  return { ...original,
    createContainerFromDb: (db: { fixtureContainer: unknown }) => db.fixtureContainer,
  };
});

type Principal = { status: number; isMoneyLevel: number } | null;
type Query = { sql: string; params: unknown[] };

function fixture(options: { uid?: number; current?: Principal; visible?: boolean } = {}) {
  const events: string[] = [], queries: Query[] = [];
  let insideTransaction = false;
  const inside = (event: string) => {
    expect(insideTransaction, `${event} escaped the synthetic transaction`).toBe(true);
    events.push(event);
  };
  const item = { id: 20, productId: 70, activityId: 0, type: 0, relationId: 0,
    status: 1, isShow: 1, isDel: 0, quota: 9, quotaShow: 10, timeId: '8',
    startTime: null, stopTime: null, title: '秒杀商品', image: '/public.png', images: '[]',
    cost: 'PRIVATE_COST', customForm: 'PRIVATE_FORM' };
  const findForAuth = vi.fn(async (uid: number) => {
    inside(`live-auth:${uid}`);
    return options.current === undefined ? { status: 1, isMoneyLevel: 0 } : options.current;
  });
  const getById = vi.fn(async () => { inside('activity'); return item; });
  const tx = drizzle(async (sql, params) => {
    inside('sql');
    queries.push({ sql, params });
    if (/^SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY$/i.test(sql)) {
      events.push('repeatable-read-only');
      return { rows: [] };
    }
    if (sql.includes("set_config('statement_timeout'")) {
      events.push('deadlines');
      return { rows: [] };
    }
    if (/from "store_product"/i.test(sql)) {
      if (/^select "id" from/i.test(sql)) {
        events.push('visibility');
        return { rows: options.visible === false ? [] : [[70]] };
      }
      events.push('design-base');
      return { rows: [[70, 0, 0, '', '[]']] };
    }
    if (/from "store_seckill_time"/i.test(sql)) return { rows: [[8, 1, '00:00', '24:00']] };
    if (/from "system_dise"/i.test(sql)) return { rows: [] };
    if (/from "store_product_relation"/i.test(sql)) return { rows: [] };
    if (/from "store_product_description"/i.test(sql)) return { rows: [['<p>公开正文</p>']] };
    if (/from "store_product_reply"/i.test(sql)) {
      if (/^select COUNT\(\*\)::int/i.test(sql)) {
        events.push('reply-stats');
        // Explicit stats selection order: total, good, middle, poor, score sum,
        // pictures. All six columns are decoded by the real reply DAO.
        return { rows: [[1, 1, 0, 0, 10, 0]] };
      }
      events.push('replies');
      // Actual whole-row SELECT order in StoreProductReplyDao.listByProduct:
      // id, product_id, oid, order_cart_info_id, unique, uid, nickname, avatar,
      // comment, sku, sku_unique, type, relation_id, reply_type, reply_score,
      // product_score, service_score, logistics_score, delivery_score, pics,
      // is_reply, merchant_reply, merchant_reply_content, merchant_reply_time,
      // praise, views_num, status, community_sync_requested,
      // community_sync_digest, community_sync_post_id, top, is_del, add_time.
      return { rows: [[31, 70, 41, 51, 'PRIVATE_REPLY_UNIQUE', 21, '顾客甲', '',
        '公开评价', '红色', 'sku-red', 0, 0, 'product', 3, 5, 5, 5, 5, '[]',
        0, '', '', 0, 1, 0, 1, 0, 'PRIVATE_DIGEST', 0, 0, 0, 1]] };
    }
    if (/from "user_relation"/i.test(sql)) {
      if (params.includes('collect')) {
        events.push('collection');
        return { rows: params[0] === 12 ? [] : [[7]] };
      }
      events.push('personalized-likes');
      return { rows: params[0] === 11 ? [[31]] : [] };
    }
    if (/from "store_order"/i.test(sql)) {
      events.push('buy-count');
      return { rows: [[params[0] === 11 ? '9007199254740993' : params[0] === 0 ? '7' : '0']] };
    }
    throw new Error(`Unexpected synthetic query: ${sql}`);
  });
  const txContainer = { db: tx, userDao: { findForAuth }, storeSeckillDao: { getById },
    replyDao: new StoreProductReplyDao(tx as never) };
  Object.assign(tx, { fixtureContainer: txContainer });
  const rootFindForAuth = vi.fn(async () => { throw new Error('Root-container identity read'); });
  const transaction = vi.fn(async (work: (db: unknown) => Promise<unknown>) => {
    expect(insideTransaction).toBe(false);
    events.push('transaction-enter'); insideTransaction = true;
    try { return await work(tx); }
    finally { insideTransaction = false; events.push('transaction-exit'); }
  });
  const container = { db: { transaction }, userDao: { findForAuth: rootFindForAuth } };
  const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
  app.use('*', async (c, next) => {
    c.set('container', container as never); c.set('uid', options.uid ?? 0); await next();
  });
  app.onError((error, c) => c.json({ status: 400, msg: error.message, data: null }));
  app.get('/api/seckill/detail/:id/:time?', seckillDetail);
  return { events, queries, findForAuth, rootFindForAuth, getById, transaction,
    request: (suffix = '') => app.request(`/api/seckill/detail/20${suffix}`, undefined, {} as Env) };
}

afterEach(() => vi.restoreAllMocks());

function expectPrivate(response: Response) {
  expect(response.headers.get('Cache-Control')).toBe('private, no-store');
}

function likeQuery(queries: Query[]) {
  return queries.find(query => /from "user_relation"/i.test(query.sql) && query.params.includes('like'));
}

function collectionQuery(queries: Query[]) {
  return queries.find(query => /from "user_relation"/i.test(query.sql) && query.params.includes('collect'));
}

function boughtQuery(queries: Query[]) {
  return queries.find(query => /from "store_order"/i.test(query.sql));
}

function replyListQueries(queries: Query[]) {
  return queries.filter(query => /from "store_product_reply"/i.test(query.sql) && /^select "id",/i.test(query.sql));
}

describe('default seckill detail personalized replies', () => {
  it('uses the live rechecked principal inside the same RR read and returns the real personalized reply', async () => {
    const f = fixture({ uid: 11 }), response = await f.request('?uid=99&vip=1');
    expectPrivate(response);
    expect(response.headers.get('Content-Type')).toContain('application/json');
    const raw = await response.clone().text();
    expect(raw).toMatch(/"buy_num":9007199254740993(?:,|\})/u);
    expect(raw).not.toContain('"buy_num":"');
    const body = await response.json<{ status: number; data: Record<string, unknown> }>();
    expect(body, JSON.stringify(body)).toMatchObject({ status: 200, data: { id: 20, productId: 70, percent: 10,
      description: '<p>公开正文</p>', reply: [{ id: 31, is_praise: true }], userCollect: true } });
    expect(body.data).not.toHaveProperty('cost'); expect(body.data).not.toHaveProperty('customForm');
    expect(body.data).not.toHaveProperty('storeInfo'); expect(body.data).not.toHaveProperty('productValue');
    expect(body.data.reply).toEqual([expect.not.objectContaining({ cost: 'PRIVATE_REPLY_COST' })]);
    const [reply] = body.data.reply as Record<string, unknown>[];
    for (const field of ['oid', 'orderCartInfoId', 'unique', 'skuUnique', 'communitySyncDigest', 'communitySyncPostId']) {
      expect(reply).not.toHaveProperty(field);
    }
    expect(f.findForAuth).toHaveBeenCalledExactlyOnceWith(11);
    expect(f.rootFindForAuth).not.toHaveBeenCalled();
    expect(f.transaction).toHaveBeenCalledTimes(1);
    const replies = replyListQueries(f.queries);
    expect(replies).toHaveLength(1);
    expect(replies[0].params).toEqual([70, 1, 0, 3]);
    expect(replies[0].sql).toContain('"store_product_reply"."status" = $2');
    expect(replies[0].sql).toContain('"store_product_reply"."is_del" = $3');
    expect(body.data).toMatchObject({ replyChance: 100, replyCount: 1 });
    const query = likeQuery(f.queries)!;
    expect(query).toBeDefined();
    expect(query.params).toEqual([11, 'like', 'reply', 31]);
    expect(query.sql).toContain('"uid" = $1');
    expect(collectionQuery(f.queries)?.params).toEqual([11, 70, 'collect', 'product', 1]);
    expect(boughtQuery(f.queries)?.params).toEqual([11, 1, 20, 0, -1, 1, 0, 0]);
    expect(f.events.indexOf('repeatable-read-only')).toBeLessThan(f.events.indexOf('live-auth:11'));
    expect(f.events.indexOf('deadlines')).toBeLessThan(f.events.indexOf('live-auth:11'));
    expect(f.events.indexOf('live-auth:11')).toBeLessThan(f.events.indexOf('activity'));
    expect(f.events.indexOf('visibility')).toBeLessThan(f.events.indexOf('design-base'));
    expect(f.events.indexOf('design-base')).toBeLessThan(f.events.indexOf('personalized-likes'));
    expect(f.events.indexOf('personalized-likes')).toBeLessThan(f.events.indexOf('buy-count'));
    expect(f.events.indexOf('collection')).toBeLessThan(f.events.indexOf('transaction-exit'));
    expect(f.events.at(-1)).toBe('transaction-exit');
  });

  it('keeps anonymous replies unpersonalized even when query uid names a user who praised them', async () => {
    const f = fixture(), response = await f.request('?uid=11&vip=1');
    expectPrivate(response);
    const body = await response.json();
    expect(body, JSON.stringify(body)).toMatchObject({ status: 200, data: { reply: [{ id: 31, is_praise: false }], buy_num: 7, userCollect: true } });
    expect(f.findForAuth).not.toHaveBeenCalled(); expect(f.rootFindForAuth).not.toHaveBeenCalled();
    expect(likeQuery(f.queries)).toBeUndefined(); expect(f.transaction).toHaveBeenCalledTimes(1);
    expect(collectionQuery(f.queries)?.params).toEqual([0, 70, 'collect', 'product', 1]);
    expect(boughtQuery(f.queries)?.params).toEqual([0, 1, 20, 0, -1, 1, 0, 0]);
  });

  it('does not use another account supplied in query parameters for an authenticated reader', async () => {
    const f = fixture({ uid: 12 }), response = await f.request('?uid=11');
    expectPrivate(response);
    const body = await response.json();
    expect(body, JSON.stringify(body)).toMatchObject({ status: 200, data: { reply: [{ id: 31, is_praise: false }], buy_num: 0, userCollect: false } });
    expect(f.findForAuth).toHaveBeenCalledExactlyOnceWith(12);
    expect(likeQuery(f.queries)?.params).toEqual([12, 'like', 'reply', 31]);
    expect(collectionQuery(f.queries)?.params).toEqual([12, 70, 'collect', 'product', 1]);
    expect(boughtQuery(f.queries)?.params).toEqual([12, 1, 20, 0, -1, 1, 0, 0]);
  });

  it.each([null, { status: 0, isMoneyLevel: 1 }])('rejects an absent or disabled live identity before activity or reply reads: %j', async current => {
    const f = fixture({ uid: 11, current }), response = await f.request('?uid=12');
    expectPrivate(response);
    expect(await response.json()).toEqual({ status: 400, msg: '请重新登录', data: null });
    expect(f.findForAuth).toHaveBeenCalledExactlyOnceWith(11);
    expect(f.events.indexOf('repeatable-read-only')).toBeLessThan(f.events.indexOf('live-auth:11'));
    expect(f.getById).not.toHaveBeenCalled(); expect(replyListQueries(f.queries)).toHaveLength(0);
    expect(f.queries).toHaveLength(2); expect(likeQuery(f.queries)).toBeUndefined();
    expect(collectionQuery(f.queries)).toBeUndefined(); expect(boughtQuery(f.queries)).toBeUndefined();
    expect(f.rootFindForAuth).not.toHaveBeenCalled();
  });

  it('keeps source-product visibility ahead of personalized design reads', async () => {
    const f = fixture({ uid: 11, visible: false }), response = await f.request();
    expectPrivate(response);
    expect(await response.json()).toEqual({ status: 400, msg: '秒杀商品不存在或不可见', data: null });
    expect(f.findForAuth).toHaveBeenCalledExactlyOnceWith(11);
    expect(replyListQueries(f.queries)).toHaveLength(0); expect(likeQuery(f.queries)).toBeUndefined();
    expect(collectionQuery(f.queries)).toBeUndefined(); expect(boughtQuery(f.queries)).toBeUndefined();
  });

  it('retains explicit SKU selection and the trusted principal without entering the default read', async () => {
    const f = fixture({ uid: 11 });
    const read = vi.spyOn(SeckillSkuCatalogService.prototype, 'read').mockResolvedValue({ selection_only: true } as never);
    const response = await f.request('/8?view=skus&uid=99');
    expectPrivate(response);
    expect(await response.json()).toMatchObject({ status: 200, data: { selection_only: true } });
    expect(read).toHaveBeenCalledExactlyOnceWith(11, '20');
    expect(f.transaction).not.toHaveBeenCalled(); expect(f.findForAuth).not.toHaveBeenCalled();
    expect(collectionQuery(f.queries)).toBeUndefined(); expect(boughtQuery(f.queries)).toBeUndefined();
  });
});
