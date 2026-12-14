import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { withTx } from '@/lib/di';
import { adminRefundOperation, storeOrder, storeOrderCartInfo, storeOrderOutbox, storeOrderRefund, storeOrderRefundPayment,
  storeOrderStatus, systemAdmin, systemConfig, systemLog, systemMenus, systemRole, systemSupplier } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { reserveRefundQuantities } from '@/services/order/RefundQuantityReservation';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const base = '/adminapi/order/no_refund/', path = base + '39';
const ordinary = 'order.view,refund.manage', grant = 'order_refusal.manage', full = ordinary + ',' + grant;
const alternate = full + ',product.view', division = full + ',config.view';
const denied = [ordinary, grant, grant + ',order.manage', grant + ',refund.manage', division, ordinary + ',9431,9432'];
const supplierAction = 'supplier_order_refusal.manage', supplierRole = ordinary + ',' + supplierAction;
const both = full + ',' + supplierAction, copied = ordinary + ',9433';
const supplierPath = '/adminapi/supplier/order/no_refund/39';
const tables = [storeOrder, storeOrderCartInfo, storeOrderRefund, storeOrderRefundPayment, storeOrderOutbox,
  storeOrderStatus, adminRefundOperation, systemLog, systemConfig, systemSupplier];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const order = { id: 39, orderId: 'order_39', paid: 1, uid: 11, totalNum: 2, payPrice: '10.00', userPhone: 'PRIVATE' };
const request = { id: 77, orderId: 'refund_77', storeOrderId: 39, uid: 11, applyType: 2, refundPrice: '5.00',
  refundNum: 1, refundReason: 'PRIVATE', remark: 'PRIVATE' };
const selection = [{ cartId: 205, cartNum: 1 }];
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('Isolated refusal test only'));
  f = await adminLegacyHttp(tables, [full, alternate, ...denied, supplierRole, both, copied]);
  session.mockReturnValue(f.session);
  await f.exec('CREATE UNIQUE INDEX synthetic_order_notice ON store_order_outbox(event_key)');
  await f.db.update(systemAdmin).set({ divisionId: 9 }).where(eq(systemAdmin.id, 8106));
  await f.db.insert(systemMenus).values({ id: 9433, type: 1, access: 1, authType: 2,
    uniqueAuth: supplierAction, methods: 'PUT', apiUrl: 'supplier/order/no_refund/39' });
  await f.db.insert(systemMenus).values(['GET', 'PUT'].map((methods, index) => ({
    id: 9431 + index, type: 1, access: 1, authType: 2, uniqueAuth: grant, methods, apiUrl: 'order/no_refund/39',
  })));
}, 30000);
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  for (const table of tables) await f.db.delete(table);
  await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id, 8100));
  await f.db.update(systemRole).set({ rules: supplierRole }).where(eq(systemRole.id, 8108));
  await f.db.insert(storeOrder).values(order);
  await f.db.insert(storeOrderCartInfo).values({ id: 27, uid: 11, oid: 39, cartId: '205', cartNum: 2, productId: 70,
    cartInfo: JSON.stringify({ product: { storeName: 'PRIVATE' }, sku: { price: '5.00' } }) });
  const cartInfo = await withTx(f.session.container, tx => reserveRefundQuantities(tx, order, selection));
  await f.db.insert(storeOrderRefund).values({ ...request, cartInfo });
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
async function snapshot() {
  const rows = [];
  for (const table of tables) rows.push(await f.db.select().from(table));
  return rows;
}
type Body = { status: number; msg: string; data: { revision: string; refund_id: number; action: string } };
async function response(res: Response) {
  expect(res.headers.get('cache-control')).toContain('no-store');
  const value = await res.json<Body>();
  if (value.status !== 200) expect(value.data).toBeNull();
  expect(JSON.stringify(value)).not.toMatch(/PRIVATE|user_phone|requestHash|cart_info|refund_explain/u);
  return value;
}
const read = async (url = path, role: string | null = full) => response(await f.request(url, role));
async function input() {
  const result = await read();
  expect(result.status, result.msg).toBe(200);
  return { refund_id: result.data.refund_id, revision: result.data.revision, refuse_reason: '缺少商品问题说明' };
}
const key = () => crypto.randomUUID();
async function write(data: unknown, uuid: string = key(), role = full, extra = {}, url = path) {
  return response(await f.request(url, role, 'PUT', typeof data === 'string' ? data : JSON.stringify(data), {
    'Idempotency-Key': uuid, 'X-Refund-Operation-Scope': 'v1:admin:8100', ...extra,
  }));
}

it('resolves the order rather than the coincident refund key and releases exactly its claim with one durable receipt', async () => {
  await f.db.insert(storeOrderRefund).values({ ...request, id: 39, storeOrderId: 88, orderId: 'other_39' });
  const before = await snapshot();
  expect(await read()).toMatchObject({ status: 200, data: { action: path, method: 'PUT', refund_id: 77, order_id: 39,
    order_no: 'order_39', refund_no: 'refund_77', refund_price: '5.00', apply_type: 2, refund_num: 1,
    fields: [{ field: 'refuse_reason', required: true }] } });
  expect((await read(base + '77')).status).toBe(404);
  const data = await input(), uuid = key();
  expect(await snapshot()).toEqual(before);
  const saved = await write(data, uuid);
  expect(saved.status, saved.msg).toBe(200);
  expect(saved.data).toEqual({ order_id: 39, refund_id: 77, outcome: 'refused', replayed: false });
  const [orders, carts, refunds, payments, notices, statuses, operations, logs] = await snapshot();
  expect(orders).toMatchObject([{ refundType: 3, refundStatus: 0, payPrice: '10.00', paid: 1 }]);
  expect(carts).toMatchObject([{ id: 27, refundNum: 0, cartNum: 2 }]);
  expect(refunds).toEqual(expect.arrayContaining([expect.objectContaining({ id: 77, refundType: 3, refuseReason: data.refuse_reason }),
    expect.objectContaining({ id: 39, refundType: 0, refuseReason: '' })]));
  expect(payments).toEqual([]);
  expect(notices).toMatchObject([{ aggregateId: 39, payload: { refundId: 77, orderId: 39 } }]);
  expect(statuses).toMatchObject([{ oid: 39, changeType: 'refund_n' }]);
  expect(operations).toMatchObject([{ adminId: 8100, refundId: 77, action: 'refuse', outcome: 'refused', requestKey: uuid }]);
  expect(logs).toMatchObject([{ adminId: 8100, path: '/order/no_refund/39', method: 'PUT' }]);
  expect(JSON.stringify([operations, logs])).not.toContain(data.refuse_reason);
  const after = await snapshot();
  expect(await write(data, uuid)).toMatchObject({ status: 200, data: { replayed: true } });
  expect((await write({ ...data, refuse_reason: '换一个原因' }, uuid)).status).toBe(409);
  expect((await write(data)).status).toBe(409);
  expect((await read()).status).toBe(409);
  expect(await snapshot()).toEqual(after);
});

it('accepts an explicit pre-reservation selection without inventing a quantity to release', async () => {
  await f.db.update(storeOrderCartInfo).set({ refundNum: 0 });
  await f.db.update(storeOrderRefund).set({ cartInfo: JSON.stringify({ cartIds: selection }) });
  const saved = await write(await input());
  expect(saved.status, saved.msg).toBe(200);
  expect(await f.db.select().from(storeOrderCartInfo)).toMatchObject([{ refundNum: 0 }]);
});

it('enforces all grants on both verbs, denies numeric aliases, tenant requests and switched operators', async () => {
  const data = await input(), before = await snapshot();
  for (const method of ['GET', 'PUT']) expect(requiredAdminPermission(method, path)).toBe(grant);
  expect((await read(path, null)).status).not.toBe(200);
  for (const role of denied) {
    expect((await read(path, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
    const scope = 'v1:admin:' + (8102 + denied.indexOf(role));
    expect((await write(data, key(), role, { 'X-Refund-Operation-Scope': scope })).status, role).toBe(ApiErrorCode.ERR_AUTH);
  }
  expect((await write(data, key(), alternate)).status).toBe(412);
  expect((await write(data, key(), alternate, { 'X-Refund-Operation-Scope': 'v1:admin:8101' })).status).toBe(409);
  for (const url of [base + '039', base + '%33%39', path + '?action=refuse']) {
    expect((await read(url)).status).not.toBe(200);
    expect((await write(data, key(), full, {}, url)).status).not.toBe(200);
  }
  expect((await write(data, key(), full, { 'x-store-id': '2' })).status).toBe(400);
  expect((await write(data, 'not-a-key')).status).toBe(400);
  expect((await write(data, key(), full, { 'content-type': 'text/plain' })).status).toBe(400);
  for (const invalid of [{ ...data, amount: '0' }, { ...data, refund_id: '77' }, { ...data, revision: '' },
    ...['', '\n', ' 有空格', '<br>', 'x'.repeat(241)].map(refuse_reason => ({ ...data, refuse_reason })),
    JSON.stringify(data).replace('{', '{"refund_id":1,'), '[]']) expect((await write(invalid)).status).toBe(400);
  expect((await write({ ...data, refund_id: 39 })).status).toBe(409);
  expect(await snapshot()).toEqual(before);
});

it.each([
  ['two applications', "INSERT INTO store_order_refund(id,store_order_id,uid,order_id,is_cancel) VALUES(79,39,11,'previous',1)"],
  ['supplier', 'UPDATE store_order SET supplier_id=1'],
  ['store', 'UPDATE store_order SET store_id=1'],
  ['split', "INSERT INTO store_order(id,pid,order_id) VALUES(123,39,'child')"],
  ['pending supplier', 'UPDATE store_order SET supplier_allocation_status=1'],
  ['supplier item', 'UPDATE store_order_cart_info SET relation_id=1'],
  ['unpaid', 'UPDATE store_order SET paid=0'],
  ['user mismatch', 'UPDATE store_order_refund SET uid=88'],
  ['deleted', 'UPDATE store_order_refund SET is_del=1'],
  ['canceled', 'UPDATE store_order_refund SET is_cancel=1'],
  ['approved return', 'UPDATE store_order_refund SET refund_type=4'],
  ['lost hold', 'UPDATE store_order_cart_info SET refund_num=0'],
  ['prior channel', "INSERT INTO store_order_refund_payment(refund_id,store_order_id,provider,out_refund_no,provider_status) VALUES(77,39,'wechat','synthetic','PROCESSING')"],
])('blocks an ambiguous, out-of-scope or ineligible application for %s', async (_, change) => {
  const data = await input();
  await f.exec(change);
  const before = await snapshot();
  expect([404, 409]).toContain((await read()).status);
  expect([404, 409]).toContain((await write(data)).status);
  expect(await snapshot()).toEqual(before);
});

it('binds the order, amount, hidden notes, cart state and actor to the review and rechecks the replay grant', async () => {
  for (const change of ["UPDATE store_order SET mark='note'", "UPDATE store_order_refund SET refund_price=4.50",
    "UPDATE store_order_refund SET remark='new'", 'UPDATE store_order_cart_info SET product_id=71']) {
    const data = await input();
    await f.exec(change);
    const before = await snapshot();
    expect((await write(data)).status).toBe(409);
    expect(await snapshot()).toEqual(before);
  }
  const uuid = key(), data = await input();
  expect((await write(data, uuid)).status).toBe(200);
  await f.db.update(systemRole).set({ rules: ordinary }).where(eq(systemRole.id, 8100));
  expect((await write(data, uuid)).status).toBe(ApiErrorCode.ERR_AUTH);
});

it.each([
  'UPDATE store_order SET pay_price=0',
  'UPDATE store_order_refund SET refuse_reason=\'other\'',
  'UPDATE store_order_cart_info SET refund_num=1',
  'DELETE FROM store_order_outbox',
  'DELETE FROM store_order_status',
  'DELETE FROM admin_refund_operation',
  'DELETE FROM system_log',
  "UPDATE system_role SET rules='order.view' WHERE id=8100",
])('rolls back the entire refusal after an invalid postcondition from %s', async change => {
  const data = await input(), before = await snapshot();
  await f.exec('CREATE FUNCTION corrupt_refusal() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ' + change +
    '; RETURN NEW; END $$; CREATE TRIGGER corrupt_refusal AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION corrupt_refusal()');
  try {
    const result = await write(data);
    expect([409, 400, 500, ApiErrorCode.ERR_AUTH], result.msg).toContain(result.status);
    expect(await snapshot()).toEqual(before);
  } finally { await f.exec('DROP TRIGGER corrupt_refusal ON system_log; DROP FUNCTION corrupt_refusal()'); }
});

it('excludes assigned orders even if their financial owner is zero and rejects mismatched nested snapshots', async () => {
  const data = await input();
  await f.exec('CREATE TABLE store_order_fulfillment_assignment(order_id int, root_order_id int); INSERT INTO store_order_fulfillment_assignment VALUES (100,39)');
  try {
    expect((await read()).status).toBe(409);
    expect((await write(data)).status).toBe(409);
  } finally { await f.exec('DROP TABLE store_order_fulfillment_assignment'); }
  await f.db.update(storeOrderCartInfo).set({ cartInfo: JSON.stringify({ product: { supplier_id: 90 } }) });
  expect((await read()).status).toBe(400);
  expect((await write(data)).status).toBe(400);
  expect(await f.db.select().from(adminRefundOperation)).toEqual([]);
});

async function supplierReview(role = supplierRole) {
  await f.db.insert(systemSupplier).values({ id: 7, supplierName: 'PRIVATE owner' });
  await f.db.update(storeOrder).set({ supplierId: 7 }).where(eq(storeOrder.id, 39));
  await f.db.update(storeOrderRefund).set({ supplierId: 7 }).where(eq(storeOrderRefund.id, 77));
  await f.db.update(storeOrderCartInfo).set({ type: 2, relationId: 7, cartInfo: JSON.stringify({
    uid: 11, oid: 39, product: { id: 70, relation_id: 7, supplier_id: 7, note: 'PRIVATE' },
  }) }).where(eq(storeOrderCartInfo.id, 27));
  const before = await snapshot();
  const opened = await read(supplierPath, role);
  expect(opened, opened.msg).toMatchObject({ status: 200, data: { action: supplierPath, supplier_id: 7, refund_id: 77,
    order_id: 39, method: 'PUT', refund_price: '5.00' } });
  expect(await snapshot()).toEqual(before);
  return { refund_id: 77, refuse_reason: '未提供必要凭证', revision: opened.data.revision };
}
const supplierWrite = (body: object, uuid: string = key(), role = supplierRole, actorId = 8108) =>
  write(body, uuid, role, { 'X-Refund-Operation-Scope': 'v1:admin:' + actorId }, supplierPath);

it('validates supplier ownership and releases the uniquely reviewed reservation only once', async () => {
  for (const verb of ['GET', 'HEAD', 'PUT']) expect(requiredAdminPermission(verb, supplierPath)).toBe(supplierAction);
  const input = await supplierReview(), uuid = key();
  const head = await f.request(supplierPath, supplierRole, 'HEAD');
  expect(head.status).toBe(200); expect(await head.text()).toBe('');
  const result = await supplierWrite(input, uuid);
  expect(result, result.msg).toMatchObject({ status: 200, data: { order_id: 39, refund_id: 77, outcome: 'refused', replayed: false } });
  const after = await snapshot();
  const [orders, carts, refunds, payments, notices, history, operations, logs] = after;
  expect(orders).toMatchObject([{ supplierId: 7, paid: 1, payPrice: '10.00', refundType: 3, refundStatus: 0 }]);
  expect(carts).toMatchObject([{ id: 27, relationId: 7, refundNum: 0 }]);
  expect(refunds).toMatchObject([{ supplierId: 7, refundType: 3, refuseReason: input.refuse_reason }]);
  expect(payments).toEqual([]);
  expect(notices).toMatchObject([{ aggregateId: 39, payload: { orderId: 39, refundId: 77 } }]);
  expect(history).toMatchObject([{ oid: 39, changeType: 'refund_n' }]);
  expect(operations).toMatchObject([{ adminId: 8108, refundId: 77, action: 'refuse', outcome: 'refused' }]);
  expect(logs).toMatchObject([{ path: '/supplier/order/no_refund/39', adminId: 8108, type: 'supplier_order_refusal' }]);
  expect((await supplierWrite(input, uuid)).data).toMatchObject({ replayed: true });
  await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id, 8108));
  expect((await supplierWrite(input, uuid)).status).toBe(ApiErrorCode.ERR_AUTH);
  expect(await snapshot()).toEqual(after);
});

it('separates explicit platform supplier authority, signatures and replay namespaces', async () => {
  const data = await supplierReview(both);
  const before = await snapshot();
  for (const role of [full, ordinary, copied]) expect((await read(supplierPath, role)).status).toBe(ApiErrorCode.ERR_AUTH);
  expect((await supplierWrite(data, key(), full, 8100)).status).toBe(ApiErrorCode.ERR_AUTH);
  expect((await supplierWrite(data, key(), copied, 8110)).status).toBe(ApiErrorCode.ERR_AUTH);
  expect((await read(path, both)).status).toBe(404);
  expect((await read(supplierPath + '?supplier_id=7', both)).status).toBe(400);
  expect((await supplierWrite({ ...data, supplier_id: 7 }, key(), both, 8109)).status).toBe(400);
  expect((await supplierWrite(data)).status).toBe(409);
  expect(await snapshot()).toEqual(before);
  const uuid = key();
  expect((await supplierWrite(data, uuid, both, 8109)).status).toBe(200);
  const after = await snapshot();
  expect((await write(data, uuid, both, { 'X-Refund-Operation-Scope': 'v1:admin:8109' })).status).toBe(409);
  expect(await snapshot()).toEqual(after);
});

it.each([
  "UPDATE system_supplier SET supplier_name='renamed'", 'UPDATE system_supplier SET is_show=0',
  'UPDATE store_order_refund SET supplier_id=8', 'UPDATE store_order SET supplier_id=8',
  'UPDATE store_order_cart_info SET type=0,relation_id=0', 'UPDATE store_order_cart_info SET relation_id=8',
  `UPDATE store_order_cart_info SET cart_info='{"product":{"id":70,"supplier_id":8}}'`,
  `UPDATE store_order_refund SET cart_info='{"cartIds":[{"cartId":205,"cartNum":1}]}'; UPDATE store_order_cart_info SET refund_num=0`,
  "INSERT INTO store_order_refund(id,store_order_id,uid,supplier_id) VALUES(78,39,11,7)",
  "INSERT INTO store_order_refund_payment(refund_id,store_order_id,provider,out_refund_no,provider_status) VALUES(77,39,'wechat','synthetic','CLOSED')",
])('rejects a stale or ineligible supplier application after %s', async change => {
  const data = await supplierReview();
  await f.exec(change);
  const before = await snapshot();
  expect([404, 409]).toContain((await supplierWrite(data)).status);
  expect(await snapshot()).toEqual(before);
});

it('rolls back the supplier decision, quantity release, notice and refund receipt when the owner changes', async () => {
  const data = await supplierReview(), before = await snapshot();
  await f.exec(`CREATE FUNCTION disable_owner() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
    UPDATE system_supplier SET is_show=0; RETURN NEW; END $$;
    CREATE TRIGGER disable_owner AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION disable_owner()`);
  try {
    expect((await supplierWrite(data)).status).toBe(404);
    expect(await snapshot()).toEqual(before);
  } finally { await f.exec('DROP TRIGGER disable_owner ON system_log; DROP FUNCTION disable_owner()'); }
});
