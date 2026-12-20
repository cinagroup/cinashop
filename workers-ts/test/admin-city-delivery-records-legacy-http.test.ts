import { sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '@/env';
import { createContainerFromDb } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { storeDeliveryOrder, storeOrder, systemAdmin, systemMenus, systemRole, systemStore, systemSupplier } from '@/models/schema';
import { adminapiRoutes } from '@/routes/adminapi';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken, md5 } from '@/utils/jwt';
import { observeCityDeliveryRecordDb } from './helpers/cityDeliveryRecordFixture';
import { financeMemoryPostgres } from './helpers/financePostgres';

const { openSession } = vi.hoisted(() => ({ openSession: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: openSession }));

const base = '/adminapi/order/delivery_order/', modern = '/adminapi/city_delivery/records';
const env = { APP_KEY: crypto.randomUUID() } as Env;

describe('legacy Admin city delivery records', () => {
  const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
  const close = vi.fn(async () => {});
  const actors = { reader: 'city_delivery_record.view', page: '1491', order: 'order.manage', settings: 'city_delivery_settings.manage',
    store: 'store.manage', apiMenus: '1900000001,1900000002', wrongPage: '1900000003', invented: 'city_delivery_record.manage' };
  type Actor = keyof typeof actors;
  const tokens = new Map<Actor, string>();
  const states: unknown[] = [];
  let f: Awaited<ReturnType<typeof financeMemoryPostgres>>;
  const snapshot = async () => ({
    records: await f.db.select().from(storeDeliveryOrder).orderBy(storeDeliveryOrder.id),
    orders: await f.db.select().from(storeOrder).orderBy(storeOrder.id),
    stores: await f.db.select().from(systemStore), suppliers: await f.db.select().from(systemSupplier),
  });
  let before: Awaited<ReturnType<typeof snapshot>>;

  beforeAll(async () => {
    f = await financeMemoryPostgres([storeDeliveryOrder, storeOrder, systemStore, systemSupplier, systemAdmin, systemRole, systemMenus]);
    const ordinary = createContainerFromDb(f.db);
    await f.db.insert(systemMenus).values([
      { id: 1491, type: 1, authType: 1, access: 1, uniqueAuth: 'setting-city-delivery-record', menuPath: '/admin/setting/city/delivery/record' },
      { id: 1900000001, type: 1, authType: 2, access: 1, methods: 'GET', apiUrl: base + 'list' },
      { id: 1900000002, type: 1, authType: 2, access: 1, methods: 'GET', apiUrl: base + 'info/<id>' },
      { id: 1900000003, type: 1, authType: 1, access: 1, uniqueAuth: 'setting-city-delivery-record', menuPath: '/admin/setting/city/delivery/setting' },
    ]);
    for (const [index, actor] of (Object.keys(actors) as Actor[]).entries()) {
      const id = index + 1, pwd = crypto.randomUUID();
      await f.db.insert(systemRole).values({ id, rules: actors[actor] });
      await f.db.insert(systemAdmin).values({ id, account: 'records-' + id, roles: String(id), level: 1, pwd });
      tokens.set(actor, (await createToken(id, 'admin', md5(pwd), env.APP_KEY)).token);
    }
    await f.db.insert(systemStore).values({ id: 7, name: '北区门店', isShow: 1, bankCode: 'private-store-bank' });
    await f.db.insert(systemSupplier).values({ id: 7, adminId: 1, supplierName: '同号供应商', isShow: 1, bankCode: 'private-supplier-bank' });
    await f.db.insert(storeOrder).values([
      { id: 101, uid: 21, storeId: 7, orderId: 'origin%_store' }, { id: 102, uid: 21, supplierId: 7, orderId: 'origin-supplier' },
      { id: 103, uid: 22, storeId: 7, orderId: 'foreign-uid' }, { id: 104, uid: 21, supplierId: 7, orderId: 'foreign-owner' },
    ]);
    const common = { type: 1, relationId: 7, uid: 21, stationType: 1, status: 2, addTime: 100, fee: '2.10', distance: 1320.5,
      userName: '本地收件人', receiverPhone: '13800138000', finishCode: 'private-finish', fromLat: 'private-coordinate' };
    await f.db.insert(storeDeliveryOrder).values([
      { ...common, id: 1, oid: 101, orderId: 'attempt-a' }, { ...common, id: 2, oid: 101, orderId: 'attempt-b', status: 4 },
      { ...common, id: 3, oid: 102, orderId: 'supplier', type: 2, stationType: 2, addTime: 200 },
      { ...common, id: 4, oid: 103, orderId: 'uid-mismatch', status: 1, addTime: 300 },
      { ...common, id: 5, oid: 104, orderId: 'owner-mismatch', status: -1, addTime: 400 },
    ]);
    before = await snapshot();
    const admin = createContainerFromDb(observeCityDeliveryRecordDb(f.db, async (tx, command) => {
      if (command !== 'execute') states.push((await tx.execute(sql`SELECT current_setting('transaction_isolation') AS isolation,
        current_setting('transaction_read_only') AS readonly`))[0]);
    }));
    openSession.mockReturnValue({ container: admin, close });
    app.use('*', async (c, next) => { c.set('container', ordinary); await next(); });
    app.onError(errorHandler); app.route('/adminapi', adminapiRoutes);
  }, 30_000);
  beforeEach(() => {
    close.mockClear(); openSession.mockClear(); states.length = 0;
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No provider I/O'));
  });
  afterEach(async () => {
    try {
      expect(fetch).not.toHaveBeenCalled();
      expect(close).toHaveBeenCalledTimes(openSession.mock.calls.length);
      for (const state of states) expect(state).toEqual({ isolation: 'repeatable read', readonly: 'on' });
      expect(await snapshot()).toEqual(before);
    } finally { vi.restoreAllMocks(); }
  });
  afterAll(async () => { await f?.close(); });

  const request = async (path: string, actor: Actor | null = 'reader', method = 'GET') => {
    const response = await app.request(path, { method, headers: actor ? { Authorization: 'Bearer ' + tokens.get(actor) } : {} }, env);
    return { http: response.status, cache: response.headers.get('Cache-Control'),
      body: await response.json<{ status: number; msg: string; data: unknown }>() };
  };

  it('keeps legacy API menus on the original order grant and checks the dedicated record role before opening a session', async () => {
    const auth = new AdminPermissionService(createContainerFromDb(f.db));
    expect(await auth.resolveRulePermissionKeys(actors.apiMenus)).toEqual(['order.view']);
    expect(await auth.resolveRulePermissionKeys(actors.page)).toEqual(['city_delivery_record.view']);
    for (const suffix of ['list', 'info/:id', 'info/1', 'info/2147483647']) {
      for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, base + suffix)).toBe('city_delivery_record.view');
      for (const method of ['POST','PUT','PATCH','DELETE']) expect(requiredAdminPermission(method, base + suffix)).toBeNull();
    }
    for (const suffix of ['list', 'info/1']) {
      for (const actor of ['order', 'settings', 'store', 'apiMenus', 'wrongPage', 'invented', null] as const)
        expect(await request(base + suffix, actor)).toMatchObject({ cache: 'private, no-store',
          body: { status: actor ? ApiErrorCode.ERR_AUTH : ApiErrorCode.ERR_LOGIN, data: null } });
    }
    expect(openSession).not.toHaveBeenCalled();
  });

  it('preserves each attempt, literal filters, typed owners, detail-only fields and masked origin numbers', async () => {
    for (const actor of ['reader', 'page'] as const) {
      const list = await request(base + 'list', actor);
      expect(list).toEqual(await request(modern, actor));
      expect(list).toMatchObject({ http: 200, cache: 'private, no-store', body: { status: 200, data: {
        total: 5, page: 1, limit: 20, items: [
          { id: 5, origin_order: null, issues: ['origin_owner_mismatch'] },
          { id: 4, origin_order: null, issues: ['status_ambiguous','origin_uid_mismatch'] },
          { id: 3, owner: { kind: 'supplier', label: '同号供应商' } },
          { id: 2, owner: { kind: 'store', label: '北区门店' }, fee: '2.10', distance_km: '1.3205' }, { id: 1 },
        ],
      } } });
      const detail = await request(base + 'info/2', actor);
      expect(detail).toEqual(await request(modern + '/2', actor));
      expect(detail.body.data).toMatchObject({ record: { id: 2, origin_order: { order_id: 'origin%_store' } },
        metadata: { receiver_name: '本地收件人', receiver_phone: '13800138000' } });
      expect(JSON.stringify(list)).not.toMatch(/receiver_phone|本地收件人|13800138000/);
      expect(JSON.stringify({ list, detail })).not.toMatch(/private-|finish_code|foreign-uid|foreign-owner/);
      for (const [query, total, ids] of [
        ['store_id=7&date_from=100&date_to=100&keyword=%25_', 2, [2,1]], ['station_type=2',1,[3]],
        ['page=2&limit=2',5,[3,2]], ['status=-1',1,[5]], ['keyword=foreign',0,[]],
      ] as const) {
        const old = await request(base + 'list?' + query, actor);
        expect(old).toEqual(await request(modern + '?' + query, actor));
        expect(old.body.data).toMatchObject({ total, items: ids.map(id => ({ id })) });
      }
    }
    expect(states.length).toBeGreaterThan(0);
  });

  it('rejects ambiguous selectors and encoded IDs before projection and keeps cancellation unavailable to readers', async () => {
    for (const suffix of ['list?status=1&status=2', 'list?store_id=0', 'list?date_from=1', 'list?limit=101', 'list?uid=1',
      'list?page=1002&limit=100', 'list?keyword=%FF', 'info/1?oid=1', 'info/0', 'info/01', 'info/%31', 'info/2147483648'])
      expect(await request(base + suffix)).toMatchObject({ cache: 'private, no-store', body: { status: 400, data: null } });
    expect(await request(base + '1', 'reader', 'DELETE')).toMatchObject({ cache: 'private, no-store', body: { status: ApiErrorCode.ERR_AUTH, data: null } });
    expect(await request(base + 'cancelForm/1', 'reader')).toMatchObject({
      cache: 'private, no-store', body: { status: ApiErrorCode.ERR_AUTH, data: null } });
    expect(await request(base + 'cancel/1','reader','POST')).toMatchObject({
      cache: 'private, no-store', body: { status: ApiErrorCode.ERR_AUTH, data: null } });
    for (const [method, suffix] of [['GET','cancel/1'],['PUT','cancel/1'],['POST','list'],['PUT','info/1']])
      expect((await request(base + suffix, 'reader', method)).body).toMatchObject({ status: 501, data: null });
    expect(states).toHaveLength(0);
    expect(await request(base + 'info/101')).toMatchObject({ http: 404, cache: 'private, no-store', body: { status: 404, data: null } });
    for (const suffix of ['list', 'info/2']) {
      const head = await app.request(base + suffix, { method: 'HEAD', headers: { Authorization: 'Bearer ' + tokens.get('reader') } }, env);
      expect(head.status).toBe(200); expect(await head.text()).toBe(''); expect(head.headers.get('Cache-Control')).toBe('private, no-store');
    }
  });
});
