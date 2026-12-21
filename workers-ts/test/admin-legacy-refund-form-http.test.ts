import { eq, sql } from 'drizzle-orm';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { applyCreationResponse, creationSelection, makeCreationIntent, parseCreationQuote } from '../../view/admin-ts/src/utils/refundCreation';
import { createApp } from '@/app';
import type { Container } from '@/lib/di';
import { ADMIN_REFUND_CREATION_SQL } from '@/migrations/adminRefundCreation';
import { ADMIN_REFUND_OPERATION_SQL } from '@/migrations/adminRefundOperation';
import { recordSupplierPayment } from '@/services/supplier/SupplierFinanceService';
import { adminRefundOperation, adminRefundCreation, supplierTransactions, supplierFlowingWater, userBrokerage,
  storeOrderRefund, systemAdmin, systemMenus, systemRole, systemSupplier, storeOrder, storeOrderCartInfo,
  storeOrderPromotionGiftCouponReward } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { parseAdminRefundCreation } from '@/services/admin/AdminRefundCreationProtocol';
import * as forms from '@/services/admin/AdminLegacyRefundForm';
import { WechatPayService } from '@/services/wechat/WechatPayService';
import { AlipayRefundService } from '@/services/payment/AlipayRefundService';
import { ApiErrorCode } from '@/utils/errors';
import { adminRefundEvidenceFixture } from './helpers/adminRefundEvidenceFixture';

const wiring = vi.hoisted(() => ({ container: undefined as Container | undefined }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(),
  createContainer: () => wiring.container,
  createAdminDatabaseSession: () => ({ container: wiring.container, close: async () => {} }),
}));
const app = createApp();
const platform = '/adminapi/order/refund/', supplier = '/adminapi/supplier/order/refund/';
const grants = ['order_refund_form.view', 'supplier_order_refund_form.view'];
const rules = ['refund.manage', 'order.view', ...grants].join(',');
let f: Awaited<ReturnType<typeof adminRefundEvidenceFixture>>;
const setRules = (value: string) => f.db.update(systemRole).set({ rules: value }).where(eq(systemRole.id, 1));
const snapshot = async () => ({
  business: await f.snapshot(), applications: await f.applications(), history: await f.statuses(),
  orders: await f.db.select().from(storeOrder).orderBy(storeOrder.id),
  carts: await f.db.select().from(storeOrderCartInfo).orderBy(storeOrderCartInfo.id),
  sequences: await f.db.select().from(sql`pg_sequences`).where(sql`schemaname=current_schema()`).orderBy(sql`sequencename`),
});
beforeEach(async () => {
  f = await adminRefundEvidenceFixture(undefined, [storeOrderPromotionGiftCouponReward, userBrokerage, supplierTransactions, supplierFlowingWater]);
  await f.exec(ADMIN_REFUND_CREATION_SQL);
  await f.exec(ADMIN_REFUND_OPERATION_SQL);
  // The memory fixture creates columns only. Install the order replay indexes
  // required by both supplier settlement journals before recording payment.
  await f.exec('CREATE UNIQUE INDEX sfw_order_id_uq ON supplier_flowing_water(order_id);' +
    'CREATE UNIQUE INDEX stx_order_id_uq ON supplier_transactions(order_id)');
  wiring.container = f.container;
  await setRules(rules);
  await f.db.insert(systemSupplier).values({ id: 31, supplierName: '测试供应商', isShow: 1, isDel: 0 });
  await f.db.update(storeOrder).set({ supplierId: 31 }).where(eq(storeOrder.id, 2));
  await f.db.update(storeOrderCartInfo).set({ type: 2, relationId: 31 }).where(eq(storeOrderCartInfo.oid, 2));
  const forbidden = async () => { throw Error('Unexpected external call'); };
  vi.spyOn(globalThis, 'fetch').mockImplementation(forbidden);
  for (const gateway of [WechatPayService, AlipayRefundService])
    for (const key of ['requestRefund', 'queryRefund'] as const) vi.spyOn(gateway.prototype, key).mockImplementation(forbidden);
}, 30000);
afterEach(async () => {
  try {
    expect(fetch).not.toHaveBeenCalled();
    for (const gateway of [WechatPayService, AlipayRefundService]) {
      expect(gateway.prototype.requestRefund).not.toHaveBeenCalled();
      expect(gateway.prototype.queryRefund).not.toHaveBeenCalled();
    }
  } finally { vi.restoreAllMocks(); wiring.container = undefined; await f?.close(); }
});
function headers(id = 101) {
  return { Authorization: 'Bearer ' + (f.tokens.get(id) ?? ''), 'X-Refund-Operation-Scope': 'v1:admin:' + id };
}
async function read(path: string, id = 101, extra: Record<string, string> = {}) {
  const r = await app.request(path, { headers: { ...headers(id), ...extra } }, f.env);
  expect(r.headers.get('cache-control')).toContain('no-store');
  const result = await r.json() as { status: number; msg: string; data: Awaited<ReturnType<typeof forms.legacyRefundForm>> };
  if (result.status !== 200) expect(result.data).toBeNull();
  expect(JSON.stringify(result)).not.toMatch(/cartInfo|userPhone|realName|authVersion|内部备注|virtualInfo|refundId|execute/);
  return result;
}

it('renders both scopes with the exact current remaining-items quote and a valid creation intent, without any reservation', async () => {
  const before = await snapshot();
  for (const [prefix, id, owner] of [[platform, 1, 0], [supplier, 2, 31]] as const) {
    const result = await read(prefix + id);
    expect(result.status, result.msg).toBe(200);
    const form = result.data;
    expect(form).toMatchObject({ action: '/adminapi/refund/creation/create', method: 'POST', order_id: id,
      supplier_id: owner, refund_price: '10.00', refund_num: 2, requires_idempotency_key: true,
      headers: { 'X-Refund-Operation-Scope': 'v1:admin:101' },
      fields: [{ field: 'refundPrice', max: '10.00', value: '10.00' }, { field: 'reason', required: true, maxlength: 255 }],
      quote: { review: { id, supplierId: owner }, items: [{ cartId: 500 + id, cartNum: 2 }], mode: 'remaining',
        quoteFingerprint: expect.stringMatching(/^[a-f0-9]{64}$/) } });
    const canonical = await app.request('/adminapi/refund/creation/quote', { method: 'POST',
      headers: { ...headers(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ version: 'admin-refund-creation-quote-v1', orderId: id, mode: 'remaining', items: [] }),
    }, f.env);
    expect(await canonical.json()).toMatchObject({ status: 200, data: form.quote });
    const body = { ...form.defaults, refundPrice: '5.00', reason: '隔离核对' };
    expect(parseAdminRefundCreation(body)).toEqual({ ...body, items: [], review: form.quote.review,
      quoteFingerprint: form.quote.quoteFingerprint, quotedPrice: form.quote.quotedPrice });
    expect(() => parseAdminRefundCreation({ ...body, refundPrice: '10.01' })).toThrow('超过');
    const head = await app.request(prefix + id, { method: 'HEAD', headers: headers() }, f.env);
    expect(head.headers.get('cache-control')).toContain('no-store');
    expect(await head.text()).toBe('');
  }
  expect(await snapshot()).toEqual(before);
});

it('requires separate direct grants, order visibility, refund management and the same platform session', async () => {
  for (const [i, prefix] of [platform, supplier].entries()) {
    const path = prefix + (i + 1);
    for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, path)).toBe(grants[i]);
    for (const method of ['POST', 'DELETE']) expect(requiredAdminPermission(method, path)).toBeNull();
    expect(requiredAdminPermission('PUT', path)).toBe(i ? 'supplier_order_refund_submit.manage' : 'order_refund_submit.manage');
    await expect((await app.request(path, { method: 'PUT', headers: headers() }, f.env))
      .json()).resolves.toMatchObject({ status: ApiErrorCode.ERR_AUTH });
    await f.db.insert(systemMenus).values({ id: 5181 + i, apiUrl: prefix + ':id', methods: 'GET', authType: 2, uniqueAuth: grants[i] });
    for (const withheld of ['order.view', 'refund.manage', grants[i]]) {
      await setRules(rules.split(',').filter(key => key !== withheld).concat(String(5181 + i)).join(','));
      expect((await read(path)).status).toBe(ApiErrorCode.ERR_AUTH);
    }
    await setRules(rules);
    for (const id of [0, 102, 103]) expect((await read(path, id)).status).not.toBe(200);
    for (const h of ['', 'v1:admin:100']) expect((await read(path, 101, { 'X-Refund-Operation-Scope': h })).status).toBe(412);
    expect((await read(path, 100)).status).toBe(200);
  }
  await f.db.update(systemAdmin).set({ divisionId: 8 }).where(eq(systemAdmin.id, 100));
  expect((await read(platform + 1, 100)).status).toBe(ApiErrorCode.ERR_AUTH);
});

it('rejects method and owner overrides, key reuse, stale domains, unassigned lines and inactive suppliers', async () => {
  const before = await snapshot();
  for (const path of [platform + '1', supplier + '2']) {
    for (const h of ['Idempotency-Key', 'X-HTTP-Method-Override', 'X-Supplier-Id', 'X-Store-Id'])
      expect((await read(path, 101, { [h]: '1' })).status).toBe(400);
    expect((await read(path + '?supplier_id=31')).status).toBe(400);
  }
  for (const path of [platform + '2', supplier + '1', supplier + '88']) expect((await read(path)).status).toBe(404);
  expect((await read(platform + '01')).status).toBe(400);
  expect(await read(platform + '22')).toMatchObject({ status: 400, msg: expect.stringContaining('进行中') });
  expect(await snapshot()).toEqual(before);
  await f.db.update(systemSupplier).set({ isShow: 0 }).where(eq(systemSupplier.id, 31));
  expect((await read(supplier + '2')).status).toBe(404);
  await f.db.update(systemSupplier).set({ isShow: 1 }).where(eq(systemSupplier.id, 31));
  await f.db.update(storeOrderCartInfo).set({ relationId: 32 }).where(eq(storeOrderCartInfo.oid, 2));
  expect((await read(supplier + '2')).status).toBe(404);
  await f.db.update(storeOrder).set({ divisionId: 4 }).where(eq(storeOrder.id, 1));
  expect((await read(platform + '1')).status).toBe(404);
});

it('rechecks the grant inside quote preparation after a successful middleware decision', async () => {
  const original = forms.legacyRefundForm;
  const spy = vi.spyOn(forms, 'legacyRefundForm').mockImplementationOnce(async (...args) => {
    await setRules('order.view,refund.manage,supplier_order_refund_form.view');
    return original(...args);
  });
  const before = await snapshot();
  expect((await read(platform + 1)).status).toBe(ApiErrorCode.ERR_AUTH);
  expect(spy).toHaveBeenCalledOnce();
  expect(await snapshot()).toEqual(before);
});

const submitGrants = ['order_refund_submit.manage', 'supplier_order_refund_submit.manage'];
const creationRows = () => f.db.select().from(adminRefundCreation);
const operationRows = () => f.db.select().from(adminRefundOperation);
async function confirmed(index: number) {
  const id = index + 1, path = (index ? supplier : platform) + id;
  await setRules(rules + ',' + submitGrants[index]);
  await f.db.update(storeOrderCartInfo).set({ skuUnique: 'qared001', settlePrice: '3.00' }).where(eq(storeOrderCartInfo.id, id));
  if (index) {
    const [order] = await f.db.select().from(storeOrder).where(eq(storeOrder.id, id));
    await recordSupplierPayment(f.db, order, 1700000000);
  }
  const form = (await read(path)).data;
  expect(form.return_funds).toMatchObject({ method: 'PUT', action: path, requires_confirmation: true,
    if_match: expect.stringMatching(/^"[a-f0-9]{64}"$/u) });
  const body = { ...form.defaults, refundPrice: '7.00', reason: '合成核对', confirmed: true };
  const key = crypto.randomUUID();
  const put = async (input: unknown = body, extra: Record<string, string> = {}, url = path) => {
    const res = await app.request(url, { method: 'PUT', headers: { ...headers(), 'If-Match': form.return_funds.if_match,
      'Idempotency-Key': key, 'Content-Type': 'application/json', ...extra }, body: typeof input === 'string' ? input : JSON.stringify(input) }, f.env);
    expect(res.headers.get('Cache-Control')).toContain('no-store');
    return res.json<{status: number; msg: string; data: unknown}>();
  };
  return { key, body, put, path };
}

it.each([0, 1])('settles confirmed remaining goods once under exact platform ownership %s', async index => {
  const { key, put, body, path } = await confirmed(index);
  const before = await snapshot();
  for (const withheld of ['refund.manage', 'order.view', grants[index], submitGrants[index]]) {
    await setRules([...rules.split(','), ...submitGrants].filter(key => key !== withheld).join(','));
    expect((await put()).status).not.toBe(200);
  }
  await f.db.insert(systemMenus).values({ id: 5187, type: 1, access: 1, authType: 2, methods: 'PUT',
    uniqueAuth: submitGrants[index], apiUrl: path.slice(0, -1) + '<id>' });
  await setRules(rules + ',5187');
  expect((await put()).status).toBe(ApiErrorCode.ERR_AUTH);
  await setRules(rules + ',' + submitGrants[index]);
  expect(await snapshot()).toEqual(before);
  const accepted = await put();
  expect(accepted, accepted.msg).toMatchObject({ status: 200, data: {
    creation: { replayed: false, receipt: { outcome: 'created', orderId: index + 1 } },
    operation: { replayed: false, receipt: { action: 'refund', outcome: 'balance-settled' } } } });
  const after = await snapshot();
  expect(after.business.users.find(item => item.uid === 11)?.nowMoney).toBe('7.00');
  expect(after.business.bills.filter(item => item.type === 'pay_product_refund')).toHaveLength(1);
  expect(after.carts.find(item => item.id === index + 1)?.refundNum).toBe(2);
  const [creation] = await creationRows();
  expect(creation).toMatchObject({ orderId: index + 1, requestKey: key, adminId: 101 });
  expect(await operationRows()).toMatchObject([{ requestKey: key, refundId: creation.refundId }]);
  expect(await f.db.select().from(storeOrderRefund).where(eq(storeOrderRefund.id, creation.refundId!)))
    .toMatchObject([{ applyType: 4, refundType: 6, refundNum: 2, refundPrice: '7.00', supplierId: index ? 31 : 0 }]);
  const checkJournals = async () => {
    const refund = { supplierId: 31, uid: 11, type: 2, payPrice: '7.00', linkId: 'local_refund_2',
      orderId: 'R' + creation.refundId + '-local_refund_2' };
    expect(await f.db.select().from(supplierFlowingWater).where(eq(supplierFlowingWater.pm, 0)))
      .toMatchObject(index ? [{ ...refund, number: '4.20' }] : []);
    expect(await f.db.select().from(supplierTransactions).where(eq(supplierTransactions.pm, 0)))
      .toMatchObject(index ? [refund] : []);
  };
  await checkJournals();
  expect(await put()).toMatchObject({ status: 200, data: { creation: { replayed: true }, operation: { replayed: true } } });
  expect((await put({ ...body, refundPrice: '6.00' })).status).toBe(409);
  const recovery = await app.request('/adminapi/refund/creation/receipt', { method: 'POST',
    headers: { ...headers(), 'Content-Type': 'application/json', 'Idempotency-Key': key },
    body: JSON.stringify({ version: body.version }) }, f.env);
  expect(await recovery.json()).toMatchObject({ status: 200, data: { receipt: { refundId: creation.refundId } } });
  await checkJournals();
  expect(await snapshot()).toEqual(after);
});

it('rejects malformed, cross-session, changed and stale confirmations before reserving goods', async () => {
  const { put, body, path } = await confirmed(0);
  const before = await snapshot();
  for (const extra of [{ 'If-Match': '*' }, { 'Idempotency-Key': '' }, headers(100), { 'X-Admin-Id': '101' },
    { 'X-Supplier-Id': '1' }, { 'X-HTTP-Method-Override': 'POST' }])
    expect((await put(body, extra as Record<string, string>)).status).not.toBe(200);
  for (const input of [{ ...body, confirmed: false }, { ...body, refundPrice: '10.01' }, { ...body, reason: '' },
    { ...body, quoteFingerprint: '0'.repeat(64) }, { ...body, items: [{ cartId: 501, cartNum: 1 }], mode: 'items' },
    { ...body, review: { ...body.review, uid: 22 } }, { ...body, unexpected: 1 },
    JSON.stringify(body).replace('"confirmed":', '"confirmed":false,"confirmed":')])
    expect((await put(input)).status).not.toBe(200);
  for (const url of [path + '?id=1', platform + '01', platform + '2', supplier + '1'])
    expect((await put(body, {}, url)).status).not.toBe(200);
  expect(await snapshot()).toEqual(before);
  await f.db.update(storeOrder).set({ payPrice: '8.00' }).where(eq(storeOrder.id, 1));
  expect((await put()).status).not.toBe(200);
  expect(await creationRows()).toEqual([]);
  expect(await operationRows()).toEqual([]);
  expect(await f.applications()).toEqual(before.applications);
});

it('recovers the committed creation after a settlement receipt failure without creating twice', async () => {
  const { put } = await confirmed(0);
  await f.exec("CREATE FUNCTION stop_settlement() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test'; END $$; CREATE TRIGGER stop_settlement BEFORE INSERT ON admin_refund_operation FOR EACH ROW EXECUTE FUNCTION stop_settlement()");
  expect((await put()).status).not.toBe(200);
  expect(await creationRows()).toHaveLength(1);
  expect(await operationRows()).toEqual([]);
  const after = await snapshot();
  expect(after.business.users.find(item => item.uid === 11)?.nowMoney).toBe('0.00');
  expect(after.carts.find(item => item.id === 1)?.refundNum).toBe(2);
  await f.exec('DROP TRIGGER stop_settlement ON admin_refund_operation');
  await setRules(rules);
  expect((await put()).status).toBe(ApiErrorCode.ERR_AUTH);
  await setRules(rules + ',' + submitGrants[0]);
  expect(await put()).toMatchObject({ status: 200, data: { creation: { replayed: true }, operation: { replayed: false } } });
  expect(await creationRows()).toHaveLength(1);
  expect(await operationRows()).toHaveLength(1);
});

it('checks the supplier again after creation, before refund execution, and recovers with the original key', async () => {
  const { put, key } = await confirmed(1);
  await f.exec("CREATE FUNCTION disable_owner() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN UPDATE system_supplier SET is_show=0 WHERE id=31; RETURN NEW; END $$; CREATE TRIGGER disable_owner AFTER INSERT ON admin_refund_creation FOR EACH ROW EXECUTE FUNCTION disable_owner()");
  expect((await put()).status).not.toBe(200);
  expect(await creationRows()).toMatchObject([{ requestKey: key, outcome: 'created' }]);
  expect(await operationRows()).toEqual([]);
  expect(await f.db.select().from(supplierFlowingWater).where(eq(supplierFlowingWater.pm, 0))).toEqual([]);
  expect((await f.snapshot()).users.find(item => item.uid === 11)?.nowMoney).toBe('0.00');
  await f.db.update(systemSupplier).set({ isShow: 1 }).where(eq(systemSupplier.id, 31));
  expect(await put()).toMatchObject({ status: 200, data: { creation: { replayed: true }, operation: {
    replayed: false, receipt: { outcome: 'balance-settled' } } } });
  expect(await creationRows()).toHaveLength(1);
  expect(await operationRows()).toHaveLength(1);
});

it('honors an abandoned creation without reserving or settling a refund', async () => {
  const { put, body: { confirmed: consent, ...intent }, key } = await confirmed(0);
  expect(consent).toBe(true);
  const before = await snapshot();
  const result = await app.request('/adminapi/refund/creation/abandon', { method: 'POST',
    headers: { ...headers(), 'Content-Type': 'application/json', 'Idempotency-Key': key },
    body: JSON.stringify(intent) }, f.env);
  expect(await result.json()).toMatchObject({ status: 200, data: { receipt: { outcome: 'abandoned' } } });
  expect(await put()).toMatchObject({ status: 200, data: { creation: { replayed: true, receipt: { outcome: 'abandoned' } },
    operation: null } });
  expect(await operationRows()).toEqual([]);
  expect(await snapshot()).toEqual(before);
});

const splitPath = '/adminapi/order/open/refund/1';
const splitGrant = 'order_item_refund.manage', splitRules = rules + ',' + submitGrants[0] + ',' + splitGrant;
const selection = creationSelection(1, 'items', [{ cartId: 501, cartNum: 1 }]);
async function splitRequest(body: unknown, extra: Record<string, string> = {}, path = splitPath) {
  const response = await app.request(path, { method: 'POST', headers: {
    ...headers(), 'Content-Type': 'application/json', ...extra,
  }, body: JSON.stringify(body) }, f.env);
  expect(response.headers.get('Cache-Control')).toContain('no-store');
  return response.json<{status: number; msg: string; data: unknown}>();
}
async function splitIntent() {
  await setRules(splitRules);
  await f.db.update(storeOrderCartInfo).set({ skuUnique: 'qared001', settlePrice: '3.00' }).where(eq(storeOrderCartInfo.id, 1));
  const before = await snapshot();
  const result = await splitRequest(selection);
  expect(result.status, result.msg).toBe(200);
  const form = result.data as Awaited<ReturnType<typeof forms.legacyRefundForm>>;
  expect(form).toMatchObject({ action: splitPath, method: 'POST', order_id: 1, refund_price: '5.00', refund_num: 1,
    defaults: { mode: 'items', items: selection.items, quotedPrice: '5.00' },
    return_funds: { action: splitPath, method: 'POST', requires_confirmation: true, if_match: expect.stringMatching(/^"[a-f0-9]{64}"$/u) } });
  expect(await snapshot()).toEqual(before);
  const intent = await makeCreationIntent(101, parseCreationQuote(form.quote, selection), '3.00', '按一件核对');
  const body = { ...intent.body, confirmed: true };
  const auth = { 'If-Match': form.return_funds.if_match, 'Idempotency-Key': intent.nonce };
  return { body, auth, before, intent, send: () => splitRequest(body, auth, form.return_funds.action) };
}

it('quotes and settles just one selected unit, restoring only its stock and replaying both receipts', async () => {
  const { before, send, auth, body, intent } = await splitIntent();
  const response = await send();
  expect(response).toMatchObject({ status: 200, data: { creation: { replayed: false }, operation: { replayed: false } } });
  expect(await applyCreationResponse(intent, response.data, 'execute')).toMatchObject({ phase: 'resolved',
    operation: { receipt: { outcome: 'balance-settled' } } });
  const after = await snapshot();
  expect(after.carts.find(row => row.id === 1)?.refundNum).toBe(1);
  expect(after.business.users.find(row => row.uid === 11)?.nowMoney).toBe('3.00');
  expect(after.business.products.find(row => row.id === 70)?.stock)
    .toBe(before.business.products.find(row => row.id === 70)!.stock + 1);
  expect(after.business.skus.find(row => row.unique === 'qared001')?.stock)
    .toBe(before.business.skus.find(row => row.unique === 'qared001')!.stock + 1);
  expect(after.orders.map(row => row.id)).toEqual(before.orders.map(row => row.id));
  expect(await send()).toMatchObject({ status: 200, data: { creation: { replayed: true }, operation: { replayed: true } } });
  expect((await splitRequest({ ...body, refundPrice: '2.00' }, auth)).status).toBe(409);
  expect(await snapshot()).toEqual(after);
  expect(await creationRows()).toHaveLength(1);
  expect(await operationRows()).toHaveLength(1);
});

it('requires live item authority and a scoped quote, rejects numeric menus, ambiguous goods and supplier orders', async () => {
  const { auth, body, send } = await splitIntent();
  expect(requiredAdminPermission('POST', splitPath)).toBe(splitGrant);
  await f.db.insert(systemMenus).values({ id: 5723, type: 1, access: 1, authType: 2, methods: 'POST',
    uniqueAuth: splitGrant, apiUrl: 'order/open/refund/<id>' });
  const before = await snapshot();
  for (const withheld of ['refund.manage', 'order.view', grants[0], submitGrants[0], splitGrant]) {
    await setRules(splitRules.split(',').filter(key => key !== withheld).concat('5723').join(','));
    expect((await splitRequest(selection)).status).not.toBe(200);
    expect((await send()).status).not.toBe(200);
  }
  await setRules(splitRules);
  for (const items of [[], [...selection.items, ...selection.items], [{ cartId: 501, cartNum: 3 }], [{ cartId: 502, cartNum: 1 }]])
    expect((await splitRequest({ ...selection, items })).status).not.toBe(200);
  expect((await splitRequest({ ...selection, orderId: 2, items: [{ cartId: 502, cartNum: 1 }] }, {},
    '/adminapi/order/open/refund/2')).status).not.toBe(200);
  expect((await splitRequest(selection, auth)).status).toBe(400);
  expect((await splitRequest({ ...selection, mode: 'remaining', items: [] })).status).toBe(400);
  expect((await splitRequest(body, { ...auth, ...headers(100) })).status).not.toBe(200);
  const remaining = (await read(platform + 1)).data;
  expect((await splitRequest(body, { ...auth, 'If-Match': remaining.return_funds.if_match })).status).toBe(412);
  expect((await splitRequest({ ...body, items: [{ cartId: 501, cartNum: 2 }] }, auth)).status).toBe(412);
  for (const invalid of [{ ...body, confirmed: false }, { ...body, refundPrice: '5.01' }, { ...body, cart_ids: [501] },
    { ...body, mode: 'remaining', items: [] }]) expect((await splitRequest(invalid, auth)).status).not.toBe(200);
  expect(await snapshot()).toEqual(before);
  await f.db.update(storeOrder).set({ payPrice: '9.00' }).where(eq(storeOrder.id, 1));
  expect((await send()).status).not.toBe(200);
  expect(await creationRows()).toEqual([]);
  expect(await operationRows()).toEqual([]);
});

it('resumes only the original selected quantity after a failed execution receipt and rechecks the grant', async () => {
  const { send } = await splitIntent();
  await f.exec("CREATE FUNCTION fail_item() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'stop'; END $$; CREATE TRIGGER fail_item BEFORE INSERT ON admin_refund_operation FOR EACH ROW EXECUTE FUNCTION fail_item()");
  expect((await send()).status).not.toBe(200);
  expect(await creationRows()).toHaveLength(1);
  expect(await operationRows()).toEqual([]);
  const after = await snapshot();
  expect(after.carts.find(row => row.id === 1)?.refundNum).toBe(1);
  expect(after.business.users.find(row => row.uid === 11)?.nowMoney).toBe('0.00');
  await f.exec('DROP TRIGGER fail_item ON admin_refund_operation');
  await setRules(rules + ',' + submitGrants[0]);
  expect((await send()).status).toBe(ApiErrorCode.ERR_AUTH);
  expect(await snapshot()).toEqual(after);
  await setRules(splitRules);
  expect(await send()).toMatchObject({ status: 200, data: { creation: { replayed: true }, operation: { replayed: false } } });
  expect(await creationRows()).toHaveLength(1);
  expect(await operationRows()).toHaveLength(1);
});
