import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { createContainerFromDb } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { storeOrder, storeOrderCartInfo, userBill, storeOrderRefund, storeOrderRefundPayment, user,
  systemAdmin, systemConfig, systemLog, systemMenus, systemRole, systemSupplier } from '@/models/schema';
import { adminapiRoutes } from '@/routes/adminapi';
import { supplierapiRoutes } from '@/routes/supplierapi';
import { requiredSupplierPermissions, SupplierPermissionService } from '@/services/supplier/SupplierPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken, md5 } from '@/utils/jwt';
import { financeMemoryPostgres } from './helpers/financePostgres';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const app = new Hono<AppHonoEnv>();
const env = { APP_KEY: crypto.randomUUID(), UPSTASH_REDIS_URL: '', UPSTASH_REDIS_TOKEN: '' } as Env;
const base = '/supplierapi/order/refund_integral/', path = base + '39';
const grants = ['supplier.order.manage', 'supplier.refund.manage', 'supplier.integral_refund.manage'];
const actors = [71, 72, 73, 74, 75, 76, 77, 81], tokens = new Map<number, string>();
const tables = [storeOrder, storeOrderCartInfo, storeOrderRefund, storeOrderRefundPayment, user,
  userBill, systemLog, systemConfig];
const order = { id: 39, supplierId: 7, uid: 11, paid: 1, payPrice: '10.00', totalNum: 2, orderId: 'order_39', userPhone: 'PRIVATE' };
let f: Awaited<ReturnType<typeof financeMemoryPostgres>>;

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No network'));
  f = await financeMemoryPostgres([...tables, systemRole, systemAdmin, systemSupplier, systemMenus], { namespace: 'public' });
  expect(f.isMemory).toBe(true);
  const container = createContainerFromDb(f.db);
  session.mockReturnValue({ container, close: vi.fn(async () => {}) });
  await f.db.insert(systemRole).values({ id: 900, rules: 'order.view,refund.manage,integral_log.view,supplier_order_integral_refund.manage' });
  await f.db.insert(systemAdmin).values({ id: 900, account: 'synthetic-platform', roles: '900', level: 1 });
  tokens.set(900, (await createToken(900, 'admin', md5(''), env.APP_KEY)).token);
  app.use('*', async (c, next) => { c.set('container', container); await next(); });
  app.onError(errorHandler); app.route('/supplierapi', supplierapiRoutes);
  await f.db.insert(systemSupplier).values([7, 8].map(id => ({ id, adminId: id * 10 + 1, supplierName: 'PRIVATE' + id })));
  await f.db.insert(systemMenus).values(['GET|HEAD', 'PUT'].map((methods, i) => ({
    id: 102 + i, type: 4, access: 1, authType: 2, apiUrl: i ? 'order/refund_integral/:id' : path, methods,
  })));
  await f.db.insert(systemRole).values([grants.join(','), grants.slice(0, 2).join(','), grants.slice(1).join(','), '102,103', '102,' + grants[1], grants.join(',')]
    .map((rules, i) => ({ id: 72 + i, type: 4, rules, relationId: i === 5 ? 8 : 7 })));
  await f.db.insert(systemAdmin).values(actors.map(id => ({ id, adminType: 4, relationId: id === 81 ? 8 : 7,
    roles: String(id), level: 1, account: 'synthetic-' + id })));
  for (const id of actors) tokens.set(id, (await createToken(id, 'supplier', md5(''), env.APP_KEY)).token);
  tokens.set(1, (await createToken(72, 'admin', md5(''), env.APP_KEY)).token);
}, 30000);
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
beforeEach(async () => {
  for (const table of tables) await f.db.delete(table);
  await f.db.update(systemRole).set({ rules: grants.join(',') }).where(eq(systemRole.id, 72));
  await f.db.insert(storeOrder).values({ ...order, payType: 'yue', payTime: 10, useIntegral: '22', deductionPrice: '0.22',
    refundType: 6, refundStatus: 2, refundPrice: '10.00' });
  await f.db.insert(storeOrderCartInfo).values({ id: 27, oid: 39, uid: 11, type: 2, relationId: 7, cartId: '205',
    productId: 70, cartNum: 2, refundNum: 2, cartInfo: JSON.stringify({ uid: 11, oid: 39, product: { id: 70, supplier_id: 7, note: 'PRIVATE' } }) });
  await f.db.insert(storeOrderRefund).values({ id: 77, orderId: 'refund_77', storeOrderId: 39, supplierId: 7, uid: 11,
    applyType: 2, refundPrice: '10.00', refundedPrice: '10.00', refundType: 6, refundedTime: 20, refundNum: 2, remark: 'PRIVATE' });
  await f.db.insert(user).values({ uid: 11, integral: 3, phone: 'PRIVATE', nowMoney: '22.22' });
  await f.db.insert(userBill).values([
    { uid: 11, linkId: '39', category: 'integral', type: 'deduction', eventKey: 'order_integral_deduction', number: '22' },
    { uid: 11, linkId: 'refund_77', pm: 1, category: 'now_money', type: 'pay_product_refund', number: '10' },
  ]);
});
afterEach(() => { expect(fetch).not.toHaveBeenCalled(); });

async function snapshot() {
  const rows = [];
  for (const table of [...tables, systemRole, systemAdmin, systemSupplier]) rows.push(await f.db.select().from(table));
  return rows;
}
async function request(who = 72, url = path, method = 'GET', body?: string, extra: Record<string, string> = {}) {
  const headers = new Headers(extra);
  if (who) headers.set('Authorization', 'Bearer ' + tokens.get(who));
  const result = await app.request(url, { method, body, headers }, env);
  expect(result.headers.get('cache-control')).toContain('private, no-store');
  expect(result.headers.get('referrer-policy')).toBe('no-referrer');
  return result;
}
async function response(res: Response | Promise<Response>) {
  const value = await (await res).json<{ status: number; msg: string; data: { bill_id: number; request_id: string; rules: { field: string; value: unknown }[] } }>();
  expect(JSON.stringify(value)).not.toMatch(/PRIVATE|synthetic-|cart_info|balance|uid|user_phone|authVersion/u);
  return value;
}
async function form(who = 72) {
  const result = await response(request(who));
  expect(result, result.msg).toMatchObject({ status: 200, data: { order_id: 39, order_no: 'order_39',
    supplier_id: 7, use_integral: 22, back_integral: 0, method: 'PUT', action: path, operation_scope: 'v1:supplier:7:' + who } });
  const fields = Object.fromEntries(result.data.rules.map(rule => [rule.field, rule.value]));
  expect(fields).toEqual({ integral: 22, revision: expect.stringMatching(/^[a-f0-9]{64}$/u) });
  return fields;
}
function save(body: unknown, key: string = crypto.randomUUID(), who = 72, url = path, extra: Record<string, string> = {}) {
  return response(request(who, url, 'PUT', typeof body === 'string' ? body : JSON.stringify(body), {
    'Content-Type': 'application/json', 'Idempotency-Key': key, 'X-Refund-Operation-Scope': `v1:supplier:${who === 81 ? 8 : 7}:${who}`, ...extra,
  }));
}

it('requires three grants, preserves numeric menu powers and separates realms, tenants and sessions', async () => {
  for (const method of ['GET', 'HEAD', 'PUT']) expect(requiredSupplierPermissions(method, path)).toEqual(grants);
  expect(requiredSupplierPermissions('POST', path)).toBeNull();
  expect(requiredSupplierPermissions('GET', path + '/edit')).toBeNull();
  const permissions = await new SupplierPermissionService(f.db).permissionsFor({ id: 75, roles: '75', isPrimary: false }, 7);
  expect([...permissions].sort()).toEqual(['supplier.order.manage', 'supplier.order.view']);
  const before = await snapshot(), input = await form();
  for (const who of [73, 74, 75, 76, 77]) {
    expect((await response(request(who))).status).toBe(ApiErrorCode.ERR_AUTH);
    expect((await save(input, undefined, who)).status).toBe(ApiErrorCode.ERR_AUTH);
  }
  for (const who of [0, 1]) expect((await response(request(who))).status).not.toBe(200);
  expect((await response(request(81))).status).toBe(404);
  expect((await save(input, undefined, 81)).status).toBe(404);
  expect((await form(71)).revision).not.toBe(input.revision);
  expect((await save(input, undefined, 71)).status).toBe(409);
  const head = await request(72, path, 'HEAD');
  expect(head.status).toBe(200); expect(await head.text()).toBe('');
  expect(await snapshot()).toEqual(before);
});


it('binds credit and replay to the shop, actor, original order and signed amount', async () => {
  const input = await form(), key = crypto.randomUUID();
  const result = await save(input, key);
  expect(result, result.msg).toMatchObject({ status: 200, data: { order_id: 39, integral: 22, replayed: false } });
  expect(await f.db.select().from(user)).toMatchObject([{ uid: 11, integral: 25, nowMoney: '22.22' }]);
  expect(await f.db.select().from(storeOrder)).toMatchObject([{ backIntegral: '22.00' }]);
  expect(await f.db.select().from(userBill).where(eq(userBill.id, result.data.bill_id))).toMatchObject([
    { uid: 11, linkId: '39', category: 'integral', type: 'pay_product_integral_back', pm: 1, number: '22.00', balance: '25.00' },
  ]);
  expect(await f.db.select().from(systemLog)).toMatchObject([{ adminId: 72, merchantId: 7, type: 'supplier_integral_refund' }]);
  const after = await snapshot();
  expect(await save(input, key)).toMatchObject({ status: 200, data: { bill_id: result.data.bill_id, replayed: true } });
  expect((await save(input, key, 81)).status).toBe(404);
  expect((await save(input, key, 71)).status).toBe(409);
  expect((await save(input)).status).toBe(409);
  expect((await save({ ...input, integral: 1 }, key)).status).toBe(409);
  expect(await snapshot()).toEqual(after);
  await f.db.update(systemRole).set({ rules: 'supplier.order.manage,supplier.refund.manage' }).where(eq(systemRole.id, 72));
  expect((await save(input, key)).status).toBe(ApiErrorCode.ERR_AUTH);
});

it('refuses tenant overrides, invalid input, wrong amounts and stale approvals', async () => {
  const input = await form(), before = await snapshot();
  for (const suffix of ['039', '39?supplier_id=7', '%33%39', '2147483648'])
    expect((await response(request(72, base + suffix))).status).not.toBe(200);
  expect((await save(input, undefined, 72, path, { 'X-Supplier-Id': '7' })).status).toBe(400);
  expect((await save(input, undefined, 72, path, { 'X-Refund-Operation-Scope': 'v1:admin:72' })).status).toBe(412);
  expect((await save({ ...input, uid: 11 })).status).toBe(400);
  expect((await save({ ...input, integral: 23 })).status).toBe(409);
  expect((await save(JSON.stringify(input).replace('{', '{"integral":22,'))).status).toBe(400);
  expect(await snapshot()).toEqual(before);
  await f.db.update(storeOrderRefund).set({ supplierId: 8 });
  expect((await save(input)).status).toBe(409);
  await f.db.update(storeOrderRefund).set({ supplierId: 7 });
  await f.db.update(storeOrderCartInfo).set({ relationId: 8 });
  expect((await save(input)).status).toBe(404);
  expect(await f.db.select().from(systemLog)).toEqual([]);
});

it.each(["UPDATE system_role SET rules='supplier.order.manage' WHERE id=72",
  'UPDATE system_supplier SET is_show=0 WHERE id=7', 'UPDATE system_log SET merchant_id=8',
  'UPDATE store_order_cart_info SET refund_num=1', 'UPDATE "user" SET integral=1'])
('rolls back the whole financial change after %s', async sql => {
  const input = await form(), before = await snapshot();
  await f.exec(`CREATE FUNCTION disrupt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ${sql}; RETURN NEW; END $$;
    CREATE TRIGGER disrupt AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION disrupt()`);
  try {
    expect((await save(input)).status).not.toBe(200);
    expect(await snapshot()).toEqual(before);
  } finally { await f.exec('DROP TRIGGER disrupt ON system_log; DROP FUNCTION disrupt()'); }
});

it.each(['admin', 'supplier'])('credits once when both surfaces have approved the same order and %s submits first', async first => {
  const adminPath = '/adminapi/supplier/order/refund_integral/39';
  const key = crypto.randomUUID();
  const headers = { Authorization: 'Bearer ' + tokens.get(900), 'Content-Type': 'application/json',
    'X-Refund-Operation-Scope': 'v1:admin:900', 'Idempotency-Key': key };
  const adminApp = new Hono<AppHonoEnv>();
  adminApp.use('*', async (c, next) => { c.set('container', createContainerFromDb(f.db)); await next(); });
  adminApp.route('/adminapi', adminapiRoutes);
  adminApp.onError(errorHandler);
  const quote = await response(adminApp.request(adminPath, { headers }, env));
  expect(quote, quote.msg).toMatchObject({ status: 200, data: { supplier_id: 7, use_integral: 22 } });
  const adminInput = Object.fromEntries(quote.data.rules.map(rule => [rule.field, rule.value]));
  const shopInput = await form();
  const adminSubmit = (input = adminInput) => response(adminApp.request(adminPath, { headers, method: 'PUT', body: JSON.stringify(input) }, env));
  expect((await adminSubmit(shopInput)).status).toBe(409);
  expect((await save(adminInput, key)).status).toBe(409);
  const shopSubmit = () => save(shopInput, key);
  const [winner, stale] = first === 'admin' ? [adminSubmit, shopSubmit] : [shopSubmit, adminSubmit];
  const result = await winner();
  expect(result, result.msg).toMatchObject({ status: 200, data: { integral: 22, replayed: false } });
  const before = await snapshot();
  expect((await stale()).status).toBe(409);
  expect(await winner()).toMatchObject({ status: 200, data: { bill_id: result.data.bill_id, replayed: true } });
  expect(await snapshot()).toEqual(before);
  expect(await f.db.select().from(user)).toMatchObject([{ integral: 25 }]);
  expect(await f.db.select().from(systemLog)).toHaveLength(1);
  expect(await f.db.select().from(userBill).where(eq(userBill.type, 'pay_product_integral_back'))).toHaveLength(1);
});
