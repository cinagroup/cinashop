import { eq, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { createContainerFromDb } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { customerCityDeliveryBinding, customerCityDeliveryJob, orderWaybillJob, paymentCallbackEvent, paymentReconciliationCase,
  storeDeliveryOrder, storeOrder as order, storeOrderCartInfo as cart, storeOrderFulfillmentBranch, storeOrderInvoice,
  storeOrderOutbox, storeOrderRefund, storeOrderRefundPayment, storeOrderStatus as history, storeOrderWriteoff, storeCart, storeProduct, storeProductAttrValue,
  systemAdmin, systemLog, systemMenus, systemRole, systemSupplier } from '@/models/schema';
import { supplierapiRoutes } from '@/routes/supplierapi';
import { lockOrderSettlement } from '@/services/order/OrderBrokerageService';
import { requiredSupplierPermissions, SupplierPermissionService } from '@/services/supplier/SupplierPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken, md5 } from '@/utils/jwt';
import { financeMemoryPostgres } from './helpers/financePostgres';

vi.mock('@/services/order/OrderBrokerageService', async original => {
  const service = await original<typeof import('@/services/order/OrderBrokerageService')>();
  return { ...service, lockOrderSettlement: vi.fn(service.lockOrderSettlement) };
});

const app = new Hono<AppHonoEnv>();
const env = { APP_KEY: crypto.randomUUID(), UPSTASH_REDIS_URL: '', UPSTASH_REDIS_TOKEN: '' } as Env;
const base = '/supplierapi/order/';
const grants = ['supplier.order.manage', 'supplier.order_archive.manage'];
const actors = [71, 72, 73, 74, 75, 81], tokens = new Map<number, string>();
const tables = [storeCart, storeProduct, storeProductAttrValue, order, cart, history, storeOrderInvoice, storeOrderWriteoff, storeOrderRefund, storeOrderRefundPayment,
  storeOrderOutbox, orderWaybillJob, customerCityDeliveryJob, customerCityDeliveryBinding, storeDeliveryOrder,
  storeOrderFulfillmentBranch, paymentCallbackEvent, paymentReconciliationCase, systemLog];
let f: Awaited<ReturnType<typeof financeMemoryPostgres>>;

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No network'));
  f = await financeMemoryPostgres([...tables, systemRole, systemAdmin, systemSupplier, systemMenus], { namespace: 'public' });
  expect(f.isMemory).toBe(true);
  const container = createContainerFromDb(f.db);
  app.use('*', async (c, next) => { c.set('container', container); await next(); });
  app.onError(errorHandler); app.route('/supplierapi', supplierapiRoutes);
  await f.db.insert(systemSupplier).values([7, 8].map(id => ({ id, adminId: id * 10 + 1, supplierName: 'PRIVATE' + id })));
  await f.db.insert(systemMenus).values(['DELETE', 'POST'].map((methods, i) => ({
    id: 102 + i, type: 4, access: 1, authType: 2, apiUrl: i ? 'order/dels' : 'order/del/:id', methods,
  })));
  await f.db.insert(systemRole).values([grants.join(','), grants[0], grants[1], '102,103']
    .map((rules, i) => ({ id: 72 + i, type: 4, rules, relationId: 7 })));
  await f.db.insert(systemAdmin).values(actors.map(id => ({ id, adminType: 4, relationId: id === 81 ? 8 : 7,
    roles: String(id), level: 1, account: 'synthetic-' + id })));
  for (const id of actors) tokens.set(id, (await createToken(id, 'supplier', md5(''), env.APP_KEY)).token);
  tokens.set(1, (await createToken(72, 'admin', md5(''), env.APP_KEY)).token);
}, 30000);
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
beforeEach(async () => {
  for (const table of tables) await f.db.delete(table);
  await f.db.update(systemRole).set({ rules: grants.join(',') }).where(eq(systemRole.id, 72));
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
});
afterEach(() => expect(fetch).not.toHaveBeenCalled());
const orders = () => f.db.select().from(order).orderBy(order.id);
const snapshot = async () => ({
  orders: await orders(), lines: await f.db.select().from(cart).orderBy(cart.id),
  history: await f.db.select().from(history).orderBy(history.id), logs: await f.db.select().from(systemLog).orderBy(systemLog.id),
  jobs: await f.db.select().from(storeOrderOutbox), refunds: await f.db.select().from(storeOrderRefund),
});
type Item = { id: number; version: string };
type Receipt = { count: number; ids: number[]; request_id: string; replayed: boolean };

async function request(path: string, who = 72, method = 'GET', extra: Record<string, string> = {}, body?: unknown) {
  const headers = new Headers(extra);
  if (who) headers.set('Authorization', 'Bearer ' + tokens.get(who));
  if (body !== undefined) headers.set('Content-Type', 'application/json');
  const response = await app.request(base + path, { method, headers, body: typeof body === 'string' ? body : JSON.stringify(body) }, env);
  const result = await response.json<{ status: number; msg: string; data: Item & Receipt }>();
  if (!path.startsWith('list') && !path.startsWith('remark')) {
    expect(response.headers.get('cache-control')).toContain('private, no-store');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    expect(JSON.stringify(result)).not.toMatch(/PRIVATE|13912345678|ORDER1\d|store_order|system_log|SELECT /u);
  }
  return result;
}
const preview = (id: number, who = 72) => request('info/' + id + '?action=delete', who);
async function target(id: number, who = 72) {
  const result = await preview(id, who);
  expect(result, result.msg).toMatchObject({ status: 200, data: { id, method: 'DELETE', supplier_id: who === 81 ? 8 : 7,
    action: base + 'del/' + id, cancelled_at: 55, version: expect.stringMatching(/^[a-f0-9]{64}$/u) } });
  return { id, version: result.data.version };
}
const key = () => ({ 'Idempotency-Key': crypto.randomUUID() });
const single = (item: Item, who = 72, headers = key()) =>
  request('del/' + item.id, who, 'DELETE', { ...headers, 'If-Match': '"' + item.version + '"' });
const batch = (items: Item[], headers = key(), who = 72) => request('dels', who, 'POST', headers, { orders: items });

it('hides only this shop’s rows before pagination and preserves platform, buyer, cancellation and financial history', async () => {
  const original = await snapshot(), item = await target(14), h = key();
  expect(await request('list?limit=1')).toMatchObject({ status: 200, data: { count: 2, list: [{ id: 14 }] } });
  expect(await snapshot()).toEqual(original);
  const result = await single(item, 72, h);
  expect(result, result.msg).toMatchObject({ status: 200, data: { count: 1, ids: [14], request_id: h['Idempotency-Key'], replayed: false } });
  expect((await single(item, 72, h)).data).toEqual({ ...result.data, replayed: true });
  expect((await single(item)).status).toBe(404);
  expect((await preview(14)).status).toBe(404);
  expect((await request('info/14')).status).toBe(404);
  expect((await request('remark/14', 71, 'PUT', {}, { remark: 'hidden' })).status).toBe(404);
  expect(await request('list?limit=1')).toMatchObject({ status: 200, data: { count: 1, list: [{ id: 13 }] } });
  expect(await request('list', 81)).toMatchObject({ status: 200, data: { count: 1, list: [{ id: 15 }] } });
  const after = await snapshot();
  expect(after).toEqual({ ...original, logs: [expect.objectContaining({ adminId: 72, merchantId: 7,
    type: 'supplier_order_archive', method: 'DELETE', path: '/supplierapi/order/del/14/40' })] });
  expect(JSON.stringify(after.logs)).not.toMatch(/PRIVATE|13912345678|ORDER14/u);
  expect(JSON.stringify(after.logs)).not.toContain(item.version);
  await f.db.update(order).set({ paid: 1 }).where(eq(order.id, 14));
  expect((await request('list')).data.count).toBe(2);
  expect((await single(item, 72, h)).status).toBe(404);
});

it('requires explicit manage permissions, maintains menu inheritance, and scopes previews and writes to the live supplier', async () => {
  expect(requiredSupplierPermissions('DELETE', base + 'del/:id')).toEqual(grants);
  expect(requiredSupplierPermissions('POST', base + 'dels')).toEqual(grants);
  expect(requiredSupplierPermissions('PUT', base + 'del/14')).toBeNull();
  expect(requiredSupplierPermissions('GET', base + 'delivery/list')).toEqual(['supplier.order.view', 'supplier.order.manage']);
  const permissions = await new SupplierPermissionService(f.db).permissionsFor({ id: 75, roles: '75', isPrimary: false }, 7);
  expect([...permissions].sort()).toEqual(['supplier.order.manage', 'supplier.order.view']);
  const original = await snapshot(), input = await target(13);
  for (const who of [73, 74, 75]) {
    expect((await preview(13, who)).status).toBe(ApiErrorCode.ERR_AUTH);
    expect((await single(input, who)).status).toBe(ApiErrorCode.ERR_AUTH);
    expect((await batch([input], key(), who)).status).toBe(ApiErrorCode.ERR_AUTH);
  }
  for (const who of [0, 1]) expect((await preview(13, who)).status).not.toBe(200);
  expect((await preview(11)).status).toBe(404);
  expect((await preview(15)).status).toBe(404);
  expect((await single(input, 81)).status).toBe(404);
  expect((await single(input, 71)).status).toBe(409);
  expect((await batch([input, await target(15, 81)])).status).toBe(404);
  expect(await snapshot()).toEqual(original);
});

it('rejects mixed tenants and unavailable IDs before taking any settlement locks', async () => {
  const a = await target(13), b = await target(14), foreign = await target(15, 81);
  const lock = vi.mocked(lockOrderSettlement);
  lock.mockClear();
  for (const other of [foreign, { ...b, id: 11 }, { ...b, id: 999 }])
    expect((await batch([a, other])).status).toBe(404);
  expect(lock).not.toHaveBeenCalled();
  expect((await batch([b, a])).status).toBe(200);
  expect(lock.mock.calls.map(([, id]) => id)).toEqual([13, 14]);
});

it('binds the sorted set, method and key, and rejects stale or altered receipts', async () => {
  const a = await target(13), b = await target(14), h = key();
  expect((await batch([b, { ...a, version: '0'.repeat(64) }])).status).toBe(409);
  expect((await snapshot()).logs).toHaveLength(0);
  expect(await batch([b, a], h)).toMatchObject({ status: 200, data: { ids: [13, 14], replayed: false } });
  expect(await batch([a, b], h)).toMatchObject({ status: 200, data: { ids: [13, 14], replayed: true } });
  expect((await batch([a], h)).status).toBe(409);
  expect((await single(b, 72, h)).status).toBe(409);
  expect((await request('list')).data.count).toBe(0);
  expect((await snapshot()).logs).toHaveLength(2);
  await f.db.update(systemLog).set({ page: 'changed' });
  expect((await batch([a, b], h)).status).toBe(409);
});

it('refuses malformed commands and stale or ineligible orders without leaving markers', async () => {
  const a = await target(13);
  for (const body of [{ orders: [] }, { orders: [a, a] }, { orders: Array(21).fill(a) }, { orders: [a], supplier_id: 7 },
    { orders: [{ ...a, id: '13' }] }, '{"orders":[],"orders":[' + JSON.stringify(a) + ']}'])
    expect((await request('dels', 72, 'POST', key(), body)).status).toBe(400);
  expect((await request('info/13?action=delete&supplier_id=7')).status).toBe(400);
  expect((await request('del/13', 72, 'DELETE', key())).status).toBe(400);
  const headers = { ...key(), 'If-Match': '"' + a.version + '"' };
  expect((await request('del/13', 72, 'DELETE', headers, {})).status).toBe(400);
  expect((await request('del/13', 72, 'DELETE', { ...headers, 'X-Supplier-Id': '7' })).status).toBe(400);
  await f.db.update(order).set({ remark: 'changed' }).where(eq(order.id, 13));
  expect((await single(a)).status).toBe(409);
  await f.db.insert(storeOrderInvoice).values({ orderId: 13, uid: 21 });
  expect((await preview(13)).status).toBe(404);
  await f.db.update(cart).set({ relationId: 8 }).where(eq(cart.oid, 14));
  expect((await preview(14)).status).toBe(404);
  expect((await snapshot()).logs).toHaveLength(0);
});

it('rolls back every marker if a trigger revokes authority or corrupts evidence', async () => {
  const items = [await target(13), await target(14)], before = await snapshot();
  for (const statement of ["UPDATE system_role SET rules='' WHERE id=72", "UPDATE store_order SET paid=1 WHERE id=13",
    "UPDATE system_log SET action='broken' WHERE id=NEW.id"]) {
    await f.exec(`CREATE FUNCTION damage() RETURNS trigger AS $$ BEGIN ${statement}; RETURN NEW; END $$ LANGUAGE plpgsql;
      CREATE TRIGGER damage AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION damage();`);
    try {
      expect([ApiErrorCode.ERR_AUTH, 404, 409]).toContain((await batch(items)).status);
      expect(await snapshot()).toEqual(before);
      expect((await f.db.select().from(systemRole).where(eq(systemRole.id, 72)))[0].rules).toBe(grants.join(','));
    } finally { await f.db.execute(sql`DROP FUNCTION damage() CASCADE`); }
  }
});
