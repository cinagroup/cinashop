import { Hono } from 'hono';
import { drizzle } from 'drizzle-orm/pg-proxy';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '../src/env';
import { seckillDetail } from '../src/controllers/api/v1/UserActivityController';
import { SeckillSkuCatalogService } from '../src/services/activity/SeckillSkuCatalogService';
import { StoreProductReplyDao } from '../src/dao/product/ReplyDaos';
import { readActivityDetailDesign } from '../src/services/product/ProductDetailDesignData';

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

function fixture(options: { uid?: number; current?: Principal; visible?: boolean; showReply?: 0|1; replyNum?: number; counts?: [string,string]; service?: number[]; activityEnsure?: string | null; activitySpecs?: string | null } = {}) {
  const events: string[] = [], queries: Query[] = [];
  let insideTransaction = false;
  const inside = (event: string) => {
    expect(insideTransaction, `${event} escaped the synthetic transaction`).toBe(true);
    events.push(event);
  };
  const item = { id: 20, productId: 70, activityId: 0, type: 0, relationId: 0,
    status: 1, isShow: 1, isDel: 0, quota: 9, quotaShow: 10, timeId: '8',
    startTime: null, stopTime: null, title: '秒杀商品', image: '/public.png', images: '[]',
    ensureId: options.activityEnsure, specs: options.activitySpecs,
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
      if (sql.includes('left join "store_brand"')) {
        events.push('visibility');
        return { rows: options.visible === false ? [] : [[70, 0, 0, 0, 12, 7, '品牌甲']] };
      }
      events.push('design-base');
      return { rows: [[70, 0, 0, '9', '[{"name":"基础参数","value":"不应出现在秒杀默认详情","sort":1}]']] };
    }
    if (/from "store_seckill_time"/i.test(sql)) return { rows: [[8, 1, '00:00', '24:00']] };
    if (/from "system_dise"/i.test(sql)) {
      if (options.showReply === undefined && options.replyNum === undefined && options.service === undefined) return { rows: [] };
      const config=JSON.stringify({showReply:options.showReply??1,replyNum:options.replyNum??1,...(options.service === undefined ? {} : { showService: options.service })});
      return { rows: [[1,'product_detail',3,0,1,1,1,1,config,Buffer.byteLength(config),'2']] };
    }
    if (/from "store_product_attr"/i.test(sql)) return { rows: [] };
    if (/from "store_product_relation"/i.test(sql)) return { rows: [[99]] };
    if (/from "store_product_ensure"/i.test(sql)) {
      return { rows: sql.includes('"relation_id"') && params.includes(4) ? [
        [4, '平台保障', '/static/ensure.png', '公开说明', 0, 0],
      ] : [] };
    }
    if (/from "store_product_description"/i.test(sql)) return { rows: [['<p>公开正文</p>']] };
    if (/from "store_product_reply"/i.test(sql)) {
      if (/^select COUNT\(\*\)::text/i.test(sql)) {
        events.push('default-reply-stats');
        return { rows: [options.counts??['1','1']] };
      }
      if (/^select COUNT\(\*\)::int/i.test(sql)) {
        events.push('reply-stats');
        // Explicit stats selection order: total, good, middle, poor, score sum,
        // pictures. All six columns are decoded by the real reply DAO.
        return { rows: [[1, 1, 0, 0, 10, 0]] };
      }
      events.push('replies');
      if (options.counts?.[0] === '0') return { rows: [] };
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
    request: (suffix = '') => app.request(`/api/seckill/detail/20${suffix}`, undefined, {} as Env),
    readSelectionDesign: () => transaction(db => readActivityDetailDesign(db as never,item,1,0)) };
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

describe('activity-only default seckill guarantees and specs', () => {
  it('reads the explicit activity guarantee, with active owner and source order, inside the existing snapshot', async () => {
    const f = fixture({ service: [2], activityEnsure: '4,4', activitySpecs: '[{"name":"活动参数","value":"铜","sort":1}]' });
    const body = await (await f.request('?ensure_id=99&specs=forged')).json();
    expect(body).toMatchObject({ status: 200, data: {
      ensure: [{ id: 4, name: '平台保障', image: '/static/ensure.png', desc: '公开说明' }],
      specs: [{ name: '活动参数', value: '铜', sort: 1 }],
    } });
    expect(f.queries.some(query => /from "store_product_relation"/i.test(query.sql))).toBe(false);
    const guarantees = f.queries.filter(query => /from "store_product_ensure"/i.test(query.sql));
    expect(guarantees).toHaveLength(1);
    expect(guarantees[0].params).toEqual([4, 1, 0, 0, 501]);
    expect(guarantees[0].sql).toContain('"store_product_ensure"."sort" desc, "store_product_ensure"."id" desc');
  });

  it.each([null, '', undefined])('does not fall back to ordinary goods guarantees or specs for activity value %s', async value => {
    const f = fixture({ service: [2], activityEnsure: value, activitySpecs: value });
    expect(await (await f.request()).json()).toMatchObject({ status: 200, data: { ensure: [], specs: [] } });
    expect(f.queries.some(query => /from "store_product_(?:ensure|relation)"/i.test(query.sql))).toBe(false);
  });

  it('honors the source DIY switch for guarantees and the inverted activity specs condition', async () => {
    const f = fixture({ service: [3], activityEnsure: '4', activitySpecs: '[{"name":"活动参数","value":"铜"}]' });
    expect(await (await f.request()).json()).toMatchObject({ status: 200, data: { ensure: [], specs: [] } });
    expect(f.queries.some(query => /from "store_product_(?:ensure|relation)"/i.test(query.sql))).toBe(false);
  });

  it('retains product-relation lookup for the explicit SKU view reader', async () => {
    const f = fixture({ service: [2], activityEnsure: null, activitySpecs: null });
    const design = await f.readSelectionDesign();
    expect(design).toMatchObject({ specs: [{ name: '基础参数', value: '不应出现在秒杀默认详情' }] });
    expect(f.queries.some(query => /from "store_product_relation"/i.test(query.sql))).toBe(true);
  });
});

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
    expect(body.data).toMatchObject({ replyChance: '100', replyCount: 1 });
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

  it.each([
    { counts: ['100','29'], chance: '29', count: 100, showReply: 1 },
    { counts: ['101','1'], chance: '0', count: 101, showReply: 1 },
    { counts: ['100','0'], chance: 0, count: 100, showReply: 1 },
    { counts: ['0','0'], chance: 100, count: 0, showReply: 1 },
    { counts: ['100','29'], chance: 0, count: 0, showReply: 0 },
  ] as const)('emits PHP %s count/rate wire types from approved base rows (not the returned page)', async row => {
    const f=fixture({showReply:row.showReply,replyNum:1,counts:[...row.counts]});
    const response=await f.request(); expectPrivate(response);
    const body=await response.json<{status:number; data:Record<string,unknown>}>();
    expect(body,JSON.stringify(body)).toMatchObject({status:200,data:{replyChance:row.chance,replyCount:row.count}});
    expect(body.data.reply).toHaveLength(row.count?1:0);
    const query=f.queries.filter(q=>/from "store_product_reply"/i.test(q.sql));
    if (!row.showReply) { expect(query).toHaveLength(0); return; }
    expect(query).toHaveLength(2);
    const stats=query.find(q=>q.sql.includes('COUNT(*)::text'))!;
    expect(stats.params).toEqual([70,0,1]);
    expect(stats.sql).toContain('"store_product_reply"."is_del" = $2');
    expect(stats.sql).toContain('"store_product_reply"."status" = $3');
    expect(stats.sql).toMatch(/"product_score"=5 AND .*"service_score"=5 AND .*"delivery_score"=5/i);
    expect(replyListQueries(f.queries)[0].params).toEqual([70,1,0,1]);
    expect(f.events.indexOf('default-reply-stats')).toBeLessThan(f.events.indexOf('transaction-exit'));
    expect(f.events).not.toContain('reply-stats');
  });

  it('preserves the independently consumed numeric SKU-selection design stats', async () => {
    const f=fixture();
    expect(await f.readSelectionDesign()).toMatchObject({replyChance:100,replyCount:1});
    const stats=f.queries.find(q=>q.sql.includes('COUNT(*)::int'));
    expect(stats?.params).toEqual([70,1,0]);
    expect(f.events).not.toContain('default-reply-stats');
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
