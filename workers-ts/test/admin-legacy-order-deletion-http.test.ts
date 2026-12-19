import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { customerCityDeliveryBinding, customerCityDeliveryJob, orderWaybillJob, paymentCallbackEvent, paymentReconciliationCase,
  storeDeliveryOrder, storeOrder as order, storeOrderCartInfo as cart, storeOrderFulfillmentBranch, storeOrderInvoice,
  storeOrderOutbox, storeOrderRefund, storeOrderRefundPayment, storeOrderStatus as history, storeOrderWriteoff, storeCart, storeProduct, storeProductAttrValue,
  systemAdmin, systemLog, systemMenus, systemRole, systemSupplier } from '@/models/schema';
import { cancelStoreOrder } from '@/services/order/StoreOrderCreateService';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { open } = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: open }));

const tables = [storeCart, storeProduct, storeProductAttrValue, order, cart, history, storeOrderInvoice, storeOrderWriteoff, storeOrderRefund, storeOrderRefundPayment,
  storeOrderOutbox, orderWaybillJob, customerCityDeliveryJob, customerCityDeliveryBinding, storeDeliveryOrder,
  storeOrderFulfillmentBranch, paymentCallbackEvent, paymentReconciliationCase, systemSupplier, systemLog];
const grant = 'order_delete.manage', managed = 'supplier_order_delete.manage', manage = 'order.manage';
const primary = manage + ',' + grant, supplier = manage + ',' + managed, full = primary + ',' + managed;
const division = full + ',product.view', merchant = full + ',user.view', menus = manage + ',225,226,893,7901';
const denied = [division, merchant, grant, managed, manage, menus, 'order.view,' + grant + ',' + managed];
const root = '/adminapi/order/', delegated = '/adminapi/supplier/order/';
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('network disabled'));
  f = await adminLegacyHttp(tables, [full, ...denied, primary, supplier]);
  open.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 1 }).where(eq(systemAdmin.id, 8101));
  await f.db.update(systemAdmin).set({ relationId: 1 }).where(eq(systemAdmin.id, 8102));
  const menu = { module: 'admin', type: 1, authType: 2, access: 1, isShow: 0, sort: 0, pid: 581 };
  await f.db.insert(systemMenus).values([
    { ...menu, id: 225, methods: 'DELETE', apiUrl: 'order/del/<id>', menuName: '订单删除' },
    { ...menu, id: 226, methods: 'POST', apiUrl: 'order/dels', menuName: '批量删除订单' },
    { ...menu, id: 893, pid: 5, methods: 'POST', apiUrl: 'order/batch/del_orders', uniqueAuth: 'order-batch-del_orders' },
    { ...menu, id: 7901, methods: 'DELETE', apiUrl: 'supplier/order/del/:id', uniqueAuth: managed },
  ]);
}, 30000);
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(open.mock.calls.length);
});

const orders = () => f.db.select().from(order).orderBy(order.id);
const snapshot = async () => ({
  orders: await orders(), lines: await f.db.select().from(cart).orderBy(cart.id),
  history: await f.db.select().from(history).orderBy(history.id), logs: await f.db.select().from(systemLog).orderBy(systemLog.id),
  jobs: await f.db.select().from(storeOrderOutbox), refunds: await f.db.select().from(storeOrderRefund),
});
let original: Awaited<ReturnType<typeof snapshot>>;
beforeEach(async () => {
  open.mockClear(); f.session.close.mockClear();
  for (const table of tables) await f.db.delete(table);
  await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id, 8100));
  await f.db.insert(systemSupplier).values([{ id: 7, supplierName: 'PRIVATE shop' }, { id: 8, supplierName: 'PRIVATE other' }]);
  for (const [id, supplierId] of [[11, 0], [12, 0], [13, 7], [14, 7], [15, 8]]) {
    await f.db.insert(order).values({ id, supplierId, uid: 21, orderId: 'ORDER' + id, unique: 'unique' + id,
      totalNum: 2, cartId: String(id), addTime: 40, status: -2, isDel: 1, realName: 'PRIVATE', userPhone: '13912345678', payPrice: '19.00' });
    await f.db.insert(cart).values({ oid: id, uid: 21, cartId: String(id), cartNum: 2, splitSurplusNum: 2, surplusNum: 2, productId: 30,
      type: supplierId ? 2 : 0, relationId: supplierId,
      cartInfo: JSON.stringify({ uid: 21, oid: id, productInfo: { id: 30, supplier_id: supplierId }, note: 'PRIVATE' }) });
    await f.db.insert(history).values([
      { oid: id, changeTime: 40, changeType: 'cache_key_create_order', changeMessage: '订单生成' },
      { oid: id, changeTime: 55, changeType: 'cancel', changeMessage: '用户取消订单并恢复占用资源' },
    ]);
  }
  original = await snapshot();
});
type Item = { id: number; version: string };
type Receipt = { count: number; ids: number[]; request_id: string; replayed: boolean };
async function request(path: string, role: string | null = full, method = 'GET', headers: Record<string, string> = {}, body?: unknown) {
  const response = await f.request(path, role, method, typeof body === 'string' ? body : JSON.stringify(body), headers);
  expect(response.headers.get('cache-control')).toContain('no-store');
  const result = await response.json<{ status: number; data: Item & Receipt; msg: string }>();
  if (result.status !== 200) expect(result.data).toBeNull();
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|13912345678|ORDER1\d|store_order|system_log|SELECT /u);
  return result;
}
const preview = (id: number, prefix = root, role: string | null = full) => request(prefix + 'info/' + id + '?action=delete', role);
async function target(id: number, prefix = root, role = full) {
  const result = await preview(id, prefix, role);
  expect(result, result.msg).toMatchObject({ status: 200, data: { id, method: 'DELETE', supplier_id: id < 13 ? 0 : id === 15 ? 8 : 7,
    action: prefix.slice(10) + 'del/' + id, cancelled_at: 55, version: expect.stringMatching(/^[a-f0-9]{64}$/u) } });
  return { id, version: result.data.version };
}
const key = () => ({ 'Idempotency-Key': crypto.randomUUID() });
const single = (item: Item, prefix = root, role = full, headers = key()) =>
  request(prefix + 'del/' + item.id, role, 'DELETE', { ...headers, 'If-Match': '"' + item.version + '"' });
const batch = (items: Item[], path = root + 'dels', headers = key(), role = full) =>
  request(path, role, 'POST', headers, { orders: items });

it('previews only the cancelled order and removes it once without mutating cancellation or buyer evidence', async () => {
  expect((await request(root + 'info/11')).status).toBe(404);
  const item = await target(11, root, primary);
  expect(await snapshot()).toEqual(original);
  const h = key();
  const receipt = await single(item, root, primary, h);
  expect(receipt, receipt.msg).toMatchObject({ status: 200, data: { count: 1, ids: [11], replayed: false, request_id: h['Idempotency-Key'] } });
  expect((await single(item, root, primary, h)).data).toEqual({ ...receipt.data, replayed: true });
  expect((await single(item, root, primary)).status).toBe(404);
  expect((await preview(11)).status).toBe(404);
  const state = await snapshot();
  expect(state).toEqual({ ...original, orders: original.orders.map(row => row.id === 11 ? { ...row, isSystemDel: 1 } : row),
    logs: [expect.objectContaining({ type: 'order_delete', method: 'DELETE', path: '/order/delete/' + h['Idempotency-Key'] })] });
  expect(state.logs[0].action).toMatch(/^ids36:b:[A-Za-z0-9_-]{43}:[A-Za-z0-9_-]{43}$/u);
  expect(JSON.stringify(state.logs)).not.toContain(item.version);
  await f.db.update(order).set({ mark: 'PRIVATE changed' }).where(eq(order.id, 11));
  expect((await single(item, root, primary, h)).status).toBe(409);
});

it('shares both platform bulk paths, binds full targets and orders settlement locks by ID', async () => {
  const a = await target(11), b = await target(12), h = key();
  const race = await Promise.all([batch([b, a], root + 'dels', h), batch([a, b], root + 'batch/del_orders', h)]);
  for (const result of race) expect(result, result.msg).toMatchObject({ status: 200, data: { ids: [11, 12], count: 2 } });
  expect(race.map(item => item.data.replayed).sort()).toEqual([false, true]);
  expect((await batch([a], root + 'dels', h)).status).toBe(409);
  expect((await single(a, root, full, h)).status).toBe(409);
  expect((await snapshot()).logs).toHaveLength(1);
  expect((await orders()).map(row => row.isSystemDel)).toEqual([1, 1, 0, 0, 0]);
});

it('requires verified supplier ownership and never combines two supplier identities', async () => {
  const a = await target(13, delegated, supplier), b = await target(14, delegated, supplier), c = await target(15, delegated, supplier);
  expect((await preview(13)).status).toBe(404);
  expect((await preview(11, delegated)).status).toBe(404);
  expect((await batch([a, c], delegated + 'dels', key(), supplier)).status).toBe(409);
  expect(await snapshot()).toEqual(original);
  expect((await batch([a, b], delegated + 'dels', key(), supplier)).status).toBe(200);
  expect((await single(c, delegated, supplier)).status).toBe(200);
  expect((await orders()).map(row => row.isSystemDel)).toEqual([0, 0, 1, 1, 1]);
});

it('requires live action-specific rights as well as order management, with no legacy menu grant', async () => {
  const permissions = new AdminPermissionService(f.session.container);
  for (const id of ['225', '226', '893', '7901']) {
    const grants = await permissions.resolveRulePermissionKeys(id);
    expect(grants).not.toContain(grant);
    expect(grants).not.toContain(managed);
  }
  for (const prefix of [root, delegated]) {
    const platform = prefix === root, id = platform ? 11 : 13, permission = platform ? grant : managed;
    const item = await target(id, prefix);
    const actions = [[prefix + 'del/' + id, 'DELETE'], [prefix + 'dels', 'POST']];
    if (platform) actions.push([root + 'batch/del_orders', 'POST']);
    for (const [url, method] of actions) {
      expect(requiredAdminPermission(method, url)).toBe(permission);
      for (const verb of ['GET', 'HEAD', 'PUT', method === 'POST' ? 'DELETE' : 'POST'])
        expect(requiredAdminPermission(verb, url)).toBeNull();
    }
    for (const role of [null, 'customer', ...denied, platform ? supplier : primary]) {
      const status = role === null ? ApiErrorCode.ERR_LOGIN : role === merchant || role === 'customer'
        ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
      expect((await preview(id, prefix, role)).status, String(role)).toBe(status);
      for (const [url, method] of actions)
        expect((await request(url, role, method, method === 'POST' ? key() : { ...key(), 'If-Match': '"' + item.version + '"' },
          method === 'POST' ? { orders: [item] } : undefined)).status, url + ' ' + role).toBe(status);
    }
  }
  expect(await snapshot()).toEqual(original);
});

it('rejects ambiguous IDs, implicit bulk selection, mixed scopes and unsupported transport', async () => {
  const a = await target(11);
  const h = { ...key(), 'If-Match': '"' + a.version + '"' };
  for (const id of ['0', '-1', '011', '2147483648', '%31%31', '11?force=1'])
    expect((await request(root + 'del/' + id, full, 'DELETE', h)).status, id).toBe(400);
  for (const headers of [{}, key(), { ...h, 'If-Match': '*' }, { ...h, 'Idempotency-Key': 'bad' }, { ...h, 'X-Store-ID': '0' }])
    expect((await request(root + 'del/11', full, 'DELETE', headers)).status).toBe(400);
  expect((await request(root + 'del/11', full, 'DELETE', h, {})).status).toBe(400);
  expect((await request(root + 'info/11?action=delete&force=1')).status).toBe(400);
  for (const body of [{ ids: [11] }, { orders: [] }, { orders: [a, a] }, { orders: [a], all: true },
    { orders: [{ ...a, supplier_id: 7 }] }, { orders: [{ ...a, id: '11' }] }, { orders: [{ ...a, version: 'bad' }] },
    { orders: Array.from({ length: 21 }, (_, i) => ({ ...a, id: i + 1 })) }, '{"orders":[],"orders":[]}'])
    expect((await request(root + 'dels', full, 'POST', key(), body)).status).toBe(400);
  expect((await batch([a, await target(13, delegated)])).status).toBe(404);
  expect((await single(a, root, primary)).status).toBe(409);
  expect(await snapshot()).toEqual(original);
});

it('preserves active, split, paid, delegated, fulfilled, invoiced and refunded orders including hidden history', async () => {
  for (const patch of [{ paid: 1 }, { status: 0 }, { status: 3, paid: 1 }, { isDel: 0 }, { pid: -1 }, { pid: 11 },
    { supplierAllocationStatus: 1 }, { storeId: 7 }, { merId: 6 }, { divisionId: 1 }, { staffId: 3 }, { tradeNo: 'PRIVATE' },
    { payTime: 41 }, { shippingType: 2 }, { deliveryId: 'PRIVATE' }, { erpId: 6 }, { type: 3 }, { refundStatus: 1 }]) {
    await f.db.update(order).set(patch).where(eq(order.id, 12));
    expect((await preview(12)).status, JSON.stringify(patch)).toBe(404);
    await f.db.update(order).set(original.orders[1]).where(eq(order.id, 12));
  }
  await f.db.update(order).set({ pid: 11 }).where(eq(order.id, 12));
  expect((await preview(11)).status).toBe(404);
  await f.db.update(order).set({ pid: 0 }).where(eq(order.id, 12));
  await f.db.insert(storeOrderInvoice).values({ orderId: 11, isDel: 1 });
  await f.db.insert(storeOrderRefund).values({ storeOrderId: 12, orderId: 'refund', isCancel: 1 });
  await f.db.insert(storeOrderWriteoff).values({ oid: 13 });
  await f.db.update(cart).set({ relationId: 8 }).where(eq(cart.oid, 14));
  await f.db.update(systemSupplier).set({ isShow: 0 }).where(eq(systemSupplier.id, 8));
  for (const id of [11, 12, 13, 14, 15]) expect((await preview(id, id < 13 ? root : delegated)).status, String(id)).toBe(404);
  expect((await snapshot()).logs).toEqual([]);
});

it('rejects changes to any member, including a late payment callback, with no partial deletion', async () => {
  const items = [await target(11), await target(12)];
  await f.db.update(order).set({ mark: 'new' }).where(eq(order.id, 12));
  expect((await batch(items)).status).toBe(409);
  items[1] = await target(12);
  await f.db.update(cart).set({ skuUnique: 'new' }).where(eq(cart.oid, 12));
  expect((await batch(items)).status).toBe(409);
  items[1] = await target(12);
  await f.db.insert(paymentCallbackEvent).values({ orderNo: 'ORDER12', orderDomain: 'store_order', provider: 'wechat',
    profile: 'app', providerEventId: 'synthetic', replayKey: crypto.randomUUID(), payloadHash: 'a'.repeat(64),
    transactionId: 'synthetic', tradeState: 'SUCCESS', amountCents: 1900, currency: 'CNY' });
  const before = await snapshot();
  expect((await batch(items)).status).toBe(404);
  expect((await preview(12)).status).toBe(404);
  expect(await snapshot()).toEqual(before);
  expect(await f.db.select().from(paymentCallbackEvent)).toHaveLength(1);
});

it('requires an intact cancellation timeline, complete cart and readable evidence tables', async () => {
  await f.db.delete(history).where(eq(history.oid, 11));
  await f.db.insert(history).values({ oid: 12, changeType: 'cancel', changeTime: 78 });
  await f.db.delete(cart).where(eq(cart.oid, 13));
  for (const id of [11, 12, 13]) expect((await preview(id, id === 13 ? delegated : root)).status).toBe(404);
  await f.exec('ALTER TABLE store_order_refund ENABLE ROW LEVEL SECURITY');
  try { expect((await preview(14, delegated)).status).toBe(503); }
  finally { await f.exec('ALTER TABLE store_order_refund DISABLE ROW LEVEL SECURITY'); }
  expect((await snapshot()).logs).toEqual([]);
});

it('rolls back a suppressed update, audit failure, tampering or last-moment role loss', async () => {
  const probes: [string, string, string, number][] = [
    ['BEFORE UPDATE', 'store_order', 'IF NEW.id=12 THEN RETURN NULL; END IF; RETURN NEW;', 409],
    ['BEFORE INSERT', 'system_log', 'RETURN NULL;', 500],
    ['BEFORE INSERT', 'system_log', "NEW.action='PRIVATE'; RETURN NEW;", 500],
    ['AFTER INSERT', 'system_log', "UPDATE store_order SET remark='PRIVATE' WHERE id=11; RETURN NEW;", 409],
    ['AFTER INSERT', 'system_log', "UPDATE system_role SET rules='order.manage' WHERE id=8100; RETURN NEW;", ApiErrorCode.ERR_AUTH],
    ['AFTER INSERT', 'system_log', 'INSERT INTO store_order_invoice(order_id) VALUES(12); RETURN NEW;', 409],
  ];
  for (const [timing, table, action, status] of probes) {
    const deferred = timing.startsWith('AFTER');
    await f.exec('CREATE FUNCTION interfere() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN ' + action + ' END$$; CREATE ' +
      (deferred ? 'CONSTRAINT ' : '') + 'TRIGGER interfere_write ' + timing + ' ON ' + table +
      (deferred ? ' DEFERRABLE INITIALLY DEFERRED' : '') + ' FOR EACH ROW EXECUTE FUNCTION interfere()');
    try {
      expect((await batch([await target(11), await target(12)])).status, action).toBe(status);
      expect(await snapshot()).toEqual(original);
      expect(await f.db.select().from(storeOrderInvoice)).toEqual([]);
    } finally { await f.exec('DROP TRIGGER interfere_write ON ' + table + '; DROP FUNCTION interfere()'); }
  }
});

it('runs real unpaid cancellation once and keeps the original order history queryable after platform deletion', async () => {
  await f.db.insert(order).values({ id: 20, uid: 21, orderId: 'wx20', cartId: '320', totalNum: 2, addTime: 42, unique: 'new20' });
  await f.db.insert(history).values({ oid: 20, changeType: 'cache_key_create_order', changeTime: 42, changeMessage: '订单生成' });
  await f.db.insert(storeProduct).values({ id: 30, stock: 4, sales: 2 });
  await f.db.insert(storeProductAttrValue).values({ id: 31, productId: 30, unique: 'sku0031', suk: '默认', stock: 4, sales: 2 });
  await f.db.insert(storeCart).values({ id: 320, uid: 21, productId: 30, isPay: 1, cartNum: 2 });
  await f.db.insert(cart).values({ oid: 20, uid: 21, cartId: '320', cartNum: 2, productId: 30, surplusNum: 2,
    splitSurplusNum: 2, skuUnique: 'sku0031', cartInfo: JSON.stringify({
      financial_version: 'checkout-line-finance-v1', id: '320', cart_num: 2, use_integral: '0',
      product: { id: 30, type: 0, relation_id: 0 }, sku: { id: 31, unique: 'sku0031' },
    }) });
  expect((await preview(20)).status).toBe(404);
  await cancelStoreOrder(f.session.container, { uid: 21, orderId: 'wx20' }, 'delete');
  const inventory = async () => ({
    products: await f.db.select().from(storeProduct), skus: await f.db.select().from(storeProductAttrValue),
    carts: await f.db.select().from(storeCart),
  });
  const released = await inventory();
  expect(released).toMatchObject({ products: [{ stock: 6, sales: 0 }], skus: [{ stock: 6, sales: 0 }], carts: [{ isPay: 0 }] });
  const readHistory = () => request(root + 'status/20');
  const historyBefore = await readHistory();
  expect(historyBefore).toMatchObject({ status: 200, data: [
    { change_type: 'cache_key_create_order' }, { change_type: 'cancel' }, { change_type: 'remove_order' },
  ] });
  const current = await preview(20);
  expect(current).toMatchObject({ status: 200, data: { id: 20, supplier_id: 0 } });
  expect((await single(current.data)).status).toBe(200);
  expect(await inventory()).toEqual(released);
  expect(await readHistory()).toEqual(historyBefore);
  expect((await orders()).find(row => row.id === 20)).toMatchObject({ isDel: 1, isSystemDel: 1, paid: 0, status: -2 });
});

it('refuses historical line sets that could not have passed the unpaid cancellation checks', async () => {
  await f.db.update(cart).set({ isWriteoff: 1 }).where(eq(cart.oid, 11));
  await f.db.update(cart).set({ surplusNum: 0 }).where(eq(cart.oid, 12));
  await f.db.update(order).set({ cartId: '77' }).where(eq(order.id, 13));
  await f.db.update(cart).set({ cartInfo: '{"financial_version":"unknown"}' }).where(eq(cart.oid, 14));
  for (const id of [11, 12, 13, 14]) expect((await preview(id, id > 12 ? delegated : root)).status).toBe(404);
  expect((await snapshot()).logs).toEqual([]);
});
