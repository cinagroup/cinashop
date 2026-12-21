import { withTx } from '@/lib/di';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { customerCityDeliveryBinding, customerCityDeliveryJob, storeDeliveryOrder, storeOrder as order, storeOrderCartInfo as cart,
  storeOrderFulfillmentBranch, storeOrderOutbox, storeOrderRefund, storeOrderRefundPayment, storeOrderStatus as history,
  storeOrderWriteoff, systemAdmin, systemLog, systemMenus, systemRole, systemSupplier, user, userBill, userBrokerage,
  supplierTransactions as trade, supplierFlowingWater as flow, memberRight, systemUserLevel, userLevel, systemConfig } from '@/models/schema';
import { storeOrderInvoiceAllocation } from '@/models/schema/invoice_allocation';
import { storeOrderInvoiceEvidence } from '@/models/schema/invoice_evidence';
import { storeOrderInvoice } from '@/models/schema';
import { allocatePaidOrderBySupplier } from '@/services/order/OrderSupplierAllocationService';
import { recordSupplierPayment } from '@/services/supplier/SupplierFinanceService';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { open } = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: open }));
const tables = [order, cart, history, storeOrderWriteoff, storeOrderRefund, storeOrderRefundPayment, storeOrderOutbox,
  customerCityDeliveryJob, customerCityDeliveryBinding, storeDeliveryOrder, storeOrderFulfillmentBranch, systemSupplier, systemLog,
  user, userBill, userBrokerage, trade, flow, memberRight, systemConfig, systemUserLevel, userLevel, storeOrderInvoice, storeOrderInvoiceEvidence, storeOrderInvoiceAllocation];
const grant = 'order_take.manage', managed = 'supplier_order_take.manage', manage = 'order.manage';
const primary = manage + ',' + grant, supplier = manage + ',' + managed, full = primary + ',' + managed;
const division = full + ',product.view', merchant = full + ',user.view';
const denied = [division, merchant, grant, managed, manage, manage + ',7900,7901',
  'order.view,' + grant + ',' + managed, manage + ',supplier_order_receipt.manage,order_receipt.manage'];
const root = '/adminapi/order/', delegated = '/adminapi/supplier/order/';
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('network disabled'));
  f = await adminLegacyHttp(tables, [full, ...denied, primary, supplier]);
  open.mockReturnValue(f.session);
  await f.exec('CREATE UNIQUE INDEX sfw_order_id_uq ON supplier_flowing_water(order_id);' +
    'CREATE UNIQUE INDEX stx_order_id_uq ON supplier_transactions(order_id)');
  await f.db.update(systemAdmin).set({ divisionId: 1 }).where(eq(systemAdmin.id, 8101));
  await f.db.update(systemAdmin).set({ relationId: 1 }).where(eq(systemAdmin.id, 8102));
  const menu = { module: 'admin', type: 1, authType: 2, access: 1, methods: 'PUT', menuName: '确认收货' };
  await f.db.insert(systemMenus).values([
    { ...menu, id: 7900, apiUrl: 'order/take/<id>', uniqueAuth: grant },
    { ...menu, id: 7901, apiUrl: 'supplier/order/take/:id', uniqueAuth: managed },
  ]);
}, 30000);
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(open.mock.calls.length);
});

const snapshot = async () => ({
  orders: await f.db.select().from(order).orderBy(order.id), lines: await f.db.select().from(cart).orderBy(cart.id),
  history: await f.db.select().from(history).orderBy(history.id), logs: await f.db.select().from(systemLog).orderBy(systemLog.id),
  jobs: await f.db.select().from(storeOrderOutbox), refunds: await f.db.select().from(storeOrderRefund),
  accounts: await f.db.select().from(user).orderBy(user.uid), bills: await f.db.select().from(userBill).orderBy(userBill.id),
  income: await f.db.select().from(userBrokerage), flows: await f.db.select().from(flow).orderBy(flow.id),
  transactions: await f.db.select().from(trade).orderBy(trade.id),
});
let original: Awaited<ReturnType<typeof snapshot>>;

async function seed(id: number, supplierId: number) {
  const [row] = await f.db.insert(order).values({ id, supplierId, uid: 21, orderId: 'ORDER' + id, unique: 'unique' + id,
    totalNum: 2, cartId: String(id), addTime: 40, status: 1, paid: 1, payTime: 50, payType: 'yue', supplierAllocationStatus: 2,
    totalPrice: '18.00', payPrice: '19.00', payPostage: '1.00', gainIntegral: '4.00', spreadUid: 22, oneBrokerage: '1.23',
    deliveryName: '测试快递', deliveryId: 'TRACK' + id, deliveryType: 'express', realName: 'PRIVATE', userPhone: '13912345678' }).returning();
  await f.db.insert(cart).values({ oid: id, uid: 21, cartId: String(id), cartNum: 2,
    splitSurplusNum: 2, surplusNum: 2, productId: 30, settlePrice: '7.00', type: supplierId ? 2 : 0, relationId: supplierId,
    cartInfo: JSON.stringify({ uid: 21, oid: id, productInfo: { id: 30, supplier_id: supplierId }, note: 'PRIVATE' }) });
  await f.db.insert(storeOrderOutbox).values({ eventKey: 'order.paid:' + id, aggregateId: id, eventType: 'order.paid',
    payload: { orderId: id, orderNo: row.orderId }, status: 'COMPLETED', processedTime: 51 });
  await f.db.insert(history).values([
    { oid: id, changeTime: 51, changeType: 'pay_success', changeMessage: '付款完成' },
    { oid: id, changeTime: 55, changeType: 'delivery_goods', changeMessage: '已发货' },
  ]);
  await recordSupplierPayment(f.db, row, 51);
}
beforeEach(async () => {
  open.mockClear(); f.session.close.mockClear();
  for (const table of tables) await f.db.delete(table);
  await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id, 8100));
  await f.db.insert(systemSupplier).values({ id: 7, supplierName: 'PRIVATE shop' });
  await f.db.insert(user).values([{ uid: 21, levelStatus: 1, account: 'buyer' }, { uid: 22, isPromoter: 1, account: 'promoter' }]);
  await f.db.insert(systemConfig).values(['brokerage_func_status', 'order_give_integral', 'order_give_exp']
    .map(menuName => ({ menuName, value: '1', status: 1 })));
  await seed(11, 0);
  await seed(13, 7);
  original = await snapshot();
});

async function request(path: string, role: string | null = full, method = 'GET', headers: Record<string, string> = {}, body?: string) {
  const response = await f.request(path, role, method, body, headers);
  expect(response.headers.get('cache-control')).toContain('no-store');
  const result = await response.json<{ status: number; data: { id: number; version: string; received_at: number }; msg: string }>();
  if (result.status !== 200) expect(result.data).toBeNull();
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|13912345678|ORDER1\d|TRACK|store_order|system_log|SELECT /u);
  return result;
}
const preview = (id: number, prefix = root, role: string | null = full) => request(prefix + 'info/' + id + '?action=take', role);
async function target(id: number, prefix = root, role = full) {
  const result = await preview(id, prefix, role);
  expect(result, result.msg).toMatchObject({ status: 200, data: { id, method: 'PUT', supplier_id: prefix === root ? 0 : 7,
    action: prefix.slice(10) + 'take/' + id, shipped_at: 55, version: expect.stringMatching(/^[a-f0-9]{64}$/u) } });
  return { 'If-Match': '"' + result.data.version + '"', 'Idempotency-Key': crypto.randomUUID() };
}
type Headers = Awaited<ReturnType<typeof target>>;
const take = (id: number, headers: Headers, prefix = root, role: string | null = full) =>
  request(prefix + 'take/' + id, role, 'PUT', headers);

it('settles self-operated purchases once, including product points, spending points, experience and brokerage', async () => {
  const headers = await target(11, root, primary);
  expect(await snapshot()).toEqual(original);
  const result = await take(11, headers, root, primary);
  expect(result, result.msg).toMatchObject({ status: 200, data: { id: 11, status: 2, request_id: headers['Idempotency-Key'], replayed: false } });
  const after = await snapshot();
  expect(after.orders).toEqual([{ ...original.orders[0], status: 2 }, original.orders[1]]);
  expect(after.bills.map(r => [r.eventKey, Number(r.number)])).toEqual([['pay_give_integral', 4], ['order_give_integral', 19], ['order_give_exp', 19]]);
  expect(after.income).toEqual([expect.objectContaining({ uid: 22, number: '1.23', type: 'one_brokerage' })]);
  expect(after.accounts[0]).toMatchObject({ integral: 23, exp: '19.00' });
  expect(after.accounts[1].brokeragePrice).toBe('1.23');
  expect(after.history.slice(-1)).toEqual([expect.objectContaining({ oid: 11, changeType: 'take_delivery', changeTime: result.data.received_at })]);
  expect(after.logs).toEqual([expect.objectContaining({ type: 'order_take', method: 'PUT', path: '/order/take/' + headers['Idempotency-Key'] })]);
  expect(after.jobs).toEqual(original.jobs);
  expect(after.flows).toEqual(original.flows);
  expect((await take(11, headers, root, primary)).data).toEqual({ ...result.data, replayed: true });
  expect((await take(11, { ...headers, 'Idempotency-Key': crypto.randomUUID() }, root, primary)).status).toBe(404);
  expect(await snapshot()).toEqual(after);
});

it('releases exactly the matching supplier payment with shipping, without modifying the paid event', async () => {
  const headers = await target(13, delegated, supplier);
  const result = await take(13, headers, delegated, supplier);
  expect(result, result.msg).toMatchObject({ status: 200, data: { id: 13, status: 2, replayed: false } });
  const after = await snapshot();
  expect(after.flows).toEqual([{ ...original.flows[0], status: 1, number: '15.00', finishTime: result.data.received_at }]);
  expect(after.transactions).toEqual(original.transactions);
  expect(after.jobs).toEqual(original.jobs);
  expect((await take(13, headers, delegated, supplier)).data).toEqual({ ...result.data, replayed: true });
  expect(await snapshot()).toEqual(after);
});

it('requires an explicit confirmation grant for the right domain and never grants one through a print or numeric menu', async () => {
  const permissions = new AdminPermissionService(f.session.container);
  for (const id of ['7900', '7901']) {
    const grants = await permissions.resolveRulePermissionKeys(id);
    expect(grants).not.toContain(grant);
    expect(grants).not.toContain(managed);
  }
  for (const prefix of [root, delegated]) {
    const platform = prefix === root, id = platform ? 11 : 13, path = prefix + 'take/' + id;
    const headers = await target(id, prefix);
    expect(requiredAdminPermission('PUT', path)).toBe(platform ? grant : managed);
    for (const method of ['GET', 'HEAD', 'POST', 'DELETE']) expect(requiredAdminPermission(method, path)).toBeNull();
    for (const role of [null, 'customer', ...denied, platform ? supplier : primary]) {
      const status = role === null ? ApiErrorCode.ERR_LOGIN : role === merchant || role === 'customer'
        ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
      expect((await preview(id, prefix, role)).status, String(role)).toBe(status);
      expect((await take(id, headers, prefix, role)).status, String(role)).toBe(status);
    }
    expect((await take(id, headers, platform ? delegated : root)).status).toBe(404);
  }
  expect(await snapshot()).toEqual(original);
});

it('requires a canonical ID, a version from the same session and one explicit command', async () => {
  const h = await target(11);
  for (const id of ['0', '-1', '011', '2147483648', '%31%31', '11?force=1'])
    expect((await request(root + 'take/' + id, full, 'PUT', h)).status, id).toBe(400);
  for (const headers of [{}, { ...h, 'If-Match': '*' }, { ...h, 'Idempotency-Key': 'bad' }, { ...h, 'X-Store-ID': '0' },
    { ...h, 'X-Supplier-Id': '7' }]) expect((await request(root + 'take/11', full, 'PUT', headers)).status).toBe(400);
  expect((await request(root + 'take/11', full, 'PUT', h, '{}')).status).toBe(400);
  expect((await request(root + 'info/11?action=take&force=1')).status).toBe(400);
  expect((await take(11, h, root, primary)).status).toBe(409);
  expect(await snapshot()).toEqual(original);
});

it('checks payment, active ownership, refund and delivery state again on submit', async () => {
  const h = await target(13, delegated);
  for (const patch of [{ paid: 0 }, { status: 0 }, { status: 3 }, { isDel: 1 }, { isSystemDel: 1 }, { pid: -1 }, { pid: 11 },
    { supplierAllocationStatus: 1 }, { storeId: 7 }, { merId: 6 }, { divisionId: 1 }, { staffId: 3 }, { deliveryType: 'send' },
    { deliveryType: 'city_delivery' }, { deliveryType: 'fictitious' }, { shippingType: 2 }, { deliveryId: '' }, { refundStatus: 1 },
    { refundPrice: '0.01' }, { payPrice: '9.00' }, { payTime: 80 }]) {
    await f.db.update(order).set(patch).where(eq(order.id, 13));
    expect((await preview(13, delegated)).status, JSON.stringify(patch)).toBe(404);
    await f.db.update(order).set(original.orders[1]).where(eq(order.id, 13));
  }
  await f.db.update(systemSupplier).set({ isShow: 0 });
  expect((await take(13, h, delegated)).status).toBe(404);
  await f.db.update(systemSupplier).set({ isShow: 1 });
  await f.db.update(cart).set({ relationId: 8 }).where(eq(cart.oid, 13));
  expect((await preview(13, delegated)).status).toBe(404);
  await f.db.update(cart).set({ relationId: 7 }).where(eq(cart.oid, 13));
  await f.db.insert(storeOrderRefund).values({ storeOrderId: 13, orderId: 'refund' });
  const before = await snapshot();
  expect((await take(13, h, delegated)).status).toBe(404);
  expect(await snapshot()).toEqual(before);
});

it('excludes missing, contradictory, previously settled and unreadable sources', async () => {
  for (const patch of [{ number: '16.00' }, { uid: 22 }, { status: 1 }, { linkId: 'other' }, { isDel: 1 }]) {
    await f.db.update(flow).set(patch);
    expect((await preview(13, delegated)).status).toBe(404);
    await f.db.update(flow).set(original.flows[0]);
  }
  await f.db.delete(trade);
  expect((await preview(13, delegated)).status).toBe(404);
  await f.db.update(storeOrderOutbox).set({ status: 'PENDING' });
  expect((await preview(11)).status).toBe(404);
  await f.db.update(storeOrderOutbox).set({ status: 'COMPLETED' });
  await f.db.insert(userBill).values({ uid: 21, linkId: '11', eventKey: 'pay_give_integral' });
  expect((await preview(11)).status).toBe(404);
  await f.exec('ALTER TABLE store_order_refund ENABLE ROW LEVEL SECURITY');
  try { expect((await preview(11)).status).toBe(503); }
  finally { await f.exec('ALTER TABLE store_order_refund DISABLE ROW LEVEL SECURITY'); }
  expect((await snapshot()).logs).toEqual([]);
});

it('invalidates a preview on configuration or shipment change and refuses altered or reused receipts', async () => {
  const first = await target(11);
  await f.db.update(systemConfig).set({ value: '0' }).where(eq(systemConfig.menuName, 'order_give_exp'));
  expect((await take(11, first)).status).toBe(409);
  const next = await target(11);
  await f.db.update(order).set({ deliveryId: 'changed' }).where(eq(order.id, 11));
  expect((await take(11, next)).status).toBe(409);
  const h = await target(11);
  expect((await take(11, h)).status).toBe(200);
  const other = await target(13, delegated);
  expect((await take(13, { ...other, 'Idempotency-Key': h['Idempotency-Key'] }, delegated)).status).toBe(409);
  await f.db.update(userBill).set({ number: '0.00' });
  const before = await snapshot();
  expect((await take(11, h)).status).toBe(409);
  expect(await snapshot()).toEqual(before);
});

it('confirms only the allocated child of a real mixed supplier allocation and never settles its parent', async () => {
  await f.db.insert(order).values({ id: 20, uid: 21, orderId: 'ORDER20', unique: 'unique20', totalNum: 4, cartId: '61,62',
    paid: 1, payTime: 50, payType: 'yue', supplierAllocationStatus: 1, totalPrice: '36.00', payPrice: '38.00', payPostage: '2.00' });
  await f.db.insert(storeOrderOutbox).values({ eventKey: 'order.paid:20', aggregateId: 20, eventType: 'order.paid',
    payload: { orderId: 20, orderNo: 'ORDER20' }, status: 'COMPLETED', processedTime: 51 });
  for (const supplierId of [0, 7]) {
    await f.db.insert(cart).values({ oid: 20, uid: 21, cartId: supplierId ? '61' : '62', cartNum: 2, splitSurplusNum: 2,
      surplusNum: 2, productId: 30 + supplierId, settlePrice: '7.00', type: supplierId ? 2 : 0, relationId: supplierId,
      cartInfo: JSON.stringify({ uid: 21, productInfo: { id: 30 + supplierId, supplier_id: supplierId } }) });
  }
  const children = await withTx(f.session.container, async tx => {
    const { fulfillmentOrders } = await allocatePaidOrderBySupplier(tx, 20, 'ORDER20', 51);
    for (const child of fulfillmentOrders) {
      await recordSupplierPayment(tx, child, 51);
      await tx.update(order).set({ status: 1, deliveryId: 'TRACK' + child.id, deliveryName: '测试快递',
        deliveryType: 'express' }).where(eq(order.id, child.id));
      await tx.insert(history).values({ oid: child.id, changeTime: 55, changeType: 'delivery_goods', changeMessage: '已发货' });
    }
    return fulfillmentOrders;
  });
  expect(children.map(row => row.supplierId)).toEqual([7, 0]);
  const [shop, self] = children;
  expect((await preview(20)).status).toBe(404);
  expect((await preview(shop.id)).status).toBe(404);
  expect((await preview(self.id, delegated)).status).toBe(404);
  const h = await target(shop.id, delegated);
  const before = await snapshot();
  expect((await take(shop.id, h, delegated)).status).toBe(200);
  const after = await snapshot();
  expect(after.orders).toEqual(before.orders.map(row => row.id === shop.id ? { ...row, status: 2 } : row));
  expect(after.jobs).toEqual(before.jobs);
  expect(after.flows.map(r => [r.linkId, r.status])).toEqual([['ORDER13', 0], [shop.orderId, 1]]);
  expect(after.bills.every(r => r.linkId === String(shop.id))).toBe(true);
  expect((await take(self.id, await target(self.id))).status).toBe(200);
});

it('rolls back settlement, points, commission and audit on suppression, late changes and revoked authority', async () => {
  const probes: [string, string, string, number][] = [
    ['BEFORE UPDATE', 'store_order', 'RETURN NULL;', 409],
    ['BEFORE INSERT', 'user_bill', 'RETURN NULL;', 409],
    ['BEFORE INSERT', 'system_log', 'RETURN NULL;', 500],
    ['AFTER INSERT', 'system_log', "UPDATE system_role SET rules='order.manage' WHERE id=8100; RETURN NEW;", ApiErrorCode.ERR_AUTH],
    ['AFTER INSERT', 'system_log', 'UPDATE "user" SET integral=0 WHERE uid=21; RETURN NEW;', 409],
    ['AFTER INSERT', 'system_log', "UPDATE supplier_flowing_water SET status=0; RETURN NEW;", 409],
    ['AFTER INSERT', 'system_log', 'DELETE FROM user_brokerage; RETURN NEW;', 409],
    ['AFTER INSERT', 'system_log', "INSERT INTO store_order_refund(store_order_id,order_id) VALUES(13,'late'); RETURN NEW;", 409],
  ];
  for (const [timing, table, action, status] of probes) {
    const deferred = timing.startsWith('AFTER');
    await f.exec('CREATE FUNCTION interfere() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN ' + action + ' END$$; CREATE ' +
      (deferred ? 'CONSTRAINT ' : '') + 'TRIGGER interfere_write ' + timing + ' ON ' + table +
      (deferred ? ' DEFERRABLE INITIALLY DEFERRED' : '') + ' FOR EACH ROW EXECUTE FUNCTION interfere()');
    try {
      expect((await take(13, await target(13, delegated), delegated)).status, action).toBe(status);
      expect(await snapshot()).toEqual(original);
    } finally { await f.exec('DROP TRIGGER interfere_write ON ' + table + '; DROP FUNCTION interfere()'); }
  }
});
