import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import { orderPrintJob, printDocument, storeOrder, storeOrderCartInfo, systemAdmin, systemConfig,
  systemLog, systemMenus, systemSupplier } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ReceiptPrintJobService } from '@/services/printing/ReceiptPrintJobService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const base = '/adminapi/supplier/order/print/', grant = 'supplier_order_receipt.manage';
const grants = ['order.manage', 'print.manage', 'supplier_picking_sheet.view', grant];
const full = grants.join(','), self = full.replace(grant, 'order_receipt.manage'), division = full + ',user.view';
const denied = [division, self, self + ',96072', ...grants.map(missing => grants.filter(k => k !== missing).join(','))];
const key = crypto.randomUUID(), sendBatch = vi.fn(async () => {});
let f: Awaited<ReturnType<typeof adminLegacyHttp>>, service: ReceiptPrintJobService;

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No network'));
  f = await adminLegacyHttp([storeOrder, storeOrderCartInfo, printDocument, orderPrintJob,
    systemLog, systemConfig, systemSupplier], [full, ...denied]);
  session.mockReturnValue(f.session);
  service = new ReceiptPrintJobService(f.session.container, { ORDER_QUEUE: { sendBatch } } as unknown as Env);
  await f.db.update(systemAdmin).set({ divisionId: 2 }).where(eq(systemAdmin.id, 8101));
  await f.db.insert(systemMenus).values({ id: 96072, type: 1, access: 1, authType: 2, methods: 'GET',
    apiUrl: 'supplier/order/print/<id>', uniqueAuth: grant });
  await f.db.insert(systemSupplier).values([7,8].map(id => ({ id, supplierName: 'PRIVATE' + id, adminId: id * 10 })));
  const printContent = JSON.stringify({ header: 1, delivery: 1, buyer_remarks: 1, goods: [0,1], freight: 1,
    preferential: 1, pay: [0,1], custom: 0, order: [0,1,2,3], code: 1, code_url: '/order/7', show_notice: 1, notice_content: '核对' });
  await f.db.insert(printDocument).values([0,7,8].map((supplierId, i) => ({ id: 5 + i, supplierId, status: 1,
    type: 2, times: 1, feyUser: 'PRIVATE', feyUkey: 'PRIVATE', feySn: 'PRIVATE', printContent })));
}, 30000);
beforeEach(async () => {
  sendBatch.mockClear();
  for (const table of [orderPrintJob, systemLog, storeOrderCartInfo, storeOrder]) await f.db.delete(table);
  await f.db.insert(storeOrder).values([{ pid: -1, supplierAllocationStatus: 2 }, { pid: 30, supplierId: 7 },
    { pid: 30, supplierId: 8 }, { supplierId: 7 }, {}, { supplierId: 7, isDel: 1 }].map((values, i) => ({
      id: 30 + i, orderId: 'PRIVATE' + i, uid: 21, totalNum: 1, paid: 1, ...values })));
  await f.db.insert(storeOrderCartInfo).values([31,32,33].map(oid => {
    const owner = oid === 32 ? 8 : 7;
    return { oid, cartId: String(oid), cartNum: 1, uid: 21, productId: oid, type: 2, relationId: owner,
      cartInfo: JSON.stringify({ product: { id: oid, supplier_id: owner, storeName: '商品' + oid } }) };
  }));
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });

function headers(id = 31, owner = 7, printer = 5) {
  return { 'X-Order-Supplier': String(owner), 'X-Admin-Confirmed': `supplier-order-print:${owner}:${id}:${printer}:${key}`,
    'X-Printer-Id': String(printer), 'X-Admin-Operation-Id': key };
}
async function call(id = 31, role: string | null = full, extra: Record<string,string> = headers(id), path = base + id) {
  const res = await f.request(path, role, 'GET', undefined, extra);
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  const result = await res.json<{ status: number; msg: string; data: { job_id: number } }>();
  if (result.status !== 200) expect(result.data).toBeNull();
  expect(JSON.stringify(result)).not.toContain(key);
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|event_key|request_key|supplier_id|actor_id|SELECT |order_print_job/iu);
  return result;
}
async function empty() {
  expect(await f.db.select().from(orderPrintJob)).toHaveLength(0);
  expect(await f.db.select().from(systemLog)).toHaveLength(0);
  expect(sendBatch).not.toHaveBeenCalled();
}

it('demands all four permissions independently, excluding self-only, numeric and division grants', async () => {
  expect(requiredAdminPermission('GET', base + '31')).toBe(grant);
  for (const verb of ['HEAD','POST','PUT']) expect(requiredAdminPermission(verb, base + '31')).toBeNull();
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys('96072')).not.toContain(grant);
  for (const role of denied) expect((await call(31, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
  expect((await call(31, null)).status).toBe(ApiErrorCode.ERR_LOGIN);
  expect((await call(31, 'customer')).status).toBe(ApiErrorCode.ERR_BANNED);
  await empty();
});

it('requires an explicit supplier match on the order and an independently owned platform printer', async () => {
  for (const extra of [{}, headers(31,0), { ...headers(), 'X-Order-Supplier': '8' },
    { ...headers(), 'X-Supplier-Id': '7' }, { ...headers(), 'Sec-Purpose': 'prefetch' },
    { ...headers(), 'X-Admin-Confirmed': `order-print:31:5:${key}` }])
    expect((await call(31,full,extra)).status).toBe(400);
  expect((await call(31, self, headers(), '/adminapi/order/print/31')).status).toBe(400);
  for (const id of [30,32,34,35]) expect((await call(id)).status).toBe(404);
  for (const printer of [6,7]) expect((await call(31, full, headers(31,7,printer))).status).toBe(400);
  await f.db.update(storeOrderCartInfo).set({ relationId: 8 }).where(eq(storeOrderCartInfo.oid,31));
  expect((await call()).status).toBe(404);
  await empty();
});

it('prints only the selected supplier leaf through platform dispatch and binds its audit to both scopes', async () => {
  const saved = await call();
  expect(saved.status, saved.msg).toBe(200);
  const id = saved.data.job_id;
  expect((await call()).data).toEqual({ job_id: id, order_id: 31, printer_id: 5, status: 'PENDING', duplicate: true });
  expect((await call(32, full, headers(32,8))).status).toBe(409);
  expect((await call(33)).status).toBe(409);
  const [job] = await f.db.select().from(orderPrintJob);
  expect(job).toMatchObject({ id, supplierId: 0, printerId: 5, actorType: 'admin', actorId: 8100 });
  const logs = await f.db.select().from(systemLog);
  expect(logs).toHaveLength(1);
  expect(logs[0]).toMatchObject({ type: 'managed_order_print', adminId: 8100, merchantId: 0 });
  expect(JSON.parse(logs[0].action)).toEqual({ id, supplier_id: 7, order_id: 31, printer_id: 5 });
  expect((await service.dispatchPending()).claimed).toBe(1);
  const provider = vi.fn<typeof fetch>(async () => Response.json({ ret: 0, msg: 'ok', data: 'receipt' }));
  const message = { action: 'processOrderPrintJob' as const, printJobId: id, eventKey: job.eventKey };
  expect(await service.processMessage(message, provider)).toBe('sent');
  const content = new URLSearchParams(String(provider.mock.calls[0][1]?.body)).get('content');
  expect(content).toContain('商品31');
  expect(content).not.toContain('商品32');
  await service.processMessage(message, provider);
  expect(provider).toHaveBeenCalledTimes(1);
});

it('rejects a valid but different owner assigned during the queue delay', async () => {
  const saved = await call();
  expect(saved.status, saved.msg).toBe(200);
  await service.dispatchPending();
  const [job] = await f.db.select().from(orderPrintJob);
  await f.db.update(storeOrder).set({ supplierId: 8 }).where(eq(storeOrder.id,31));
  await f.db.update(storeOrderCartInfo).set({ relationId: 8, cartInfo: '{"product":{"id":31,"supplier_id":8}}' })
    .where(eq(storeOrderCartInfo.oid,31));
  expect(await service.processMessage({ action: 'processOrderPrintJob', printJobId: job.id, eventKey: job.eventKey })).toBe('dead');
  const [closed] = await f.db.select().from(orderPrintJob);
  expect(closed.lastError).toContain('版本已变化');
});

it('rolls back receipt and job on a late change to the operator role', async () => {
  await f.exec(`CREATE FUNCTION revoke_print() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN UPDATE system_role SET rules='' WHERE id=8100; RETURN NEW; END $$;
    CREATE TRIGGER revoke_print AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION revoke_print();`);
  expect((await call()).status).toBe(ApiErrorCode.ERR_AUTH);
  await empty();
});
