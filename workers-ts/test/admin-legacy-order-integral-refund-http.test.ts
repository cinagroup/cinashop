import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { storeOrder as order, storeOrderCartInfo as cart, storeOrderRefund as refund, storeOrderRefundPayment as payment,
  systemAdmin, systemLog, systemMenus, systemRole, systemSupplier, user, userBill as bill } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const path = '/adminapi/order/refund_integral/39', supplier = '/adminapi/supplier/order/refund_integral/39';
const ordinary = 'order.view,refund.manage,integral_log.view', grant = 'order_integral_refund.manage', delegated = 'supplier_' + grant;
const full = ordinary + ',' + grant, agency = ordinary + ',' + delegated, both = full + ',' + delegated;
const denied = [both + ',user.view', ordinary, ordinary + ',9411,9412', grant + ',' + delegated,
  both.replace('refund.manage,', ''), both.replace('order.view,', ''), both.replace('integral_log.view,', '')];
const roles = [full, agency, both, ...denied];
const tables = [order, cart, refund, payment, user, bill, systemSupplier, systemLog];
const debit = { uid: 11, linkId: '39', category: 'integral', type: 'deduction', eventKey: 'order_integral_deduction',
  pm: 0, number: '27.00', balance: '80.00', mark: 'PRIVATE' };
const returned = 'pay_product_integral_back';
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No real payments'));
  f = await adminLegacyHttp(tables, roles);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 9 }).where(eq(systemAdmin.id, 8103));
  await f.db.insert(systemMenus).values([grant, delegated].map((uniqueAuth, i) => ({ id: 9411 + i, type: 1,
    access: 1, authType: 2, methods: 'PUT', apiUrl: (i ? supplier : path).slice(10), uniqueAuth })));
}, 30000);
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  for (const table of tables) await f.db.delete(table);
  await f.db.insert(user).values({ uid: 11, integral: 80, nowMoney: '23.45', phone: 'PRIVATE' });
  await f.db.insert(order).values({ id: 39, uid: 11, orderId: 'wx_39', refundStatus: 2, refundType: 6, payType: 'yue',
    paid: 1, payTime: 100, totalNum: 2, payPrice: '10.00', refundPrice: '10.00', useIntegral: '27', deductionPrice: '0.27' });
  await f.db.insert(cart).values({ id: 27, uid: 11, oid: 39, cartId: '205', cartNum: 2, refundNum: 2, productId: 70,
    cartInfo: JSON.stringify({ product: { storeName: 'PRIVATE' }, sku: { price: '5.00' } }) });
  await f.db.insert(refund).values({ id: 77, orderId: 'refund_77', storeOrderId: 39, uid: 11, applyType: 2, refundType: 6,
    refundedTime: 110, refundPrice: '10.00', refundedPrice: '10.00', refundNum: 2, remark: 'PRIVATE' });
  await f.db.insert(bill).values([debit, { uid: 11, linkId: 'refund_77', pm: 1, category: 'now_money',
    type: 'pay_product_refund', number: '10.00', balance: '23.45' }]);
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});

async function snapshot() {
  const rows = [];
  for (const table of [...tables, systemRole]) rows.push(await f.db.select().from(table));
  return rows;
}
type Body = { status: number; msg: string; data: { action: string; request_id: string; operation_scope: string;
  rules: { field: string; value: unknown }[]; bill_id: number } };
async function call(url = path, role: string | null = full, body?: unknown, headers?: Record<string, string>) {
  const res = await f.request(url, role, body === undefined ? 'GET' : 'PUT', typeof body === 'string' ? body : JSON.stringify(body), headers);
  expect(res.headers.get('cache-control')).toContain('no-store');
  const value = await res.json<Body>();
  expect(JSON.stringify(value)).not.toMatch(/PRIVATE|now_money|user_phone|uid|balance|cart_info|provider|CNSR|event_key/u);
  if (value.status !== 200) expect(value.data).toBeNull();
  return value;
}
async function form(url = path, role = full, amount = 27) {
  const before = await snapshot(), result = await call(url, role);
  expect(result, result.msg).toMatchObject({ status: 200, data: { action: url, method: 'PUT', order_id: 39,
    order_no: 'wx_39', use_integral: 27, back_integral: 27 - amount, ...(url === supplier ? { supplier_id: 7 } : {}) } });
  expect(await snapshot()).toEqual(before);
  const body = Object.fromEntries(result.data.rules.map(rule => [rule.field, rule.value]));
  expect(body).toEqual({ integral: amount, revision: expect.stringMatching(/^[a-f0-9]{64}$/u) });
  const headers = { 'Idempotency-Key': result.data.request_id, 'X-Refund-Operation-Scope': result.data.operation_scope };
  return { body, headers, submit: () => call(result.data.action, role, body, headers) };
}
async function delegate() {
  await f.db.insert(systemSupplier).values({ id: 7, supplierName: 'PRIVATE owner' });
  await f.db.update(order).set({ supplierId: 7 });
  await f.db.update(refund).set({ supplierId: 7 });
  await f.db.update(cart).set({ type: 2, relationId: 7, cartInfo: '{"uid":11,"oid":39,"product":{"id":70,"supplier_id":7}}' });
}
async function provider(payType = 'weixin') {
  await f.db.update(order).set({ payType });
  await f.db.delete(bill).where(eq(bill.category, 'now_money'));
  await f.db.insert(payment).values({ storeOrderId: 39, refundId: 77, outRefundNo: 'CNSR77', providerStatus: 'SUCCESS',
    provider: payType === 'weixin' ? 'wechat' : 'alipay', totalAmount: 1000, requestAmount: 1000, providerRefundId: 'PRIVATE' });
}

it('requires separate explicit grants, refund and ledger access, platform scope and a matching actor', async () => {
  const { body, headers } = await form(), before = await snapshot();
  for (const [url, permission] of [[path, grant], [supplier, delegated]]) {
    for (const verb of ['GET', 'HEAD', 'PUT']) expect(requiredAdminPermission(verb, url)).toBe(permission);
    expect(requiredAdminPermission('POST', url)).toBeNull();
    for (const role of [...denied, url === path ? agency : full]) {
      expect((await call(url, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
      expect((await call(url, role, body, { ...headers, 'X-Refund-Operation-Scope': 'v1:admin:' + (8100 + roles.indexOf(role)) })).status,
        role).toBe(ApiErrorCode.ERR_AUTH);
    }
    for (const role of [null, 'customer']) expect((await call(url, role)).status).not.toBe(200);
  }
  expect((await call(supplier, agency)).status).toBe(404);
  expect((await call(path, both, body, headers)).status).toBe(412);
  expect((await call(path, both, body, { ...headers, 'X-Refund-Operation-Scope': 'v1:admin:8102' })).status).toBe(409);
  expect(await snapshot()).toEqual(before);
});

it('returns only uncredited discount points across multiple completed claims and replays the original receipt', async () => {
  await f.db.update(refund).set({ refundNum: 1, refundPrice: '4.00', refundedPrice: '4.00' });
  await f.db.update(bill).set({ number: '4.00' }).where(eq(bill.category, 'now_money'));
  await f.db.insert(refund).values({ id: 78, orderId: 'refund_78', storeOrderId: 39, uid: 11, applyType: 2, refundType: 6,
    refundedTime: 120, refundPrice: '6.00', refundedPrice: '6.00', refundNum: 1 });
  await f.db.insert(bill).values([
    { uid: 11, linkId: 'refund_78', pm: 1, category: 'now_money', type: 'pay_product_refund', number: '6' },
    { uid: 11, linkId: 'refund_77', pm: 1, category: 'integral', type: returned, eventKey: returned, number: '8' },
    { uid: 11, linkId: '39', pm: 1, category: 'integral', type: 'gain', eventKey: 'order_give_integral', number: '99' },
  ]);
  await f.db.update(order).set({ backIntegral: '8' });
  const { body, headers, submit } = await form(path, full, 19);
  const result = await submit();
  expect(result, result.msg).toMatchObject({ status: 200, data: { order_id: 39, integral: 19, replayed: false } });
  expect(await f.db.select().from(user)).toMatchObject([{ uid: 11, integral: 99, nowMoney: '23.45' }]);
  expect(await f.db.select().from(order)).toMatchObject([{ backIntegral: '27.00', refundPrice: '10.00' }]);
  expect(await f.db.select().from(bill).where(eq(bill.id, result.data.bill_id))).toMatchObject([{ uid: 11,
    pm: 1, type: returned, eventKey: returned, number: '19.00', balance: '99.00', linkId: '39' }]);
  expect(await f.db.select().from(systemLog)).toMatchObject([{ type: 'order_integral_refund', method: 'PUT' }]);
  const after = await snapshot();
  expect(await submit()).toMatchObject({ status: 200, data: { bill_id: result.data.bill_id, replayed: true } });
  expect((await call(path, full, { ...body, integral: 27 }, headers)).status).toBe(409);
  expect((await call(path, full, body, { ...headers, 'Idempotency-Key': crypto.randomUUID() })).status).toBe(409);
  expect((await call()).status).toBe(409);
  expect(await snapshot()).toEqual(after);
});

it.each(['alipay', 'weixin'])('checks the independent supplier, every product and %s refund confirmation', async channel => {
  await delegate(); await provider(channel);
  expect((await call()).status).toBe(404);
  const { submit } = await form(supplier, agency);
  const result = await submit();
  expect(result, result.msg).toMatchObject({ status: 200, data: { integral: 27, replayed: false } });
  expect(await submit()).toMatchObject({ status: 200, data: { replayed: true } });
  expect(await f.db.select().from(payment)).toMatchObject([{ providerStatus: 'SUCCESS', requestAmount: 1000 }]);
  expect(await f.db.select().from(user)).toMatchObject([{ integral: 107 }]);
});

it('requires canonical requests, a full fixed amount and a fresh quote', async () => {
  const { body, headers, submit } = await form(), before = await snapshot();
  for (const patch of [{ uid: 77 }, { integral: 0 }, { integral: 1.1 }, { integral: '27' }, { revision: 'bad' }])
    expect((await call(path, full, { ...body, ...patch }, headers)).status).toBe(400);
  expect((await call(path, full, JSON.stringify(body).replace('{', '{"integral":27,'), headers)).status).toBe(400);
  for (const integral of [26, 28]) expect((await call(path, full, { ...body, integral }, headers)).status).toBe(409);
  expect((await call(path, full, body, { ...headers, 'Idempotency-Key': '' })).status).toBe(400);
  expect((await call(path, full, body, { ...headers, 'X-Supplier-Id': '7' })).status).toBe(400);
  for (const suffix of ['039', '39?uid=11', '2147483648']) expect((await call(path.replace('39', suffix))).status).toBe(400);
  expect(await snapshot()).toEqual(before);
  await f.db.update(user).set({ integral: 88 });
  expect((await submit()).status).toBe(409);
});

it.each(['UPDATE store_order SET pid=2', 'UPDATE store_order SET store_id=7', 'UPDATE store_order SET refund_status=3',
  'UPDATE store_order SET pay_integral=3', 'UPDATE store_order SET back_integral=5', 'UPDATE store_order SET use_integral=27.5',
  'UPDATE store_order_cart_info SET refund_num=1', 'UPDATE store_order_refund SET refund_type=3',
  'UPDATE store_order_refund SET uid=55', 'UPDATE store_order_refund SET refunded_price=5', 'DELETE FROM user_bill WHERE pm=0',
  'UPDATE user_bill SET number=26 WHERE pm=0', 'UPDATE user_bill SET status=0', 'UPDATE "user" SET integral=2147483646',
  'UPDATE "user" SET is_del=1'])('fails closed without crediting the member after %s', async sql => {
  await f.exec(sql);
  const before = await snapshot();
  expect([404, 409]).toContain((await call()).status);
  expect(await snapshot()).toEqual(before);
});

it('rejects pending, mismatched or ownerless supplier evidence', async () => {
  await delegate(); await provider();
  const { submit } = await form(supplier, agency);
  await f.db.update(payment).set({ providerStatus: 'PROCESSING' });
  expect((await submit()).status).toBe(409);
  await f.db.update(payment).set({ providerStatus: 'SUCCESS', requestAmount: 500 });
  expect((await call(supplier, agency)).status).toBe(409);
  await f.db.update(payment).set({ requestAmount: 1000 });
  await f.db.update(cart).set({ relationId: 8 });
  expect((await call(supplier, agency)).status).toBe(404);
  expect(await f.db.select().from(systemLog)).toEqual([]);
});

it.each(['UPDATE "user" SET integral=77', "UPDATE user_bill SET number=3 WHERE pm=1", 'UPDATE store_order SET back_integral=0',
  "UPDATE system_role SET rules='order.view' WHERE id=8100", 'DELETE FROM system_log'])
('rolls back credit, bill, receipt and order after %s', async sql => {
  const { submit } = await form(), before = await snapshot();
  await f.exec(`CREATE FUNCTION disrupt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ${sql}; RETURN NEW; END $$;
    CREATE TRIGGER disrupt AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION disrupt()`);
  try {
    expect((await submit()).status).not.toBe(200);
    expect(await snapshot()).toEqual(before);
  } finally { await f.exec('DROP TRIGGER disrupt ON system_log; DROP FUNCTION disrupt()'); }
});

it('authenticates the original bill number on replay even when the requested amount is unchanged', async () => {
  const { submit } = await form();
  const result = await submit();
  expect(result.status).toBe(200);
  const [receipt] = await f.db.select().from(systemLog);
  const fields = receipt.action.split(':');
  fields[3] = String(result.data.bill_id + 1);
  await f.db.update(systemLog).set({ action: fields.join(':') });
  const before = await snapshot();
  expect((await submit()).status).toBe(409);
  expect(await snapshot()).toEqual(before);
});
