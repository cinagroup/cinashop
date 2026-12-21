import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { errorHandler } from '@/middleware/error';
import { storeOrder, storeOrderCartInfo, storeOrderOutbox, storeOrderRefund, storeOrderRefundPayment,
  systemAdmin, systemSupplier, systemMenus, systemRole, systemLog, userBrokerage } from '@/models/schema';
import { supplierapiRoutes } from '@/routes/supplierapi';
import { applyOrderRefund } from '@/services/order/StoreOrderRefundService';
import { SupplierPermissionService } from '@/services/supplier/SupplierPermissionService';
import { createToken, md5 } from '@/utils/jwt';
import { adminRefundEvidenceFixture } from './helpers/adminRefundEvidenceFixture';

let f: Awaited<ReturnType<typeof adminRefundEvidenceFixture>>;
let app: Hono<AppHonoEnv>, id: number;
const base = '/supplierapi/order/no_refund/';
const grant = 'supplier.order.manage,supplier.refund.manage';
const tokens = new Map<number, string>();

beforeEach(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('External I/O forbidden'));
  f = await adminRefundEvidenceFixture(undefined, [userBrokerage, systemLog]);
  const { db } = f;
  await db.insert(systemSupplier).values([{ id: 7, adminId: 71, supplierName: 'synthetic' }, { id: 8, adminId: 81 }]);
  await db.insert(systemMenus).values({ id: 900, type: 4, authType: 2, access: 1, methods: 'GET|PUT', apiUrl: base + ':id' });
  await db.insert(systemRole).values([grant, 'supplier.order.manage', 'supplier.refund.manage', '900', grant].map((rules, i) =>
    ({ id: 72 + i, type: 4, relationId: 7, rules })));
  for (const admin of [72, 73, 74, 75, 76, 81]) {
    await db.insert(systemAdmin).values({ id: admin, account: 'fixture-' + admin, adminType: 4, roles: String(admin),
      level: 1, relationId: admin === 81 ? 8 : 7 });
    tokens.set(admin, (await createToken(admin, 'supplier', md5(''), f.env.APP_KEY)).token);
  }
  await db.update(storeOrder).set({ supplierId: 7 }).where(eq(storeOrder.id, 1));
  await db.update(storeOrderCartInfo).set({ type: 2, relationId: 7, skuUnique: 'qared001' }).where(eq(storeOrderCartInfo.id, 1));
  await f.exec("SELECT setval('store_order_refund_id_seq', 500, true)");
  id = (await applyOrderRefund(f.container, { uid: 11, orderId: 'local_refund_1', applyType: 1, refundReason: '合成申请',
    refundExplain: 'private', cartSelections: [{ cartId: 501, cartNum: 1 }] })).refundId;
  app = new Hono<AppHonoEnv>();
  app.use('*', async (c, next) => { c.set('container', f.container); await next(); });
  app.route('/supplierapi', supplierapiRoutes);
  app.onError(errorHandler);
}, 30000);
afterEach(async () => {
  try { expect(fetch).not.toHaveBeenCalled(); } finally { vi.restoreAllMocks(); await f?.close(); }
}, 30000);

async function request(actor = 72, body?: unknown, suffix = '1') {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (body !== undefined) {
    headers.set('Idempotency-Key', '00000000-1111-4333-8888-000000000001');
    headers.set('X-Refund-Operation-Scope', `v1:supplier:${actor === 81 ? 8 : 7}:${actor}`);
  }
  if (actor) headers.set('Authorization', 'Bearer ' + tokens.get(actor));
  const response = await app.request(base + suffix, { headers, method: body === undefined ? 'GET' : 'PUT',
    body: typeof body === 'string' ? body : JSON.stringify(body) }, f.env);
  expect(response.headers.get('cache-control')).toContain('no-store');
  return response.json<{ status: number; msg: string; data: { order_id: number; refund_id: number; revision: string } }>();
}
async function intent() {
  const result = await request();
  expect(result.status, result.msg).toBe(200);
  expect(result.data).toMatchObject({ order_id: 1, order_no: 'local_refund_1', refund_id: id, action: base + '1', method: 'PUT' });
  expect(JSON.stringify(result.data)).not.toContain('private');
  const { refund_id, revision } = result.data;
  return { refund_id, revision, refuse_reason: '凭证不符' };
}
const held = async () => (await f.db.select().from(storeOrderCartInfo).where(eq(storeOrderCartInfo.id, 1)))[0].refundNum;
const state = async () => ({ held: await held(), statuses: await f.statuses(), financial: await f.snapshot(),
  refund: await f.db.select().from(storeOrderRefund).where(eq(storeOrderRefund.id, id)),
  audit: await f.db.select().from(systemLog), outbox: await f.db.select().from(storeOrderOutbox) });

it('releases the actual hold once and refuses to overwrite a committed decision', async () => {
  const before = await state(), body = await intent();
  expect(before.held).toBe(1);
  expect(await state()).toEqual(before);
  const result = await request(72, body);
  expect(result.status, result.msg).toBe(200);
  const after = await state();
  expect(after.held).toBe(0);
  expect(after.audit).toMatchObject([{ adminId: 72, merchantId: 7, type: 'supplier_self_refusal' }]);
  expect(after.outbox).toHaveLength(before.outbox.length + 1);
  expect(after.outbox.some(row => row.eventKey === `order.refund.refused.notice:${id}`)).toBe(true);
  for (const key of ['users', 'bills', 'products', 'skus'] as const) {
    expect(after.financial[key]).toEqual(before.financial[key]);
  }
  expect(after.refund[0]).toMatchObject({ refundType: 3, refuseReason: body.refuse_reason, refundedPrice: '0.00' });
  expect(after.statuses.filter(row => row.changeType === 'refund_n')).toHaveLength(1);
  expect((await request(72, body)).status).toBe(200);
  expect((await request(72, { ...body, refuse_reason: '更改' })).status).not.toBe(200);
  expect(await state()).toEqual(after);
});

it('rolls back refusal, quantity release and audit when the notification cannot be persisted', async () => {
  const body = await intent(), before = await state();
  await f.exec(`CREATE FUNCTION fail_refusal_notice() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'synthetic notice failure'; END $$;
    CREATE TRIGGER fail_refusal_notice BEFORE INSERT ON store_order_outbox FOR EACH ROW EXECUTE FUNCTION fail_refusal_notice()`);
  expect(await request(72, body)).toMatchObject({ status: 500, data: null });
  expect(await state()).toEqual(before);
  await f.exec('DROP TRIGGER fail_refusal_notice ON store_order_outbox');
  expect((await request(72, body)).status).toBe(200);
});

it('blocks cross-tenant, numeric menu, missing grant and cross-actor requests', async () => {
  const body = await intent(), before = await state();
  const [numeric] = await new SupplierPermissionService(f.db).resolveManyRulePermissionKeys(['900']);
  expect(numeric).not.toContain('supplier.refund.manage');
  expect(numeric).toContain('supplier.order.manage');
  for (const actor of [0, 73, 74, 75, 81]) {
    expect((await request(actor)).data).toBeNull();
    expect((await request(actor, body)).data).toBeNull();
  }
  expect((await request(76, body)).status).toBe(409);
  await f.db.update(systemRole).set({ rules: 'supplier.order.manage' }).where(eq(systemRole.id, 72));
  expect((await request(72, body)).data).toBeNull();
  expect(await state()).toEqual(before);
});

it('requires the reviewed application, exact identifiers and a unique valid reason', async () => {
  const body = await intent(), before = await state();
  for (const invalid of [{ refuse_reason: '不符' }, { ...body, order_id: 'another' }, { ...body, refund_order_id: 'wrong' },
    { ...body, supplier_id: 7 }, { ...body, refuse_reason: ' ' }, { ...body, refuse_reason: 'a'.repeat(256) },
    JSON.stringify(body).replace('{', '{"refuse_reason":"other",')]) {
    expect((await request(72, invalid)).status).not.toBe(200);
  }
  for (const suffix of [String(id), '01', '1?supplier_id=8']) expect((await request(72, body, suffix)).status).not.toBe(200);
  expect(await state()).toEqual(before);
  await f.db.update(storeOrderRefund).set({ refundExplain: '变更' }).where(eq(storeOrderRefund.id, id));
  expect((await request(72, body)).status).toBe(409);
  expect(await held()).toBe(1);
});

it('rejects same-number order collisions, foreign lines, another open claim and pending provider work', async () => {
  const body = await intent();
  async function blocked(status = 409) {
    const before = await state();
    expect((await request()).status).toBe(status);
    expect((await request(72, body)).status).toBe(status);
    expect(await state()).toEqual(before);
  }
  await f.db.insert(storeOrder).values({ id, supplierId: 7, uid: 11, orderId: 'unrelated' });
  // The URL names the order only. Never fall back to the claim with the same id.
  const collision = await state();
  expect((await request(72, undefined, String(id))).status).toBe(404);
  expect((await request(72, body, String(id))).status).toBe(404);
  expect(await state()).toEqual(collision);
  await f.db.delete(storeOrder).where(eq(storeOrder.id, id));
  await f.db.update(storeOrderCartInfo).set({ relationId: 8 }).where(eq(storeOrderCartInfo.id, 1));
  await blocked(404);
  await f.db.update(storeOrderCartInfo).set({ relationId: 7 }).where(eq(storeOrderCartInfo.id, 1));
  await f.db.insert(storeOrderRefund).values({ id: 999, storeOrderId: 1, supplierId: 7, uid: 11, refundType: 1 });
  await blocked();
  await f.db.delete(storeOrderRefund).where(eq(storeOrderRefund.id, 999));
  await f.db.insert(storeOrderRefundPayment).values({ refundId: id, storeOrderId: 1, provider: 'wechat', providerStatus: 'UNKNOWN', outRefundNo: 'local' });
  await blocked();
});
