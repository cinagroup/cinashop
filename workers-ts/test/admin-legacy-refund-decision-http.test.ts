import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { createApp } from '@/app';
import { withTx, type Container } from '@/lib/di';
import { adminRefundEvidenceFixture } from './helpers/adminRefundEvidenceFixture';
import { adminRefundOperation, systemMenus, systemRole, systemSupplier, storeOrder, storeOrderCartInfo,
  storeOrderRefund, storeOrderRefundPayment, userBrokerage } from '@/models/schema';
import { WechatPayService } from '@/services/wechat/WechatPayService';
import { AlipayRefundService } from '@/services/payment/AlipayRefundService';
import { reserveRefundQuantities } from '@/services/order/RefundQuantityReservation';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';

const wiring = vi.hoisted(() => ({ container: undefined as Container | undefined }));
vi.mock('@/lib/di', async original => {
  const container = () => {
    if (!wiring.container) throw new Error('No synthetic DB session');
    return wiring.container;
  };
  return { ...await original<typeof import('@/lib/di')>(), createContainer: container,
    createAdminDatabaseSession: () => ({ container: container(), close: async () => {} }) };
});

const app = createApp();
const path = '/adminapi/refund/refund/28', supplier = '/adminapi/supplier/refund/refund/28';
const operations = '/adminapi/refund/operations/';
const grant = 'refund_review_submit.manage', read = 'refund_review_form.view';
const permissions = ['order.view', 'refund.manage', read, grant];
let f: Awaited<ReturnType<typeof adminRefundEvidenceFixture>>;
beforeEach(async () => {
  f = await adminRefundEvidenceFixture(undefined, [adminRefundOperation, userBrokerage]);
  wiring.container = f.container;
  const blocked = async () => { throw new Error('External I/O disabled'); };
  vi.spyOn(globalThis, 'fetch').mockImplementation(blocked);
  vi.spyOn(WechatPayService.prototype, 'requestRefund').mockImplementation(blocked);
  vi.spyOn(WechatPayService.prototype, 'queryRefund').mockImplementation(blocked);
  vi.spyOn(AlipayRefundService.prototype, 'requestRefund').mockImplementation(blocked);
  vi.spyOn(AlipayRefundService.prototype, 'queryRefund').mockImplementation(blocked);
  for (const method of ['log', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
}, 30000);
afterEach(async () => {
  try {
    expect(fetch).not.toHaveBeenCalled();
    expect(AlipayRefundService.prototype.requestRefund).not.toHaveBeenCalled();
    expect(AlipayRefundService.prototype.queryRefund).not.toHaveBeenCalled();
    expect(WechatPayService.prototype.queryRefund).not.toHaveBeenCalled();
  } finally {
    wiring.container = undefined;
    vi.restoreAllMocks();
    await f?.close();
  }
}, 45000);

type Defaults = { version: string; action: string; review: Record<string, unknown>;
  decision: { applyType: number; refundType: number; received: boolean } };
const auth = (id: number) => ({ 'Authori-zation': 'Bearer ' + f.tokens.get(id), 'X-Refund-Operation-Scope': 'v1:admin:' + id });
async function form(url = path, id = 100) {
  const res = await app.request(url, { headers: auth(id) }, f.env);
  const body = await res.json<{status: number; data: { defaults: Defaults }}>();
  expect(body).toMatchObject({ status: 200, data: { refund_id: 28, requires_confirmation: true } });
  const tag = res.headers.get('ETag')!;
  expect(tag).toMatch(/^"[a-f0-9]{64}"$/u);
  const key = crypto.randomUUID();
  const defaults = body.data.defaults;
  const input = { ...defaults, confirmed: true };
  const headers = { ...auth(id), 'Content-Type': 'application/json', 'Idempotency-Key': key };
  const send = async (body: unknown = input, extra = {}, endpoint = url, method = 'PUT') => {
    const result = await app.request(endpoint, { method, headers: { ...headers, 'If-Match': tag, ...extra },
      body: typeof body === 'string' ? body : JSON.stringify(body) }, f.env);
    expect(result.headers.get('Cache-Control')).toContain('no-store');
    return result.json<{status: number; msg: string; data: unknown}>();
  };
  const modern = async (operation: string, value: unknown = defaults) => {
    const result = await app.request(operations + operation, { method: 'POST', headers, body: JSON.stringify(value) }, f.env);
    return result.json();
  };
  return { send, input, modern, tag, key };
}
const receipts = () => f.db.select().from(adminRefundOperation);
const role = (keys: string[]) => f.db.update(systemRole).set({ rules: keys.join(',') }).where(eq(systemRole.id, 1));
async function financial(payType: 'yue' | 'weixin') {
  await f.db.update(storeOrder).set({ payType, status: 0 }).where(eq(storeOrder.id, 28));
  await f.db.update(storeOrderRefund).set({ applyType: 1 }).where(eq(storeOrderRefund.id, 28));
  await f.db.update(storeOrderCartInfo).set({ skuUnique: 'qared001' }).where(eq(storeOrderCartInfo.id, 28));
}

it('approves once with the current direct grants and shares durable evidence across the two protocols', async () => {
  expect(requiredAdminPermission('PUT', path)).toBe(grant);
  expect(requiredAdminPermission('PUT', supplier)).toBe('supplier_' + grant);
  expect(requiredAdminPermission('GET', path)).toBe(read);
  expect(requiredAdminPermission('POST', path)).toBe('refund.manage');
  await role(permissions);
  const { send, input, modern } = await form(path, 101);
  await f.db.insert(systemMenus).values({ id: 9211, type: 1, access: 1, authType: 2, uniqueAuth: grant,
    methods: 'PUT', apiUrl: 'refund/refund/:id' });
  for (const denied of [...permissions.map(key => permissions.filter(p => p !== key)), [...permissions.slice(0, 3), '9211']]) {
    await role(denied);
    expect((await send()).status).not.toBe(200);
  }
  expect(await receipts()).toHaveLength(0);
  await role(permissions);
  expect((await send(input, auth(100))).status).toBe(412);
  expect(await send()).toMatchObject({ status: 200, data: { replayed: false, receipt: { outcome: 'return-approved' } } });
  for (const replay of [await send(), await modern('execute/28')])
    expect(replay).toMatchObject({ status: 200, data: { replayed: true, receipt: { outcome: 'return-approved' } } });
  expect(await modern('receipt', { version: input.version })).toMatchObject({ status: 200, data: { receipt: { outcome: 'return-approved' } } });
  expect((await send({ ...input, review: { ...input.review, refundPrice: '4.00' } })).status).toBe(409);
  await role(permissions.slice(0, 3));
  expect((await send()).status).not.toBe(200);
  expect(await receipts()).toHaveLength(1);
  expect(await f.statuses()).toHaveLength(1);
  expect(WechatPayService.prototype.requestRefund).not.toHaveBeenCalled();
});

it('rejects malformed, unconfirmed, stale and cross-domain commands, leaving the retired POST closed', async () => {
  const { send, input } = await form();
  const before = await f.snapshot();
  for (const extra of [{ 'If-Match': '*' }, { 'Idempotency-Key': '' }, { 'X-Refund-Operation-Scope': 'v1:admin:101' },
    { 'X-HTTP-Method-Override': 'POST' }, { 'X-Supplier-Id': '7' }, { 'Content-Type': 'text/plain' }])
    expect((await send(input, extra)).status).not.toBe(200);
  for (const body of [{ ...input, confirmed: false }, { ...input, action: 'refuse' }, { ...input, version: 'obsolete' },
    { ...input, review: { ...input.review, amount: 5 } }, { ...input, decision: { ...input.decision, received: true } },
    JSON.stringify(input).replace('"received":', '"received":true,"received":')])
    expect((await send(body)).status).not.toBe(200);
  for (const url of [path + '?id=28', path.replace('/28', '/028'), supplier])
    expect((await send(input, {}, url)).status).not.toBe(200);
  expect((await send(input, {}, path, 'POST')).status).toBe(410);
  expect(await f.snapshot()).toEqual(before);
  await f.db.update(storeOrderRefund).set({ remark: 'changed' }).where(eq(storeOrderRefund.id, 28));
  expect((await send()).status).toBe(412);
  expect(await receipts()).toHaveLength(0);
  expect(await f.statuses()).toHaveLength(0);
});

it('checks the active independent supplier and reservation again under lock', async () => {
  await f.db.insert(systemSupplier).values({ id: 7, supplierName: 'Synthetic' });
  await f.db.update(storeOrder).set({ supplierId: 7 }).where(eq(storeOrder.id, 28));
  await f.db.update(storeOrderCartInfo).set({ type: 2, relationId: 7, cartInfo: JSON.stringify({
    uid: 11, oid: 28, product: { id: 70, relation_id: 7, supplier_id: 7 },
  }) }).where(eq(storeOrderCartInfo.id, 28));
  const cartInfo = await withTx(f.container, tx => reserveRefundQuantities(tx, { id: 28, uid: 11 }, [{ cartId: 2028, cartNum: 1 }]));
  await f.db.update(storeOrderRefund).set({ supplierId: 7, cartInfo }).where(eq(storeOrderRefund.id, 28));
  await role(['order.view', 'refund.manage', 'supplier_' + read, 'supplier_' + grant]);
  const stale = await form(supplier, 101);
  await f.db.update(systemSupplier).set({ isShow: 0 });
  expect((await stale.send()).status).not.toBe(200);
  await f.db.update(systemSupplier).set({ isShow: 1 });
  expect((await stale.send()).status).toBe(412);
  const current = await form(supplier, 101);
  expect((await current.send(current.input, auth(103))).status).not.toBe(200);
  expect(await current.send()).toMatchObject({ status: 200, data: { receipt: { outcome: 'return-approved' } } });
  await role([...permissions, 'supplier_' + read, 'supplier_' + grant]);
  expect((await current.send(current.input, {}, path)).status).not.toBe(200);
  expect(await receipts()).toHaveLength(1);
});

it('honors an abandoned key and atomically rolls back a failed receipt before a balance settlement', async () => {
  await financial('yue');
  const abandoned = await form();
  expect(await abandoned.modern('abandon/28')).toMatchObject({ status: 200, data: { receipt: { outcome: 'abandoned' } } });
  expect(await abandoned.send()).toMatchObject({ status: 200, data: { replayed: true, receipt: { outcome: 'abandoned' } } });
  const { send } = await form(), before = await f.snapshot();
  await f.exec("CREATE FUNCTION fail_receipt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic'; END $$; CREATE TRIGGER fail_receipt BEFORE INSERT ON admin_refund_operation FOR EACH ROW EXECUTE FUNCTION fail_receipt()");
  expect((await send()).status).not.toBe(200);
  expect(await f.snapshot()).toEqual(before);
  await f.exec('DROP TRIGGER fail_receipt ON admin_refund_operation');
  expect(await send()).toMatchObject({ status: 200, data: { receipt: { outcome: 'balance-settled' }, execution: { completed: true } } });
  const after = await f.snapshot();
  expect(after.users.find(user => user.uid === 11)?.nowMoney).toBe('5.00');
  expect(after.bills.filter(bill => bill.type === 'pay_product_refund')).toHaveLength(1);
  expect(await send()).toMatchObject({ status: 200, data: { replayed: true } });
  expect(await f.snapshot()).toEqual(after);
});

it('requires explicit receipt of shipped goods before settling a return', async () => {
  await financial('yue');
  await f.db.update(storeOrder).set({ refundStatus: 1, refundType: 4 }).where(eq(storeOrder.id, 28));
  await f.db.update(storeOrderRefund).set({ applyType: 2, refundType: 5 }).where(eq(storeOrderRefund.id, 28));
  const { input, send } = await form();
  expect(input.decision.received).toBe(false);
  expect((await send()).status).not.toBe(200);
  expect(await receipts()).toHaveLength(0);
  expect(await send({ ...input, decision: { ...input.decision, received: true } }))
    .toMatchObject({ status: 200, data: { receipt: { outcome: 'balance-settled' } } });
});

it('recovers admission only after the provider response is lost, even past the request lease', async () => {
  await financial('weixin');
  const { send } = await form();
  vi.mocked(WechatPayService.prototype.requestRefund).mockRejectedValueOnce(new Error('synthetic lost response'));
  expect((await send()).status).not.toBe(200);
  expect(await receipts()).toMatchObject([{ outcome: 'provider-admitted' }]);
  await f.db.update(storeOrderRefundPayment).set({ requestTime: 1 }).where(eq(storeOrderRefundPayment.refundId, 28));
  expect(await send()).toMatchObject({ status: 200, data: { replayed: true, receipt: { outcome: 'provider-admitted' }, execution: null } });
  expect(WechatPayService.prototype.requestRefund).toHaveBeenCalledTimes(1);
});

const agreePath = '/adminapi/refund/agree/history_refund_28';
const supplierAgreePath = '/adminapi/supplier/refund/agree/history_refund_28';
const approvalPermissions = [...permissions, 'return_approval.manage'];
async function agreement(url = agreePath, id = 100, extra: Record<string, string> = {}) {
  const res = await app.request(url, { headers: { ...auth(id), ...extra } }, f.env);
  expect(res.headers.get('Cache-Control')).toContain('no-store');
  expect(res.headers.get('Referrer-Policy')).toBe('no-referrer');
  const result = await res.json<{ status: number; data: { confirmation: string } }>();
  return { ...result, tag: res.headers.get('ETag') };
}
async function confirmReturn(url = agreePath, id = 100, key: string = crypto.randomUUID()) {
  const preview = await agreement(url, id);
  expect(preview).toMatchObject({ status: 200, tag: expect.stringMatching(/^"[a-f0-9]{64}"$/u),
    data: { refund_id: 28, order_no: 'history_order_28', refund_price: '5.00', refund_num: 1, action: 'return',
      requires_confirmation: true, requires_idempotency_key: true, confirmation: expect.stringMatching(/^return:[012]:[a-f0-9]{64}$/u) } });
  expect(JSON.stringify(preview)).not.toMatch(/内部备注|本地读取|uid|address|phone|authVersion/iu);
  return { 'If-Match': preview.tag!, 'Idempotency-Key': key, 'X-Confirm-Return': preview.data.confirmation };
}

it('uses public refund numbers, explicit confirmation and the modern receipt without paying or re-reserving', async () => {
  expect(requiredAdminPermission('GET', agreePath)).toBe('return_approval.manage');
  expect(requiredAdminPermission('GET', supplierAgreePath)).toBe('supplier_return_approval.manage');
  for (const verb of ['PUT', 'POST', 'HEAD', 'DELETE']) expect(requiredAdminPermission(verb, agreePath)).toBeNull();
  const before = await f.snapshot();
  const { modern, key } = await form();
  const headers = await confirmReturn(agreePath, 100, key);
  expect(await f.snapshot()).toEqual(before);
  expect(await receipts()).toEqual([]);
  const result = await agreement(agreePath, 100, headers);
  expect(result).toMatchObject({ status: 200, data: { replayed: false, receipt: { outcome: 'return-approved' } } });
  expect(await agreement(agreePath, 100, headers)).toMatchObject({ status: 200, data: { replayed: true } });
  expect(await modern('receipt', { version: 'admin-refund-operation-v1' })).toMatchObject({ data: { receipt: { outcome: 'return-approved' } } });
  expect(await modern('execute/28')).toMatchObject({ status: 200, data: { replayed: true, receipt: { outcome: 'return-approved' } } });
  const [record] = await receipts();
  expect(record).toMatchObject({ requestKey: headers['Idempotency-Key'], refundId: 28, adminId: 100 });
  expect(await receipts()).toHaveLength(1);
  expect(await f.statuses()).toMatchObject([{ oid: 28, changeType: 'agree_refund_return' }]);
  expect(await f.db.select().from(storeOrderRefund).where(eq(storeOrderRefund.id, 28)))
    .toMatchObject([{ refundType: 4, refundedPrice: '0.00' }]);
  expect(await f.db.select().from(storeOrder).where(eq(storeOrder.id, 28))).toMatchObject([{ refundType: 4, refundStatus: 1 }]);
  const shipping = await f.app.request('/api/order/refund/express', { method: 'POST',
    headers: { 'x-fixture-user': '11', 'content-type': 'application/json' },
    body: JSON.stringify({ id: 28, refund_express: 'LOCAL-RETURN-28', refund_express_name: '本地快递甲',
      refund_phone: '000000', refund_explain: '寄回', refund_img: [] }) }, f.env);
  expect(await shipping.json()).toMatchObject({ status: 200 });
  expect(await agreement(agreePath, 100, headers)).toMatchObject({ status: 200, data: { replayed: true } });
  expect(await f.db.select().from(storeOrderRefund).where(eq(storeOrderRefund.id, 28)))
    .toMatchObject([{ refundType: 5, refundExpress: 'LOCAL-RETURN-28', refundedPrice: '0.00' }]);
  expect(await f.db.select().from(storeOrderRefundPayment)).toEqual([]);
  expect(WechatPayService.prototype.requestRefund).not.toHaveBeenCalled();
});

it('refuses partial confirmations, stale versions, financial decisions, ambiguous numbers and prefetch requests', async () => {
  const headers = await confirmReturn();
  const before = await f.snapshot();
  for (const extra of [
    { 'If-Match': headers['If-Match'] }, { 'Idempotency-Key': headers['Idempotency-Key'] },
    { ...headers, 'X-Confirm-Return': headers['X-Confirm-Return'].replace('return:0:', 'return:2:') },
    { ...headers, 'X-Confirm-Return': 'yes' }, { ...headers, 'If-Match': '"' + 'a'.repeat(64) + '"' },
    { ...headers, 'X-Supplier-Id': '7' }, { ...headers, 'Sec-Purpose': 'prefetch' },
    { ...headers, 'X-Refund-Operation-Scope': 'v1:admin:101' }, { ...headers, 'X-HTTP-Method-Override': 'POST' },
  ]) expect((await agreement(agreePath, 100, extra as Record<string, string>)).status).not.toBe(200);
  for (const suffix of ['28', 'history_order_28', 'history_refund_21', 'history_refund_32', 'history_refund_28?agree=1',
    'history_refund_%32%38', 'history_refund_29'])
    expect((await agreement('/adminapi/refund/agree/' + suffix, 100, headers)).status).not.toBe(200);
  await app.request(agreePath, { method: 'HEAD', headers: { ...auth(100), ...headers } }, f.env);
  expect(await f.snapshot()).toEqual(before);
  await f.db.update(storeOrderRefund).set({ remark: 'changed' }).where(eq(storeOrderRefund.id, 28));
  expect((await agreement(agreePath, 100, headers)).status).toBe(412);
  await f.db.update(storeOrderRefund).set({ orderId: 'history_refund_28' }).where(eq(storeOrderRefund.id, 29));
  expect((await agreement()).status).toBe(404);
  await f.db.update(storeOrderRefund).set({ orderId: '28', applyType: 1 }).where(eq(storeOrderRefund.id, 28));
  expect((await agreement('/adminapi/refund/agree/28')).status).toBe(409);
  expect(await receipts()).toEqual([]);
  expect(await f.statuses()).toEqual([]);
  expect(WechatPayService.prototype.requestRefund).not.toHaveBeenCalled();
});

it('requires the entire live approval role, refuses numeric aliases and shares an abandoned operation fence', async () => {
  const url = '/adminapi/refund/agree/00029';
  await f.db.update(storeOrderRefund).set({ orderId: '00029' }).where(eq(storeOrderRefund.id, 28));
  await role(approvalPermissions);
  const { modern, key } = await form(path, 101);
  const headers = await confirmReturn(url, 101, key);
  await f.db.insert(systemMenus).values({ id: 988, type: 1, authType: 2, access: 1, uniqueAuth: 'return_approval.manage',
    apiUrl: 'refund/agree/<order_id>', methods: 'GET' });
  for (const denied of [...approvalPermissions.map(key => approvalPermissions.filter(item => item !== key)), [...permissions, '988']]) {
    await role(denied);
    expect((await agreement(url, 101)).status).not.toBe(200);
    expect((await agreement(url, 101, headers)).status).not.toBe(200);
  }
  await role(approvalPermissions);
  expect((await agreement(url, 100, headers)).status).toBe(412);
  expect(await receipts()).toEqual([]);
  expect(await modern('abandon/28')).toMatchObject({ status: 200, data: { receipt: { outcome: 'abandoned' } } });
  expect(await agreement(url, 101, headers)).toMatchObject({ status: 200, data: { replayed: true, receipt: { outcome: 'abandoned' } } });
  expect(await f.statuses()).toEqual([]);
});

it('keeps managed approvals scoped, rechecks supplier state, and rolls back if the receipt cannot be persisted', async () => {
  await f.db.insert(systemSupplier).values({ id: 7, supplierName: 'Synthetic' });
  await f.db.update(storeOrder).set({ supplierId: 7 }).where(eq(storeOrder.id, 28));
  await f.db.update(storeOrderCartInfo).set({ type: 2, relationId: 7, cartInfo: JSON.stringify({
    uid: 11, oid: 28, product: { id: 70, relation_id: 7, supplier_id: 7 },
  }) }).where(eq(storeOrderCartInfo.id, 28));
  const cartInfo = await withTx(f.container, tx => reserveRefundQuantities(tx, { id: 28, uid: 11 }, [{ cartId: 2028, cartNum: 1 }]));
  await f.db.update(storeOrderRefund).set({ supplierId: 7, cartInfo }).where(eq(storeOrderRefund.id, 28));
  await role(approvalPermissions);
  expect((await agreement(supplierAgreePath, 101)).status).not.toBe(200);
  expect((await agreement(agreePath)).status).toBe(404);
  await role(['order.view', 'refund.manage', 'supplier_' + read, 'supplier_' + grant, 'supplier_return_approval.manage']);
  const stale = await confirmReturn(supplierAgreePath, 101);
  await f.db.update(systemSupplier).set({ isShow: 0 });
  expect((await agreement(supplierAgreePath, 101, stale)).status).not.toBe(200);
  await f.db.update(systemSupplier).set({ isShow: 1 });
  expect((await agreement(supplierAgreePath, 101, stale)).status).toBe(412);
  const headers = await confirmReturn(supplierAgreePath, 101);
  const before = await f.snapshot();
  await f.exec("CREATE FUNCTION stop_approval() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test'; END $$; CREATE TRIGGER stop_approval BEFORE INSERT ON admin_refund_operation FOR EACH ROW EXECUTE FUNCTION stop_approval()");
  expect((await agreement(supplierAgreePath, 101, headers)).status).not.toBe(200);
  expect(await f.snapshot()).toEqual(before);
  expect(await f.statuses()).toEqual([]);
  expect(await receipts()).toEqual([]);
  await f.exec('DROP TRIGGER stop_approval ON admin_refund_operation');
  expect(await agreement(supplierAgreePath, 101, headers)).toMatchObject({ status: 200, data: { receipt: { outcome: 'return-approved' } } });
  expect(await f.db.select().from(storeOrderCartInfo).where(eq(storeOrderCartInfo.id, 28))).toMatchObject([{ refundNum: 1 }]);
  expect(WechatPayService.prototype.requestRefund).not.toHaveBeenCalled();
});
