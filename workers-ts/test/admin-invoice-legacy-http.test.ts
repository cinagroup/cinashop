import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { INVOICE_EVIDENCE_SQL } from '@/migrations/invoiceEvidence';
import {
  storeOrder, storeOrderCartInfo, storeOrderInvoice, storeOrderRefund, storeOrderStatus, systemMenus, user,
} from '@/models/schema';
import { storeOrderInvoiceEvidence as evidence } from '@/models/schema/invoice_evidence';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const base = '/adminapi/order/invoice', list = base + '/list', chart = base + '/chart';
const info = base + '_order_info/', set = base + '/set/', modern = base + 's';
const view = 'invoice.view', manage = 'invoice.manage', otherManager = 'invoice.manage,bill.view';
const reads = [list, chart, info + '41'];
const menus = [...reads, set + '61'].map((apiUrl, index) => ({
  id: 1_900_032_000 + index, authType: 2, apiUrl, methods: apiUrl.startsWith(set) ? 'POST' : 'GET',
}));
const numeric = menus.map(row => row.id).join(',');
const minute = Date.parse('2026-10-12T12:00:00+08:00') / 1000;
const scope = '?' + new URLSearchParams({ start_time: '2026-10-12 12:00', end_time: '2026-10-12 12:00' });
const totals = { all: 6, pending: 2, unissued: 3, issued: 1, refunded: 1, rejected: 1 };
type Result<T> = { status: number; msg: string; data: T };

describe('legacy platform invoice management', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  async function seed(id: number, fields: Partial<typeof storeOrderInvoice.$inferInsert> = {}) {
    const uid = 1000 + id;
    await f.db.insert(storeOrder).values({ id: id + 100, orderId: 'sample-' + id, uid, paid: 1,
      payType: 'yue', payPrice: '9.95', totalPrice: '9.95', realName: '收件人', totalNum: id === 41 ? 1 : 0 });
    await f.db.insert(user).values({ uid, nickname: id === 41 ? '测试%_\\' : '用户' + id,
      phone: id === 41 ? '13800000041' : '' });
    await f.db.insert(storeOrderInvoice).values({ id, uid, orderId: id + 100, invoiceId: id + 200,
      isPay: 1, invoiceAmount: '9.95', addTime: minute + 60, ...fields });
  }
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external calls'));
    f = await adminLegacyHttp([storeOrder, storeOrderInvoice, storeOrderCartInfo, storeOrderRefund,
      storeOrderStatus, user], [view, manage, otherManager, 'order.manage', 'order.view', numeric]);
    session.mockReturnValue(f.session);
    await f.db.insert(systemMenus).values(menus);
    await seed(64, { invoiceAmount: '0.00' }); // No auditable creation baseline.
    await f.exec(INVOICE_EVIDENCE_SQL);
    await seed(41, { addTime: minute, name: '抬头甲', email: 'sample@example.invalid', address: '示例路甲', bank: '示例银行' });
    await f.db.insert(storeOrderCartInfo).values({ id: 1, oid: 141, uid: 1041, cartId: '01',
      productId: 991, cartNum: 1, cartInfo: JSON.stringify({ productInfo: { id: 991, store_name: '样本商品',
        image: '/\\unsafe.example/image.png', attrInfo: { price: '9.95', suk: '蓝' } } }) });
    await seed(42, { addTime: minute + 1, isInvoice: 1, invoiceNumber: '12345678' });
    await seed(43, { addTime: minute + 2, isInvoice: -1 });
    await seed(44, { addTime: minute + 3, isRefund: 1, isInvoice: 1, invoiceNumber: '23456789' });
    await seed(45, { addTime: minute + 4, invoiceTime: minute + 20 });
    await seed(46, { addTime: minute + 59 });
    await seed(47, { addTime: minute + 5, isDel: 1 });
    await seed(48, { addTime: minute + 6, isPay: 0 });
    await seed(49, { uid: 1041 }); // Same invoice UID as #41, but the linked order belongs to 1049.
    await seed(61, { invoiceAmount: '0.00' });
    await seed(62);
    await seed(63);
    await f.db.insert(storeOrderRefund).values({ id: 1, storeOrderId: 162, uid: 1062, refundType: 0, refundPrice: '9.95' });
    // Fail the receipt insert after the invoice update and its evidence trigger.
    await f.exec('ALTER TABLE store_order_status ADD CONSTRAINT fixture_receipt_failure CHECK (oid <> 163)');
  }, 30000);
  beforeEach(() => { session.mockClear(); f.session.close.mockClear(); });
  afterEach(() => {
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

  async function call<T = unknown>(path: string, role: string | null = view, body?: string, extra?: Record<string, string>) {
    const response = await f.request(path, role, body === undefined ? 'GET' : 'POST', body, extra);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('private, no-store');
    return response.json<Result<T>>();
  }
  async function form(id: number) {
    const page = await call<{ list: { revision: string }[] }>(list + '?field=order_number&keyword=sample-' + id);
    expect(page).toMatchObject({ status: 200, data: { count: 1, list: [{ id }] } });
    return { is_invoice: 1, invoice_number: '87654321', remark: '录入', request_id: crypto.randomUUID(),
      revision: page.data.list[0].revision };
  }
  async function state(id: number) {
    return {
      rows: await f.db.select().from(storeOrderInvoice).where(eq(storeOrderInvoice.id, id)),
      evidence: await f.db.select().from(evidence).where(eq(evidence.invoiceId, id)).orderBy(evidence.kind),
      receipts: await f.db.select().from(storeOrderStatus).where(eq(storeOrderStatus.oid, id + 100)),
    };
  }

  it('counts each status over every matching paid, visible application, independently of pagination', async () => {
    const query = scope + '&page=2&limit=1';
    const row = await call(list + query);
    expect(row).toMatchObject({ status: 200, data: { page: 2, limit: 1, count: 6, list: [{ id: 45 }] } });
    expect(await call(modern + query)).toEqual(row);
    expect(await call(chart + query)).toEqual({ status: 200, msg: 'ok', data: totals });
    for (const [status, count] of [['pending', 2], ['0', 3], ['1', 1], ['-1', 1], ['refunded', 1]]) {
      const filtered = scope + '&status=' + status;
      expect(await call(list + filtered)).toMatchObject({ status: 200, data: { count } });
      expect(await call(chart + filtered)).toMatchObject({ status: 200, data: { all: count } });
    }
    expect(await call(chart + '?keyword=nonexistent')).toMatchObject({ data: {
      all: 0, pending: 0, unissued: 0, issued: 0, refunded: 0, rejected: 0,
    } });
  });

  it('searches all documented additional fields literally and never matches a misbound user', async () => {
    for (const keyword of ['示例银行', '示例路甲', 'sample@example.invalid', '13800000041', '测试%_\\', '%', '_']) {
      const query = '?' + new URLSearchParams({ field: 'all', keyword });
      const result = await call(list + query);
      expect(result, keyword).toMatchObject({ status: 200, data: { count: 1,
        list: [{ id: 41, order_db_id: 141, template_id: 241, order_number: 'sample-41' }] } });
      expect(JSON.stringify(result)).not.toContain('13800000041');
      expect(await call(chart + query)).toMatchObject({ data: { all: 1, pending: 1 } });
    }
    expect(await call(list + '?field=invoice_name&keyword=示例银行')).toMatchObject({ data: { count: 0 } });
  });

  it('binds order context to the paid application ID and never to the order ID or invoice template', async () => {
    const result = await call(info + '41', manage);
    expect(result).toMatchObject({ status: 200, data: { invoice_id: 41, order: { id: 141, order_number: 'sample-41' },
      user: { nickname: '测试%_\\' }, cart_items: [{ product_id: 991, product_name: '样本商品', image: '', sku: '蓝' }] } });
    expect(JSON.stringify(result)).not.toMatch(/示例银行|example.invalid|invoice_amount|unsafe.example/);
    expect(await call(modern + '/41/order-info')).toEqual(result);
    for (const id of [141, 241, 47]) expect(await call(info + id)).toMatchObject({ status: 404, data: null });
    for (const id of [48, 49]) expect(await call(info + id)).toMatchObject({ status: 400, data: null });
  });

  it('keeps invoice authority distinct from broad order rules, including legacy numeric API menus', async () => {
    const permissions = new AdminPermissionService(f.session.container);
    expect(new Set(await permissions.resolveRulePermissionKeys(numeric))).toEqual(new Set(['order.view', 'order.manage']));
    expect(await permissions.resolveManyRulePermissionKeys(menus.map(menu => String(menu.id)))).toEqual([
      ['order.view'], ['order.view'], ['order.view'], ['order.manage', 'order.view'],
    ]);
    for (const path of reads) {
      for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, path)).toBe(view);
      for (const denied of [null, 'customer', 'order.view', 'order.manage', numeric]) {
        expect(await call(path, denied)).toMatchObject({ status: denied === null ? ApiErrorCode.ERR_LOGIN
          : denied === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH, data: null });
        expect(await (await f.request(path, denied, 'HEAD')).text()).toBe('');
      }
    }
    expect(requiredAdminPermission('POST', set + '61')).toBe(manage);
    for (const denied of [view, 'order.view', 'order.manage', numeric]) {
      expect(await call(set + '61', denied, '{}')).toMatchObject({ status: ApiErrorCode.ERR_AUTH, data: null });
    }
    expect(session).not.toHaveBeenCalled();
    for (const path of reads) {
      expect(await (await f.request(path, manage, 'HEAD')).text()).toBe('');
      expect((await f.request(path.replace('/adminapi/', '/api/admin/'), manage)).status).toBe(404);
      expect(await (await f.request(path, manage, 'POST', '{}')).json()).toMatchObject({ status: 501, data: null });
    }
    expect(session).toHaveBeenCalledTimes(3);
  });

  it('rejects ambiguous filters, malformed IDs and requests to select additional private fields', async () => {
    for (const path of [list, chart]) {
      for (const query of ['status=0&%73tatus=1', 'status=2', 'field=uid&keyword=01', 'field=bank',
        'keyword=%0A', 'keyword=' + '字'.repeat(101), 'limit=101', 'limit=100&page=102', 'start_time=2026-10-12',
        'start_time=2026-10-12&end_time=2026-10-12+12:00', 'start_time=2039-01-01&end_time=2039-01-01',
        'start_time=2026-02-30&end_time=2026-03-01']) {
        expect(await call(path + '?' + query), query).toMatchObject({ status: 400, data: null });
      }
    }
    for (const id of ['041', '%34%31', '2147483648', '41?uid=1']) {
      expect(await call(info + id)).toMatchObject({ status: 400, data: null });
      expect(await call(set + id, manage, '{}')).toMatchObject({ status: 400, data: null });
    }
  });

  it('rejects malformed or duplicate data, client amounts and missing version or request key', async () => {
    const body = await form(61);
    const valid = JSON.stringify(body);
    const before = await state(61);
    for (const patch of [{ invoice_amount: '0.01' }, { amount: '1.00' }, { id: 62 }, { actor_id: 999 },
      { revision: undefined }, { request_id: undefined }, { request_id: 'bad' }, { is_invoice: '1' },
      { invoice_number: 'ABC12345' }, { is_invoice: -1 }, { remark: '\ud800' }]) {
      expect(await call(set + '61', manage, JSON.stringify({ ...body, ...patch }))).toMatchObject({ status: 400, data: null });
    }
    for (const raw of ['{', '[]', ' '.repeat(4096) + valid, '{"is_\\u0069nvoice":0,' + valid.slice(1)]) {
      expect(await call(set + '61', manage, raw)).toMatchObject({ status: 400, data: null });
    }
    expect(await call(set + '61', manage, valid, { 'content-type': 'text/plain' })).toMatchObject({ status: 400 });
    expect(await state(61)).toEqual(before);
  });

  it('commits a verified net amount and one immutable receipt across both caller paths', async () => {
    const body = await form(61), raw = JSON.stringify(body);
    expect(await call(set + '61', manage, raw)).toMatchObject({ status: 200, msg: '处理成功', data: {
      id: 61, is_invoice: 1, invoice_number: '87654321', invoice_amount: '9.95', committed: true,
      request_id: body.request_id, idempotent: false,
    } });
    const after = await state(61);
    expect(after.evidence.map(row => row.kind)).toEqual(['created', 'issued']);
    expect(after.receipts).toHaveLength(1);
    expect(after.receipts[0].changeType).toBe('admin_invoice_process');
    for (const path of [set + '61', modern + '/61/process']) {
      expect(await call(path, manage, raw)).toMatchObject({ status: 200,
        data: { idempotent: true, committed: true, request_id: body.request_id, superseded: false } });
    }
    expect(await call(set + '61', otherManager, raw)).toMatchObject({ status: 400, data: null });
    for (const patch of [{ remark: '冲突' }, { request_id: crypto.randomUUID() }]) {
      expect(await call(set + '61', manage, JSON.stringify({ ...body, ...patch }))).toMatchObject({ status: 400, data: null });
    }
    expect(await state(61)).toEqual(after);
  });

  it('leaves refunded, unverified historical and failed receipt writes completely unchanged', async () => {
    for (const [id, status] of [[62, 400], [64, 400], [63, 500]]) {
      const body = await form(id), before = await state(id);
      const result = await call(set + id, manage, JSON.stringify(body));
      expect(result, String(id)).toMatchObject({ status, data: null });
      expect(result.msg).not.toContain('fixture_receipt_failure');
      expect(await state(id)).toEqual(before);
    }
  });
});
