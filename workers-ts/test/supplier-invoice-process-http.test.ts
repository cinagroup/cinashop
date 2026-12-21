import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { createContainerFromDb } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { INVOICE_EVIDENCE_SQL } from '@/migrations/invoiceEvidence';
import { storeOrder, storeOrderCartInfo, storeOrderInvoice, storeOrderRefund, systemAdmin, systemLog,
  systemMenus, systemRole, systemSupplier } from '@/models/schema';
import { storeOrderInvoiceEvidence as evidence } from '@/models/schema/invoice_evidence';
import { supplierapiRoutes } from '@/routes/supplierapi';
import { requiredSupplierPermissions, SupplierPermissionService } from '@/services/supplier/SupplierPermissionService';
import { createToken, md5 } from '@/utils/jwt';
import { financeMemoryPostgres } from './helpers/financePostgres';

const app = new Hono<AppHonoEnv>();
const env = { APP_KEY: crypto.randomUUID(), UPSTASH_REDIS_URL: '', UPSTASH_REDIS_TOKEN: '' } as Env;
const info = '/supplierapi/order/invoice_order_info/', set = '/supplierapi/order/invoice/set/';
const grants = ['supplier.invoice.manage', 'supplier.order.manage', 'supplier.finance.manage'];
const tokens = new Map<number, string>();
type Result = { status: number; msg: string; data: { processing?: { revision: string } } };
let f: Awaited<ReturnType<typeof financeMemoryPostgres>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external calls'));
  f = await financeMemoryPostgres([systemAdmin, systemSupplier, systemLog, systemRole, systemMenus,
    storeOrder, storeOrderCartInfo, storeOrderInvoice, storeOrderRefund], { namespace: 'public' });
  expect(f.isMemory).toBe(true);
  const container = createContainerFromDb(f.db);
  app.use('*', async (c, next) => { c.set('container', container); await next(); });
  app.onError(errorHandler);
  app.route('/supplierapi', supplierapiRoutes);
  await f.exec(INVOICE_EVIDENCE_SQL);
  await f.db.insert(systemSupplier).values([{ id: 7, adminId: 71, supplierName: '甲' }, { id: 8, adminId: 81, supplierName: '乙' }]);
  await f.db.insert(systemMenus).values({ id: 9951, type: 4, authType: 2, access: 1,
    apiUrl: 'order/invoice/set/:id', methods: 'POST' });
  const roles = [grants, ...grants.map(key => grants.filter(k => k !== key)), ['9951', grants[2]]];
  await f.db.insert(systemRole).values(roles.map((keys, i) => ({ id: 72 + i, type: 4, relationId: 7, rules: keys.join(',') })));
  for (const id of [71, 72, 73, 74, 75, 76, 81]) {
    await f.db.insert(systemAdmin).values({ id, adminType: 4, relationId: id === 81 ? 8 : 7,
      roles: String(id), level: 1, account: 'test-' + id });
    tokens.set(id, (await createToken(id, 'supplier', md5(''), env.APP_KEY)).token);
  }
}, 30000);
afterAll(async () => {
  try { expect(fetch).not.toHaveBeenCalled(); } finally { vi.restoreAllMocks(); await f?.close(); }
});
async function seed(id: number, pid = 0) {
  await f.db.insert(storeOrder).values({ id, orderId: 'local-' + id, uid: 11, supplierId: 7, paid: 1, pid,
    shippingType: 1, payType: 'yue', payPrice: '9.95', totalPrice: '9.95', totalNum: 1 });
  await f.db.insert(storeOrderCartInfo).values({ id, oid: id, uid: 11, cartId: String(200 + id),
    productId: 991, cartNum: 1, type: 2, relationId: 7, cartInfo: JSON.stringify({
      productInfo: { id: 991, supplier_id: 7, store_name: '样本商品', attrInfo: { price: '9.95', suk: '蓝' } },
    }) });
  await f.db.insert(storeOrderInvoice).values({ id: 100 + id, uid: 11, orderId: id, invoiceId: 200 + id,
    isPay: 1, invoiceAmount: '9.95', name: '测试', bank: 'private-bank', email: 'private@example.invalid' });
}
async function call(url: string, actor = 72, data?: unknown, extra = {}) {
  const response = await app.request(url, { method: data === undefined ? 'GET' : 'POST',
    headers: { Authorization: 'Bearer ' + tokens.get(actor), 'Content-Type': 'application/json', ...extra },
    body: typeof data === 'string' ? data : JSON.stringify(data) }, env);
  expect(response.headers.get('Cache-Control')).toContain('no-store');
  expect(response.headers.get('Referrer-Policy')).toBe('no-referrer');
  const value = await response.json<Result>();
  if (value.status !== 200) expect(value.data).toBeNull();
  if (data !== undefined) expect(JSON.stringify(value)).not.toMatch(/private-|87654321|tax-key|request_hash/);
  return value;
}
async function form(id: number, actor = 72) {
  const result = await call(info + id + '?action=process', actor);
  expect(result, result.msg).toMatchObject({ status: 200, data: { processing: { method: 'POST', action: set + id,
    expected_amount: '9.95', requires_request_id: true, revision: expect.stringMatching(/^[0-9a-f]{64}$/) } } });
  return { is_invoice: 1, invoice_number: '87654321', remark: 'tax-key', request_id: crypto.randomUUID(),
    revision: result.data.processing!.revision };
}
async function snapshot(id: number) {
  return { invoices: await f.db.select().from(storeOrderInvoice).where(eq(storeOrderInvoice.id, id)),
    history: await f.db.select().from(evidence).where(eq(evidence.invoiceId, id)).orderBy(evidence.kind),
    receipts: await f.db.select().from(systemLog).where(eq(systemLog.path, set + id)) };
}

it('keeps ordinary reads unchanged, checks independent grants, account, tenant and numeric menu boundaries', async () => {
  await seed(1);
  expect(requiredSupplierPermissions('POST', set + ':id')).toEqual(grants);
  expect(requiredSupplierPermissions('GET', set + '101')).toBeNull();
  const legacy = await new SupplierPermissionService(f.db).permissionsFor({ id: 76, roles: '76', isPrimary: false }, 7);
  expect(legacy.has('supplier.order.manage')).toBe(true);
  expect(legacy.has('supplier.invoice.manage')).toBe(false);
  expect((await call(info + '101')).data).not.toHaveProperty('processing');
  expect((await call(info + '101?action=process', 72, undefined, { 'X-Supplier-Id': '8' })).status).not.toBe(200);
  const cmd = await form(101);
  const before = await snapshot(101);
  for (const id of [0, 73, 74, 75, 76, 81]) {
    expect((await call(info + '101?action=process', id)).status).not.toBe(200);
    expect((await call(set + '101', id, cmd)).status).not.toBe(200);
  }
  expect((await call(set + '101', 71, cmd)).status).toBe(409);
  await f.db.update(systemRole).set({ status: 0 }).where(eq(systemRole.id, 72));
  try { expect((await call(set + '101', 72, cmd)).status).not.toBe(200); }
  finally { await f.db.update(systemRole).set({ status: 1 }).where(eq(systemRole.id, 72)); }
  expect(await snapshot(101)).toEqual(before);
});

it('issues once, rejects conflicting keys and preserves issuance evidence after later rejection', async () => {
  await seed(2);
  const cmd = await form(102), result = await call(set + '102', 72, cmd);
  expect(result, result.msg).toMatchObject({ status: 200, data: { id: 102, order_id: 2, committed: true,
    receipt_is_invoice: 1, request_id: cmd.request_id, replayed: false } });
  const after = await snapshot(102);
  expect(after.history.map(row => row.kind)).toEqual(['created', 'issued']);
  expect(after.invoices[0]).toMatchObject({ invoiceNumber: '87654321', isInvoice: 1, invoiceAmount: '9.95' });
  expect(after.receipts).toMatchObject([{ merchantId: 7, adminId: 72, type: 'supplier_invoice_process' }]);
  expect(JSON.stringify(after.receipts)).not.toMatch(/tax-key|87654321|private-/);
  expect(await call(set + '102', 72, cmd)).toMatchObject({ status: 200, data: { replayed: true } });
  expect((await call(set + '102', 72, { ...cmd, remark: '' })).status).toBe(409);
  expect((await call(set + '102', 72, { ...cmd, request_id: crypto.randomUUID() })).status).toBe(409);
  expect(await snapshot(102)).toEqual(after);
  const reject = { ...await form(102, 71), is_invoice: -1, invoice_number: '', remark: '需更正' };
  expect(await call(set + '102', 71, reject)).toMatchObject({ status: 200, data: { receipt_is_invoice: -1 } });
  expect(await call(set + '102', 72, cmd)).toMatchObject({ status: 200, data: { replayed: true, receipt_is_invoice: 1 } });
  const final = await snapshot(102);
  expect(final.history).toEqual(after.history);
  expect(final.invoices[0]).toMatchObject({ isInvoice: -1, invoiceNumber: '' });
  expect(final.receipts).toHaveLength(2);
  await f.exec('UPDATE store_order_cart_info SET relation_id=8 WHERE oid=2');
  expect((await call(set + '102', 72, cmd)).status).toBe(404);
});

it('requires canonical input and refuses caller amounts, method overrides and duplicate keys', async () => {
  await seed(3);
  const cmd = await form(103), before = await snapshot(103);
  for (const change of [{ supplier_id: 7 }, { invoice_amount: '9.95' }, { invoice_number: '1234' },
    { request_id: '1' }, { is_invoice: -1 }, { remark: '\u0000' }, { revision: '' }])
    expect((await call(set + '103', 72, { ...cmd, ...change })).status).toBe(400);
  expect((await call(set + '103', 72, '{"is_invoice":0,' + JSON.stringify(cmd).slice(1))).status).toBe(400);
  for (const headers of [{ 'X-Supplier-Id': '7' }, { 'X-HTTP-Method-Override': 'GET' }, { 'Content-Type': 'text/plain' }])
    expect((await call(set + '103', 72, cmd, headers)).status).not.toBe(200);
  for (const suffix of ['0103', '103?x=1', '3', '203'])
    expect((await call(set + suffix, 72, cmd)).status).not.toBe(200);
  expect(await snapshot(103)).toEqual(before);
});

it('binds the payment root, attributed lines, live merchant and unrefunded amount before processing', async () => {
  await f.db.insert(storeOrder).values({ id: 40, orderId: 'root', uid: 11, pid: -1, paid: 1,
    payType: 'yue', supplierAllocationStatus: 2, payPrice: '9.95' });
  await seed(4, 40);
  const before = await snapshot(104);
  for (const statement of ['UPDATE store_order SET mark=mark WHERE id=40', 'UPDATE store_order_cart_info SET cart_info=cart_info WHERE oid=4',
    'UPDATE system_supplier SET is_show=0 WHERE id=7; UPDATE system_supplier SET is_show=1 WHERE id=7']) {
    const cmd = await form(104);
    await f.exec(statement);
    expect((await call(set + '104', 72, cmd)).status).toBe(409);
  }
  const cmd = await form(104);
  await f.db.insert(storeOrderRefund).values({ id: 1, storeOrderId: 4, uid: 11, supplierId: 7, refundType: 0, refundPrice: '9.95' });
  expect((await call(set + '104', 72, cmd)).status).not.toBe(200);
  expect(await snapshot(104)).toEqual(before);
  await f.db.update(storeOrderRefund).set({ isCancel: 1 }).where(eq(storeOrderRefund.id, 1));
  const updated = await form(104);
  expect(await call(set + '104', 72, updated)).toMatchObject({ status: 200, data: { order_id: 4 } });
});

it('does not issue with changed amount evidence or missing history protection', async () => {
  await seed(6);
  const cmd = await form(106), original = await snapshot(106);
  await f.exec('ALTER TABLE store_order_invoice DISABLE TRIGGER soi_capture_evidence');
  try {
    expect((await call(set + '106', 72, cmd)).status).toBe(503);
    expect((await call(info + '106?action=process')).status).toBe(503);
  } finally { await f.exec('ALTER TABLE store_order_invoice ENABLE TRIGGER soi_capture_evidence'); }
  expect(await snapshot(106)).toEqual(original);
  await f.db.update(storeOrder).set({ payPrice: '9.90' }).where(eq(storeOrder.id, 6));
  expect((await call(set + '106', 72, cmd)).status).not.toBe(200);
  expect((await call(info + '106?action=process')).status).not.toBe(200);
  expect(await snapshot(106)).toEqual(original);
});

it('rolls back the document and its evidence when a receipt trigger mutates the application', async () => {
  await seed(5);
  const before = await snapshot(105), cmd = await form(105);
  await f.exec(`CREATE FUNCTION alter_supplier_invoice() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN UPDATE store_order_invoice SET remark='unexpected' WHERE id=105; RETURN NEW; END$$;
    CREATE TRIGGER alter_supplier_invoice AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION alter_supplier_invoice()`);
  try { expect((await call(set + '105', 72, cmd)).status).toBe(409); }
  finally { await f.exec('DROP TRIGGER alter_supplier_invoice ON system_log'); }
  expect(await snapshot(105)).toEqual(before);
});
