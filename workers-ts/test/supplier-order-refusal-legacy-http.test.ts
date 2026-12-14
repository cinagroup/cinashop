import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { createContainerFromDb, withTx } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { storeOrder, storeOrderCartInfo, storeOrderOutbox, storeOrderRefund, storeOrderRefundPayment, storeOrderStatus,
  systemAdmin, systemConfig, systemLog, systemMenus, systemRole, systemSupplier } from '@/models/schema';
import { supplierapiRoutes } from '@/routes/supplierapi';
import { reserveRefundQuantities } from '@/services/order/RefundQuantityReservation';
import { requiredSupplierPermissions, SupplierPermissionService } from '@/services/supplier/SupplierPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken, md5 } from '@/utils/jwt';
import { financeMemoryPostgres } from './helpers/financePostgres';

const app = new Hono<AppHonoEnv>();
const env = { APP_KEY: crypto.randomUUID(), UPSTASH_REDIS_URL: '', UPSTASH_REDIS_TOKEN: '' } as Env;
const base = '/supplierapi/order/no_refund/', path = base + '39';
const grants = ['supplier.order.manage', 'supplier.refund.manage'];
const actors = [71, 72, 73, 74, 75, 76, 77, 81], tokens = new Map<number, string>();
const tables = [storeOrder, storeOrderCartInfo, storeOrderRefund, storeOrderRefundPayment, storeOrderStatus,
  storeOrderOutbox, systemLog, systemConfig];
const order = { id: 39, supplierId: 7, uid: 11, paid: 1, payPrice: '10.00', totalNum: 2, orderId: 'order_39', userPhone: 'PRIVATE' };
let f: Awaited<ReturnType<typeof financeMemoryPostgres>>;

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No network'));
  f = await financeMemoryPostgres([...tables, systemRole, systemAdmin, systemSupplier, systemMenus], { namespace: 'public' });
  expect(f.isMemory).toBe(true);
  const container = createContainerFromDb(f.db);
  app.use('*', async (c, next) => { c.set('container', container); await next(); });
  app.onError(errorHandler); app.route('/supplierapi', supplierapiRoutes);
  await f.exec('CREATE UNIQUE INDEX synthetic_order_notice ON store_order_outbox(event_key)');
  await f.db.insert(systemSupplier).values([7, 8].map(id => ({ id, adminId: id * 10 + 1, supplierName: 'PRIVATE' + id })));
  await f.db.insert(systemMenus).values(['GET|HEAD', 'PUT'].map((methods, i) => ({
    id: 102 + i, type: 4, access: 1, authType: 2, apiUrl: i ? 'order/no_refund/:id' : path, methods,
  })));
  await f.db.insert(systemRole).values([grants.join(','), ...grants, '102,103', '102,' + grants[1], grants.join(',')]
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
  await f.db.insert(storeOrder).values(order);
  await f.db.insert(storeOrderCartInfo).values({ id: 27, oid: 39, uid: 11, type: 2, relationId: 7, cartId: '205',
    productId: 70, cartNum: 2, cartInfo: JSON.stringify({ uid: 11, oid: 39, product: { id: 70, supplier_id: 7, note: 'PRIVATE' } }) });
  const cartInfo = await withTx(createContainerFromDb(f.db), tx => reserveRefundQuantities(tx, order, [{ cartId: 205, cartNum: 1 }]));
  await f.db.insert(storeOrderRefund).values({ id: 77, orderId: 'refund_77', storeOrderId: 39, supplierId: 7, uid: 11,
    applyType: 2, refundPrice: '5.00', refundNum: 1, refundReason: 'PRIVATE', remark: 'PRIVATE', cartInfo });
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
async function response(res: Promise<Response>) {
  const value = await (await res).json<{ status: number; msg: string; data: { revision: string } }>();
  expect(JSON.stringify(value)).not.toMatch(/PRIVATE|synthetic-|cart_info|supplier_id|user_phone|authVersion/u);
  return value;
}
async function form(who = 72) {
  const result = await response(request(who));
  expect(result, result.msg).toMatchObject({ status: 200, data: { order_id: 39, refund_id: 77, order_no: 'order_39',
    refund_no: 'refund_77', apply_type: 2, refund_num: 1, refund_price: '5.00', action: path, method: 'PUT',
    fields: [{ field: 'refuse_reason', required: true, maxlength: 240 }], operation_scope: 'v1:supplier:7:' + who } });
  expect(result.data.revision).toMatch(/^[0-9a-f]{64}$/u);
  return { refund_id: 77, refuse_reason: '申请凭证不符', revision: result.data.revision };
}
function save(body: unknown, key: string = crypto.randomUUID(), who = 72, url = path, extra: Record<string, string> = {}) {
  return response(request(who, url, 'PUT', typeof body === 'string' ? body : JSON.stringify(body), {
    'Content-Type': 'application/json', 'Idempotency-Key': key, 'X-Refund-Operation-Scope': `v1:supplier:${who === 81 ? 8 : 7}:${who}`, ...extra,
  }));
}

it('requires both grants, preserves numeric menu powers and separates realms, tenants and sessions', async () => {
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

it('rejects ambiguous inputs, order/claim substitution and a stale operation scope', async () => {
  const input = await form(), before = await snapshot();
  for (const url of [path + '?id=39', base + '039', base + '2147483648', base + '%33%39'])
    expect((await response(request(72, url))).status).not.toBe(200);
  expect((await response(request(72, path, 'GET', undefined, { 'X-Supplier-Id': '7' }))).status).toBe(400);
  expect((await response(request(72, base + '77'))).status).toBe(404);
  expect((await save({ ...input, refund_id: 39 })).status).toBe(409);
  expect((await save(input, undefined, 72, path, { 'X-Refund-Operation-Scope': 'v1:admin:72' })).status).toBe(412);
  expect((await save(input, '')).status).toBe(400);
  for (const body of [{ ...input, supplier_id: 7 }, { ...input, refund_id: '77' }, { ...input, refuse_reason: ' 开头' },
    { ...input, refuse_reason: 'x'.repeat(241) }, { ...input, refuse_reason: 'x\u200by' }, JSON.stringify(input).replace('{', '{"refund_id":77,')])
    expect((await save(body)).status).toBe(400);
  expect(await snapshot()).toEqual(before);
});

it('releases the reservation and enqueues one notice, with an actor-bound replay receipt', async () => {
  const input = await form(), key = crypto.randomUUID();
  const result = { order_id: 39, refund_id: 77, outcome: 'refused', replayed: false };
  expect(await save(input, key)).toMatchObject({ status: 200, data: result });
  const after = await snapshot();
  expect(after[0]).toMatchObject([{ supplierId: 7, paid: 1, payPrice: '10.00', refundType: 3, refundStatus: 0 }]);
  expect(after[1]).toMatchObject([{ id: 27, refundNum: 0 }]);
  expect(after[2]).toMatchObject([{ id: 77, refundType: 3, refuseReason: input.refuse_reason }]);
  expect(after[3]).toEqual([]);
  expect(after[4]).toMatchObject([{ oid: 39, changeType: 'refund_n' }]);
  expect(after[5]).toHaveLength(1);
  expect(after[6]).toMatchObject([{ adminId: 72, merchantId: 7, path, type: 'supplier_self_refusal' }]);
  expect(JSON.stringify(after[6])).not.toContain(input.refuse_reason);
  expect(await save(input, key)).toMatchObject({ status: 200, data: { ...result, replayed: true } });
  expect((await save({ ...input, refuse_reason: '改动' }, key)).status).toBe(409);
  expect((await save(input, key, 72, base + '40')).status).toBe(409);
  expect((await save(input)).status).toBe(409);
  expect(await snapshot()).toEqual(after);
  await f.db.update(systemRole).set({ rules: grants[0] }).where(eq(systemRole.id, 72));
  expect((await save(input, key)).status).toBe(ApiErrorCode.ERR_AUTH);
});

it.each([
  'UPDATE store_order_refund SET supplier_id=8', 'UPDATE store_order SET supplier_id=8',
  'UPDATE store_order_cart_info SET relation_id=8', 'UPDATE store_order_cart_info SET refund_num=0',
  'UPDATE store_order SET paid=0', "UPDATE store_order_refund SET refund_price='4.00'",
  "UPDATE store_order_refund SET cart_info='{}'",
  'INSERT INTO store_order_refund(id,store_order_id,uid,supplier_id) VALUES(78,39,11,7)',
  "INSERT INTO store_order_refund_payment(refund_id,store_order_id,provider,out_refund_no,provider_status) VALUES(77,39,'wechat','synthetic','PROCESSING')",
])('fails closed on stale or ambiguous ownership, reservation or money: %s', async change => {
  const input = await form();
  await f.exec(change);
  const before = await snapshot();
  expect([404, 409]).toContain((await save(input)).status);
  expect(await snapshot()).toEqual(before);
});

it.each([
  "UPDATE system_role SET rules='supplier.order.manage' WHERE id=72",
  'DELETE FROM system_log', 'DELETE FROM store_order_outbox', 'DELETE FROM store_order_status',
  "UPDATE store_order_refund SET refund_price='4.00'", 'UPDATE store_order_cart_info SET refund_num=1',
])('rolls back the decision and all its effects on receipt-time drift: %s', async change => {
  const input = await form(), before = await snapshot();
  await f.exec(`CREATE FUNCTION corrupt_receipt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ${change}; RETURN NEW; END $$;
    CREATE TRIGGER corrupt AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION corrupt_receipt()`);
  try {
    expect((await save(input)).status).not.toBe(200);
    expect(await snapshot()).toEqual(before);
  } finally { await f.exec('DROP TRIGGER corrupt ON system_log; DROP FUNCTION corrupt_receipt()'); }
});
