import { Hono } from 'hono';
import { drizzle } from 'drizzle-orm/pg-proxy';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '../src/env';
import { seckillDetail } from '../src/controllers/api/v1/UserActivityController';
import { ActivityService } from '../src/services/activity/ActivityService';
import { SeckillSkuCatalogService } from '../src/services/activity/SeckillSkuCatalogService';

// The controller, service and Drizzle SQL generation are real. Authentication,
// transactions and query results are synthetic; this is not a PostgreSQL test.
vi.mock('@/lib/di', async (load) => {
  const original = await load<typeof import('../src/lib/di')>();
  return { ...original,
    withTx: async (container: { db: unknown }, fn: (tx: unknown) => unknown) => fn(container.db),
    createContainerFromDb: (db: { fixtureContainer: unknown }) => db.fixtureContainer,
  };
});
vi.mock('@/services/content/ThemeReadService', async (load) => {
  const original = await load<typeof import('../src/services/content/ThemeReadService')>();
  return { ...original, themeDeadlines: vi.fn(async () => {}) };
});
vi.mock('../src/services/product/ProductDetailDesignData', async (load) => {
  const original = await load<typeof import('../src/services/product/ProductDetailDesignData')>();
  return { ...original, readActivityDetailDesign: vi.fn(async () => ({ synthetic: true })),
    renderActivityDetailDesign: vi.fn(async () => ({ description: '公开详情' })) };
});
vi.mock('../src/services/activity/SeckillScheduleService', async (load) => {
  const original = await load<typeof import('../src/services/activity/SeckillScheduleService')>();
  return { ...original, readSeckillScheduleSlots: vi.fn(async () => ({ synthetic: true })),
    seckillScheduleView: vi.fn(() => ({ state: 'active' })) };
});
vi.mock('../src/services/activity/ProductAssetPolicy', async (load) => {
  const original = await load<typeof import('../src/services/activity/ProductAssetPolicy')>();
  return { ...original, publicProductPictures: vi.fn(async (_db, rows: { image: string }[]) => rows.map(row => row.image)),
    renderProductPictures: vi.fn(async (_key, images: string[]) => images) };
});

function fixture(options: { uid?: number; user?: { status: number; isMoneyLevel: number } | null;
  product?: { isShow: number; isDel: number; isVerify: number; isVipProduct: number; isPresaleProduct: number } | null } = {}) {
  const queries: { sql: string; params: unknown[] }[] = [];
  const product = options.product === undefined ? { isShow: 1, isDel: 0, isVerify: 1, isVipProduct: 0, isPresaleProduct: 0 } : options.product;
  const row = { id: 20, productId: 70, activityId: 0, status: 1, isShow: 1, isDel: 0,
    stock: 123, quota: 9, quotaShow: 10, title: '秒杀商品', cost: 'PRIVATE_COST', customForm: 'PRIVATE_FORM' };
  const findForAuth = vi.fn(async () => options.user === undefined ? { status: 1, isMoneyLevel: 0 } : options.user);
  const getById = vi.fn(async () => row);
  const db = drizzle(async (sql, params) => {
    queries.push({ sql, params });
    if (/from "store_order"/i.test(sql)) return { rows: [['7']] };
    if (/from "user_relation"/i.test(sql)) return { rows: [[1]] };
    if (/^select /i.test(sql)) {
      const visible = product && product.isShow === 1 && product.isDel === 0 && product.isVerify === 1 &&
        product.isVipProduct === 0 && product.isPresaleProduct === 0;
      return { rows: visible ? [[70]] : [] };
    }
    return { rows: [] };
  });
  const container = { db, userDao: { findForAuth }, storeSeckillDao: { getById } };
  Object.assign(db, { fixtureContainer: container });
  const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
  app.use('*', async (c, next) => { c.set('container', container as never); c.set('uid', options.uid ?? 0); await next(); });
  app.onError((error, c) => c.json({ status: 400, msg: error.message, data: null }));
  app.get('/api/seckill/detail/:id/:time?', seckillDetail);
  const request = (suffix = '') => app.request(`/api/seckill/detail/20${suffix}`, undefined, {} as Env);
  return { request, row, queries, findForAuth, getById, service: new ActivityService(container as never) };
}

afterEach(() => vi.restoreAllMocks());

describe('default seckill detail base-product visibility', () => {
  it('returns the existing flat view for an anonymous public product with real visibility predicates', async () => {
    const f = fixture(), response = await f.request('?uid=11&vip=1');
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    const body = await response.json<{ status: number; data: Record<string, unknown> }>();
    expect(body).toMatchObject({ status: 200, data: { id: 20, productId: 70, percent: 10, description: '公开详情', buy_num: 7, userCollect: true } });
    expect(body.data).not.toHaveProperty('cost'); expect(body.data).not.toHaveProperty('customForm');
    expect(f.findForAuth).not.toHaveBeenCalled();
    const q = f.queries.find(query => /^select /i.test(query.sql));
    expect(q).toBeDefined();
    for (const field of ['id', 'is_show', 'is_del', 'is_verify', 'is_vip_product', 'is_presale_product']) expect(q!.sql).toContain(`"${field}"`);
    expect(q!.params.slice(0, 6)).toEqual([70, 1, 0, 1, 0, 0]);
    expect(f.queries.find(query => /from "store_order"/i.test(query.sql))!.params).toEqual([0, 1, 20, 0, -1, 1, 0, 0]);
    expect(f.queries.find(query => /from "user_relation"/i.test(query.sql))!.params).toEqual([0, 70, 'collect', 'product', 1]);
  });

  it.each([
    [2, 3, 2, 33.3], [0, 0, 0, 100], [-1, 9, 0, 100],
    [399, 400, 399, 0.2], [397, 400, 397, 0.8], [401, 400, 401, -0.2], [403, 400, 403, -0.8],
    [1997, 2000, 1997, 0.1], [1999, 2000, 1999, 0.1], [1, -3, 1, 133.3],
    [10001, 10000, 10001, -0], [2147483647, 1, 2147483647, -214748364600],
  ])('renders quota %i and quota_show %i as detail stock %i and percent %s', async (quota, quotaShow, stock, percent) => {
    const f = fixture();
    Object.assign(f.row, { quota, quotaShow });
    const response = await f.request('?quota=500&stock=500&percent=500');
    const body = await response.json<{ data: { stock: number; percent: number } }>();
    expect(body.data.stock).toBe(stock);
    expect(body.data.percent).toBe(percent);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  });

  it.each([[1, 0], [1.1, 10], [1, 2147483648]])('rejects invalid display input %s/%s', async (quota, quotaShow) => {
    const f = fixture();
    Object.assign(f.row, { quota, quotaShow });
    expect(await (await f.request()).json()).toMatchObject({ status: 400, data: null });
  });

  it.each([
    { isShow: 0, isDel: 0, isVerify: 1, isVipProduct: 0, isPresaleProduct: 0 },
    { isShow: 1, isDel: 1, isVerify: 1, isVipProduct: 0, isPresaleProduct: 0 },
    { isShow: 1, isDel: 0, isVerify: 0, isVipProduct: 0, isPresaleProduct: 0 },
    { isShow: 1, isDel: 0, isVerify: 1, isVipProduct: 1, isPresaleProduct: 0 },
    { isShow: 1, isDel: 0, isVerify: 1, isVipProduct: 0, isPresaleProduct: 1 }, null,
  ])('rejects missing, hidden, deleted, unapproved, VIP or presale base product %j', async product => {
    const f = fixture({ product }), response = await f.request('?uid=11&vip=1');
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await response.json()).toEqual({ status: 400, msg: '秒杀商品不存在或不可见', data: null });
    expect(f.queries.some(query => /from "(?:store_order|user_relation)"/i.test(query.sql))).toBe(false);
  });

  it.each([{ isVipProduct: 1, isPresaleProduct: 0 }, { isVipProduct: 0, isPresaleProduct: 1 }])(
    'does not allow a member to bypass source-product eligibility %j', async excluded => {
      const member = fixture({ uid: 11, user: { status: 1, isMoneyLevel: 1 },
        product: { isShow: 1, isDel: 0, isVerify: 1, ...excluded } });
      expect(await (await member.request()).json()).toMatchObject({ status: 400, data: null });
      expect(member.findForAuth).toHaveBeenCalledExactlyOnceWith(11);
      expect(member.queries.find(query => /^select /i.test(query.sql))!.sql).toContain('is_vip_product');
    },
  );

  it('allows an authenticated active user to see an eligible base product', async () => {
    const f = fixture({ uid: 11, user: { status: 1, isMoneyLevel: 1 } });
    expect(await (await f.request()).json()).toMatchObject({ status: 200, data: { id: 20 } });
    expect(f.findForAuth).toHaveBeenCalledExactlyOnceWith(11);
  });

  it.each([null, { status: 0, isMoneyLevel: 1 }])('rejects missing or disabled authenticated user before activity and product reads', async user => {
    const f = fixture({ uid: 11, user });
    expect(await (await f.request()).json()).toEqual({ status: 400, msg: '请重新登录', data: null });
    expect(f.getById).not.toHaveBeenCalled();
    expect(f.queries.some(query => /^select /i.test(query.sql))).toBe(false);
  });

  it('rejects invalid IDs, principals and dates before any query or DAO read', async () => {
    const f = fixture();
    for (const id of [0, -1, 1.5, NaN, Infinity, 2_147_483_648]) {
      await expect(f.service.seckillDetail(id)).rejects.toThrow('查询参数无效');
    }
    await expect(f.service.seckillDetail(20, new Date(NaN))).rejects.toThrow('查询参数无效');
    await expect(f.service.seckillDetail(20, new Date(), -1)).rejects.toThrow('查询参数无效');
    await expect(f.service.seckillDetail(20, new Date(), 2_147_483_648)).rejects.toThrow('查询参数无效');
    expect(f.queries).toHaveLength(0); expect(f.findForAuth).not.toHaveBeenCalled(); expect(f.getById).not.toHaveBeenCalled();
  });

  it('retains the explicitly selected SKU route and does not read the default view', async () => {
    const f = fixture({ uid: 11 });
    const read = vi.spyOn(SeckillSkuCatalogService.prototype, 'read').mockResolvedValue({ selection_only: true } as never);
    const response = await f.request('/8?view=skus&uid=99&vip=1');
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await response.json()).toMatchObject({ status: 200, data: { selection_only: true } });
    expect(read).toHaveBeenCalledExactlyOnceWith(11, '20');
    expect(f.getById).not.toHaveBeenCalled();
  });
});

// This fixture returns preselected rows and is not a SQL engine. The assertions
// inspect the actual Drizzle SQL and bound values independently for every
// principal, including each negative case.
function skuFixture(uid: number, product: { isVipProduct: number; isPresaleProduct: number } = { isVipProduct: 0, isPresaleProduct: 0 }) {
  const queries: { sql: string; params: unknown[] }[] = [];
  const findForAuth = vi.fn(async () => ({ status: 1, isMoneyLevel: uid === 12 ? 1 : 0 }));
  const db = drizzle(async (sql, params) => {
    queries.push({ sql, params });
    if (/from "store_seckill"/i.test(sql)) {
      const eligible = product.isVipProduct === 0 && product.isPresaleProduct === 0;
      // Order matches the explicit selection in SeckillSkuCatalogService.
      return { rows: eligible ? [[20, 0, 70, '秒杀商品', '/s.png', 10, 9, 3, 6, null, null, '',
        0, 0, '[]', '[]', '', null, null, null, null, null, null, null, 0, '/base.png']] : [] };
    }
    if (/from "store_product_attr_value"/i.test(sql)) {
      return { rows: params.includes(1)
        ? [['actired1', '红色', 7, 6, '8.25', '90.00', '/red.png']]
        : [['basered1', '红色', 8]] };
    }
    return { rows: [] };
  });
  const container = { db, userDao: { findForAuth } };
  Object.assign(db, { fixtureContainer: container });
  return { queries, findForAuth, read: () => new SeckillSkuCatalogService(container as never).read(uid, '20') };
}

function expectSkuSourcePredicates(queries: { sql: string; params: unknown[] }[]) {
  const query = queries.find(item => /from "store_seckill"/i.test(item.sql));
  expect(query).toBeDefined();
  const where = query!.sql.split(/\bwhere\b/i)[1];
  expect(where).toBeDefined(); expect(where).not.toMatch(/\bor\b/i);
  for (const [column, value] of [['is_show', 1], ['is_del', 0], ['is_verify', 1],
    ['is_vip_product', 0], ['is_presale_product', 0]] as const) {
    const match = where.match(new RegExp(`"store_product"\\."${column}"\\s*=\\s*\\$(\\d+)`, 'i'));
    expect(match, `missing source predicate ${column}`).not.toBeNull();
    expect(query!.params[Number(match![1]) - 1]).toBe(value);
  }
  expect((where.match(/\band\b/gi) ?? []).length).toBeGreaterThanOrEqual(7);
}

describe('SKU view source qualification with real SQL generation', () => {
  it.each([0, 11, 12])('returns an eligible zero-stock SKU and applies all source predicates for principal %i', async uid => {
    const f = skuFixture(uid), result = await f.read();
    expect(result.skus).toMatchObject([{ unique: 'actired1', base_unique: 'basered1', stock: 0 }]);
    expectSkuSourcePredicates(f.queries);
    expect(f.findForAuth).toHaveBeenCalledTimes(uid === 0 ? 0 : 1);
  });
  it.each([0, 11, 12])('does not return changed VIP or presale sources for principal %i', async uid => {
    for (const product of [{ isVipProduct: 1, isPresaleProduct: 0 }, { isVipProduct: 0, isPresaleProduct: 1 }]) {
      const f = skuFixture(uid, product);
      await expect(f.read()).rejects.toThrow('不可见');
      expectSkuSourcePredicates(f.queries);
    }
  });
});
