import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { createContainerFromDb } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { INVOICE_EVIDENCE_SQL } from '@/migrations/invoiceEvidence';
import { expressCompany, orderWaybillJob, storeOrder as order, storeOrderCartInfo as cart, storeOrderInvoice,
  storeOrderOutbox as outbox, storeOrderPromotions, storeOrderRefund, storeOrderRefundPayment, storeOrderStatus,
  storeOrderWriteoff, supplierFlowingWater, supplierTransactions, systemAdmin, systemConfig, systemLog, systemMenus,
  systemRole, systemSupplier, user } from '@/models/schema';
import { supplierapiRoutes } from '@/routes/supplierapi';
import { requiredSupplierPermissions } from '@/services/supplier/SupplierPermissionService';
import { createToken, md5 } from '@/utils/jwt';
import { financeMemoryPostgres } from './helpers/financePostgres';

const app = new Hono<AppHonoEnv>();
const env = { APP_KEY: crypto.randomUUID(), UPSTASH_REDIS_URL: '', UPSTASH_REDIS_TOKEN: '' } as Env;
const path = '/supplierapi/order/hand/batch_delivery';
const grants = ['supplier.order.manage', 'supplier.manual_dispatch.manage'];
const tokens = new Map<number, string>();
let f: Awaited<ReturnType<typeof financeMemoryPostgres>>;

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external calls'));
  f = await financeMemoryPostgres([systemAdmin, systemRole, systemMenus, systemSupplier, systemConfig, systemLog, order,
    cart, storeOrderStatus, outbox, storeOrderInvoice, storeOrderPromotions, storeOrderRefund, storeOrderRefundPayment,
    storeOrderWriteoff, supplierFlowingWater, supplierTransactions, orderWaybillJob, expressCompany, user], { namespace: 'public' });
  expect(f.isMemory).toBe(true);
  const container = createContainerFromDb(f.db);
  app.use('*', async (c, next) => { c.set('container', container); await next(); });
  app.onError(errorHandler);
  app.route('/supplierapi', supplierapiRoutes);
  await f.exec(INVOICE_EVIDENCE_SQL);
  await f.exec('CREATE UNIQUE INDEX supplier_manual_notice ON store_order_outbox(event_key)');
  await f.db.insert(systemSupplier).values([7, 8].map(id => ({ id, adminId: id * 10 + 1, supplierName: '商家' + id })));
  await f.db.insert(systemMenus).values({ id: 801, type: 4, access: 1, authType: 2, methods: 'GET', apiUrl: path });
  await f.db.insert(systemRole).values([grants.join(','), ...grants, grants[0] + ',801', '801']
    .map((rules, i) => ({ id: i + 72, type: 4, rules, relationId: 7 })));
  for (const id of [71,72,73,74,75,76,81]) {
    await f.db.insert(systemAdmin).values({ id, adminType: 4, relationId: id === 81 ? 8 : 7,
      roles: String(id), level: 1, account: 'test' + id });
    tokens.set(id, (await createToken(id, 'supplier', md5(''), env.APP_KEY)).token);
  }
  tokens.set(1, (await createToken(72, 'admin', md5(''), env.APP_KEY)).token);
  await f.db.insert(expressCompany).values({ id: 4, name: '合成快递', code: 'LOCAL', isShow: 1, status: 1 });
  for (const id of [21, 22, 23, 24, 25, 26, 27]) {
    const supplierId = id === 23 ? 8 : 7;
    await f.db.insert(order).values({ id, orderId: 'manual_' + id, supplierId, uid: 13, paid: 1, payTime: 101,
      payType: 'yue', shippingType: 1, supplierAllocationStatus: 2, totalNum: 1, userPhone: 'PRIVATE',
      cartId: String(id), payPrice: '10.00', totalPrice: '10.00' });
    await f.db.insert(cart).values({ id, oid: id, uid: 13, cartId: String(id), relationId: supplierId, type: 2,
      productId: 81, cartNum: 1, splitSurplusNum: 1, surplusNum: 1, settlePrice: '9.00',
      cartInfo: JSON.stringify({ id: String(id), uid: 13, oid: id, productInfo: { id: 81, supplier_id: supplierId } }) });
  }
}, 30000);
afterAll(async () => {
  try { expect(fetch).not.toHaveBeenCalled(); }
  finally { await f?.close(); vi.restoreAllMocks(); }
});

async function request(who: number, ids: number[], extra: Record<string,string> = {}, suffix = '') {
  const headers = new Headers({ 'X-Dispatch-Scope': 'v1:supplier:' + (who === 81 ? 8 : 7) + ':' + who,
    'X-Dispatch-Manifest': ids.map(id => id + ':LOCAL:S-' + id).join(','), ...extra });
  if (who) headers.set('Authorization', 'Bearer ' + tokens.get(who));
  const response = await app.request(path + '?ids=' + ids.join(',') + suffix, { headers }, env);
  expect(response.headers.get('cache-control')).toContain('private, no-store');
  const body = await response.json<{ status: number; msg: string; data: { confirmation: string } | null }>();
  expect(JSON.stringify(body)).not.toContain('PRIVATE');
  return { ...body, tag: response.headers.get('etag') };
}

async function preview(ids: number[]) {
  const res = await request(72, ids);
  expect(res, res.msg).toMatchObject({ status: 200, data: { supplier_id: 7, count: ids.length } });
  return { 'If-Match': res.tag!, 'X-Confirm-Dispatch': res.data!.confirmation, 'Idempotency-Key': crypto.randomUUID() };
}

it('requires a real supplier session with both grants and rejects all external ownership selectors', async () => {
  expect(requiredSupplierPermissions('GET', path)).toEqual(grants);
  expect(requiredSupplierPermissions('HEAD', path)).toBeNull();
  expect((await app.request(path, { method: 'HEAD' }, env)).status).toBe(405);
  for (const id of [0,1,73,74,75,76,81]) expect((await request(id, [21])).status).not.toBe(200);
  expect((await request(71, [21])).status).toBe(200);
  expect((await request(72, [21,23])).status).not.toBe(200);
  expect((await request(72, [21], {}, '&supplier_id=7')).status).toBe(400);
  expect((await request(72, [21], { 'X-Supplier-Id': '7' })).status).toBe(400);
  expect((await request(72, [21], { 'X-Dispatch-Scope': 'v1:admin:72' })).status).toBe(412);
  expect(await f.db.select().from(systemLog)).toHaveLength(0);
  expect(await f.db.select().from(outbox)).toHaveLength(0);
});

it('binds the manifest to its operator and exact shop and signs a single replayable receipt', async () => {
  const ids = [22,21], headers = await preview(ids);
  expect((await request(71, ids, headers)).status).toBe(409);
  const saved = await request(72, ids, headers);
  expect(saved, saved.msg).toMatchObject({ status: 200, data: { supplier_id: 7, order_ids: [21,22], idempotent: false } });
  expect(await request(72, [21,22], headers)).toMatchObject({ status: 200, data: { idempotent: true } });
  const logs = await f.db.select().from(systemLog);
  expect(logs).toMatchObject([{ merchantId: 7, adminId: 72, method: 'GET' }]);
  expect(JSON.stringify(logs)).not.toContain('S-21');
  expect(await f.db.select().from(outbox)).toHaveLength(2);
  expect(await f.db.select().from(storeOrderStatus)).toHaveLength(2);
  expect(await f.db.select().from(order).where(eq(order.id, 23))).toMatchObject([{ status: 0, deliveryId: '' }]);
});

it('rolls back dispatch and audit when receipt insertion revokes the subaccount grant', async () => {
  const ids = [24,25], headers = await preview(ids);
  await f.exec(`CREATE FUNCTION revoke_batch() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN UPDATE system_role SET rules='supplier.order.manage' WHERE id=72; RETURN NEW; END $$;
    CREATE TRIGGER revoke_batch AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION revoke_batch()`);
  try { expect((await request(72, ids, headers)).status).not.toBe(200); }
  finally { await f.exec('DROP TRIGGER revoke_batch ON system_log; DROP FUNCTION revoke_batch()'); }
  for (const id of ids) {
    expect(await f.db.select().from(order).where(eq(order.id, id))).toMatchObject([{ status: 0, deliveryId: '' }]);
    expect(await f.db.select().from(outbox).where(eq(outbox.aggregateId, id))).toHaveLength(0);
    expect(await f.db.select().from(storeOrderStatus).where(eq(storeOrderStatus.oid, id))).toHaveLength(0);
  }
  expect(await f.db.select().from(systemLog).where(eq(systemLog.path, '/supplier/7/dispatch/' + headers['Idempotency-Key']))).toHaveLength(0);
  expect((await request(72, ids, headers)).status).toBe(200);
});

it('reverts the first parcel if the last status insert fails, then accepts the original confirmation', async () => {
  const ids = [26,27], headers = await preview(ids);
  await f.exec(`CREATE FUNCTION fail_last_parcel() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF NEW.oid=27 AND EXISTS (SELECT 1 FROM store_order WHERE id=26 AND status=1)
      THEN RAISE EXCEPTION 'synthetic final write failure'; END IF; RETURN NEW; END $$;
    CREATE TRIGGER fail_last_parcel BEFORE INSERT ON store_order_status FOR EACH ROW EXECUTE FUNCTION fail_last_parcel()`);
  try {
    const rejected = await request(72, ids, headers);
    expect(rejected.status).toBe(500);
    expect(rejected.msg).not.toContain('synthetic');
  } finally { await f.exec('DROP TRIGGER fail_last_parcel ON store_order_status; DROP FUNCTION fail_last_parcel()'); }
  for (const id of ids) {
    expect(await f.db.select().from(order).where(eq(order.id, id))).toMatchObject([{ status: 0, deliveryId: '' }]);
    expect(await f.db.select().from(outbox).where(eq(outbox.aggregateId, id))).toHaveLength(0);
    expect(await f.db.select().from(storeOrderStatus).where(eq(storeOrderStatus.oid, id))).toHaveLength(0);
  }
  expect(await request(72, ids, headers)).toMatchObject({ status: 200, data: { idempotent: false, order_ids: ids } });
});
