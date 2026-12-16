import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { paymentReconciliationCase, storeOrder, storeOrderCartInfo, storeOrderOutbox, storeOrderRefund,
  storeOrderStatus, systemAdmin, systemMenus, systemSupplier } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const base = '/adminapi/supplier/order/', path = base + 'edit/39', save = base + 'update/39';
const grant = 'supplier_order_edit.manage', ordinary = 'order.manage,supplier_directory.view', full = ordinary + ',' + grant;
const other = full + ',user.view', denied = [full + ',config.view', ordinary, grant, grant + ',order.manage',
  grant + ',supplier_directory.view', ordinary + ',9511,9512'];
const tables = [storeOrder, storeOrderCartInfo, storeOrderOutbox, storeOrderRefund, storeOrderStatus, systemSupplier,
  paymentReconciliationCase];
const values = { order_id: '7039', total_price: '12.00', total_postage: '2.00', pay_postage: '1.00', pay_price: '10.00', gain_integral: '0.00' };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No providers'));
  f = await adminLegacyHttp(tables, [full, other, ...denied]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 2 }).where(eq(systemAdmin.id, 8102));
  await f.db.insert(systemMenus).values([path, save].map((url, i) => ({
    id: 9511 + i, type: 1, authType: 2, access: 1, methods: i ? 'PUT' : 'GET', apiUrl: url.slice(10), uniqueAuth: grant,
  })));
}, 30000);
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  for (const table of tables) await f.db.delete(table);
  await f.db.insert(systemSupplier).values([7, 8].map(id => ({ id, supplierName: 'PRIVATE' + id })));
  await f.db.insert(storeOrder).values({ id: 39, orderId: '7039', uid: 11, supplierId: 7, totalNum: 2,
    totalPrice: '12.00', totalPostage: '2.00', payPostage: '1.00', payPrice: '10.00', userPhone: 'PRIVATE' });
  await f.db.insert(storeOrderCartInfo).values({ id: 18, oid: 39, uid: 11, type: 2, relationId: 7, productId: 70,
    cartId: '205', cartNum: 2, surplusNum: 2, splitSurplusNum: 2, cartInfo: JSON.stringify({ product: { id: 70, note: 'PRIVATE' } }) });
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
async function snapshot() {
  const result = [];
  for (const table of tables) result.push(await f.db.select().from(table));
  return result;
}
async function call(url = path, role: string | null = full, body?: unknown, extra: Record<string, string> = {}) {
  const res = await f.request(url, role, body === undefined ? 'GET' : 'PUT',
    typeof body === 'string' ? body : JSON.stringify(body), extra);
  expect(res.headers.get('cache-control')).toContain('no-store');
  const result = await res.json<{ status: number; msg: string; data: { revision: string; values: typeof values; rules: { field: string }[] } }>();
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|cart_info|user_phone|synthetic-/u);
  return result;
}
async function form() {
  const view = await call();
  expect(view, view.msg).toMatchObject({ status: 200, data: { action: '/supplier/order/update/39',
    method: 'PUT', supplier_id: 7, values, revision: expect.stringMatching(/^[a-f0-9]{64}$/u) } });
  expect(view.data.rules.map(row => row.field)).toEqual(Object.keys(values));
  return { ...view.data.values, revision: view.data.revision };
}

it('binds supplier edits to explicit platform authority and the primary order ID', async () => {
  for (const verb of ['GET', 'HEAD']) expect(requiredAdminPermission(verb, path)).toBe(grant);
  expect(requiredAdminPermission('PUT', save)).toBe(grant);
  expect(requiredAdminPermission('GET', save)).toBeNull();
  const before = await snapshot(), input = await form();
  expect((await f.request(path, full, 'HEAD')).status).toBe(200);
  for (const role of denied) {
    expect((await call(path, role)).status).toBe(ApiErrorCode.ERR_AUTH);
    expect((await call(save, role, input)).status).toBe(ApiErrorCode.ERR_AUTH);
  }
  for (const role of [null, 'customer']) expect((await call(path, role)).status).not.toBe(200);
  expect((await call(base + 'edit/7039')).status).toBe(404);
  expect((await call(save, full, input)).status).toBe(200);
  expect(await snapshot()).toEqual(before);
});

it('requires the exact delegated version even for unchanged prices while preserving the desktop retry', async () => {
  const before = await snapshot(), input = await form();
  const desktop = await call('/adminapi/order/edit/39', ordinary);
  expect(desktop.status).toBe(200);
  expect(desktop.data.revision).not.toBe(input.revision);
  expect((await call(save, full, { ...input, revision: desktop.data.revision })).status).toBe(409);
  expect((await call(save, other, input)).status).toBe(409);
  expect((await call('/adminapi/order/update/39', ordinary, values)).status).toBe(200);
  for (const body of [values, { ...input, supplier_id: 7 }, { ...input, pay_price: '2.001' },
    JSON.stringify(input).replace('{', '{"order_id":"7039",')]) expect((await call(save, full, body)).status).toBe(400);
  for (const field of ['order_id', 'total_price', 'total_postage', 'pay_postage'])
    expect((await call(save, full, { ...input, [field]: '45' })).status).toBe(409);
  expect((await call(path + '?supplier_id=7')).status).toBe(400);
  expect((await call(path, full, undefined, { 'X-Supplier-Id': '7' })).status).toBe(400);
  expect((await call(save + '?order_id=7039', full, input)).status).toBe(400);
  expect(await snapshot()).toEqual(before);
});

it('does not persist price or points without the actual protected PG16 operation ledger', async () => {
  const input = await form(), before = await snapshot();
  for (const patch of [{ pay_price: '7.00' }, { gain_integral: 4 }]) {
    const result = await call(save, full, { ...input, ...patch });
    expect(result, result.msg).toMatchObject({ status: 503, msg: '订单编辑操作回执或运行权限尚未就绪' });
    expect(await snapshot()).toEqual(before);
  }
});

it.each([
  'UPDATE system_supplier SET is_show=0 WHERE id=7', "UPDATE system_supplier SET supplier_name='renamed' WHERE id=7",
  'UPDATE store_order SET supplier_id=8; UPDATE store_order_cart_info SET relation_id=8',
  'UPDATE store_order SET supplier_id=0', 'UPDATE store_order SET paid=1', 'UPDATE store_order SET division_id=9',
  'UPDATE store_order SET pay_price=8', 'UPDATE store_order SET total_num=3',
  'UPDATE store_order_cart_info SET relation_id=8', 'UPDATE store_order_cart_info SET split_status=1',
  'UPDATE store_order_cart_info SET refund_num=1', 'UPDATE store_order_cart_info SET surplus_num=1',
  'INSERT INTO store_order_refund(id,store_order_id) VALUES(77,39)',
  "INSERT INTO payment_reconciliation_case(replay_key,provider,profile,order_no,expected_amount_cents,currency,initiated_time) VALUES('key','wechat','app','7039',1000,'CNY',1)",
])('refuses an ineligible or changed order before a money mutation: %s', async change => {
  const input = await form();
  await f.exec(change);
  const before = await snapshot();
  expect([400, 404, 409]).toContain((await call(save, full, { ...input, pay_price: 7 })).status);
  expect(await snapshot()).toEqual(before);
});
