import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { createContainerFromDb } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { storeOrder, storeOrderCartInfo, orderPrintJob, printDocument, systemAdmin,
  systemConfig, systemLog, systemMenus, systemRole, systemSupplier } from '@/models/schema';
import { supplierapiRoutes } from '@/routes/supplierapi';
import { ReceiptPrintJobService } from '@/services/printing/ReceiptPrintJobService';
import { requiredSupplierPermissions } from '@/services/supplier/SupplierPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken, md5 } from '@/utils/jwt';
import { financeMemoryPostgres } from './helpers/financePostgres';

const app = new Hono<AppHonoEnv>();
const sendBatch = vi.fn(async () => {});
const env = { APP_KEY: crypto.randomUUID(), UPSTASH_REDIS_URL: '', UPSTASH_REDIS_TOKEN: '',
  ORDER_QUEUE: { sendBatch } } as unknown as Env;
const base = '/supplierapi/order/print/', granted = ['supplier.order.view', 'supplier.print.manage'];
const tokens = new Map<number, string>();
const key = crypto.randomUUID();
let f: Awaited<ReturnType<typeof financeMemoryPostgres>>, service: ReceiptPrintJobService;

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No network'));
  f = await financeMemoryPostgres([storeOrder, storeOrderCartInfo, orderPrintJob, printDocument, systemAdmin,
    systemConfig, systemLog, systemMenus, systemRole, systemSupplier], { namespace: 'public' });
  expect(f.isMemory).toBe(true);
  const container = createContainerFromDb(f.db);
  service = new ReceiptPrintJobService(container, env);
  app.use('*', async (c, next) => { c.set('container', container); await next(); });
  app.onError(errorHandler);
  app.route('/supplierapi', supplierapiRoutes);
  await f.db.insert(systemSupplier).values([7, 8].map(id => ({ id, adminId: id * 10 + 1, supplierName: 'PRIVATE' + id })));
  await f.db.insert(systemMenus).values({ id: 102, type: 4, access: 1, authType: 2, apiUrl: 'order/print/:id', methods: 'GET' });
  await f.db.insert(systemRole).values([granted.join(','), ...granted, '102', '102,' + granted[1], granted.join(',')]
    .map((rules, i) => ({ id: 72 + i, type: 4, rules, relationId: i === 5 ? 8 : 7 })));
  const admins = [71,72,73,74,75,76,77,81];
  await f.db.insert(systemAdmin).values(admins.map(id => ({ id, adminType: 4, relationId: id === 81 ? 8 : 7,
    roles: String(id), level: 1, account: 'synthetic-' + id })));
  for (const id of admins) tokens.set(id, (await createToken(id, 'supplier', md5(''), env.APP_KEY)).token);
  tokens.set(1, (await createToken(72, 'admin', md5(''), env.APP_KEY)).token);
}, 30000);
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
beforeEach(async () => {
  sendBatch.mockClear();
  for (const table of [systemLog, orderPrintJob, storeOrderCartInfo, storeOrder, printDocument]) await f.db.delete(table);
  const printContent = JSON.stringify({ header: 1, delivery: 1, buyer_remarks: 1, goods: [0,1], freight: 1,
    preferential: 1, pay: [0,1], custom: 0, order: [0,1,2,3], code: 1, code_url: '/order/7', show_notice: 1, notice_content: '核对' });
  await f.db.insert(printDocument).values([7,7,8,0].map((supplierId, i) => ({ id: 7 + i, supplierId, type: 2, status: 1,
    times: 1, printName: '前台', feyUser: 'PRIVATE', feyUkey: 'PRIVATE', feySn: 'PRIVATE', printContent })));
  await f.db.insert(storeOrder).values([{}, { supplierId: 8 }, { supplierId: 0 }, { storeId: 1 }, { pid: -1, supplierId: 0, supplierAllocationStatus: 2 },
    { pid: 43 }, { pid: 43, supplierId: 8 }, { paid: 0 }, { isDel: 1 }, { isSystemDel: 1 }, { refundStatus: 1 }, { pid: 99 },
    { divisionId: 1 }, { pid: 43, uid: 22 }].map((values, i) => ({ id: 39 + i, supplierId: 7, uid: 11, paid: 1,
      payPrice: '10.00', totalNum: 2, orderId: 'PRIVATE' + i, userPhone: 'PRIVATE', ...values })));
  await f.db.insert(storeOrderCartInfo).values([39,40,44,45].map(oid => {
    const supplier = oid === 40 || oid === 45 ? 8 : 7;
    return { oid, uid: 11, type: 2, relationId: supplier, cartId: String(oid), productId: 70, cartNum: 2,
      cartInfo: JSON.stringify({ uid: 11, oid, product: { id: 70, supplier_id: supplier, storeName: '商品' + oid } }) };
  }));
});
afterEach(() => { expect(fetch).not.toHaveBeenCalled(); });

function headers(who: number, id: number, printer: number, operation = key) {
  return { 'X-Printer-Id': String(printer), 'Idempotency-Key': operation,
    'X-Supplier-Confirmed': `order-print:${who === 81 ? 8 : 7}:${who}:${id}:${printer}:${operation}` };
}
async function call(who = 72, id = 39, printer = 7, extra: Record<string,string> = headers(who, id, printer), url = base + id) {
  const request = new Headers(extra);
  if (who) request.set('Authorization', 'Bearer ' + tokens.get(who));
  const res = await app.request(url, { headers: request }, env);
  // HttpApiException applies the shared private conflict response. Ordinary
  // supplier responses carry the additional zero-age directive.
  expect(res.headers.get('cache-control')).toBe(res.status === 409 ? 'private, no-store' : 'private, no-store, max-age=0');
  expect(res.headers.get('referrer-policy')).toBe('no-referrer');
  const value = await res.json<{ status: number; msg: string; data: { job_id: number } }>();
  expect(res.status).toBe(value.status === 409 ? 409 : 200);
  if (value.status !== 200) expect(value.data).toBeNull();
  expect(JSON.stringify(value)).not.toMatch(/PRIVATE|synthetic-|cart_info|supplier_id|actor_id|request_key|event_key|user_phone|authVersion|SELECT /iu);
  expect(JSON.stringify(value)).not.toContain(key);
  return value;
}
async function empty() {
  expect(await f.db.select().from(orderPrintJob)).toHaveLength(0);
  expect(await f.db.select().from(systemLog)).toHaveLength(0);
  expect(sendBatch).not.toHaveBeenCalled();
}

it('requires explicit same-origin confirmation and live supplier grants, even for a numeric printer menu', async () => {
  for (const verb of ['GET','POST']) expect(requiredSupplierPermissions(verb, base + '39')).toEqual(granted);
  expect((await call(0)).status).toBe(ApiErrorCode.ERR_LOGIN);
  expect((await call(1)).status).toBe(ApiErrorCode.ERR_BANNED);
  for (const id of [73,74,75,76,77]) expect((await call(id)).status, String(id)).toBe(ApiErrorCode.ERR_AUTH);
  const good = headers(72,39,7);
  for (const extra of [{}, headers(71,39,7), headers(72,39,7,'bad'), { ...good, 'Sec-Purpose': 'prefetch' },
    { ...good, Origin: 'https://outside.test' }, { ...good, 'Sec-Fetch-Mode': 'navigate' },
    { ...good, 'X-Printer-Id': '8' }, { ...good, 'X-Supplier-Id': '7' }, { ...good, 'X-Admin-Confirmed': 'x' }])
    expect((await call(72,39,7,extra)).status).toBe(400);
  for (const suffix of ['039','39?supplier_id=7','39?printer_id=7'])
    expect((await call(72,39,7,good,base + suffix)).status).toBe(400);
  await app.request(base + 39, { method: 'HEAD', headers: { ...good, Authorization: 'Bearer ' + tokens.get(72) } }, env);
  await empty();
}, 20000);

it('refuses siblings, roots, another tenant’s printer, and substituted item snapshots', async () => {
  for (const id of [40,41,42,43,45,46,47,48,49,50,51,52]) expect((await call(72,id)).status, String(id)).toBe(404);
  for (const printer of [9,10]) expect((await call(72,39,printer)).status).toBe(400);
  expect((await call(81,39,9)).status).toBe(404);
  await f.db.update(storeOrderCartInfo).set({ cartInfo: '{"product":{"supplier_id":8}}' }).where(eq(storeOrderCartInfo.oid,39));
  expect((await call()).status).toBe(404);
  await f.db.update(storeOrderCartInfo).set({ type: 0, relationId: 0, cartInfo: '{}' }).where(eq(storeOrderCartInfo.oid,39));
  expect((await call()).status).toBe(404);
  await empty();
});

it('audits one job for a paid child, dispatches only its own items, and never reuses the key across tenants', async () => {
  const saved = await call(72,44);
  expect(saved.status, saved.msg).toBe(200);
  const id = saved.data.job_id;
  expect(saved.data).toEqual({ job_id: id, order_id: 44, printer_id: 7, status: 'PENDING', duplicate: false });
  expect((await call(72,44)).data).toEqual({ ...saved.data, duplicate: true });
  for (const result of [await call(71,44), await call(), await call(72,44,8), await call(81,45,9)]) expect(result.status).toBe(409);
  const logs = await f.db.select().from(systemLog);
  expect(logs).toHaveLength(1);
  expect(logs[0]).toMatchObject({ merchantId: 7, adminId: 72, type: 'supplier_order_print', method: 'GET' });
  expect(JSON.parse(logs[0].action)).toEqual({ id, order_id: 44, printer_id: 7 });
  expect((await service.dispatchPending()).claimed).toBe(1);
  const [job] = await f.db.select().from(orderPrintJob);
  expect(job).toMatchObject({ supplierId: 7, actorId: 72, actorType: 'supplier', printerId: 7, orderId: 44 });
  expect(job.eventKey).toMatch(/^order\.print\.manual:supplier:/u);
  const provider = vi.fn<typeof fetch>(async () => Response.json({ ret: 0, msg: 'ok', data: 'receipt' }));
  const message = { action: 'processOrderPrintJob' as const, printJobId: id, eventKey: job.eventKey };
  expect(await service.processMessage(message, provider)).toBe('sent');
  const content = new URLSearchParams(String(provider.mock.calls[0][1]?.body)).get('content');
  expect(content).toContain('商品44');
  expect(content).not.toContain('商品45');
  await service.processMessage(message, provider);
  expect(provider).toHaveBeenCalledTimes(1);
  expect((await call(72,44)).data).toEqual({ ...saved.data, duplicate: true, status: 'SENT' });
});

it('stops before dispatch to a device whose configuration changed', async () => {
  const saved = await call(71);
  expect(saved.status, saved.msg).toBe(200);
  const [job] = await f.db.select().from(orderPrintJob);
  await service.dispatchPending();
  await f.db.update(printDocument).set({ feySn: 'changed' }).where(eq(printDocument.id, 7));
  expect(await service.processMessage({ action: 'processOrderPrintJob', printJobId: job.id, eventKey: job.eventKey })).toBe('dead');
  expect((await call(71)).status).toBe(409);
});

it('rolls back the job and supplier log together on audit corruption or late revocation', async () => {
  await f.exec(`CREATE FUNCTION corrupt_print() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF NEW.admin_id=71 THEN UPDATE system_log SET merchant_id=8;
    ELSE UPDATE system_role SET rules='' WHERE id=72; END IF; RETURN NEW; END $$;
    CREATE TRIGGER corrupt_receipt AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION corrupt_print();`);
  expect((await call(71)).status).toBe(409);
  expect((await call()).status).toBe(ApiErrorCode.ERR_AUTH);
  await empty();
});
