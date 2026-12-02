import { Hono } from 'hono';
import { getTableColumns } from 'drizzle-orm';
import { storeActivity } from '../src/models/schema/activity_catalog';
import { drizzle } from 'drizzle-orm/pg-proxy';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '../src/env';
import { seckillDetail } from '../src/controllers/api/v1/UserActivityController';
import { ActivityService } from '../src/services/activity/ActivityService';
import { publicProductPictures, renderProductPictures } from '../src/services/activity/ProductAssetPolicy';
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

function fixture(options: { parentId?: number; parentTimeIds?: string; slots?: [number, string, string][]; brokenSlotDb?: boolean;
  activityDimensions?: [number, number, string, string, number][]; baseDimensions?: [number, number, string, string, number][];
  combinations?: string[];
  uid?: number; user?: { status: number; isMoneyLevel: number } | null;
  catalog?: { type: number; relationId: number; sales: number; ficti: number; brandName: string | null };
  product?: { isShow: number; isDel: number; isVerify: number; isVipProduct: number; isPresaleProduct: number } | null } = {}) {
  const queries: { sql: string; params: unknown[] }[] = [];
  const product = options.product === undefined ? { isShow: 1, isDel: 0, isVerify: 1, isVipProduct: 0, isPresaleProduct: 0 } : options.product;
  const row = { id: 20, type: 0, relationId: 0, productId: 70, activityId: options.parentId ?? 0, status: 1, isShow: 1, isDel: 0,
    timeId: '99', stock: 123, quota: 9, quotaShow: 10, title: '秒杀商品', cost: 'PRIVATE_COST', customForm: 'PRIVATE_FORM' };
  const findForAuth = vi.fn(async () => options.user === undefined ? { status: 1, isMoneyLevel: 0 } : options.user);
  const getById = vi.fn(async () => row);
  const db = drizzle(async (sql, params) => {
    queries.push({ sql, params });
    if (/from "store_product_attr"/i.test(sql)) return { rows: params[1] === 1
      ? options.activityDimensions ?? [] : options.baseDimensions ?? [] };
    if (/from "store_product_attr_value"/i.test(sql)) return { rows: (options.combinations ?? []).map(suk => [suk]) };
    if (/from "store_activity"/i.test(sql)) {
      if (options.parentTimeIds === undefined) return { rows: [] };
      const parent: Record<string, unknown> = { id: options.parentId, type: 1, status: 1, name: '直播秒杀',
        time_id: options.parentTimeIds, start_day: 100, end_day: 200, is_del: 0 };
      return { rows: [Object.values(getTableColumns(storeActivity)).map(col => parent[col.name] ?? null)] };
    }
    if (/from "store_seckill_time"/i.test(sql)) {
      if (options.brokenSlotDb) throw Error('fixture slot storage unavailable');
      return { rows: options.slots ?? [] };
    }
    if (/from "store_product_label"/i.test(sql)) return { rows: [
      [6, '平台标签', 1, '#111', '#fff', '#ccc', '/static/tag.png', 0, 0],
      [7, '供应商标签', 2, '#222', '#fff', '#ccc', '/api/assets/77', 2, 8],
    ] };
    if (/from "store_order"/i.test(sql)) return { rows: [['7']] };
    if (/from "user_relation"/i.test(sql)) return { rows: [[1]] };
    if (/^select /i.test(sql)) {
      const visible = product && product.isShow === 1 && product.isDel === 0 && product.isVerify === 1 &&
        product.isVipProduct === 0 && product.isPresaleProduct === 0;
      const catalog = options.catalog ?? { type: 0, relationId: 0, sales: 28, ficti: 39, brandName: '基地品牌' };
      return { rows: visible ? [[70, catalog.type, catalog.relationId, 0, catalog.sales, catalog.ficti, catalog.brandName]] : [] };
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

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('default seckill detail base-product visibility', () => {
  it('returns the existing flat view for an anonymous public product with real visibility predicates', async () => {
    const f = fixture(), response = await f.request('?uid=11&vip=1');
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    const body = await response.json<{ status: number; data: Record<string, unknown> }>();
    expect(body).toMatchObject({ status: 200, data: { id: 20, productId: 70, percent: 10, description: '公开详情', buy_num: 7, userCollect: true,
      uid: 0, userLike: 0, brand_name: '基地品牌', total: 67 } });
    expect(body.data).not.toHaveProperty('cost'); expect(body.data).not.toHaveProperty('customForm');
    expect(f.findForAuth).not.toHaveBeenCalled();
    const q = f.queries.find(query => /^select /i.test(query.sql));
    expect(q).toBeDefined();
    expect(q!.sql).toContain('left join "store_brand"');
    expect(q!.sql).toMatch(/"store_brand"\."id" = "store_product"\."brand_id"/);
    expect(q!.sql).toMatch(/"store_brand"\."is_show" = \$2 and "store_brand"\."is_del" = \$3/);
    for (const field of ['is_show=1', 'is_del=0', 'is_verify=1', 'public_owner_supplier', 'public_owner_store', 'public_parent']) {
      expect(q!.sql).toContain(field);
    }
    expect(q!.sql).toMatch(/"store_product"\."id" = \$4/);
    expect(q!.sql).toMatch(/"store_product"\."is_vip_product" = \$5 and "store_product"\."is_presale_product" = \$6/);
    expect(q!.params).toEqual([0, 1, 0, 70, 0, 0, 1]);
    expect(f.queries.find(query => /from "store_order"/i.test(query.sql))!.params).toEqual([0, 1, 20, 0, -1, 1, 0, 0]);
    expect(f.queries.find(query => /from "user_relation"/i.test(query.sql))!.params).toEqual([0, 70, 'collect', 'product', 1]);
  });

  it('returns the activity dimensions intersected by position with its SKU names', async () => {
    const f = fixture({ activityDimensions: [[3, 20, '颜色', '红,蓝,红', 1], [4, 20, '码', ' M,S', 1]],
      baseDimensions: [[8, 70, '秘密基础维度', '隐藏项', 0]], combinations: ['红,L', '绿,L', '红,L'] });
    const body = await (await f.request('?product_id=999&productAttr=forged')).json();
    expect(body).toMatchObject({ status: 200, data: { productAttr: [
      { id: 3, product_id: 20, type: 1, attr_name: '颜色', attr_values: ['红','红'],
        attr_value: [{ attr: '红', check: false }, { attr: '红', check: false }] },
      { id: 4, product_id: 20, type: 1, attr_name: '码', attr_values: [' M','S'],
        attr_value: [{ attr: ' M', check: false }, { attr: 'S', check: false }] },
    ] } });
    const attrs = f.queries.filter(q => /from "store_product_attr"/i.test(q.sql));
    const skus = f.queries.filter(q => /from "store_product_attr_value"/i.test(q.sql));
    expect(attrs.map(q => q.params)).toEqual([[20, 1, 501]]);
    expect(attrs[0].sql).toMatch(/left\("attr_values",20001\)/i);
    expect(skus.map(q => q.params)).toEqual([[20, 1, 501]]);
    expect(skus[0].sql).toMatch(/^select "suk" from "store_product_attr_value"/);
    expect(skus[0].sql).not.toMatch(/retired/);
  });

  it('falls back to base dimensions and retains empty entries when the activity has no SKU names', async () => {
    const f = fixture({ baseDimensions: [[8, 70, '颜色', ' ,红,', 0]] });
    expect(await (await f.request()).json()).toMatchObject({ status: 200, data: { productAttr: [
      { id: 8, product_id: 70, type: 0, attr_name: '颜色', attr_values: [' ', '红', ''],
        attr_value: [{ attr: ' ', check: false }, { attr: '红', check: false }, { attr: '', check: false }] },
    ] } });
    expect(f.queries.filter(q => /from "store_product_attr"/i.test(q.sql)).map(q => q.params))
      .toEqual([[20, 1, 501], [70, 0, 501]]);
    expect(f.queries.filter(q => /from "store_product_attr_value"/i.test(q.sql)).map(q => q.params))
      .toEqual([[20, 1, 501]]);
    const empty = fixture();
    expect(await (await empty.request()).json()).toMatchObject({ status: 200, data: { productAttr: [] } });
    expect(empty.queries.some(q => /from "store_product_attr_value"/i.test(q.sql))).toBe(false);
  });

  it('rejects truncated or inconsistent dimension data before serializing a successful detail', async () => {
    const f = fixture({ activityDimensions: [[1, 20, '颜色', '红', 1], [2, 20, '码', 'S', 1]], combinations: ['红'] });
    expect(await (await f.request()).json()).toMatchObject({ status: 400, msg: '秒杀规格缺少属性维度', data: null });
    const large = fixture({ baseDimensions: [[1, 70, '大', 'a'.repeat(20_001), 0]] });
    expect(await (await large.request()).json()).toMatchObject({ status: 400, msg: '商品属性或规格超过读取上限', data: null });
    const overflow = fixture({ activityDimensions: [[1, 20, '颜色', '红', 1]], combinations: Array(501).fill('红') });
    expect(await (await overflow.request()).json()).toMatchObject({ status: 400, msg: '商品属性或规格超过读取上限', data: null });
  });

  it('uses the authenticated visitor and the exact signed sum of base counts even without a visible brand', async () => {
    const f = fixture({ uid: 11, catalog: { type: 2, relationId: 8, sales: 2147483647, ficti: 2147483647, brandName: null } });
    Object.assign(f.row, { type: 2, relationId: 8, sales: 3 });
    const response = await f.request('?uid=55&brand_name=forged&total=1');
    expect(await response.json()).toMatchObject({ status: 200, data: {
      uid: 11, userLike: 0, brand_name: '', sales: 3, total: 4294967294,
    } });
  });

  it('reads sorted visible activity labels once, checks each icon owner, and signs only admitted media', async () => {
    const f = fixture({ catalog: { type: 2, relationId: 8, sales: 1, ficti: -4, brandName: '' } });
    Object.assign(f.row, { type: 2, relationId: 8, storeLabelId: '7,6,7' });
    vi.mocked(publicProductPictures).mockResolvedValueOnce(['/static/tag.png', '']);
    vi.mocked(renderProductPictures).mockResolvedValueOnce(['/static/tag.png', '']);
    const response = await f.request('?store_label_id=5&relationId=12');
    const body = await response.json<{ data: { store_label: Record<string, unknown>[] } }>();
    expect(body).toMatchObject({ status: 200, data: { total: -3, store_label_id: ['7','6','7'],
      store_label: [{ id: 6, icon: '/static/tag.png' }, { id: 7, icon: '' }] } });
    expect(Object.keys(body.data.store_label[1]).sort()).toEqual(['bg_color','border_color','color','icon','id','label_name','style_type']);
    const queries = f.queries.filter(q => /from "store_product_label"/i.test(q.sql));
    expect(queries).toHaveLength(1);
    expect(queries[0].sql).toMatch(/"status" = \$3 and "store_product_label"\."is_show" = \$4/);
    expect(queries[0].sql).toMatch(/order by "store_product_label"\."sort" desc, "store_product_label"\."id" asc/);
    expect(queries[0].params).toEqual([7, 6, 1, 1, 0, 0, 2, 8, 501]);
    expect(publicProductPictures).toHaveBeenCalledWith(expect.anything(), [
      { type: 0, relationId: 0, image: '/static/tag.png' }, { type: 2, relationId: 8, image: '/api/assets/77' },
    ]);
    expect(renderProductPictures).toHaveBeenCalledWith(undefined, ['/static/tag.png', '']);
  });

  it('rejects an activity attached to a different owner before reading orders or collections', async () => {
    const f = fixture({ catalog: { type: 2, relationId: 8, sales: 4, ficti: -9, brandName: '不可见' } });
    const response = await f.request('?type=2&relationId=8');
    expect(await response.json()).toMatchObject({ status: 400, data: null });
    expect(f.queries.some(q => /from "(?:store_order|user_relation|store_product_attr|store_product_attr_value)"/i.test(q.sql))).toBe(false);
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
    expect(f.queries.some(query => /from "(?:store_order|user_relation|store_product_attr|store_product_attr_value)"/i.test(query.sql))).toBe(false);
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

  it.each([
    { clock: '2024-06-01T00:59:59Z', status: 2, last: 0 },
    { clock: '2024-06-01T01:00:00Z', status: 1, last: Date.parse('2024-06-01T02:00:00Z') / 1000 },
    { clock: '2024-06-01T02:00:00Z', status: 0, last: 0 },
  ])('projects the default parent display at $clock without changing purchase schedule', async ({clock, status, last}) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(clock));
    const f = fixture({ parentId: 7, parentTimeIds: '8,0,9', slots: [[8,'09:00','10:00']] });
    const response = await f.request('?time=10&status=1');
    expect(await response.json()).toMatchObject({ status: 200, data: { status, last_time: last, schedule: {state: 'active'},
      activity: { id: 7, name: '直播秒杀', startDay: 100, endDay: 200, timeId: '8,0,9',
        start_day: 100, end_day: 200, time_id: {'0': 8, '2': 9} } } });
    const query = f.queries.find(q => q.sql.includes('from "store_seckill_time"'))!;
    expect(query.params).toEqual([1,8,9,65]); // Uses parent IDs only, in this snapshot.
    expect(f.queries[0].sql).toMatch(/REPEATABLE READ, READ ONLY/);
  });

  it.each(['?time_id=8','?time_id=','?time.id=8','?time+id=8','?time_id%5B%5D=8',
    '?time_id=0&time_id=8','?%20time_id%00suffix=8','?time%5Bid=8','?u=1;time_id=8'])(
    'preserves the flat response for a time_id that needs PHP request filtering (%s)', async query => {
      const f = fixture({ parentId: 7, parentTimeIds: '8', slots: [[8,'09:00','10:00']] });
      const body = await (await f.request(query)).json<{data: Record<string, unknown>}>();
      expect(body.data).toMatchObject({status: 1, schedule: {state: 'active'}, activity: { timeId: '8' }});
      expect(body.data).not.toHaveProperty('last_time');
      expect(f.queries.some(q => q.sql.includes('from "store_seckill_time"'))).toBe(false);
    });

  it('uses the child status when no parent was referenced and keeps unsupported or dangling parents observable', async () => {
    const absent = fixture();
    expect(await (await absent.request()).json()).toMatchObject({data: {activity: null,status: 1,last_time: 0}});
    expect(absent.queries.some(q => q.sql.includes('from "store_seckill_time"'))).toBe(false);
    for (const parentTimeIds of [undefined, '8,invalid']) {
      const f = fixture({parentId: 7,parentTimeIds});
      const body = await (await f.request()).json<{data: Record<string, unknown>}>();
      expect(body.data).not.toHaveProperty('last_time');
    }
    const malformed = fixture({ parentId: 7, parentTimeIds: '8', slots: [[8,'09:35:00','10:00']] });
    const body = await (await malformed.request()).json<{ status: number; data: Record<string, unknown> }>();
    expect(body).toMatchObject({ status: 200, data: { status: 1, activity: { timeId: '8' } } });
    expect(body.data).not.toHaveProperty('last_time');
  });

  it('surfaces slot query failures and unexpected rows', async () => {
    const broken = fixture({ parentId: 7, parentTimeIds: '8', brokenSlotDb: true });
    expect(await (await broken.request()).json()).toMatchObject({ status: 400 });
    const wrongRow = fixture({ parentId: 7, parentTimeIds: '8', slots: [[9,'09:00','10:00']] });
    expect(await (await wrongRow.request()).json()).toMatchObject({ status: 400, msg: '秒杀展示时段结果无效' });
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
