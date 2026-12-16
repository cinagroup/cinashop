import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { customerCityDeliveryBinding, customerCityDeliveryJob, expressCompany, orderNotificationDelivery, orderWaybillJob,
  storeDeliveryOrder, storeOrder, storeOrderCartInfo, storeOrderFulfillmentBranch, storeOrderOutbox, storeOrderRefund,
  storeOrderRefundPayment, storeOrderStatus, systemAdmin, systemConfig, systemLog, systemMenus, systemRole, systemSupplier } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const prefix = '/adminapi/order/', path = prefix + 'distribution/11';
const grant = 'order_distribution.manage', read = 'order_tracking.view', usual = 'order.manage,' + read;
const full = usual + ',' + grant, other = full + ',product.view';
const denied = [grant, usual, 'order.manage,' + grant, 'order.view,' + read + ',' + grant, usual + ',9908', full + ',user.view'];
const supplierAction = 'supplier_order_distribution.manage', supplierView = 'supplier_order_tracking.view,order.manage';
const supplierGrant = supplierAction + ',' + supplierView, both = full + ',' + supplierGrant;
const supplierPath = '/adminapi/supplier/order/distribution/15';
const supplierDenied = [full, supplierView, supplierAction + ',' + usual, supplierView + ',9909'];
const tables = [systemSupplier, storeOrder, storeOrderCartInfo, storeOrderRefund, storeOrderRefundPayment, storeOrderStatus, storeOrderOutbox,
  orderNotificationDelivery, storeOrderFulfillmentBranch, orderWaybillJob, storeDeliveryOrder, customerCityDeliveryJob,
  customerCityDeliveryBinding, expressCompany, systemConfig, systemLog];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const snapshot = async () => ({
  orders: await f.db.select().from(storeOrder).orderBy(storeOrder.id),
  lines: await f.db.select().from(storeOrderCartInfo).orderBy(storeOrderCartInfo.id),
  carriers: await f.db.select().from(expressCompany).orderBy(expressCompany.id),
  history: await f.db.select().from(storeOrderStatus), audit: await f.db.select().from(systemLog),
  outbox: await f.db.select().from(storeOrderOutbox), delivery: await f.db.select().from(orderNotificationDelivery),
});
const order = { uid: 21, paid: 1, status: 1, totalNum: 3, shippingType: 1, deliveryType: 'express', deliveryName: '甲快递',
  deliveryId: 'AA1234', deliveryCode: 'AA', userAddress: 'PRIVATE address', realName: 'PRIVATE name', userPhone: '13900001111',
  verifyCode: '77559999', tradeNo: 'PRIVATE123', payPrice: '125.36', remark: 'PRIVATE note', supplierAllocationStatus: 2 };
const line = { oid: 11, uid: 21, cartId: '101', cartNum: 3, productId: 71,
  cartInfo: JSON.stringify({ uid: 21, productInfo: { id: 71, supplier_id: 0 }, note: 'PRIVATE' }) };
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No shipping or notification calls'));
  f = await adminLegacyHttp(tables, [full, other, ...denied, supplierGrant, both, ...supplierDenied]);
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values({ id: 9909, authType: 2, access: 1, type: 1, methods: 'PUT', apiUrl: supplierPath, uniqueAuth: supplierAction });
  await f.db.update(systemAdmin).set({ divisionId: 5 }).where(eq(systemAdmin.id, 8107));
  await f.db.insert(systemMenus).values({ id: 9908, authType: 2, access: 1, type: 1, methods: 'PUT', apiUrl: path, uniqueAuth: grant });
}, 30000);
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  for (const table of tables) await f.db.delete(table);
  await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id, 8100));
  await f.db.update(systemRole).set({ rules: supplierGrant }).where(eq(systemRole.id, 8108));
  await f.db.insert(storeOrder).values([{ ...order, id: 11, orderId: 'ORDER11' }, { ...order, id: 12, orderId: 'ORDER12' }]);
  await f.db.insert(storeOrderCartInfo).values([line, { ...line, oid: 12, cartId: '102' }]);
  await f.db.insert(expressCompany).values([
    { id: 3, code: 'AA', name: '甲快递', account: 'PRIVATE account' }, { id: 5, code: 'BB', name: '乙快递' },
    { id: 6, code: 'CC', name: 'PRIVATE disabled', status: 0 }, { id: 7, code: 'DD', name: 'PRIVATE hidden', isShow: 0 },
  ]);
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
type Result = { status: number; msg: string; data: { action: string; method: string; revision: string; rules: { field: string; value: string }[] } };
async function request(data?: object | string, role = full, url = path, extra?: Record<string, string>) {
  const res = await f.request(url, role, data === undefined ? 'GET' : 'PUT', typeof data === 'object' ? JSON.stringify(data) : data, extra);
  expect(res.headers.get('cache-control')).toContain('no-store');
  const result = await res.json<Result>();
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|13900001111|77559999|125\.36|user_address|trade_no/u);
  if (result.status !== 200) expect(result.data).toBeNull();
  return result;
}
async function edit() {
  const result = await request();
  expect(result.status, result.msg).toBe(200);
  const data = Object.fromEntries(result.data.rules.map(r => [r.field, r.value]));
  return { ...data, delivery_name: '乙快递', delivery_id: 'BB4567' };
}

it('opens a scoped form, commits only the shipping fields and reads through the existing tracking path', async () => {
  for (const method of ['GET', 'HEAD', 'PUT']) expect(requiredAdminPermission(method, path)).toBe(grant);
  const before = await snapshot();
  const opened = await request();
  expect(opened, opened.msg).toMatchObject({ status: 200, data: { method: 'PUT', action: 'order/distribution/11',
    order_id: 'ORDER11', rules: [
      { field: 'expected_revision', value: expect.stringMatching(/^[a-f0-9]{64}$/) },
      { field: 'delivery_name', value: '甲快递', options: [{ value: '甲快递' }, { value: '乙快递' }] },
      { field: 'delivery_id', value: 'AA1234' }, { field: 'fictitious_content', value: '' },
    ] } });
  const head = await f.request(path, full, 'HEAD');
  expect(head.status).toBe(200); expect(await head.text()).toBe('');
  expect(await snapshot()).toEqual(before);
  const body = await edit();
  const response = await request(body, full, '/adminapi/' + opened.data.action);
  expect(response, response.msg).toMatchObject({ status: 200, data: { id: 11, changed: true } });
  expect((await request(undefined, usual, prefix + 'express/11')).data).toMatchObject({
    expressName: '乙快递', expressCode: 'BB', expressNo: 'BB4567', trackingState: 'not_configured',
  });
  expect((await request(body)).status).toBe(409);
  expect((await request({ ...body, expected_revision: response.data.revision })).data).toMatchObject({ changed: false });
  const after = await snapshot();
  Object.assign(before.orders[0], { deliveryId: 'BB4567', deliveryName: '乙快递', deliveryCode: 'BB' });
  expect(after).toEqual({ ...before, audit: [expect.objectContaining({ type: 'order_distribution', adminId: 8100, method: 'PUT' })],
    history: [expect.objectContaining({ oid: 11, changeType: 'distribution' })] });
  expect(JSON.stringify([after.audit, after.history])).not.toMatch(/AA1234|BB4567|PRIVATE/);
});

it('denies incomplete grants, copied menus, other scopes, stale authority and cross-order or cross-operator revisions', async () => {
  const before = await snapshot(), body = await edit();
  for (const role of denied) {
    expect((await request(undefined, role)).status).toBe(ApiErrorCode.ERR_AUTH);
    expect((await request(body, role)).status).toBe(ApiErrorCode.ERR_AUTH);
  }
  expect((await request(body, other)).status).toBe(409);
  expect((await request(body, full, prefix + 'distribution/12')).status).toBe(409);
  await f.db.update(systemRole).set({ rules: usual }).where(eq(systemRole.id, 8100));
  expect((await request(body)).status).toBe(ApiErrorCode.ERR_AUTH);
  expect(await snapshot()).toEqual(before);
});

it('rejects attempts to send a code, change channel, inject private values, use hidden companies or submit noncanonical input', async () => {
  const before = await snapshot(), body = await edit();
  for (const extra of [{ delivery_code: 'CC' }, { delivery_type: 'send' }, { delivery_uid: 4 }, { fictitious_content: 'text' },
    { delivery_name: 'PRIVATE hidden' }, { delivery_name: 'PRIVATE disabled' }, { delivery_name: '未知' },
    { delivery_id: 'https://example.test' }, { delivery_id: order.userPhone }, { delivery_id: '0' }, { expected_revision: '?' }])
    expect((await request({ ...body, ...extra })).status).toBe(400);
  expect((await request({ ...body, delivery_id: order.tradeNo })).status).toBe(404);
  expect((await request(JSON.stringify(body).replace('{', '{"delivery_name":"A",'))).status).toBe(400);
  for (const suffix of ['011', '%31%31', '11?supplier_id=1', '2147483648'])
    expect((await request(undefined, full, prefix + 'distribution/' + suffix)).status).toBe(400);
  expect((await request(body, full, path, { 'X-Store-Id': '3' })).status).toBe(400);
  expect(await snapshot()).toEqual(before);
});

it.each([
  'UPDATE store_order SET status=5', 'UPDATE store_order SET paid=0', 'UPDATE store_order SET refund_status=1',
  'UPDATE store_order SET is_stock_up=1', "UPDATE store_order SET express_dump='payload'", "UPDATE store_order SET erp_order_id='ERP'",
  'UPDATE store_order SET delivery_uid=3', 'UPDATE store_order SET supplier_id=8', 'UPDATE store_order SET division_id=2',
  'UPDATE store_order SET store_id=2', 'UPDATE store_order SET pid=11 WHERE id=12',
  'UPDATE store_order_cart_info SET refund_num=1', 'UPDATE store_order_cart_info SET delivery_id=2',
  'INSERT INTO store_order_refund(store_order_id) VALUES (11)',
  'INSERT INTO store_delivery_order(oid) VALUES (11)',
  "INSERT INTO store_order_status(oid,change_type) VALUES (11,'out_order_distribution')",
  "INSERT INTO store_order_status(oid,change_type) VALUES (11,'admin_order_delivery')",
  "INSERT INTO store_order_outbox(event_key,aggregate_id,event_type,status) VALUES ('order.delivery.notice:11',11,'order.delivery.notice','COMPLETED')",
  "INSERT INTO order_notification_delivery(outbox_id,order_id,event_key,user_id,notice_mark,channel,payload) VALUES (3,11,'order.delivery.notice:11',21,'ship','sms','{}')",
  `INSERT INTO order_waybill_job(event_key,request_key,request_hash,root_order_id,order_id,order_no,supplier_id,actor_type,
    actor_id,fulfillment_mode,carrier_id,carrier_code,carrier_name,template_id,sender_name,sender_phone,sender_address)
    VALUES ('key','request','hash',11,11,'ORDER11',0,'admin',42,'full',3,'AA','甲快递','test','name','phone','address')`,
])('refuses managed, refunded, notified, delegated and split shipments after %s', async change => {
  const body = await edit();
  await f.exec(change);
  const before = await snapshot();
  expect((await request()).status).toBe(404);
  expect((await request(body)).status).toBe(404);
  expect(await snapshot()).toEqual(before);
});

it.each([
  ["UPDATE store_order SET remark='changed'", 409], ['UPDATE store_order_cart_info SET cart_num=cart_num', 409],
  ["UPDATE express_company SET code='BC' WHERE id=5", 409], ["UPDATE express_company SET code='AA' WHERE id=5", 503],
  ["INSERT INTO system_config(menu_name,value) VALUES ('logistics_type','2')", 503],
])('checks current row and carrier versions and local tracking configuration after %s', async (change, code) => {
  const body = await edit();
  await f.exec(change);
  const before = await snapshot();
  expect((await request(body)).status).toBe(code);
  expect(await snapshot()).toEqual(before);
});

it('denies even historical store assignments and fails closed with an incomplete provider schema', async () => {
  const data = await edit();
  await f.exec('CREATE TABLE store_order_fulfillment_assignment(order_id integer,root_order_id integer); INSERT INTO store_order_fulfillment_assignment VALUES(20,11)');
  try { expect((await request(data)).status).toBe(404); }
  finally { await f.exec('DROP TABLE store_order_fulfillment_assignment'); }
  await f.exec('ALTER TABLE customer_city_delivery_binding RENAME TO missing_binding');
  try { expect((await request()).status).toBe(503); expect((await request(data)).status).toBe(503); }
  finally { await f.exec('ALTER TABLE missing_binding RENAME TO customer_city_delivery_binding'); }
});

it.each(["UPDATE store_order SET pay_price=50", 'DELETE FROM system_log', 'DELETE FROM store_order_status',
  "UPDATE system_role SET rules='order.manage' WHERE id=8100", 'INSERT INTO store_delivery_order(oid) VALUES (11)'])
('rolls back the package and both audit records on %s', async change => {
  const body = await edit(), before = await snapshot();
  await f.exec('CREATE FUNCTION damage_distribution() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ' + change +
    '; RETURN NEW; END $$; CREATE TRIGGER damage_distribution AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION damage_distribution()');
  try {
    expect([404, 409, 500, ApiErrorCode.ERR_AUTH]).toContain((await request(body)).status);
    expect(await snapshot()).toEqual(before);
    expect(await f.db.select().from(storeDeliveryOrder)).toHaveLength(0);
  } finally { await f.exec('DROP TRIGGER damage_distribution ON system_log; DROP FUNCTION damage_distribution()'); }
});

async function supplierFixture() {
  await f.db.insert(systemSupplier).values([{ id: 7, supplierName: 'PRIVATE supplier', phone: '13900001111' },
    { id: 8, supplierName: 'PRIVATE other' }]);
  await f.db.insert(storeOrder).values({ ...order, id: 15, orderId: 'SORDER15', supplierId: 7 });
  await f.db.insert(storeOrderCartInfo).values({ ...line, oid: 15, cartId: '105', type: 2, relationId: 7,
    cartInfo: JSON.stringify({ uid: 21, oid: 15, productInfo: { id: 71, supplier_id: 7, relation_id: 7 } }) });
  const opened = await request(undefined, supplierGrant, supplierPath);
  expect(opened, opened.msg).toMatchObject({ status: 200, data: { supplier_id: 7, action: 'supplier/order/distribution/15',
    order_id: 'SORDER15', method: 'PUT' } });
  return { ...Object.fromEntries(opened.data.rules.map(r => [r.field, r.value])), delivery_id: 'BB5678', delivery_name: '乙快递' };
}

it('reviews a supplier-owned independent package as a platform actor and reads the result in the same order domain', async () => {
  for (const verb of ['GET', 'HEAD', 'PUT']) expect(requiredAdminPermission(verb, supplierPath)).toBe(supplierAction);
  const data = await supplierFixture(), before = await snapshot();
  expect((await request(data, supplierGrant, supplierPath)).data).toMatchObject({ id: 15, changed: true });
  expect((await request(undefined, supplierView, '/adminapi/supplier/order/express/15?supplier_id=7')).data).toMatchObject({
    expressName: '乙快递', expressCode: 'BB', expressNo: 'BB5678',
  });
  expect((await request(data, supplierGrant, supplierPath)).status).toBe(409);
  Object.assign(before.orders[2], { deliveryName: '乙快递', deliveryCode: 'BB', deliveryId: 'BB5678' });
  const result = await snapshot();
  expect(result).toEqual({ ...before, audit: [expect.objectContaining({ path: '/supplier/order/distribution/:id',
    type: 'supplier_order_distribution', adminId: 8108, action: expect.stringMatching(/^15:5:\d+:7$/u) })],
    history: [expect.objectContaining({ oid: 15, changeType: 'distribution' })] });
});

it('does not borrow self-operated authority, accept supplier overrides or switch the scope of an order', async () => {
  const data = await supplierFixture(), before = await snapshot();
  for (const role of supplierDenied) {
    expect((await request(undefined, role, supplierPath)).status).toBe(ApiErrorCode.ERR_AUTH);
    expect((await request(data, role, supplierPath)).status).toBe(ApiErrorCode.ERR_AUTH);
  }
  expect((await request(undefined, supplierGrant, path)).status).toBe(ApiErrorCode.ERR_AUTH);
  expect((await request(undefined, both, prefix + 'distribution/15')).status).toBe(404);
  expect((await request(undefined, both, '/adminapi/supplier/order/distribution/11')).status).toBe(404);
  expect((await request(undefined, supplierGrant, supplierPath + '?supplier_id=7')).status).toBe(400);
  expect((await request({ ...data, supplier_id: 8 }, supplierGrant, supplierPath)).status).toBe(400);
  expect((await request(data, supplierGrant, supplierPath, { 'X-Supplier-Id': '7' })).status).toBe(400);
  expect((await request(data, both, path)).status).toBe(409);
  expect(await snapshot()).toEqual(before);
});

it.each([
  ["UPDATE system_supplier SET supplier_name='renamed' WHERE id=7", 409],
  ['UPDATE system_supplier SET is_show=0 WHERE id=7', 404], ['UPDATE system_supplier SET is_del=1 WHERE id=7', 404],
  ['UPDATE store_order SET supplier_id=8 WHERE id=15', 404], ['UPDATE store_order SET pid=11 WHERE id=15', 404],
  ['UPDATE store_order_cart_info SET relation_id=0,type=0 WHERE oid=15', 404],
  ['UPDATE store_order_cart_info SET type=0 WHERE oid=15', 404],
  [`UPDATE store_order_cart_info SET cart_info='{"productInfo":{"id":71,"supplier_id":8}}' WHERE oid=15`, 404],
  ["UPDATE system_role SET rules='order.manage' WHERE id=8108", ApiErrorCode.ERR_AUTH],
])('protects supplier ownership and the signed review after %s', async (change, code) => {
  const body = await supplierFixture();
  await f.exec(change);
  const before = await snapshot();
  expect((await request(body, supplierGrant, supplierPath)).status).toBe(code);
  expect(await snapshot()).toEqual(before);
});

it('rolls back if the supplier is disabled by a trigger during revision', async () => {
  const data = await supplierFixture(), before = await snapshot();
  await f.exec(`CREATE FUNCTION hide_supplier() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      UPDATE system_supplier SET is_show=0 WHERE id=7; RETURN NEW; END $$;
    CREATE TRIGGER hide_supplier AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION hide_supplier()`);
  try {
    expect((await request(data, supplierGrant, supplierPath)).status).toBe(404);
    expect(await snapshot()).toEqual(before);
    expect((await request(undefined, supplierGrant, supplierPath)).status).toBe(200);
  } finally { await f.exec('DROP TRIGGER hide_supplier ON system_log; DROP FUNCTION hide_supplier()'); }
});
