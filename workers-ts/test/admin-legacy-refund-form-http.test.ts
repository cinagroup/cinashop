import { eq, sql } from 'drizzle-orm';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createApp } from '@/app';
import type { Container } from '@/lib/di';
import { systemAdmin, systemMenus, systemRole, systemSupplier, storeOrder, storeOrderCartInfo,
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
  f = await adminRefundEvidenceFixture(undefined, [storeOrderPromotionGiftCouponReward]);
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
    for (const method of ['POST', 'PUT', 'DELETE']) expect(requiredAdminPermission(method, path)).toBeNull();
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
