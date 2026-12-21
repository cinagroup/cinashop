import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { storeOrder, storeOrderCartInfo, storeOrderInvoice, storeOrderPromotions, storeOrderStatus, storeOrderOutbox,
  storeOrderRefund, systemAdmin, systemSupplier, systemLog, systemMenus, systemRole, user, userBill,
  paymentReconciliationAction, paymentReconciliationCase } from '@/models/schema';
import { ROUTINE_PAYMENT_ATTEMPT_SQL } from '@/migrations/routinePaymentAttempt';
import { OrderOutboxService } from '@/services/order/OrderOutboxService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { open } = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: open }));
// PG18 exposes the five NOT NULL attributes again as pg_constraint rows.
// Project just those five duplicate catalog facts in this owned memory fixture.
// Run the production gate (including advisory locks and exact DDL checks) on both shapes.
const catalog = vi.hoisted(() => ({ project: true }));
vi.mock('@/migrations/routinePaymentAttempt', async original => {
  const actual = await original<typeof import('@/migrations/routinePaymentAttempt')>();
  return { ...actual, async assertRoutinePaymentAttemptReady(tx: Parameters<typeof actual.assertRoutinePaymentAttemptReady>[0]) {
    if (!catalog.project || Object.hasOwn(tx, '$client')) return actual.assertRoutinePaymentAttemptReady(tx);
    const execute = async (query: Parameters<typeof tx.execute>[0]) => {
      const rows = await tx.execute(query);
      const row = rows[0];
      if (row?.constraint_count === false) {
        const entries = Object.entries(row.constraints as Record<string, string>);
        expect(entries).toHaveLength(11);
        const expected = ['created_at', 'event_kind', 'order_no', 'payload', 'signature'];
        for (const name of expected) expect(entries).toContainEqual(['routine_payment_attempt_' + name + '_not_null', 'NOT NULL ' + name]);
        row.constraints = Object.fromEntries(entries.filter(([, definition]) => !definition.startsWith('NOT NULL ')));
        row.constraint_count = Object.keys(row.constraints as object).length === 6;
      }
      return rows;
    };
    return actual.assertRoutinePaymentAttemptReady({ execute: execute as typeof tx.execute });
  } };
});
const self = 'order.manage,order_offline.manage', supplier = 'order.manage,supplier_order_offline.manage';
const all = self + ',supplier_order_offline.manage';
const denied = ['order.manage', 'order_offline.manage', 'supplier_order_offline.manage', 'order.manage,7900,7901', all + ',user.view'];
const dispatch = vi.spyOn(OrderOutboxService.prototype, 'dispatchPending').mockRejectedValue(Error('synthetic queue offline'));
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('external access disabled'));
  f = await adminLegacyHttp([storeOrder, storeOrderCartInfo, storeOrderInvoice, storeOrderPromotions, storeOrderStatus,
    storeOrderOutbox, storeOrderRefund, systemSupplier, systemLog, user, userBill, paymentReconciliationAction,
    paymentReconciliationCase], [self, supplier, all, ...denied]);
  open.mockReturnValue(f.session);
  await f.exec(ROUTINE_PAYMENT_ATTEMPT_SQL);
  await f.exec('CREATE UNIQUE INDEX offline_event_key ON store_order_outbox(event_key)');
  await f.db.update(systemAdmin).set({ divisionId: 2 }).where(eq(systemAdmin.id, 8107));
  const menu = { module: 'admin', type: 1, authType: 2, access: 1, methods: 'POST', menuName: '收款' };
  await f.db.insert(systemMenus).values([
    { ...menu, id: 7900, apiUrl: 'order/pay_offline/<id>', uniqueAuth: 'order_offline.manage' },
    { ...menu, id: 7901, apiUrl: 'supplier/order/pay_offline/:id', uniqueAuth: 'supplier_order_offline.manage' },
  ]);
  await f.db.insert(systemSupplier).values({ id: 7, supplierName: '测试供应商', isShow: 1 });
  await f.db.insert(user).values({ uid: 11, account: 'test11', status: 1, integral: 100, nowMoney: '99.00' });
}, 30000);
afterAll(async () => {
  try { expect(fetch).not.toHaveBeenCalled(); }
  finally { vi.restoreAllMocks(); await f?.close(); }
});

async function seed(id: number, supplierId = 0, price = '10.00') {
  await f.db.insert(storeOrder).values({ id, orderId: 'ORDER' + id, unique: 'test' + id, uid: 11, supplierId, payType: 'offline',
    totalNum: 1, cartId: String(id), totalPrice: price, payPrice: price, shippingType: 1, gainIntegral: '2.00' });
  await f.db.insert(storeOrderCartInfo).values({ oid: id, uid: 11, productId: 70, cartId: String(id), cartNum: 1,
    type: supplierId ? 2 : 0, relationId: supplierId, splitSurplusNum: 1, surplusNum: 1, skuUnique: 'sku1', writeTimes: 1,
    writeSurplusTimes: 1, cartInfo: JSON.stringify({ financial_version: 'checkout-line-finance-v1', id: String(id), cart_num: 1,
      sum_price: price, sum_true_price: price, raw_postage_price: '0.00', postage_price: '0.00',
      coupon_price: '0.00', integral_price: '0.00', first_order_price: '0.00', use_integral: '0', integral: 0,
      one_brokerage: '0.00', two_brokerage: '0.00', division_staff_brokerage: '0.00',
      division_agent_brokerage: '0.00', division_brokerage: '0.00', costPrice: '0.00', promotions_true_price: '0.00',
      product: { id: 70, giveIntegral: '2.00', storeName: '测试商品' }, sku: { id: 100, unique: 'sku1', write_times: 1 } }) });
  await f.db.insert(storeOrderInvoice).values({ orderId: id, uid: 11 });
}
const path = (id: number, owner = 0) => '/adminapi/' + (owner ? 'supplier/' : '') + 'order/pay_offline/' + id;
const input = (supplier_id: number) => ({ action: 'preview', supplier_id });
async function post(url: string, role: string | null, body: unknown, headers?: Record<string, string>) {
  const response = await f.request(url, role, 'POST', typeof body === 'string' ? body : JSON.stringify(body), headers);
  return { status: response.status, ...await response.json() as { code: number; msg: string; data: Record<string, unknown> } };
}
async function preview(id: number, owner = 0, role = owner ? supplier : self, amount = '10.00') {
  const result = await post(path(id, owner), role, input(owner));
  expect(result).toMatchObject({ status: 200, data: { id, supplier_id: owner, order_no: 'ORDER' + id, amount } });
  const { id: _, ...data } = result.data;
  return { ...data, action: 'confirm', cash_received: amount !== '0.00', request_id: String(data.request_id) };
}
const submit = (id: number, body: { request_id: string }, owner = 0, role = owner ? supplier : self) =>
  post(path(id, owner), role, body, { 'idempotency-key': body.request_id, 'x-admin-confirmed': 'order-offline' });

it('fails closed on the unadapted PG18 catalog and leaves the order unchanged', async () => {
  await seed(99);
  const body = await preview(99);
  catalog.project = false;
  try { expect(await submit(99, body)).toMatchObject({ status: 503, data: null }); }
  finally { catalog.project = true; }
  expect(await f.db.select().from(storeOrder).where(eq(storeOrder.id, 99))).toMatchObject([{ paid: 0 }]);
  expect(dispatch).not.toHaveBeenCalled();
});

it.each([0, 7])('settles only the selected owner %i and recovers the signed receipt without another dispatch', async owner => {
  const id = 100 + owner;
  await seed(id, owner);
  const body = await preview(id, owner);
  const count = dispatch.mock.calls.length;
  const result = await submit(id, body, owner);
  expect(result).toMatchObject({ status: 200, data: { id, paid: 1, amount: '10.00', replayed: false } });
  expect(await submit(id, body, owner)).toMatchObject({ status: 200, data: { ...result.data, replayed: true } });
  expect(dispatch.mock.calls.length).toBe(count + 1);
  expect((await submit(id, { ...body, request_id: crypto.randomUUID() }, owner)).status).not.toBe(200);
  const changed = { ...body, amount: '99.00' };
  expect((await submit(id, changed, owner)).status).toBe(409);
  expect(dispatch.mock.calls.length).toBe(count + 1);
  expect(await f.db.select().from(storeOrderInvoice).where(eq(storeOrderInvoice.orderId, id))).toMatchObject([{ isPay: 1 }]);
  expect(await f.db.select().from(storeOrderStatus).where(eq(storeOrderStatus.oid, id))).toMatchObject([{
    changeType: 'admin_order_offline', changeMessage: '管理员 ' + (owner ? 8101 : 8100) + ' 确认订单线下收款' }]);
  expect(await f.db.select().from(storeOrderOutbox).where(eq(storeOrderOutbox.aggregateId, id))).toMatchObject([{ status: 'PENDING' }]);
  expect(await f.db.select().from(user)).toMatchObject([{ integral: 100, nowMoney: '99.00' }]);
});

it('rejects menu inheritance, wrong owners, duplicate fields, body overrides and unsigned confirmations', async () => {
  await seed(120);
  await seed(121, 7);
  for (const role of [null, 'customer', ...denied]) {
    for (const owner of [0, 7]) expect((await post(path(owner ? 121 : 120, owner), role, input(owner))).status).not.toBe(200);
  }
  for (const [id, owner, role] of [[120, 0, supplier], [121, 7, self], [120, 7, all], [121, 0, all], [121, 8, all]] as const)
    expect((await post(path(id, owner), role, input(owner))).status).not.toBe(200);
  for (const body of [{ ...input(0), paid: 1 }, { ...input(0), supplier_id: 7 }, '{"action":"preview","supplier_id":0,"supplier_id":0}'])
    expect((await post(path(120), self, body)).status).not.toBe(200);
  const body = await preview(120);
  expect((await post(path(120), self, body)).status).not.toBe(200);
  for (const change of [{ amount: '1.00' }, { order_no: 'OTHER' }, { revision: '0'.repeat(64) }, { cash_received: false },
    { request_id: crypto.randomUUID() }, { pay_type: 'wechat' }, { expires_at: 1 }])
    expect((await submit(120, { ...body, ...change })).status).not.toBe(200);
  expect((await submit(120, body, 0, all)).status).not.toBe(200);
  await f.db.update(storeOrder).set({ remark: 'changed after preview' }).where(eq(storeOrder.id, 120));
  expect((await submit(120, body)).status).toBe(409);
  expect(await f.db.select().from(storeOrder).where(eq(storeOrder.id, 120))).toMatchObject([{ paid: 0 }]);
});

it('stops provider attempts after preview, child orders, stale supplier ownership and post-preview role loss', async () => {
  for (const id of [130, 131, 132, 133, 134]) await seed(id, id === 132 ? 7 : 0);
  const attempt = await preview(130);
  await f.exec("INSERT INTO routine_payment_attempt VALUES ('ORDER130','INITIATION','{}',1,repeat('a',64))");
  expect((await submit(130, attempt)).status).not.toBe(200);
  const child = await preview(131);
  await f.db.update(storeOrder).set({ pid: 131 }).where(eq(storeOrder.id, 134));
  expect((await submit(131, child)).status).not.toBe(200);
  const transfer = await preview(132, 7);
  await f.db.update(storeOrderCartInfo).set({ relationId: 8 }).where(eq(storeOrderCartInfo.oid, 132));
  expect((await submit(132, transfer, 7)).status).not.toBe(200);
  const revoke = await preview(133, 0, all);
  await f.db.update(systemRole).set({ rules: 'order.manage' }).where(eq(systemRole.id, 8102));
  expect((await submit(133, revoke, 0, all)).status).not.toBe(200);
  for (const id of [130, 131, 132, 133, 134]) {
    expect(await f.db.select().from(storeOrder).where(eq(storeOrder.id, id))).toMatchObject([{ paid: 0 }]);
    expect(await f.db.select().from(storeOrderStatus).where(eq(storeOrderStatus.oid, id))).toEqual([]);
  }
});

it('rolls back payment, status, invoice and outbox when the operation log is suppressed', async () => {
  await seed(140);
  const body = await preview(140);
  const count = dispatch.mock.calls.length;
  await f.exec(`CREATE FUNCTION drop_log() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RETURN NULL; END$$;
    CREATE TRIGGER drop_log BEFORE INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION drop_log()`);
  try { expect((await submit(140, body)).status).not.toBe(200); }
  finally { await f.exec('DROP TRIGGER drop_log ON system_log'); }
  expect(dispatch.mock.calls.length).toBe(count);
  expect(await f.db.select().from(storeOrder).where(eq(storeOrder.id, 140))).toMatchObject([{ paid: 0, payTime: 0 }]);
  expect(await f.db.select().from(storeOrderInvoice).where(eq(storeOrderInvoice.orderId, 140))).toMatchObject([{ isPay: 0 }]);
  expect(await f.db.select().from(storeOrderStatus).where(eq(storeOrderStatus.oid, 140))).toEqual([]);
  expect(await f.db.select().from(storeOrderOutbox).where(eq(storeOrderOutbox.aggregateId, 140))).toEqual([]);
});

it('requires an explicit zero acknowledgement and never records a cash transaction for an external callback', async () => {
  await seed(150, 0, '0.00');
  const free = await preview(150, 0, self, '0.00');
  const wrong = { ...free, cash_received: true };
  expect((await submit(150, wrong)).status).not.toBe(200);
  expect(await submit(150, free)).toMatchObject({ status: 200, data: { amount: '0.00', paid: 1 } });
  await seed(151);
  const pending = await preview(151);
  await f.db.insert(paymentReconciliationCase).values({ replayKey: crypto.randomUUID(), provider: 'wechat', profile: 'wechat',
    orderDomain: 'store_order', orderNo: 'ORDER151', expectedAmountCents: 1000, currency: 'CNY', callbackEventId: 121 });
  expect((await submit(151, pending)).status).not.toBe(200);
  expect(await f.db.select().from(storeOrder).where(eq(storeOrder.id, 151))).toMatchObject([{ paid: 0 }]);
  expect(await f.db.select().from(storeOrderOutbox).where(eq(storeOrderOutbox.aggregateId, 151))).toEqual([]);
});

it('refuses filtered evidence even when the fixture owner could read through row security', async () => {
  await seed(160);
  const body = await preview(160);
  await f.exec('ALTER TABLE payment_reconciliation_case ENABLE ROW LEVEL SECURITY');
  try {
    expect((await post(path(160), self, input(0))).status).toBe(503);
    expect((await submit(160, body)).status).toBe(503);
  } finally { await f.exec('ALTER TABLE payment_reconciliation_case DISABLE ROW LEVEL SECURITY'); }
  expect(await f.db.select().from(storeOrder).where(eq(storeOrder.id, 160))).toMatchObject([{ paid: 0 }]);
});
