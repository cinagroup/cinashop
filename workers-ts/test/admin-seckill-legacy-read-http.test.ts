import { Hono } from 'hono';
import { sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '@/env';
import { createContainerFromDb, type DbClient } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { storeOrder, storeProductCategory, storeProductLabel, storeSeckill, storeSeckillTime,
  systemAdmin, systemMenus, systemRole } from '@/models/schema';
import { apiRoutes } from '@/routes';
import { adminapiRoutes } from '@/routes/adminapi';
import { ApiErrorCode } from '@/utils/errors';
import { createToken, md5 } from '@/utils/jwt';
import { financeMemoryPostgres } from './helpers/financePostgres';

// Redirect only the Admin connection. JWT, role/menu lookup, routing and SQL run as usual.
const { openSession } = vi.hoisted(() => ({ openSession: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: openSession }));

const base = '/adminapi/marketing/seckill';
const parent = 'seckill_activity.view', child = 'activity.view', stats = 'seckill_statistics.view';
const other = 'seckill_time.manage,order.manage,product.manage';
const all = [parent, child, stats].join(',');
const reads = [
  ['/time_list', parent], ['/product', child], ['/statistics/head/7', stats], ['/statistics/people/7', stats], ['/statistics/order/7', stats],
] as const;
const env = { APP_KEY: crypto.randomUUID(), UPSTASH_REDIS_URL: '', UPSTASH_REDIS_TOKEN: '' } as Env;

describe('mounted historical seckill options, child directory and statistics', () => {
  const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
  const tokens = new Map<string, string>();
  const close = vi.fn(async () => {});
  let f: Awaited<ReturnType<typeof financeMemoryPostgres>>;
  const transaction = vi.fn((run: Parameters<DbClient['transaction']>[0]) => f.db.transaction(async tx => {
    const result = await run(tx);
    const [settings] = await tx.execute(sql`SELECT current_setting('transaction_isolation') AS isolation,
      current_setting('transaction_read_only') AS read_only`);
    expect(settings).toMatchObject({ isolation: 'repeatable read', read_only: 'on' });
    return result;
  }));
  const snapshot = async () => ({
    slots: await f.db.select().from(storeSeckillTime), children: await f.db.select().from(storeSeckill),
    orders: await f.db.select().from(storeOrder), menus: await f.db.select().from(systemMenus),
    roles: await f.db.select().from(systemRole), admins: await f.db.select().from(systemAdmin),
  });
  let initial: Awaited<ReturnType<typeof snapshot>>;

  beforeAll(async () => {
    f = await financeMemoryPostgres([storeSeckillTime, storeProductCategory, storeProductLabel, storeSeckill,
      storeOrder, systemMenus, systemRole, systemAdmin]);
    expect(f.isMemory).toBe(true);
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('External I/O forbidden'));
    await f.db.insert(storeSeckillTime).values([
      { id: 1, title: '上午', startTime: '0800', endTime: '10:00', pic: '/static/hidden.png', describe: 'private' },
      { id: 2, title: '晚间', startTime: '22:00', endTime: '2400', status: 0 },
      { id: 3, title: '损坏', startTime: 'bad', endTime: '11:00' },
    ]);
    await f.db.insert(storeSeckill).values([
      { id: 7, productId: 70, activityId: 17, storeName: '折扣%_甲', quota: 2, quotaShow: 5, sort: 10 },
      { id: 8, productId: 80, activityId: 17, storeName: '折扣乙', sort: 10, status: 0 },
      { id: 9, productId: 90, activityId: 18, storeName: '折扣%_旧', isDel: 1, sort: 90 },
    ]);
    const main = { type: 1, activityId: 7, uid: 41, realName: '甲', userPhone: '13800000001', paid: 1, totalNum: 1, payPrice: '15.05' };
    await f.db.insert(storeOrder).values([
      { ...main, id: 1, unique: 's1', orderId: 'S-1', addTime: 10, pid: -1, status: 3, payTime: 12 },
      { ...main, id: 2, unique: 's2', orderId: 'S-2', addTime: 20, pid: 1 },
      { ...main, id: 3, unique: 's3', orderId: 'S-3', addTime: 30, uid: 42, paid: 0 },
      { ...main, id: 4, unique: 's4', orderId: 'S-4', addTime: 40, realName: '乙%_', refundType: 6, refundStatus: 2 },
      { ...main, id: 5, unique: 's5', orderId: 'S-5', addTime: 50, uid: 43, activityId: 17 },
      { ...main, id: 6, unique: 's6', orderId: 'S-6', addTime: 60, uid: 44, type: 2 },
    ]);
    const menus = reads.map(([suffix], i) => ({ id: 1_900_000_000 + i, type: 1, authType: 2,
      apiUrl: base + suffix.replace('/7', '/<id>'), methods: 'GET' }));
    await f.db.insert(systemMenus).values(menus);
    const pwd = crypto.randomUUID();
    for (const [index, rules] of [parent, child, stats, other, all, 'seckill_activity.manage', 'activity.manage',
      menus.map(row => row.id).join(',')].entries()) {
      const id = 5000 + index;
      await f.db.insert(systemRole).values({ id, rules });
      await f.db.insert(systemAdmin).values({ id, account: 'reader-' + id, roles: String(id), level: 1, pwd });
      tokens.set(index === 7 ? 'legacy' : rules, (await createToken(id, 'admin', md5(pwd), env.APP_KEY)).token);
    }
    tokens.set('customer', (await createToken(5000, 'api', md5(pwd), env.APP_KEY)).token);
    initial = await snapshot();
    const application = createContainerFromDb(f.db);
    const admin = createContainerFromDb(new Proxy(f.db, {
      get(target, key) { return key === 'transaction' ? transaction : Reflect.get(target, key); },
    }));
    openSession.mockReturnValue({ container: admin, close });
    app.use('*', async (c, next) => { c.set('container', application); await next(); });
    app.route('/api', apiRoutes); app.route('/adminapi', adminapiRoutes); app.onError(errorHandler);
  }, 30_000);
  beforeEach(() => { openSession.mockClear(); close.mockClear(); transaction.mockClear(); });
  afterEach(async () => {
    expect(close).toHaveBeenCalledTimes(openSession.mock.calls.length);
    expect(await snapshot()).toEqual(initial);
    expect(fetch).not.toHaveBeenCalled();
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); }, 30_000);

  function request(path: string, actor: string | null, method = 'GET') {
    const headers = new Headers();
    if (actor) headers.set('Authorization', 'Bearer ' + tokens.get(actor));
    return app.request(path, { method, headers }, env);
  }
  async function read(suffix: string, actor: string | null = all) {
    const response = await request(base + suffix, actor);
    expect(response.status, suffix).toBe(200);
    expect(response.headers.get('Cache-Control')).toContain('private, no-store');
    expect(response.headers.get('Pragma')).toBe('no-cache');
    return response.json<{ status: number; data: unknown }>();
  }

  it('returns just the bounded parent editor time options, including disabled and invalid records', async () => {
    const result = await read('/time_list', parent);
    expect(result.status).toBe(200);
    expect(result.data).toEqual([
      { id: 1, title: '上午', start_time: '08:00', end_time: '10:00', status: 1, valid: true },
      { id: 2, title: '晚间', start_time: '22:00', end_time: '24:00', status: 0, valid: true },
      { id: 3, title: '损坏', start_time: 'bad', end_time: '11:00', status: 1, valid: false },
    ]);
    const options = await request('/adminapi/activity/seckill-activities/options', parent);
    expect((await options.json<{ data: { times: unknown } }>()).data.times).toEqual(result.data);
    expect(await read('/time_list', 'seckill_activity.manage')).toEqual(result);
    expect(transaction).toHaveBeenCalledTimes(3);
  });

  it('lists only child records with existing sorting, literal search and paged or unpaged responses', async () => {
    for (const [query, expected] of [
      ['', [{ id: 8, status: 0 }, { id: 7, activityId: 17, productId: 70 }]],
      ['?page=2&limit=1', { page: 2, limit: 1, count: 2, list: [{ id: 7 }] }],
      ['?keyword=%25_&page=1', { page: 1, limit: 20, count: 1, list: [{ id: 7 }] }],
      ['?status=0&limit=2', { count: 1, list: [{ id: 8 }] }],
    ] as const) {
      const result = await read('/product' + query, child);
      expect(result).toMatchObject({ status: 200, data: expected });
      expect(await (await request('/adminapi/activity/seckill' + query, 'activity.manage')).json()).toEqual(result);
    }
    expect(transaction).toHaveBeenCalledTimes(8);
  });

  it('uses the child identity and paid order roots for statistics and matches the modern responses exactly', async () => {
    for (const [section, query, data] of [
      ['head', '', { id: 7, store_name: '折扣%_甲', order_count: 2, all_price: '15.05', pay_count: 1, pay_rate: '2/5' }],
      ['people', '', { count: 1, page: 1, limit: 15, list: [
        { uid: 41, real_name: '乙%_', goods_num: 2, order_num: 2, total_price: '30.10', add_time: 40 }] }],
      ['people', '?real_name=%25_', { count: 1, list: [{ uid: 41, total_price: '15.05' }] }],
      ['people', '?real_name=S-1', { count: 0, list: [] }],
      ['order', '?limit=1&page=2', { count: 2, page: 2, limit: 1, list: [{ id: 1, status: '已完成' }] }],
      ['order', '?status=0', { count: 0, list: [] }],
      ['order', '?real_name=S-4', { count: 1, list: [{ id: 4, status: '已退款' }] }],
      ['order', '?status=4', { count: 1, list: [{ id: 1, pay_price: '15.05' }] }],
    ] as const) {
      transaction.mockClear();
      const result = await read('/statistics/' + section + '/7' + query, stats);
      expect(result).toMatchObject({ status: 200, data });
      expect(JSON.stringify(result)).not.toContain('13800000001');
      const modern = '/adminapi/activity/seckill-statistics/7/' + (section === 'order' ? 'orders' : section) + query;
      expect(await (await request(modern, stats)).json()).toEqual(result);
      expect(transaction).toHaveBeenCalledTimes(2);
    }
    for (const section of ['head', 'people', 'order']) {
      for (const id of [17, 70]) expect(await read('/statistics/' + section + '/' + id, stats)).toMatchObject({ status: 404, data: null });
    }
  });

  it('denies customer JWTs, missing sessions, legacy numeric menus and cross-domain grants before Admin reads', async () => {
    for (const [suffix, grant] of reads) {
      expect(await read(suffix, null)).toMatchObject({ status: ApiErrorCode.ERR_LOGIN, data: null });
      expect(await read(suffix, 'customer')).toMatchObject({ status: ApiErrorCode.ERR_BANNED, data: null });
      for (const actor of ['legacy', other, parent, child, stats]) if (actor !== grant) {
        expect(await read(suffix, actor), actor + suffix).toMatchObject({ status: ApiErrorCode.ERR_AUTH, data: null });
      }
    }
    expect(openSession).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it('serves authenticated HEAD privately and prevents child or time_list slugs from matching parent write IDs', async () => {
    for (const [suffix, grant] of reads) {
      for (const actor of [grant, other, null]) {
        const head = await request(base + suffix, actor, 'HEAD');
        expect(head.headers.get('Cache-Control')).toContain('private, no-store');
        expect(await head.text()).toBe('');
      }
      for (const method of ['POST', 'PATCH', 'PUT', 'DELETE']) {
        const invalidParent = ['/product', '/time_list'].includes(suffix) && ['POST', 'DELETE'].includes(method);
        expect(await (await request(base + suffix, all, method)).json()).toMatchObject({ status: invalidParent ? 400 : 501, data: null });
      }
      expect((await request('/api/admin/marketing/seckill' + suffix, all)).status).toBe(404);
    }
    expect(openSession).toHaveBeenCalledTimes(reads.length);
    expect(transaction).toHaveBeenCalledTimes(reads.length);
  });

  it('rejects malformed, duplicate, unbounded or inapplicable controls before querying', async () => {
    const invalid = ['/time_list?page=1', '/product?keyword=a&keyword=b', '/product?status=2', '/product?page=102&limit=100',
      '/product?activity_id=17', '/statistics/head/7?limit=1', '/statistics/people/7?status=1', '/statistics/order/7?status=5',
      '/statistics/order/7?status=1&status=2', '/statistics/order/7?status=%201', '/statistics/order/7?activity_id=8'];
    for (const part of ['head', 'order', 'people']) for (const id of ['0', '07', '%37', '2147483648', '7e0', ':id'])
      invalid.push('/statistics/' + part + '/' + id);
    for (const part of ['order', 'people']) for (const query of ['page=1&%70age=1', 'page=', 'page=01', 'limit=101', 'limit=0',
      'page=1002&limit=100', 'real_name=a&real_name=b', 'real_name=%0A', 'real_name=x%C2%85', 'real_name=' + 'a'.repeat(101), 'uid=41'])
      invalid.push('/statistics/' + part + '/7?' + query);
    for (const suffix of invalid) expect(await read(suffix), suffix).toMatchObject({ status: 400, data: null });
    expect(transaction).not.toHaveBeenCalled();
  });

  it('keeps transaction failures private and closes every Admin session without a retry', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      for (const [path, grant] of reads) {
        transaction.mockRejectedValueOnce(Error('fixture-database-detail'));
        const result = await read(path, grant);
        expect(result).toMatchObject({ status: 500, data: null });
        expect(JSON.stringify(result)).not.toContain('fixture-database-detail');
      }
      expect(transaction).toHaveBeenCalledTimes(reads.length);
      expect(log).toHaveBeenCalledTimes(reads.length);
    } finally { log.mockRestore(); }
  });

  it('refuses to truncate time options at the 1000 row boundary', async () => {
    try {
      await f.exec('INSERT INTO store_seckill_time (id) SELECT generate_series(4,1001)');
      expect(await read('/time_list', parent)).toMatchObject({ status: 400, data: null });
    } finally { await f.exec('DELETE FROM store_seckill_time WHERE id >= 4'); }
  });
});
