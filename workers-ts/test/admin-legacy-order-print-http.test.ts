import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import { orderPrintJob, printDocument, storeOrder, storeOrderCartInfo, systemAdmin, systemConfig, systemLog, systemMenus } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ReceiptPrintJobService } from '@/services/printing/ReceiptPrintJobService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const base = '/adminapi/order/print/', grant = 'order_receipt.manage', current = 'order.manage,print.manage';
const full = current + ',' + grant, second = full + ',user.view', division = full + ',activity.view';
const denied = [division, current, current + ',670', grant, grant + ',order.manage', grant + ',print.manage'];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const key = crypto.randomUUID();

function headers(id = 11, printer = 7, operation: string = key) {
  return { 'X-Admin-Confirmed': `order-print:${id}:${printer}:${operation}`,
    'X-Printer-Id': String(printer), 'X-Admin-Operation-Id': operation };
}
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('no external access'));
  f = await adminLegacyHttp([storeOrder, storeOrderCartInfo, printDocument, orderPrintJob, systemLog, systemConfig], [full, second, ...denied]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 1 }).where(eq(systemAdmin.id, 8102));
  await f.db.insert(systemMenus).values({ id: 670, type: 1, access: 1, authType: 2, methods: 'GET',
    apiUrl: 'order/print/<id>', uniqueAuth: grant });
  const printContent = JSON.stringify({ header: 1, delivery: 1, buyer_remarks: 1, goods: [0,1], freight: 1,
    preferential: 1, pay: [0,1], custom: 0, order: [0,1,2,3], code: 1, code_url: '/order/7', show_notice: 1, notice_content: '核对' });
  await f.db.insert(printDocument).values([{}, {}, { supplierId: 2 }, { status: 0 }, { isDel: 1 },
    { printContent: '' }, { feyUkey: '' }].map((values, i) => ({ id: 7 + i, type: 2, status: 1, times: 1, printName: '前台',
      feyUser: 'PRIVATE', feyUkey: 'PRIVATE', feySn: 'PRIVATE', printContent, ...values })));
  await f.db.insert(storeOrder).values([{}, {}, { supplierId: 2 }, { storeId: 1 }, { merId: 2 }, { pid: -1 },
    { paid: 0 }, { isDel: 1 }, { isSystemDel: 1 }, { refundStatus: 2 }, { status: -1 }].map((values, i) => ({
      id: 11 + i, orderId: 'PRIVATE' + i, uid: 21, totalNum: 1, paid: 1, ...values })));
  await f.db.insert(storeOrderCartInfo).values([11,12].map(oid => ({ oid, uid: 21, cartId: String(oid),
    cartNum: 1, productId: 71, cartInfo: JSON.stringify({ productInfo: { id: 71, supplier_id: 0 } }) })));
}, 30000);
beforeEach(async () => {
  await f.db.delete(orderPrintJob);
  await f.db.delete(systemLog);
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });

async function call(id = 11, role: string | null = full, extra: Record<string,string> = headers(id), path = base + id) {
  const res = await f.request(path, role, 'GET', undefined, extra);
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  const result = await res.json<{ status: number; msg: string; data: { job_id: number } }>();
  if (result.status !== 200) expect(result.data).toBeNull();
  expect(JSON.stringify(result)).not.toContain(key);
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|event_key|request_key|last_error|actor_id|SELECT |order_print_job/iu);
  return result;
}
async function empty() {
  expect(await f.db.select().from(orderPrintJob)).toHaveLength(0);
  expect(await f.db.select().from(systemLog)).toHaveLength(0);
}

it('keeps POST authorization and demands direct authority plus order and printer access for the confirmed GET', async () => {
  expect(requiredAdminPermission('GET', base + '11')).toBe(grant);
  expect(requiredAdminPermission('POST', base + ':id')).toBe('order.manage');
  expect(requiredAdminPermission('HEAD', base + '11')).toBeNull();
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys('670')).not.toContain(grant);
  for (const role of denied) expect((await call(11, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
  expect((await call(11, null)).status).toBe(ApiErrorCode.ERR_LOGIN);
  expect((await call(11, 'customer')).status).toBe(ApiErrorCode.ERR_BANNED);
  expect((await f.request('/api/admin/order/print/11', full, 'GET', undefined, headers())).status).toBe(404);
  await empty();
});
it('prevents implicit printing, navigation, prefetch, mixed scopes and target substitution', async () => {
  for (const extra of [{}, headers(12), { ...headers(), 'X-Printer-Id': '8' }, headers(11, 7, 'bad'),
    { ...headers(), 'X-Supplier-Id': '2' }, { ...headers(), 'X-Store-Id': '0' },
    { ...headers(), 'Sec-Purpose': 'prefetch' }, { ...headers(), Origin: 'https://outside.test' },
    { ...headers(), 'Sec-Fetch-Mode': 'navigate' }]) expect((await call(11, full, extra)).status).toBe(400);
  for (const suffix of ['011', '11?printer_id=8', '11?supplier_id=0'])
    expect((await call(11, full, headers(), base + suffix)).status).toBe(400);
  await f.request(base + 11, full, 'HEAD', undefined, headers());
  for (const id of [13,14,15,16,17,18,19,20,21,99]) expect((await call(id)).status, String(id)).toBe(404);
  for (const printer of [9,10,11,12,13,99]) expect((await call(11, full, headers(11, printer))).status).toBe(400);
  await empty();
}, 20000);

it('queues one durable job, binds retries to actor and target, and hands off once through the scheduled dispatcher', async () => {
  const saved = await call();
  expect(saved.status, saved.msg).toBe(200);
  const id = saved.data.job_id;
  expect(saved.data).toEqual({ duplicate: false, job_id: id, order_id: 11, printer_id: 7, status: 'PENDING' });
  expect((await call()).data).toEqual({ ...saved.data, duplicate: true });
  expect((await call(11, second)).status).toBe(409);
  expect((await call(12)).status).toBe(409);
  expect((await call(11, full, headers(11, 8))).status).toBe(409);
  const sendBatch = vi.fn(async () => {});
  const service = new ReceiptPrintJobService(f.session.container, { ORDER_QUEUE: { sendBatch } } as unknown as Env);
  expect(await service.dispatchPending()).toEqual({ claimed: 1, enqueued: 1, unknown: 0 });
  expect(sendBatch).toHaveBeenCalledWith([{ body: { action: 'processOrderPrintJob', printJobId: id,
    eventKey: expect.stringMatching(new RegExp(`^order\\.print\\.manual:platform:${key}:[A-Za-z0-9_-]{43}$`)) }, contentType: 'json' }]);
  expect((await call()).data).toEqual({ ...saved.data, duplicate: true, status: 'ENQUEUED' });
  expect((await service.dispatchPending()).claimed).toBe(0);
  expect(sendBatch).toHaveBeenCalledTimes(1);
  const [job] = await f.db.select().from(orderPrintJob);
  const provider = vi.fn<typeof fetch>(async () => Response.json({ ret: 0, msg: 'ok', data: 'receipt' }));
  const message = { action: 'processOrderPrintJob' as const, printJobId: id, eventKey: job.eventKey };
  expect(await service.processMessage(message, provider)).toBe('sent');
  expect((await call()).data).toEqual({ ...saved.data, duplicate: true, status: 'SENT' });
  await service.processMessage(message, provider);
  expect(provider).toHaveBeenCalledTimes(1);
  const logs = await f.db.select().from(systemLog);
  expect(logs).toHaveLength(1);
  expect(logs[0]).toMatchObject({ type: 'order_print', method: 'GET', adminId: 8100 });
  expect(JSON.parse(logs[0].action)).toEqual({ id, order_id: 11, printer_id: 7 });
});

it('preserves the POST event format and prevents reuse of a POST key to create a second print', async () => {
  const sendBatch = vi.fn(async () => {});
  const service = new ReceiptPrintJobService(f.session.container, { ORDER_QUEUE: { sendBatch } } as unknown as Env);
  const actor = { actorId: 8100, actorType: 'admin' as const, supplierId: 0 };
  const input = { printerId: 7, requestKey: key };
  const first = await service.createManualJobs(11, actor, input);
  expect(first.duplicate).toBe(false);
  expect(first.jobs.map(job => job.event_key)).toEqual([`order.print.manual:${key}:7`]);
  expect((await call()).status).toBe(409);
  expect((await service.createManualJobs(11, actor, input)).duplicate).toBe(true);
  expect(sendBatch).toHaveBeenCalledTimes(1);
  expect(await f.db.select().from(orderPrintJob)).toHaveLength(1);
  expect(await f.db.select().from(systemLog)).toHaveLength(0);
});

it('stops before contacting the provider when the queued order changes owner', async () => {
  const saved = await call();
  expect(saved.status, saved.msg).toBe(200);
  const [job] = await f.db.select().from(orderPrintJob);
  const sendBatch = vi.fn(async () => {});
  const service = new ReceiptPrintJobService(f.session.container, { ORDER_QUEUE: { sendBatch } } as unknown as Env);
  await service.dispatchPending();
  await f.db.update(storeOrder).set({ supplierId: 3 }).where(eq(storeOrder.id, 11));
  try {
    expect(await service.processMessage({ action: 'processOrderPrintJob', printJobId: job.id, eventKey: job.eventKey })).toBe('dead');
    const [closed] = await f.db.select().from(orderPrintJob);
    expect(closed.status).toBe('DEAD');
    expect(closed.lastError).toContain('自营订单');
  } finally {
    await f.db.update(storeOrder).set({ supplierId: 0 }).where(eq(storeOrder.id, 11));
  }
});

it('rolls back the intent and receipt on target drift or late revocation', async () => {
  await f.exec(`CREATE FUNCTION drift_print() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF NEW.admin_id=8100 THEN UPDATE order_print_job SET printer_id=8;
    ELSE UPDATE system_role SET rules='' WHERE id=8101; END IF; RETURN NEW; END $$;
    CREATE TRIGGER drift_on_print AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION drift_print();`);
  expect((await call()).status).toBe(409);
  expect((await call(11, second)).status).toBe(ApiErrorCode.ERR_AUTH);
  await empty();
});
