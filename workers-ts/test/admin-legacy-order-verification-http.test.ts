import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { storeOrder as order, storeOrderCartInfo as cart, storeOrderOutbox as outbox, storeOrderRefund,
  storeOrderRefundPayment, storeOrderStatus, storeOrderWriteoff as record, storeProduct, systemConfig, systemLog,
  systemMenus, systemStore, user, userBill, userBrokerage, memberRight, systemUserLevel, userLevel, systemSupplier,
  deliveryService, supplierFlowingWater as flow, supplierTransactions as trade } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { recordSupplierPayment } from '@/services/supplier/SupplierFinanceService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session, probe } = vi.hoisted(() => ({ session: vi.fn(), probe: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
// PGlite cannot commission the native PG16 schema. Keep the real notification writer and settlement.
vi.mock('@/migrations/writeoffNotice', async original => ({
  ...await original<typeof import('@/migrations/writeoffNotice')>(), writeoffNoticeCommissionedTx: probe,
}));
const path = '/adminapi/order/write_update/', supplier = '/adminapi/supplier/order/write_update/';
const self = 'order_writeoff.manage', managed = 'supplier_order_writeoff.manage', manage = 'order.manage';
const full = [manage, self, managed].join(','), numeric = manage + ',9858,9859,9860,9861';
const scanPlatform = '/adminapi/order/write', scanSupplier = '/adminapi/supplier/order/write';
const scanGrant = 'order_scan.manage,supplier_order_scan.manage', scanner = full + ',' + scanGrant;
const platformScan = manage + ',order_scan.manage', managedScan = manage + ',supplier_order_scan.manage';
const selfOnly = manage + ',' + self, supplierOnly = manage + ',' + managed, cards = full + ',card_writeoff.manage';
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('network disabled'));
  f = await adminLegacyHttp([order, cart, record, outbox, storeOrderRefund, storeOrderRefundPayment, storeOrderStatus,
    storeProduct, systemConfig, systemLog, systemStore, user, userBill, userBrokerage, memberRight, systemUserLevel, userLevel,
    systemSupplier, deliveryService, flow, trade], [full, self, managed, manage, numeric, selfOnly, supplierOnly, cards, scanner, scanGrant, platformScan, managedScan]);
  session.mockReturnValue(f.session);
  probe.mockResolvedValue(true);
  await f.exec(`CREATE UNIQUE INDEX verify_notice ON store_order_outbox(event_key);
    CREATE UNIQUE INDEX verify_flow ON supplier_flowing_water(order_id);
    CREATE UNIQUE INDEX verify_trade ON supplier_transactions(order_id)`);
  await f.db.insert(systemMenus).values([path, supplier].map((p, i) => ({ id: 9858 + i, type: 1, authType: 2, access: 1,
    uniqueAuth: i ? managed : self, methods: 'PUT', apiUrl: p.slice(10) + '<order_id>' })));
  await f.db.insert(systemMenus).values([scanPlatform, scanSupplier].map((p, i) => ({ id: 9860 + i, type: 1, authType: 2,
    access: 1, uniqueAuth: scanGrant.split(',')[i], methods: 'POST', apiUrl: p.slice(10) })));
  await f.db.insert(systemStore).values({ id: 12, name: '门店', isShow: 1, isStore: 1 });
  await f.db.insert(systemSupplier).values({ id: 7, supplierName: '商家', isShow: 1 });
  await f.db.insert(user).values([{ uid: 37, status: 1 }, { uid: 71, status: 1 }]);
  await f.db.insert(storeProduct).values({ id: 81, storeName: '本地商品' });
}, 30000);
afterAll(async () => {
  try { expect(fetch).not.toHaveBeenCalled(); expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length); }
  finally { vi.restoreAllMocks(); await f?.close(); }
});
const code = (id: number) => String(100000000000 + id);
async function seed(id: number, owner = 0, number = 'T-' + id) {
  const [saved] = await f.db.insert(order).values({ id, uid: 37, orderId: number, totalNum: 2, shippingType: 2,
    storeId: 12, supplierId: owner, supplierAllocationStatus: 2, paid: 1, payTime: 100, payType: 'yue',
    totalPrice: '16.00', payPrice: '16.00', userPhone: '13900000037', verifyCode: code(id) }).returning();
  await f.db.insert(cart).values([1, 2].map(i => ({ id: id * 10 + i, oid: id, cartId: 'C' + i, productId: 81,
    cartNum: 1, uid: 37, writeTimes: 1, writeSurplusTimes: 1, type: owner ? 2 : 0, relationId: owner, settlePrice: '5.00',
    cartInfo: JSON.stringify({ sku: { price: '8.00' }, product: { id: 81, storeName: '本地商品' } }) })));
  if (owner) await recordSupplierPayment(f.db, saved, 100);
}
type Reply = { status: number; msg: string; data: { record_ids: number[]; completed: boolean } };
async function submit(url: string, body: unknown, key: string = crypto.randomUUID(), role = full, headers = {}) {
  const response = await f.request(url, role, 'PUT', typeof body === 'string' ? body : JSON.stringify(body),
    { 'Idempotency-Key': key, ...headers });
  expect(response.headers.get('Cache-Control')).toContain('no-store');
  return response.json<Reply>();
}
const current = async (id: number) => (await f.db.select().from(order).where(eq(order.id, id)))[0];
const partial = (id: number) => ({ code: code(id), cart_ids: [{ cart_id: 'C1', cart_num: 1 }] });

it.each([0, 7])('requires separate scope and binds a partial batch and final settlement to %i', async owner => {
  const id = owner ? 12 : 11, prefix = owner ? supplier : path, url = prefix + 'T-' + id;
  const key = crypto.randomUUID(), body = partial(id);
  await seed(id, owner);
  expect(requiredAdminPermission('PUT', url)).toBe(owner ? managed : self);
  for (const role of [manage, numeric, self, managed, owner ? selfOnly : supplierOnly])
    expect((await submit(url, body, key, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
  expect((await submit((owner ? path : supplier) + 'T-' + id, body)).status).toBe(404);
  if (owner) expect((await submit(url, { ...body, supplier_id: 8 })).status).toBe(404);
  const first = await submit(url, body, key);
  expect(first).toMatchObject({ status: 200, data: { order_id: 'T-' + id, completed: false, status: 5,
    replayed: false, record_ids: [expect.any(Number)] } });
  expect(await submit(url, body, key)).toMatchObject({ status: 200, data: { ...first.data, replayed: true } });
  expect((await submit(url, { code: code(id) }, key)).status).toBe(409);
  expect((await submit(url, body)).status).toBe(409);
  const next = (await current(id)).verifyCode;
  expect(next).not.toBe(code(id));
  if (owner) expect(await f.db.select().from(flow)).toMatchObject([{ status: 0, number: '10.00' }]);
  const headers = { 'X-Writeoff-Code': next }, secondKey = crypto.randomUUID();
  const done = await submit(url, undefined, secondKey, full, headers);
  expect(done).toMatchObject({ status: 200, data: { completed: true, status: 2, replayed: false } });
  expect(await submit(url, undefined, secondKey, full, headers)).toMatchObject({ status: 200, data: { replayed: true } });
  expect(await submit(url, body, key)).toMatchObject({ status: 200, data: { completed: false, replayed: true } });
  expect(await current(id)).toMatchObject({ status: 2, verifyCode: '' });
  expect(await f.db.select().from(record).where(eq(record.oid, id)).orderBy(record.id)).toMatchObject([1, 2].map(i =>
    ({ orderCartId: id * 10 + i, writeoffNum: 1, isAdmin: 1, adminId: 8100, writeoffPrice: '8.00', relationId: owner })));
  expect(await f.db.select().from(outbox).where(eq(outbox.aggregateId, id)).orderBy(outbox.id)).toMatchObject([
    { payload: { selection: 'explicit', recordIds: first.data.record_ids } }, { payload: { selection: 'all', recordIds: done.data.record_ids } },
  ]);
  if (owner) {
    expect(await f.db.select().from(flow)).toMatchObject([{ status: 1, number: '10.00' }]);
    expect(await f.db.select().from(trade)).toHaveLength(1);
  }
  expect(JSON.stringify(await f.db.select().from(systemLog))).not.toContain(code(id));
});

it('resolves numeric public numbers exactly and requires matching code and unique row selection', async () => {
  await seed(20);
  await seed(21, 0, '20');
  const url = path + '20', body = partial(21);
  expect((await submit(url, partial(20))).status).toBe(409);
  for (const bad of [undefined, {}, { ...body, cart_ids: [] }, { ...body, cart_ids: null },
    { ...body, items: [] }, { ...body, supplier_id: 0 }, { ...body, code: 123456789123 },
    { ...body, verify_code: code(21) }, { ...body, phpWriteoffSource: 'legacy-verific' },
    { ...body, cart_ids: [{ cart_id: 'C1', cart_num: true }] },
    { ...body, cart_ids: [{ cart_id: 'C1', cart_num: 2 }] },
    { ...body, cart_ids: [...body.cart_ids, { order_cart_id: 211, quantity: 1 }] }])
    expect((await submit(url, bad)).status, JSON.stringify(bad)).toBe(400);
  expect((await submit(url + '?id=21', body)).status).toBe(400);
  expect((await submit(path + '%32%30', body)).status).toBe(400);
  expect(await submit(url, { verify_code: code(21), items: [{ order_cart_id: 211, quantity: 1 }, { id: 212, quantity: 1 }] }))
    .toMatchObject({ status: 200, data: { order_id: '20', record_ids: [expect.any(Number), expect.any(Number)] } });
  expect((await current(20)).status).toBe(0);
});

it('checks supplier rider scope, card grants, mixed snapshots and refunds before consuming any code', async () => {
  await seed(30, 7);
  await f.db.update(order).set({ shippingType: 1, deliveryType: 'send', status: 1, storeId: 0, deliveryUid: 71 }).where(eq(order.id, 30));
  await f.db.insert(deliveryService).values({ id: 71, uid: 71, type: 2, relationId: 8, status: 1 });
  expect((await submit(supplier + 'T-30', partial(30))).status).toBe(404);
  await f.db.update(deliveryService).set({ relationId: 7 }).where(eq(deliveryService.id, 71));
  expect((await submit(supplier + 'T-30', partial(30))).status).toBe(200);
  await seed(31);
  await f.db.update(cart).set({ productType: 4 }).where(eq(cart.oid, 31));
  await f.db.update(order).set({ productType: 4 }).where(eq(order.id, 31));
  expect((await submit(path + 'T-31', partial(31))).status).toBe(ApiErrorCode.ERR_AUTH);
  expect((await submit(path + 'T-31', partial(31), crypto.randomUUID(), cards)).status).toBe(200);
  await seed(32);
  await f.db.update(cart).set({ cartInfo: JSON.stringify({ sku: { price: '8.00' }, productInfo: { id: 81, store_name: '卡' },
    product: { id: 71, storeName: '错行' } }) }).where(eq(cart.id, 321));
  expect((await submit(path + 'T-32', partial(32))).status).toBe(404);
  await seed(33);
  await f.db.insert(storeOrderRefund).values({ storeOrderId: 33, refundType: 4 });
  expect((await submit(path + 'T-33', partial(33))).status).toBe(409);
});

it('rolls back final settlement and the batch notification when an audit trigger changes another line', async () => {
  await seed(40, 7);
  await f.exec(`CREATE FUNCTION alter_batch_line() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN UPDATE store_order_cart_info SET cart_num=2 WHERE id=402; RETURN NEW; END $$;
    CREATE TRIGGER alter_batch_line AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION alter_batch_line()`);
  try {
    expect((await submit(supplier + 'T-40', { code: code(40) })).status).toBe(404);
    expect(await current(40)).toMatchObject({ status: 0, verifyCode: code(40) });
    expect(await f.db.select().from(record).where(eq(record.oid, 40))).toEqual([]);
    expect(await f.db.select().from(outbox).where(eq(outbox.aggregateId, 40))).toEqual([]);
    expect(await f.db.select().from(flow).where(eq(flow.linkId, 'T-40'))).toMatchObject([{ status: 0 }]);
  } finally { await f.exec('DROP TRIGGER alter_batch_line ON system_log; DROP FUNCTION alter_batch_line()'); }
});

async function scan(url: string, value: unknown, key: string = crypto.randomUUID(), role = scanner, raw = false) {
  const response = await f.request(url, role, 'POST', raw ? String(value) : JSON.stringify(value), {
    'Content-Type': raw ? 'text/plain' : 'application/json', 'Idempotency-Key': key,
  });
  expect(response.headers.get('Cache-Control')).toContain('no-store');
  return response.json<Reply>();
}

it.each([0, 7])('scans complete orders for scope %i, separately from PUT and without the newer event', async owner => {
  const id = owner ? 52 : 51, url = owner ? scanSupplier : scanPlatform, key = crypto.randomUUID();
  await seed(id, owner);
  const value = owner ? { code: code(id), supplier_id: owner } : code(id);
  expect(requiredAdminPermission('POST', url)).toBe(owner ? 'supplier_order_scan.manage' : 'order_scan.manage');
  for (const role of [full, numeric, manage, owner ? platformScan : managedScan, scanGrant])
    expect((await scan(url, value, key, role)).status).toBe(ApiErrorCode.ERR_AUTH);
  expect((await scan(owner ? scanPlatform : scanSupplier, code(id))).status).toBe(404);
  if (owner) expect((await scan(url, { code: code(id), supplier_id: 8 })).status).toBe(404);
  const before = probe.mock.calls.length;
  const result = await scan(url, value, key);
  expect(result).toMatchObject({ status: 200, data: { order_id: 'T-' + id, completed: true, status: 2, replayed: false,
    record_ids: [expect.any(Number), expect.any(Number)] } });
  expect(await current(id)).toMatchObject({ status: 2, verifyCode: '' });
  expect(await scan(url, value, key)).toMatchObject({ status: 200, data: { ...result.data, replayed: true } });
  expect((await scan(url, code(id + 9), key)).status).toBe(409);
  expect((await scan(url, code(id))).status).toBe(404);
  expect(probe.mock.calls).toHaveLength(before);
  expect(await f.db.select().from(outbox).where(eq(outbox.aggregateId, id))).toEqual([]);
  expect(await f.db.select().from(record).where(eq(record.oid, id))).toHaveLength(2);
  expect(await f.db.select().from(storeOrderStatus).where(eq(storeOrderStatus.oid, id))).toHaveLength(1);
  if (owner) expect(await f.db.select().from(flow).where(eq(flow.linkId, 'T-' + id))).toMatchObject([{ status: 1 }]);
  expect(JSON.stringify(await f.db.select().from(systemLog))).not.toContain(code(id));
});

it('rejects ambiguous scans, hidden batch selections, changed identities and already partial orders', async () => {
  await seed(53);
  await seed(54);
  for (const value of [partial(53), { code: code(53), admin_id: 8100 }, { code: code(53), order_id: 'T-54' },
    { code: code(53), phpWriteoffSource: 'legacy-verific' }, '012345', 'member-code', 100000000053])
    expect((await scan(scanPlatform, value)).status).toBe(400);
  await f.db.update(order).set({ verifyCode: code(53) }).where(eq(order.id, 54));
  expect((await scan(scanPlatform, code(53))).status).toBe(404);
  await f.db.update(order).set({ verifyCode: code(54) }).where(eq(order.id, 54));
  expect((await scan(scanPlatform, code(53), crypto.randomUUID(), platformScan, true)).status).toBe(200);
  const key = crypto.randomUUID();
  expect((await submit(path + 'T-54', partial(54), key, scanner)).status).toBe(200);
  const next = (await current(54)).verifyCode;
  expect((await scan(scanPlatform, next, key)).status).toBe(409);
  expect((await scan(scanPlatform, next)).status).toBe(409);
  expect((await current(54)).status).toBe(5);
});

it('rolls back scanned quantities, code, history, and merchant payment on late corruption', async () => {
  await seed(55, 7);
  await f.exec(`CREATE FUNCTION alter_scan_record() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN UPDATE store_order_writeoff SET writeoff_price=0 WHERE oid=55; RETURN NEW; END $$;
    CREATE TRIGGER alter_scan_record AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION alter_scan_record()`);
  try {
    expect((await scan(scanSupplier, code(55))).status).toBe(409);
    expect(await current(55)).toMatchObject({ status: 0, verifyCode: code(55) });
    expect(await f.db.select().from(record).where(eq(record.oid, 55))).toEqual([]);
    expect(await f.db.select().from(storeOrderStatus).where(eq(storeOrderStatus.oid, 55))).toEqual([]);
    expect(await f.db.select().from(flow).where(eq(flow.linkId, 'T-55'))).toMatchObject([{ status: 0 }]);
    expect(await f.db.select().from(cart).where(eq(cart.oid, 55))).toMatchObject([{ writeSurplusTimes: 1 }, { writeSurplusTimes: 1 }]);
  } finally { await f.exec('DROP TRIGGER alter_scan_record ON system_log; DROP FUNCTION alter_scan_record()'); }
});
