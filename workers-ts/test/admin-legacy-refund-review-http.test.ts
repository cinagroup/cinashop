import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { withTx } from '@/lib/di';
import { adminRefundOperation, storeOrder, storeOrderCartInfo, storeOrderOutbox, storeOrderRefund, storeOrderRefundPayment,
  storeOrderStatus, systemAdmin, systemMenus, systemRole, systemSupplier } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminRefundDecisionScope } from '@/services/admin/AdminRefundDecisionService';
import { reserveRefundQuantities } from '@/services/order/RefundQuantityReservation';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const path = '/adminapi/refund/refund/77', supplierPath = '/adminapi/supplier/refund/refund/77';
const base = 'order.view,refund.manage', grant = 'refund_review_form.view', supplierGrant = 'supplier_refund_review_form.view';
const full = base + ',' + grant, delegated = base + ',' + supplierGrant, both = full + ',' + supplierGrant;
const denied = [both + ',config.view', base, 'order.view,' + grant, 'refund.manage,' + grant,
  base + ',9171,9172', base + ',order_refund_form.view,supplier_order_refund_form.view'];
const roles = [full, delegated, both, ...denied];
const tables = [storeOrder, storeOrderCartInfo, storeOrderRefund, storeOrderRefundPayment, storeOrderOutbox,
  storeOrderStatus, adminRefundOperation, systemSupplier];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const order = { id: 39, orderId: 'order_39', paid: 1, uid: 11, totalNum: 2, payPrice: '10.00', userPhone: 'PRIVATE' };
const application = { id: 77, orderId: 'refund_77', storeOrderId: 39, uid: 11, applyType: 2, refundPrice: '5.00',
  refundNum: 1, refundReason: 'PRIVATE', remark: 'PRIVATE' };
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('Network disabled'));
  f = await adminLegacyHttp(tables, roles);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 9 }).where(eq(systemAdmin.id, 8103));
  await f.db.insert(systemMenus).values([grant, supplierGrant].map((uniqueAuth, index) => ({
    id: 9171 + index, type: 1, access: 1, authType: 2, uniqueAuth, methods: 'GET', apiUrl: [path, supplierPath][index].slice(10),
  })));
}, 30000);
afterAll(async () => {
  expect(fetch).not.toHaveBeenCalled();
  vi.restoreAllMocks();
  await f?.close();
});
beforeEach(async () => {
  for (const table of tables) await f.db.delete(table);
  await f.db.insert(storeOrder).values(order);
  await f.db.insert(storeOrderCartInfo).values({ id: 27, uid: 11, oid: 39, cartId: '205', cartNum: 2, productId: 70,
    cartInfo: JSON.stringify({ product: { storeName: 'PRIVATE' }, sku: { price: '5.00' } }) });
  const cartInfo = await withTx(f.session.container, tx => reserveRefundQuantities(tx, order, [{ cartId: 205, cartNum: 1 }]));
  await f.db.insert(storeOrderRefund).values({ ...application, cartInfo });
});
async function snapshot() {
  const rows = [];
  for (const table of tables) rows.push(await f.db.select().from(table));
  return rows;
}
type Body = { status: number; msg: string; data: { defaults: { review: unknown; decision: { received: boolean };
  action: 'refund' | 'return' }; fields: unknown[] } };
const scope = 'X-Refund-Operation-Scope';
async function read(url = path, role: string | null = full, extra = {}) {
  const res = await f.request(url, role, 'GET', undefined, { [scope]: 'v1:admin:' + (8100 + roles.indexOf(role ?? '')), ...extra });
  expect(res.headers.get('cache-control')).toContain('no-store');
  const body = await res.json<Body>();
  if (body.status !== 200) expect(body.data).toBeNull();
  expect(JSON.stringify(body)).not.toMatch(/PRIVATE|cart_info|user_phone|authVersion|requestHash|Idempotency-Key|refund_reason/u);
  return body;
}

it('returns the unique application for a separately confirmed operation without reserving or sending anything', async () => {
  const before = await snapshot();
  const result = await read();
  expect(result, result.msg).toMatchObject({ status: 200, data: {
    action: '/adminapi/refund/operations/execute/77', method: 'POST', headers: { [scope]: 'v1:admin:8100' },
    requires_idempotency_key: true, requires_confirmation: true, refund_id: 77, order_no: 'order_39', refund_num: 1,
    full_refund_only: true, requires_receipt: false,
    fields: [{ field: 'order_id', disabled: true, value: 'refund_77' }, { field: 'refund_price', disabled: true, value: '5.00' }],
  } });
  expect(result.data.defaults).toEqual({ version: 'admin-refund-operation-v1', action: 'return',
    review: { uid: 11, storeOrderId: 39, storeId: 0, supplierId: 0, orderId: 'refund_77', refundPrice: '5.00' },
    decision: { applyType: 2, refundType: 0, received: false } });
  expect((await read(path.replace('77', '39'))).status).toBe(404);
  expect(await (await f.request(path, full, 'HEAD', undefined, { [scope]: 'v1:admin:8100' })).text()).toBe('');
  expect(await snapshot()).toEqual(before);
});

it.each([[1,0,'refund'], [1,2,'refund'], [2,1,'return'], [3,2,'return'], [2,5,'refund'], [3,4,'refund'], [3,5,'refund']] as const)(
  'matches the decision protocol for application %i and stage %i', async (applyType, refundType, action) => {
    const receipt = refundType >= 4;
    await f.db.update(storeOrderRefund).set({ applyType, refundType });
    if (receipt) await f.db.update(storeOrder).set({ refundStatus: 1, refundType: 4 });
    const result = await read();
    expect(result, result.msg).toMatchObject({ status: 200, data: { requires_receipt: receipt,
      defaults: { action, decision: { applyType, refundType, received: false } } } });
    const { review, decision } = result.data.defaults;
    const actor = { id: 8100, authVersion: 'a'.repeat(32), expiresAt: 2147483647 };
    if (receipt) {
      expect(result.data.fields[2]).toMatchObject({ field: 'decision.received', required: true, value: false });
      expect(() => adminRefundDecisionScope(review, decision, action, actor)).toThrow(/验收/u);
    }
    expect(adminRefundDecisionScope(review, { ...decision, received: receipt }, action, actor))
      .toMatchObject({ expectedStoreOrderId: 39, expectedRefundAmountCents: 500 });
  });

it('separates the two domains, checks current ownership and never infers a supplier from a header', async () => {
  expect((await read(supplierPath, both)).status).toBe(404);
  await f.db.insert(systemSupplier).values({ id: 7, supplierName: 'PRIVATE owner' });
  await f.db.update(storeOrder).set({ supplierId: 7 });
  await f.db.update(storeOrderRefund).set({ supplierId: 7 });
  await f.db.update(storeOrderCartInfo).set({ type: 2, relationId: 7, cartInfo: JSON.stringify({
    uid: 11, oid: 39, product: { id: 70, relation_id: 7, supplier_id: 7, note: 'PRIVATE' },
  }) });
  const before = await snapshot();
  expect(await read(supplierPath, delegated)).toMatchObject({ status: 200, data: {
    headers: { [scope]: 'v1:admin:8101' }, defaults: { review: { supplierId: 7 } } } });
  expect((await read(path, both)).status).toBe(404);
  expect((await read(supplierPath, both, { 'X-Supplier-Id': '7' })).status).toBe(400);
  expect(await snapshot()).toEqual(before);
  await f.db.update(systemSupplier).set({ isShow: 0 });
  expect((await read(supplierPath, both)).status).not.toBe(200);
});

it('preserves POST retirement and requires independent, current read grants and a bound session', async () => {
  expect(requiredAdminPermission('POST', path)).toBe('refund.manage');
  expect((await f.request(path, base, 'POST', '{}')).status).toBe(410);
  for (const method of ['GET','HEAD']) {
    expect(requiredAdminPermission(method, path)).toBe(grant);
    expect(requiredAdminPermission(method, supplierPath)).toBe(supplierGrant);
  }
  for (const role of [delegated, ...denied]) expect((await read(path, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
  for (const role of [full, ...denied]) expect((await read(supplierPath, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
  expect((await read(path, null)).status).toBe(ApiErrorCode.ERR_LOGIN);
  expect((await read(path, 'customer')).status).toBe(ApiErrorCode.ERR_BANNED);
  expect((await read(path, full, { [scope]: 'v1:admin:8101' })).status).toBe(412);
  expect((await read(path + '?refund_id=77')).status).toBe(400);
  for (const header of ['X-HTTP-Method-Override','Idempotency-Key','Content-Length'])
    expect((await read(path, full, { [header]: '1' })).status).toBe(400);
  await f.db.update(systemRole).set({ rules: base }).where(eq(systemRole.id, 8100));
  try { expect((await read()).status).toBe(ApiErrorCode.ERR_AUTH); }
  finally { await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id, 8100)); }
});

it.each(['UPDATE store_order_refund SET refund_type=4', 'UPDATE store_order_refund SET apply_type=4',
  'UPDATE store_order_refund SET refund_type=6', 'UPDATE store_order_refund SET refund_price=11',
  'UPDATE store_order_refund SET uid=12', 'UPDATE store_order_refund SET is_cancel=1',
  'UPDATE store_order_cart_info SET refund_num=0', 'UPDATE store_order SET paid=0',
  'UPDATE store_order SET refund_status=2', 'UPDATE store_order SET supplier_id=7',
  "INSERT INTO store_order_refund_payment(refund_id,store_order_id,provider,out_refund_no) VALUES(77,39,'wechat','synthetic')"])(
  'does not offer a decision after %s', async change => {
    await f.exec(change);
    const before = await snapshot();
    expect([404,409]).toContain((await read()).status);
    expect(await snapshot()).toEqual(before);
  });
