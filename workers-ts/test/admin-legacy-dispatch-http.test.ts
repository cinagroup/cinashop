import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { INVOICE_EVIDENCE_SQL } from '@/migrations/invoiceEvidence';
import { deliveryService, expressCompany, orderWaybillJob, storeOrder as order, storeOrderCartInfo as cart,
  storeOrderInvoice, storeOrderPromotions, storeOrderOutbox as outbox, storeOrderRefund, storeOrderRefundPayment,
  storeOrderStatus, storeOrderWriteoff, supplierFlowingWater as flow, supplierTransactions as trade,
  storeConfig, systemConfig, systemLog, systemMenus, systemRole, systemSupplier, user } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { recordSupplierPayment } from '@/services/supplier/SupplierFinanceService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const paths = ['/adminapi/order/delivery/', '/adminapi/order/split_delivery/',
  '/adminapi/supplier/order/delivery/', '/adminapi/supplier/order/split_delivery/'];
const grants = ['order_dispatch.manage', 'order_split_dispatch.manage',
  'supplier_order_dispatch.manage', 'supplier_order_split_dispatch.manage'];
const manage = 'order.manage', full = [...grants, manage, 'supplier_delivery_reminder.manage'].join(',');
const printer = full + ',waybill.manage', delegated = printer + ',supplier_directory.view';
const batchGrant = 'order_batch_dispatch.manage', batchRole = printer + ',' + batchGrant;
const batchOnly = [manage, batchGrant, 'waybill.manage'].join(','), batchNoPrinter = full + ',' + batchGrant;
const manualGrants = ['manual_dispatch.manage', 'supplier_manual_dispatch.manage'];
const manualRoles = [...manualGrants.map(g => full + ',' + g), ...manualGrants.map(g => manage + ',' + g),
  grants[0] + ',' + manualGrants[0], grants[2] + ',' + manualGrants[1], full + ',9876', full + ',9877'];
const numeric = manage + ',9871,9872,9873,9874,9875';
const express = { type: 1, delivery_name: '样本快递', delivery_id: 'LOCAL-125', delivery_code: 'LOCAL' };
const partial = (id: number) => ({ ...express, cart_ids: [{ cart_id: String(500 + id), cart_num: 1 }] });
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external calls'));
  f = await adminLegacyHttp([order, cart, storeOrderStatus, storeOrderRefund, storeOrderRefundPayment, storeOrderInvoice,
    storeOrderPromotions, storeOrderWriteoff, systemSupplier, systemLog, user, expressCompany, deliveryService,
    outbox, flow, trade, orderWaybillJob, systemConfig, storeConfig], [full, manage, numeric, printer, delegated, batchRole, batchOnly, batchNoPrinter, ...grants, ...grants.map(k => k + ',' + manage), ...manualRoles]);
  session.mockReturnValue(f.session);
  await f.exec(INVOICE_EVIDENCE_SQL);
  await f.exec(`CREATE UNIQUE INDEX dispatch_notice ON store_order_outbox(event_key);
    CREATE UNIQUE INDEX dispatch_flow ON supplier_flowing_water(order_id);
    CREATE UNIQUE INDEX dispatch_trade ON supplier_transactions(order_id);
    SELECT setval(pg_get_serial_sequence('store_order','id'), 1000);
    SELECT setval(pg_get_serial_sequence('store_order_cart_info','id'), 2000)`);
  await f.db.insert(expressCompany).values({ id: 1, code: 'LOCAL', name: '样本快递', isShow: 1, status: 1 });
  await f.db.insert(systemSupplier).values({ id: 7, supplierName: '样本商家', isShow: 1 });
  await f.db.insert(systemMenus).values(paths.map((path, i) => ({ id: 9871 + i, type: 1, access: 1, authType: 2,
    methods: 'PUT', uniqueAuth: grants[i], apiUrl: path.slice(10) + '<id>' })));
  await f.db.insert(systemMenus).values({ id: 9875, type: 1, access: 1, authType: 2, methods: 'POST',
    uniqueAuth: batchGrant, apiUrl: 'order/other/batch_delivery' });
  await f.db.insert(systemMenus).values(manualGrants.map((uniqueAuth, i) => ({ id: 9876 + i, type: 1, access: 1,
    authType: 2, methods: 'GET', uniqueAuth, apiUrl: manualPaths[i].slice(10) })));
}, 30000);
afterAll(async () => {
  try { expect(fetch).not.toHaveBeenCalled(); expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length); }
  finally { vi.restoreAllMocks(); await f?.close(); }
});

async function seed(id: number, supplierId = 0, productType = 0) {
  const [created] = await f.db.insert(order).values({ id, orderId: 'dispatch_' + id, uid: 11, paid: 1,
    payTime: 101, payType: 'yue', shippingType: 1, supplierAllocationStatus: 2, supplierId, productType,
    cartId: String(500 + id), payPrice: '20.00', totalPrice: '20.00', totalNum: 4 }).returning();
  await f.db.insert(cart).values({ id, oid: id, cartId: String(500 + id), uid: 11, productId: 71, productType,
    type: supplierId ? 2 : 0, relationId: supplierId, settlePrice: '4.00', cartNum: 4, splitSurplusNum: 4, surplusNum: 4,
    cartInfo: JSON.stringify({ id: String(500 + id), cart_num: 4, truePrice: '5.00', sku: { id: 1, price: '5.00' },
      productInfo: { id: 71, supplier_id: supplierId } }) });
  if (supplierId) await recordSupplierPayment(f.db, created, 101);
}
type Result = { status: number; msg: string; data: { order_id: number; remaining_order_id: number; idempotent: boolean } };
async function submit(path: string, body: unknown, role = full, key: string = crypto.randomUUID(), headers: Record<string, string> = {}) {
  const response = await f.request(path, role, 'PUT', typeof body === 'string' ? body : JSON.stringify(body),
    { 'Idempotency-Key': key, ...headers });
  expect(response.headers.get('cache-control')).toContain('private, no-store');
  return response.json<Result>();
}
const current = async (id: number) => (await f.db.select().from(order).where(eq(order.id, id)))[0];

it('requires an explicit matching capability and order management while retaining POST authority', async () => {
  expect(requiredAdminPermission('POST', paths[0] + ':id')).toBe(manage);
  for (const [i, path] of paths.entries()) {
    expect(requiredAdminPermission('PUT', path + ':id')).toBe(grants[i]);
    expect(requiredAdminPermission('PUT', path + '11')).toBe(grants[i]);
    await seed(11 + i, i >= 2 ? 7 : 0);
    for (const role of [manage, grants[i], numeric, grants[(i + 1) % 4] + ',' + manage])
      expect((await submit(path + (11 + i), i % 2 ? partial(11 + i) : express, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
    expect((await current(11 + i)).status).toBe(0);
  }
});

it.each([0, 2])('dispatches exactly the specified merchant order and recovers one receipt for domain %i', async i => {
  const id = 21 + i, key = crypto.randomUUID(), path = paths[i] + id;
  await seed(id, i ? 7 : 0);
  expect((await submit(paths[2 - i] + id, express)).status).toBe(404);
  const result = await submit(path, express, full, key);
  expect(result).toMatchObject({ status: 200, data: { split: false, order_id: id, remaining_order_id: null,
    queued: false, idempotent: false, request_key: key } });
  expect(await current(id)).toMatchObject({ status: 1, deliveryType: 'express', deliveryId: 'LOCAL-125', deliveryCode: 'LOCAL' });
  expect(await submit(path, express, full, key)).toMatchObject({ status: 200, data: { ...result.data, idempotent: true } });
  expect((await submit(path, { ...express, delivery_id: 'DIFFERENT' }, full, key)).status).toBe(409);
  expect((await submit(path, express)).status).toBe(409);
  expect(await f.db.select().from(outbox).where(eq(outbox.aggregateId, id))).toMatchObject([{ status: 'PENDING',
    payload: { orderId: id, deliveryType: 'express', deliveryId: 'LOCAL-125' } }]);
  expect(await f.db.select().from(storeOrderStatus).where(eq(storeOrderStatus.oid, id))).toHaveLength(1);
});

it.each([1, 3])('partitions real lines and value, replays without resplitting and dispatches the remainder for domain %i', async i => {
  const id = 30 + i, owner = i === 3 ? 7 : 0, key = crypto.randomUUID(), path = paths[i] + id;
  await seed(id, owner);
  const remind = async (oid: number) => (await f.request('/adminapi/order/deliver_remind/7/' + oid, full, 'PUT')).json<Result>();
  if (owner) expect((await remind(id)).status).toBe(200);
  const payments = await f.db.select().from(trade).orderBy(trade.id);
  const body = partial(id);
  const result = await submit(path, body, full, key);
  expect(result).toMatchObject({ status: 200, data: { split: true, idempotent: false } });
  const sent = result.data.order_id, remaining = result.data.remaining_order_id;
  expect(await current(id)).toMatchObject({ pid: -1, payPrice: '20.00' });
  expect(await current(sent)).toMatchObject({ pid: id, supplierId: owner, totalNum: 1, payPrice: '5.00', status: 1, isRemind: 0 });
  expect(await current(remaining)).toMatchObject({ pid: id, supplierId: owner, totalNum: 3, payPrice: '15.00', status: 0, isRemind: 0 });
  expect(await submit(path, body, full, key)).toMatchObject({ status: 200, data: { ...result.data, idempotent: true } });
  expect((await submit(path, body)).status).toBe(409);
  expect(await f.db.select().from(order).where(eq(order.pid, id))).toHaveLength(2);
  if (owner) {
    expect((await remind(remaining)).status).toBe(200);
    // Only pending entitlements split. The original cash transaction must stay intact.
    expect(payments.filter(t => t.linkId === 'dispatch_' + id)).toMatchObject([{ payPrice: '20.00' }]);
    expect(await f.db.select().from(trade).orderBy(trade.id)).toEqual(payments);
    expect(await f.db.select().from(flow).where(eq(flow.linkId, 'dispatch_' + id)))
      .toMatchObject([{ status: -1, number: '16.00', payPrice: '20.00' }]);
    for (const child of [sent, remaining]) {
      const row = await current(child);
      expect(await f.db.select().from(flow).where(eq(flow.linkId, row.orderId)))
        .toMatchObject([{ status: 0, number: child === sent ? '4.00' : '12.00', payPrice: row.payPrice }]);
    }
  }
  expect(await submit(paths[i - 1] + remaining, { ...express, delivery_id: 'REST-125' })).toMatchObject({ status: 200 });
});

it('validates mode-specific fields, tenant selectors and canonical item quantities without writing', async () => {
  await seed(41, 7);
  const path = paths[3] + '41';
  const body = partial(41);
  for (const bad of [{ ...body, uid: 11 }, { ...body, supplier_id: 0 }, { ...body, type: 2 },
    { ...body, delivery_type: 'fictitious' }, { ...body, express_record_type: 2 }, { ...body, delivery_code: 'UNKNOWN' },
    { ...body, delivery_id: '13900000001' }, { ...body, delivery_name: '伪造公司' }, { ...body, cart_ids: [] },
    { ...body, cart_ids: [...body.cart_ids, ...body.cart_ids] }, { ...body, cart_ids: [{ cart_id: '541', cart_num: 5 }] },
    { ...body, cart_ids: [{ cart_id: '541', cart_num: true }] }, { ...body, cart_ids: [{ cart_id: '540', cart_num: 1 }] },
    { ...body, cart_ids: [{ cart_id: '541', cart_num: 1, price: 0 }] }, '{"type":1,"type":1}', { ...body, request_key: crypto.randomUUID() }])
    expect((await submit(path, bad)).status, JSON.stringify(bad)).toBe(400);
  expect((await submit(path, { ...body, supplier_id: 8 })).status).toBe(404);
  expect((await submit(path + '?supplier_id=7', body)).status).toBe(400);
  expect((await submit(path, body, full, 'invalid')).status).toBe(400);
  expect((await submit(path, body, full, crypto.randomUUID(), { 'X-Store-ID': '7' })).status).toBe(400);
  expect((await submit(paths[2] + '41', body)).status).toBe(400);
  expect((await current(41)).status).toBe(0);
  expect(await f.db.select().from(order).where(eq(order.pid, 41))).toEqual([]);
});

it('binds a platform rider from SQL and accepts manual virtual content only on eligible whole orders', async () => {
  await seed(42);
  await seed(43, 7, 3);
  await seed(44, 0, 1);
  await f.db.insert(user).values({ uid: 77, status: 1 });
  await f.db.insert(deliveryService).values({ id: 77, uid: 77, type: 0, relationId: 0, status: 1,
    nickname: '配送样本', phone: '13900000077' });
  const rider = { type: 2, sh_delivery_uid: 77 };
  const virtual = { type: '3', fictitious_content: 'LOCAL-CONTENT' };
  expect((await submit(paths[2] + '43', rider)).status).toBe(400);
  expect((await submit(paths[0] + '42', virtual)).status).toBe(400);
  expect((await submit(paths[0] + '44', virtual)).status).toBe(400);
  expect((await submit(paths[0] + '42', { ...rider, delivery_uid: 77 })).status).toBe(400);
  expect((await submit(paths[0] + '42', { ...rider, delivery_uid: undefined, sh_delivery_uid: 78 })).status).toBe(400);
  expect(await submit(paths[0] + '42', rider)).toMatchObject({ status: 200 });
  expect(await current(42)).toMatchObject({ status: 1, deliveryUid: 77, deliveryName: '配送样本',
    deliveryId: '13900000077', verifyCode: expect.stringMatching(/^\d+$/) });
  expect(await submit(paths[2] + '43', { ...virtual, supplier_id: 7 })).toMatchObject({ status: 200 });
  expect(await current(43)).toMatchObject({ status: 1, deliveryType: 'fictitious', fictitiousContent: 'LOCAL-CONTENT' });
  expect(JSON.stringify(await f.db.select().from(systemLog))).not.toMatch(/LOCAL-CONTENT|13900000077|LOCAL-125/);
});

it('blocks active jobs, open refunds, contradictory ownership and unallocated orders', async () => {
  await seed(45);
  await seed(46, 7);
  await seed(47);
  await seed(48);
  await f.db.insert(orderWaybillJob).values({ eventKey: 'fixture', requestKey: crypto.randomUUID(), requestHash: '0'.repeat(64),
    rootOrderId: 45, orderId: 45, orderNo: 'dispatch_45', supplierId: 0, actorType: 'admin', actorId: 8100,
    fulfillmentMode: 'whole', carrierId: 1, carrierCode: 'LOCAL', carrierName: '样本快递', templateId: 'fixture',
    senderName: '测试', senderPhone: '', senderAddress: '', status: 'UNKNOWN' });
  await f.db.update(cart).set({ cartInfo: '{"productInfo":{"supplier_id":8}}' }).where(eq(cart.oid, 46));
  await f.db.insert(storeOrderRefund).values({ storeOrderId: 47, refundType: 4 });
  await f.db.update(order).set({ supplierAllocationStatus: 1 }).where(eq(order.id, 48));
  expect((await submit(paths[0] + '45', express)).status).toBe(400);
  expect((await submit(paths[2] + '46', express)).status).toBe(404);
  expect((await submit(paths[0] + '47', express)).status).toBe(409);
  expect((await submit(paths[0] + '48', express)).status).toBe(404);
  for (const id of [45, 46, 47, 48]) expect((await current(id)).status).toBe(0);
});

it('rolls back children, lines, settlement, status, notice and receipt together on a late mutation', async () => {
  await seed(49, 7);
  const snapshot = async () => ({
    orders: await f.db.select().from(order).orderBy(order.id), lines: await f.db.select().from(cart).orderBy(cart.id),
    flows: await f.db.select().from(flow).orderBy(flow.id), payments: await f.db.select().from(trade).orderBy(trade.id),
    events: await f.db.select().from(outbox).orderBy(outbox.id), messages: await f.db.select().from(storeOrderStatus).orderBy(storeOrderStatus.id),
    log: await f.db.select().from(systemLog).orderBy(systemLog.id),
  });
  const original = await snapshot();
  for (const condition of ['pid=49 AND status=1', 'id=49']) {
    await f.exec(`CREATE FUNCTION alter_result() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN UPDATE store_order SET pay_price=0 WHERE ${condition}; RETURN NEW; END $$;
      CREATE TRIGGER alter_result AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION alter_result()`);
    try {
      expect((await submit(paths[3] + '49', partial(49))).status).toBe(409);
      expect(await snapshot()).toEqual(original);
    } finally { await f.exec('DROP TRIGGER alter_result ON system_log; DROP FUNCTION alter_result()'); }
  }
});

it('queues electronic labels under the real admin with merchant-specific settings and zero premature delivery', async () => {
  const options = { open: '1', id: '1', temp_id: 'PLATFORM', to_name: '平台仓库', to_tel: '13900000077', to_address: '平台发件地址' };
  await f.db.insert(systemConfig).values(Object.entries(options).map(([field, value]) =>
    ({ menuName: 'config_export_' + field, value, isStore: 0 })));
  const request = { type: 1, express_record_type: 2, delivery_code: 'LOCAL' };
  await seed(50);
  await seed(51, 7);
  const key = crypto.randomUUID(), path = paths[0] + '50';
  expect((await submit(path, request, full, key)).status).toBe(ApiErrorCode.ERR_AUTH);
  expect((await submit(path, { ...request, carrier_id: 2 }, printer)).status).toBe(400);
  expect((await submit(path, { ...request, to_addr: null }, printer)).status).toBe(400);
  const admitted = await submit(path, request, printer, key);
  expect(admitted).toMatchObject({ status: 200, msg: '已受理电子面单任务',
    data: { queued: true, duplicate: false, status: 'PENDING', job_id: expect.any(Number) } });
  expect(await submit(path, request, printer, key)).toMatchObject({ status: 200, data: { ...admitted.data, duplicate: true } });
  expect((await submit(path, { ...request, to_name: '换仓' }, printer, key)).status).toBe(409);
  expect((await submit(path, express, printer)).status).toBe(400);
  expect(await f.db.select().from(orderWaybillJob).where(eq(orderWaybillJob.orderId, 50))).toMatchObject([{
    actorType: 'admin', actorId: 8103, templateId: 'PLATFORM', senderName: '平台仓库', fulfillmentMode: 'whole', status: 'PENDING',
  }]);
  const split = { ...request, cart_ids: partial(51).cart_ids, supplier_id: 7 };
  const store = paths[3] + '51';
  expect((await submit(store, split, printer)).status).toBe(ApiErrorCode.ERR_AUTH);
  expect((await submit(store, split, delegated)).status).toBe(400);
  await f.db.insert(storeConfig).values(Object.entries({ ...options, temp_id: 'TENANT', to_name: '七号仓库',
    to_address: '七号发件地址' }).map(([field, value]) => ({ keyName: 'store_config_export_' + field, value, relationId: 7, type: 2 })));
  const tenant = await submit(store, split, delegated);
  expect(tenant).toMatchObject({ status: 200, data: { queued: true, duplicate: false, status: 'PENDING' } });
  expect(JSON.stringify(tenant)).not.toMatch(/七号|1390000|TENANT/);
  expect(await f.db.select().from(orderWaybillJob).where(eq(orderWaybillJob.orderId, 51))).toMatchObject([{
    actorType: 'admin', actorId: 8104, supplierId: 7, templateId: 'TENANT', senderName: '七号仓库', senderAddress: '七号发件地址',
    fulfillmentMode: 'split', cartSelection: JSON.stringify([{ cartId: '551', cartNum: 1 }]), status: 'PENDING',
  }]);
  for (const id of [50, 51]) {
    expect(await current(id)).toMatchObject({ status: 0, pid: 0, deliveryType: '' });
    expect(await f.db.select().from(outbox).where(eq(outbox.aggregateId, id))).toEqual([]);
  }
});

it('admits automatic batches atomically and binds the unordered set to the actor and each separate job', async () => {
  const endpoint = '/adminapi/order/other/batch_delivery';
  expect(requiredAdminPermission('POST', endpoint)).toBe('order_batch_dispatch.manage');
  const options = { open: '1', id: '1', temp_id: 'BATCH', to_name: '平台仓库', to_tel: '13900000077', to_address: '平台发件地址' };
  await f.db.delete(systemConfig);
  await f.db.insert(systemConfig).values(Object.entries(options).map(([field, value]) =>
    ({ menuName: 'config_export_' + field, value, isStore: 0 })));
  await seed(60);
  await seed(61);
  await seed(62, 7);
  const item = (id: number) => ({ id, request_key: crypto.randomUUID() });
  const orders = [item(61), item(60)], request = crypto.randomUUID();
  const post = async (items: unknown[], role = batchRole, key = request, extra = {}) =>
    (await f.request(endpoint, role, 'POST', JSON.stringify({ orders: items, delivery_code: 'LOCAL', ...extra }),
      { 'Idempotency-Key': key })).json<Result>();
  const state = async () => ({
    jobs: await f.db.select().from(orderWaybillJob).orderBy(orderWaybillJob.id),
    log: await f.db.select().from(systemLog).orderBy(systemLog.id),
  });
  const before = await state();
  for (const role of [printer, batchOnly, batchNoPrinter, numeric])
    expect((await post(orders, role)).status).toBe(ApiErrorCode.ERR_AUTH);
  for (const items of [[], [...orders, item(60)], [orders[0], { ...orders[0], id: 60 }],
    [{ id: 60 }], [{ ...orders[0], request_key: request }], [{ ...orders[0], supplier_id: 7 }],
    Array.from({ length: 11 }, (_, i) => item(60 + i))]) expect((await post(items)).status).toBe(400);
  expect((await post(orders, batchRole, request, { all: true })).status).toBe(400);
  expect((await post([orders[1], item(62)])).status).toBe(404);
  expect(await state()).toEqual(before);
  await f.exec(`CREATE FUNCTION corrupt_first_job() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF NEW.action LIKE 'batch:%' THEN UPDATE order_waybill_job SET sender_name='changed' WHERE order_id=60;
    END IF; RETURN NEW; END $$;
    CREATE TRIGGER corrupt_first_job AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION corrupt_first_job()`);
  try {
    expect((await post(orders)).status).toBe(409);
    expect(await state()).toEqual(before);
  } finally { await f.exec('DROP TRIGGER corrupt_first_job ON system_log; DROP FUNCTION corrupt_first_job()'); }
  const result = await post(orders);
  expect(result).toMatchObject({ status: 200, data: { queued: true, count: 2, duplicate: false, request_key: request,
    jobs: [60, 61].map(order_id => ({ order_id, job_id: expect.any(Number), status: 'PENDING' })) } });
  const committed = await state();
  expect(committed.jobs).toHaveLength(before.jobs.length + 2);
  expect(committed.log.slice(-3).map(row => row.method)).toEqual(['POST', 'POST', 'POST']);
  expect(await post([...orders].reverse())).toMatchObject({ status: 200, data: { ...result.data, duplicate: true } });
  expect((await post([orders[0]])).status).toBe(409);
  expect((await post(orders, batchRole, crypto.randomUUID())).status).toBe(409);
  expect((await submit(paths[0] + '61', { type: 1, express_record_type: 2 }, batchRole, orders[0].request_key)).status).toBe(409);
  expect(await state()).toEqual(committed);
  for (const id of [60, 61, 62]) expect((await current(id)).status).toBe(0);
});

const manualPaths = ['/adminapi/order/hand/batch_delivery', '/adminapi/supplier/order/hand/batch_delivery'];
async function hand(i: number, ids: number[], options: { role?: string; headers?: Record<string,string>; query?: string } = {}) {
  const role = options.role ?? manualRoles[i];
  const [actor] = await f.db.select().from(systemRole).where(eq(systemRole.rules, role));
  const query = options.query ?? '?ids=' + ids.join(',') + (i ? '&supplier_id=7' : '');
  const response = await f.request(manualPaths[i] + query, role, 'GET', undefined, {
    'X-Dispatch-Scope': 'v1:admin:' + actor.id,
    'X-Dispatch-Manifest': ids.map(id => id + ':LOCAL:TEST-' + id).join(','), ...options.headers,
  });
  expect(response.headers.get('cache-control')).toContain('private, no-store');
  const body = await response.json<{status: number; msg: string; data: { confirmation?: string } | null}>();
  return { ...body, tag: response.headers.get('etag') };
}
const confirmed = (preview: Awaited<ReturnType<typeof hand>>, key: string = crypto.randomUUID()) => {
  expect(preview, preview.msg).toMatchObject({ status: 200, tag: expect.stringMatching(/^"[a-f0-9]{64}"$/u) });
  return { 'X-Confirm-Dispatch': preview.data!.confirmation!, 'Idempotency-Key': key, 'If-Match': preview.tag! };
};

for (const [i, path] of manualPaths.entries()) it('executes only a reviewed manual batch and replays without extra notices ' + path, async () => {
  const ids = [70 + i * 2, 71 + i * 2], owner = i ? 7 : 0;
  for (const id of ids) await seed(id, owner);
  expect(requiredAdminPermission('GET', path)).toBe(i ? 'supplier_manual_dispatch.manage' : 'manual_dispatch.manage');
  expect(requiredAdminPermission('HEAD', path)).toBeNull();
  expect((await f.request(path, manualRoles[i], 'HEAD')).status).toBe(405);
  for (const role of [full, batchRole, manualRoles[1-i], manualRoles[2+i], manualRoles[4+i], manualRoles[6+i]])
    expect((await hand(i, ids, { role })).status).not.toBe(200);
  const preview = await hand(i, ids), headers = confirmed(preview);
  expect(preview.data).toMatchObject({ supplier_id: owner, count: 2, orders: ids.map(id => ({
    id, order_id: 'dispatch_' + id, delivery_code: 'LOCAL', delivery_name: '样本快递', delivery_id: 'TEST-' + id, total_num: 4,
  })) });
  for (const id of ids) expect((await current(id)).status).toBe(0);
  const written = await hand(i, ids, { headers });
  expect(written, written.msg).toMatchObject({ status: 200, data: { order_ids: ids, count: 2, supplier_id: owner, idempotent: false } });
  expect(await hand(i, [...ids].reverse(), { headers })).toMatchObject({ status: 200, data: { idempotent: true } });
  expect((await hand(i, [ids[0]], { headers })).status).not.toBe(200);
  expect((await hand(i, ids, { headers: { ...headers, 'X-Dispatch-Manifest':
    ids.map(id => id + ':LOCAL:OTHER-' + id).join(',') } })).status).toBe(409);
  for (const id of ids) {
    expect(await current(id)).toMatchObject({ status: 1, deliveryId: 'TEST-' + id, supplierId: owner, deliveryType: 'express' });
    expect(await f.db.select().from(storeOrderStatus).where(eq(storeOrderStatus.oid, id))).toHaveLength(1);
    expect(await f.db.select().from(outbox).where(eq(outbox.aggregateId, id))).toHaveLength(1);
  }
  const logs = await f.db.select().from(systemLog).where(eq(systemLog.path, '/order/dispatch/' + headers['Idempotency-Key']));
  expect(logs).toHaveLength(1);
  expect(JSON.stringify(logs)).not.toContain('TEST-');
}, 30000);

it('rejects ambiguous manifests, preloads, incomplete consent, cross-merchant and changed manual parcels', async () => {
  await seed(74);
  await seed(75, 7);
  const ids = [74];
  const headers = confirmed(await hand(0, ids));
  const invalidHeaders: Record<string,string>[] = [{ purpose: 'prefetch' }, { 'Sec-Purpose': 'prefetch' }, { 'X-Supplier-ID': '7' },
    { 'If-Match': headers['If-Match'] }, { 'X-Dispatch-Scope': 'v1:admin:1' },
    { 'X-Dispatch-Manifest': '74:UNKNOWN:EXP-1' }, { 'X-Dispatch-Manifest': '75:LOCAL:EXP-1' },
    { 'X-Dispatch-Manifest': '74:LOCAL:13800000000' }];
  for (const overrides of invalidHeaders) {
    expect((await hand(0, ids, { headers: overrides })).status).not.toBe(200);
  }
  for (const query of ['?ids=074', '?ids=74&ids=74', '?ids=74&supplier_id=7', '?ids=74&all=1', '?ids=74,74'])
    expect((await hand(0, ids, { query })).status).toBe(400);
  expect((await hand(0, [74,75], { headers: { 'X-Dispatch-Manifest': '74:LOCAL:A123,75:LOCAL:a123' } })).status).toBe(400);
  expect((await hand(0, [74,75])).status).not.toBe(200);
  expect((await hand(1, [74,75])).status).not.toBe(200);
  expect((await hand(1, [75], { query: '?ids=75&supplier_id=8' })).status).not.toBe(200);
  await f.db.update(order).set({ userAddress: '合成改址' }).where(eq(order.id, 74));
  expect((await hand(0, ids, { headers })).status).toBe(409);
  expect((await current(74)).status).toBe(0);
  expect((await current(75)).status).toBe(0);
}, 30000);

it('rolls back every manual delivery, notice, history and receipt when a late trigger changes an earlier order', async () => {
  const ids = [76,77];
  for (const id of ids) await seed(id);
  const headers = confirmed(await hand(0, ids));
  await f.exec(`CREATE FUNCTION corrupt_manual() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF NEW.action LIKE 'manual:%' THEN UPDATE store_order SET pay_price=2 WHERE id=76;
    END IF; RETURN NEW; END $$;
    CREATE TRIGGER corrupt_manual AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION corrupt_manual()`);
  try { expect((await hand(0, ids, { headers })).status).toBe(409); }
  finally { await f.exec('DROP TRIGGER corrupt_manual ON system_log; DROP FUNCTION corrupt_manual()'); }
  for (const id of ids) {
    expect(await current(id)).toMatchObject({ status: 0, payPrice: '20.00', deliveryId: '' });
    expect(await f.db.select().from(storeOrderStatus).where(eq(storeOrderStatus.oid, id))).toHaveLength(0);
    expect(await f.db.select().from(outbox).where(eq(outbox.aggregateId, id))).toHaveLength(0);
  }
  expect(await f.db.select().from(systemLog).where(eq(systemLog.path, '/order/dispatch/' + headers['Idempotency-Key']))).toHaveLength(0);
  expect((await hand(0, ids, { headers })).status).toBe(200);
}, 30000);
