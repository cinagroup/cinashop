import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { errorHandler } from '@/middleware/error';
import { storeOrder, storeOrderCartInfo, storeOrderRefund, storeOrderStatus,
  systemAdmin, systemLog, systemMenus, systemRole, systemSupplier } from '@/models/schema';
import { supplierapiRoutes } from '@/routes/supplierapi';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken, md5 } from '@/utils/jwt';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const env = { APP_KEY: crypto.randomUUID(), UPSTASH_REDIS_URL: '', UPSTASH_REDIS_TOKEN: '' } as Env;
const app = new Hono<AppHonoEnv>();
const routes = ['/adminapi/order/deliver_remind/', '/adminapi/supplier/order/deliver_remind/'];
const direct = 'supplier_delivery_reminder.manage', manage = 'order.manage', both = direct + ',' + manage;
const division = both + ',order.view', revoked = manage + ',' + direct, numeric = '9911,' + manage;
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external calls'));
  f = await adminLegacyHttp([systemSupplier, storeOrder, storeOrderCartInfo, storeOrderStatus, storeOrderRefund, systemLog],
    [both, direct, manage, numeric, division, revoked], env.APP_KEY);
  session.mockReturnValue(f.session);
  app.use('*', async (c, next) => { c.set('container', f.session.container); await next(); });
  app.onError(errorHandler);
  app.route('/supplierapi', supplierapiRoutes);
  await f.db.insert(systemMenus).values({ id: 9911, type: 1, authType: 2, access: 1,
    apiUrl: 'supplier/order/deliver_remind/:supplier_id/:id', uniqueAuth: direct, methods: 'PUT' });
  await f.db.update(systemAdmin).set({ divisionId: 9 }).where(eq(systemAdmin.id, 8104));
  await f.db.update(systemRole).set({ rules: manage }).where(eq(systemRole.id, 8105));
  for (const id of [7, 8]) {
    await f.db.insert(systemSupplier).values({ id, adminId: 10 * id + 1, supplierName: '样本' + id, isShow: 1 });
    await f.db.insert(systemAdmin).values({ id: 10 * id + 1, account: 'supplier-' + id,
      adminType: 4, relationId: id, level: 1 });
  }
}, 30000);
afterAll(async () => {
  try {
    expect(fetch).not.toHaveBeenCalled();
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  } finally { vi.restoreAllMocks(); await f?.close(); }
});

async function seed(id: number, changes: Partial<typeof storeOrder.$inferInsert> = {}) {
  await f.db.insert(storeOrder).values({ id, orderId: 'test-' + id, paid: 1, uid: 11, totalNum: 1, payType: 'yue',
    payPrice: '9.95', totalPrice: '9.95', supplierId: 7, shippingType: 1, ...changes });
  await f.db.insert(storeOrderCartInfo).values({ id, oid: id, uid: 11, cartId: String(200 + id),
    cartNum: 1, type: 2, relationId: 7, productId: 991, cartInfo: JSON.stringify({
      productInfo: { id: 991, supplier_id: 7, store_name: '样本', attrInfo: { price: '9.95', suk: '蓝' } },
    }) });
}
async function put(path: string, role: string | null = both, body?: string, headers?: Record<string, string>) {
  const res = await f.request(path, role, 'PUT', body, headers);
  expect(res.headers.get('cache-control')).toContain('private, no-store');
  return res.json<{ status: number; msg: string; data: { notification_id: number } }>();
}
async function get(path: string, actor = 71) {
  const { token } = await createToken(actor, 'supplier', md5(''), env.APP_KEY);
  const res = await app.request('/supplierapi/' + path, { headers: { Authorization: 'Bearer ' + token } }, env);
  return res.json<{ status: number; data: unknown }>();
}
async function events(id: number) {
  return f.db.select().from(storeOrderStatus).where(eq(storeOrderStatus.oid, id));
}

it('requires both live grants, platform scope, two canonical IDs and no request overrides', async () => {
  await seed(30);
  for (const route of routes) {
    const path = route + '7/30';
    expect(requiredAdminPermission('PUT', path)).toBe(direct);
    expect(requiredAdminPermission('PUT', route + ':supplier_id/:id')).toBe(direct);
    expect((await put(path, null)).status).toBe(ApiErrorCode.ERR_LOGIN);
    expect((await put(path, 'customer')).status).toBe(ApiErrorCode.ERR_BANNED);
    for (const role of [direct, manage, numeric, division, revoked])
      expect((await put(path, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
    for (const args of ['0/30', '7/030', '7/2147483648', '07/30', '%37/30', '7/30?uid=1'])
      expect((await put(route + args)).status).toBe(400);
    expect((await put(path, both, '{}')).status).toBe(400);
    expect((await put(path, both, undefined, { 'X-Supplier-ID': '8' })).status).toBe(400);
  }
  expect(await events(30)).toEqual([]);
  await f.db.update(storeOrder).set({ status: 1 }).where(eq(storeOrder.id, 30));
});

it('shares one supplier-visible notification across aliases and expires priority on shipment', async () => {
  await seed(31);
  await seed(32);
  await seed(33, { status: 1 });
  const first = await put(routes[0] + '7/31');
  expect(first).toMatchObject({ status: 200, data: { id: 31, supplier_id: 7, notification_id: expect.any(Number),
    channel: 'supplier_inbox', replayed: false, reminded_at: expect.any(Number) } });
  expect(await put(routes[1] + '7/31')).toMatchObject({ status: 200, data: { ...first.data, replayed: true } });
  expect(await events(31)).toHaveLength(1);
  expect(await f.db.select().from(systemLog)).toMatchObject([{ adminId: 8100, merchantId: 7,
    path: routes[0] + '7/31', method: 'PUT', action: 'notice:' + first.data.notification_id }]);
  expect(await get('jnotice')).toMatchObject({ status: 200, data: [{ title: '您有2个待发货的订单，其中1个收到平台发货提醒',
    url: '/supplier/order/list' }] });
  expect(await get('order/status/31')).toMatchObject({ status: 200, data: [{ changeType: 'supplier_remind_7',
    changeMessage: '平台提醒发货，请及时核对并处理此订单' }] });
  expect((await get('order/status/31', 81)).status).toBe(404);
  expect(await get('jnotice', 81)).toMatchObject({ status: 200, data: [] });
  const list = 'order/list?delivery_reminders=first';
  expect(await get(list + '&limit=1')).toMatchObject({ status: 200, data: { list: [{ id: 31, delivery_reminded: true }] } });
  expect(await get(list + '&business_status=1')).toMatchObject({ data: { count: 2,
    list: [{ id: 31, delivery_reminded: true }, { id: 32, delivery_reminded: false }] } });
  expect(await get(list, 81)).toMatchObject({ data: { list: [], count: 0 } });
  expect((await get(list + '&delivery_reminders=first')).status).toBe(400);
  const legacy = await get('order/list?limit=1');
  expect(legacy).toMatchObject({ data: { list: [{ id: 33 }] } });
  expect(JSON.stringify(legacy)).not.toContain('delivery_reminded');
  await f.db.update(storeOrder).set({ status: 1 }).where(eq(storeOrder.id, 31));
  expect(await get('jnotice')).toMatchObject({ data: [{ title: '您有1个待发货的订单' }] });
  expect(await get(list + '&limit=1')).toMatchObject({ data: { list: [{ id: 33, delivery_reminded: false }] } });
  expect((await put(routes[0] + '7/31')).status).toBe(404);
  expect(await events(31)).toHaveLength(1);
});

it('targets only the named supplier leaf with complete cart ownership and no unresolved refund', async () => {
  await seed(40, { pid: -1, supplierId: 0, supplierAllocationStatus: 2 });
  await seed(41, { pid: 40, supplierAllocationStatus: 2 });
  await seed(42, { paid: 0 });
  await seed(43, { deliveryCode: 'shipped' });
  await seed(44, { isRemind: 1 });
  await seed(45);
  await seed(46);
  await f.db.update(storeOrderCartInfo).set({ relationId: 8 }).where(eq(storeOrderCartInfo.oid, 45));
  await f.db.insert(storeOrderRefund).values({ storeOrderId: 46, supplierId: 7, refundType: 4 });
  for (const path of ['7/40', '8/41', '7/42', '7/43', '7/44', '7/45', '7/46']) {
    const response = await put(routes[1] + path);
    expect([400, 404, 409], path).toContain(response.status);
  }
  await f.db.update(systemSupplier).set({ isShow: 0 }).where(eq(systemSupplier.id, 7));
  expect((await put(routes[1] + '7/41')).status).toBe(404);
  await f.db.update(systemSupplier).set({ isShow: 1 }).where(eq(systemSupplier.id, 7));
  expect(await put(routes[1] + '7/41')).toMatchObject({ status: 200, data: { id: 41, replayed: false } });
  expect(await events(40)).toEqual([]);
  expect(await events(41)).toHaveLength(1);
  await f.db.insert(storeOrderRefund).values({ storeOrderId: 41, supplierId: 7, refundType: 0 });
  expect(JSON.stringify(await get('jnotice'))).not.toContain('平台发货提醒');
  expect((await put(routes[0] + '7/41')).status).toBe(404);
});

it('rolls back order, event and audit when settlement changes during persistence', async () => {
  await seed(50);
  await f.exec(`CREATE FUNCTION mutate_reminder() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN UPDATE store_order SET pay_price=0 WHERE id=50; RETURN NEW; END $$;
    CREATE TRIGGER mutate_reminder AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION mutate_reminder()`);
  try {
    expect(await put(routes[0] + '7/50')).toMatchObject({ status: 409 });
    expect(await events(50)).toEqual([]);
    expect(await f.db.select().from(storeOrder).where(eq(storeOrder.id, 50))).toMatchObject([{ isRemind: 0, payPrice: '9.95' }]);
    expect(await f.db.select().from(systemLog).where(eq(systemLog.path, routes[0] + '7/50'))).toEqual([]);
  } finally { await f.exec('DROP TRIGGER mutate_reminder ON system_log; DROP FUNCTION mutate_reminder()'); }
});

it('rejects an audit row silently redirected to another merchant', async () => {
  await seed(51);
  await f.exec(`CREATE FUNCTION redirect_reminder() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN NEW.merchant_id=8; RETURN NEW; END $$;
    CREATE TRIGGER redirect_reminder BEFORE INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION redirect_reminder()`);
  try {
    expect(await put(routes[1] + '7/51')).toMatchObject({ status: 409 });
    expect(await events(51)).toEqual([]);
    expect(await f.db.select().from(storeOrder).where(eq(storeOrder.id, 51))).toMatchObject([{ isRemind: 0 }]);
  } finally { await f.exec('DROP TRIGGER redirect_reminder ON system_log; DROP FUNCTION redirect_reminder()'); }
});
