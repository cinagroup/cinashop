import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { storeOrder as order, storeOrderCartInfo as cart, storeOrderOutbox as outbox, storeOrderRefund,
  storeOrderRefundPayment, storeOrderStatus, storeOrderWriteoff as record, storeProduct, systemConfig, systemLog,
  systemMenus, systemStore, user, userBill, userBrokerage, memberRight, systemUserLevel, userLevel } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session, probe } = vi.hoisted(() => ({ session: vi.fn(), probe: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
// PGlite cannot commission the native PG16 schema. Keep the real notification writer and settlement.
vi.mock('@/migrations/writeoffNotice', async original => ({
  ...await original<typeof import('@/migrations/writeoffNotice')>(), writeoffNoticeCommissionedTx: probe,
}));
const path = '/adminapi/order/write/form/', grant = 'card_writeoff.manage', manage = 'order.manage';
const full = manage + ',' + grant, numeric = manage + ',9868', other = full + ',product.view';
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('network disabled'));
  f = await adminLegacyHttp([order, cart, record, outbox, storeOrderRefund, storeOrderRefundPayment, storeOrderStatus,
    storeProduct, systemConfig, systemLog, systemStore, user, userBill, userBrokerage, memberRight, systemUserLevel, userLevel],
    [full, grant, manage, numeric, other]);
  session.mockReturnValue(f.session);
  probe.mockResolvedValue(true);
  await f.exec('CREATE UNIQUE INDEX card_notice ON store_order_outbox(event_key)');
  await f.db.insert(systemMenus).values({ id: 9868, type: 1, authType: 2, access: 1, uniqueAuth: grant,
    methods: 'POST', apiUrl: 'order/write/form/:id' });
  await f.db.insert(systemStore).values({ id: 12, name: '门店', isShow: 1, isStore: 1 });
  await f.db.insert(user).values({ uid: 37, status: 1 });
  await f.db.insert(storeProduct).values({ id: 81, storeName: '次卡' });
}, 30000);
afterAll(async () => {
  try { expect(fetch).not.toHaveBeenCalled(); expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length); }
  finally { vi.restoreAllMocks(); await f?.close(); }
});
const code = (id: number) => String(100000000000 + id);
async function seed(id: number) {
  await f.db.insert(order).values({ id, uid: 37, orderId: 'card_' + id, totalNum: 1, shippingType: 2, productType: 4,
    storeId: 12, paid: 1, payTime: 100, payPrice: '16.00', userPhone: '13900000037', verifyCode: code(id) });
  await f.db.insert(cart).values({ id: id + 100, oid: id, cartId: 'c' + id, productId: 81, productType: 4,
    cartNum: 1, uid: 37, writeTimes: 2, writeSurplusTimes: 2, type: 1, relationId: 12,
    cartInfo: JSON.stringify({ sku: { price: '8.00' }, productInfo: { id: 81, store_name: '次卡' }, pin: 'private-pin' }) });
}
type Reply = { status: number; msg: string; data: { version: string; record_id: number } };
const form = async (id: number, role = full) => (await f.request(path + id, role)).json<Reply>();
const submit = async (id: number, body: unknown, key: string = crypto.randomUUID(), role = full) =>
  (await f.request(path + id, role, 'POST', JSON.stringify(body), { 'Idempotency-Key': key })).json<Reply>();
const current = async (id: number) => (await f.db.select().from(order).where(eq(order.id, id)))[0];

it('requires a direct action and management, scopes pickup lines and never discloses codes', async () => {
  await seed(1);
  for (const method of ['GET', 'HEAD', 'POST']) expect(requiredAdminPermission(method, path + '1')).toBe(grant);
  for (const role of [grant, manage, numeric]) expect((await form(1, role)).status).toBe(ApiErrorCode.ERR_AUTH);
  const response = await form(1);
  expect(response).toMatchObject({ status: 200, data: { action: path + '1', method: 'POST',
    items: [{ order_cart_id: 101, remaining: 2, title: '次卡' }] } });
  expect(JSON.stringify(response)).not.toMatch(/100000000001|13900000037|private-pin|verify_code/);
  await f.db.update(cart).set({ relationId: 13 }).where(eq(cart.id, 101));
  expect((await form(1)).status).toBe(404);
  await seed(2);
  await f.db.update(order).set({ supplierId: 7 }).where(eq(order.id, 2));
  expect((await form(2)).status).toBe(404);
  expect(await f.db.select().from(record)).toEqual([]);
});

it('rotates the customer code after a partial use, rejects stale forms and completes exactly once', async () => {
  await seed(3);
  const key = crypto.randomUUID();
  const body = { version: (await form(3)).data.version, code: code(3), order_cart_id: 103, quantity: 1 };
  for (const role of [grant, manage, numeric]) expect((await submit(3, body, key, role)).status).toBe(ApiErrorCode.ERR_AUTH);
  for (const bad of [{ quantity: 0 }, { quantity: 3 }, { code: '123' }, { order_cart_id: false }, { all: true }])
    expect((await submit(3, { ...body, ...bad }, key)).status).toBe(400);
  expect((await submit(3, body, key, other)).status).toBe(409);
  expect((await submit(3, { ...body, code: code(1) }, key)).status).toBe(409);
  const first = await submit(3, body, key);
  expect(first).toMatchObject({ status: 200, data: { completed: false, replayed: false, record_id: expect.any(Number) } });
  const nextCode = (await current(3)).verifyCode;
  expect(nextCode).toMatch(/^\d{12}$/u);
  expect(nextCode).not.toBe(code(3));
  expect(await submit(3, body, key)).toMatchObject({ status: 200, data: { ...first.data, replayed: true } });
  expect((await submit(3, { ...body, code: nextCode })).status).toBe(409);
  const last = { ...body, code: nextCode, version: (await form(3)).data.version };
  const nextKey = crypto.randomUUID();
  expect(await submit(3, last, nextKey)).toMatchObject({ status: 200, data: { completed: true } });
  expect(await submit(3, last, nextKey)).toMatchObject({ status: 200, data: { completed: true, replayed: true } });
  expect(await current(3)).toMatchObject({ status: 2, verifyCode: '' });
  expect(await f.db.select().from(record).where(eq(record.oid, 3))).toMatchObject([1, 2].map(() =>
    ({ adminId: 8100, orderCartId: 103, writeoffNum: 1, writeoffPrice: '8.00' })));
  expect(await f.db.select().from(outbox).where(eq(outbox.aggregateId, 3))).toHaveLength(2);
  expect(await f.db.select().from(storeOrderStatus).where(eq(storeOrderStatus.oid, 3))).toHaveLength(1);
  expect(JSON.stringify(await f.db.select().from(systemLog))).not.toContain(nextCode);
});

it('rolls back a changed quantity, notification and receipt on a late audit mutation', async () => {
  await seed(4);
  const body = { version: (await form(4)).data.version, code: code(4), order_cart_id: 104, quantity: 1 };
  await f.exec(`CREATE FUNCTION adjust_card() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN UPDATE store_order_cart_info SET write_surplus_times=2 WHERE id=104; RETURN NEW; END $$;
    CREATE TRIGGER adjust_card AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION adjust_card()`);
  try {
    expect((await submit(4, body)).status).toBe(409);
    expect(await current(4)).toMatchObject({ status: 0, verifyCode: code(4) });
    expect(await f.db.select().from(record).where(eq(record.oid, 4))).toEqual([]);
    expect(await f.db.select().from(outbox).where(eq(outbox.aggregateId, 4))).toEqual([]);
  } finally { await f.exec('DROP TRIGGER adjust_card ON system_log; DROP FUNCTION adjust_card()'); }
});

it('rejects missing usage records, a pending refund and expired cards even with a current code', async () => {
  await seed(5);
  await f.db.update(cart).set({ writeSurplusTimes: 1 }).where(eq(cart.id, 105));
  expect((await form(5)).status).toBe(409);
  await seed(6);
  const body = { version: (await form(6)).data.version, code: code(6), order_cart_id: 106, quantity: 1 };
  await f.db.insert(storeOrderRefund).values({ storeOrderId: 6, refundType: 4 });
  expect((await submit(6, body)).status).toBe(400);
  await seed(7);
  await f.db.update(cart).set({ writeEnd: 99 }).where(eq(cart.id, 107));
  expect((await form(7)).status).toBe(400);
  for (const id of [5, 6, 7]) expect(await f.db.select().from(record).where(eq(record.oid, id))).toEqual([]);
});
