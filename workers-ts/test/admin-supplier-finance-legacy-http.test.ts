import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { storeOrder, storeOrderCartInfo, storeOrderInvoice, storeOrderRefund,
  systemAdmin, systemMenus, systemRole, systemSupplier, user } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const base = '/adminapi/supplier/', invoices = base + 'order/invoice/list', chart = base + 'order/invoice/chart';
const info = base + 'order/invoice_order_info/', refunds = base + 'refund/list', detail = base + 'refund/detail/';
const iv = 'invoice.view', rv = 'refund.view', im = 'invoice.manage', rm = 'refund.manage';
const other = 'order.manage,supplier_directory.manage,supplier_order_statistics.view,supplier_bill.view';
const paths = [invoices, chart, info + '111', refunds, detail + '311'];
const menus = paths.map((apiUrl, i) => ({ id: 8840 + i, authType: 2, apiUrl, methods: 'GET' }));
const numeric = menus.map(row => row.id).join(',');
const owner = { uid: 5, storeId: 9, supplierId: 7 };
const paid = { ...owner, paid: 1, payType: 'yue', payPrice: '9.95', totalNum: 1 };
const mixed = { ...paid, pid: -1, storeId: 0, supplierId: 0, supplierAllocationStatus: 2 };
const invalidOrderIds = [14, 15, 16, 17, 18, 19, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34];
function snapshot(id: number) {
  return { id: 'cart-' + id, uid: 5, cart_num: 1, product_id: id,
    productInfo: { id, store_name: '商品' + id, attrInfo: { suk: '蓝', price: '9.95', disk_info: 'private-disk' } },
    payload: 'private-raw' };
}

describe('platform-only supplier invoice and refund reads', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  async function state() {
    return {
      orders: await f.db.select().from(storeOrder).orderBy(storeOrder.id),
      carts: await f.db.select().from(storeOrderCartInfo).orderBy(storeOrderCartInfo.id),
      invoices: await f.db.select().from(storeOrderInvoice).orderBy(storeOrderInvoice.id),
      refunds: await f.db.select().from(storeOrderRefund).orderBy(storeOrderRefund.id),
    };
  }
  let initial: Awaited<ReturnType<typeof state>>;
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No provider calls'));
    f = await adminLegacyHttp([storeOrder, storeOrderCartInfo, storeOrderInvoice, storeOrderRefund, user, systemSupplier],
      [iv, rv, im, rm, other, numeric]);
    session.mockReturnValue(f.session);
    await f.db.insert(systemMenus).values(menus);
    await f.db.insert(systemSupplier).values([
      { id: 7, supplierName: '供应商七', phone: 'private-phone' },
      { id: 8, supplierName: 'private-deleted', isDel: 1 },
    ]);
    await f.db.insert(user).values({ uid: 5, nickname: '样本' });
    const rows = [
      { ...mixed, id: 10 }, { ...paid, id: 11, pid: 10 }, { ...paid, id: 12, pid: 10, supplierId: 8 },
      { ...paid, id: 13 }, { ...paid, id: 14, supplierId: 0 }, { ...paid, id: 15, isDel: 1 },
      { ...paid, id: 16, isSystemDel: 1 }, { ...paid, id: 17, paid: 0 }, { ...paid, id: 18, pid: 99 },
      { ...paid, id: 19, pid: 10, payType: 'cash' }, { ...mixed, id: 20, supplierAllocationStatus: 1 },
      { ...paid, id: 21, pid: 20 }, { ...paid, id: 22, pid: -1 }, { ...paid, id: 23, pid: 22, supplierId: 8 },
      { ...paid, id: 24, pid: 22, storeId: 8 }, { ...paid, id: 25, pid: 10, uid: 4 },
      { ...paid, id: 26 }, { ...paid, id: 27 }, { ...paid, id: 28, totalNum: 2 },
      { ...paid, id: 29, totalNum: 2 }, { ...paid, id: 30 }, { ...paid, id: 31 }, { ...paid, id: 32 },
      { ...paid, id: 33 }, { ...paid, id: 34 }, { ...paid, id: 35 }, { ...paid, id: 36 },
      { ...paid, id: 37 }, { ...paid, id: 38 }, { ...paid, id: 39 }, { ...paid, id: 40, pid: 22 },
    ];
    await f.db.insert(storeOrder).values(rows.map(o => ({ ...o, orderId: 'order-' + o.id,
      userAddress: '收件地址', virtualInfo: 'private-payload' })));
    const cart = (o: typeof rows[number], i: number) => ({ id: i, oid: o.id, uid: o.id === 31 ? 6 : o.uid,
      productId: o.id, type: o.id === 13 ? 0 : 2, relationId: o.id === 13 ? 0 : o.id === 27 ? 8 : o.supplierId,
      cartNum: 1, unique: 'line-' + i, cartId: 'cart-' + o.id,
      cartInfo: o.id === 30 ? '' : o.id === 32 ? 'x'.repeat(65537) : JSON.stringify(snapshot(o.id)) });
    await f.db.insert(storeOrderCartInfo).values([
      ...rows.filter(o => o.id !== 26).map(o => cart(o, o.id)),
      { ...cart(rows[0], 100), oid: 29, type: 0, relationId: 0 },
    ]);
    const invoice = (id: number) => ({ id: id + 100, uid: id === 25 ? 4 : id === 33 ? 6 : 5, orderId: id, invoiceId: id + 200,
      isPay: id === 34 ? 0 : 1, invoiceAmount: '9.95', name: id === 11 ? '抬头%_' : '抬头' + id,
      cardNumber: 'private-bank', email: 'private-email', addTime: 1000 + id, isInvoice: id === 12 ? 1 : id === 13 ? -1 : 0,
      isRefund: id === 13 ? 1 : 0, isDel: id === 35 ? 1 : 0, category: id === 36 ? 'other' : 'order' });
    await f.db.insert(storeOrderInvoice).values([
      ...rows.filter(o => ![10, 20, 38, 39].includes(o.id)).map(o => invoice(o.id)),
      { ...invoice(37), id: 201 }, // Duplicate active application on the same child.
    ]);
    await f.db.insert(storeOrderRefund).values(rows.filter(o => ![10, 20, 40].includes(o.id)).map(o => ({
      id: o.id + 300, storeOrderId: o.id, orderId: o.id === 11 ? 'refund%_11' : 'refund-' + o.id,
      supplierId: o.id === 33 ? 8 : o.supplierId, uid: o.id === 34 ? 6 : o.uid, storeId: o.id === 35 ? 8 : o.storeId,
      isCancel: o.id === 36 ? 1 : 0, isDel: o.id >= 37 ? 1 : 0,
      refundReason: o.id === 11 ? '错发' : '其他', refundType: o.id === 12 ? 6 : 0,
      applyType: o.id === 12 ? 2 : 1, refundNum: 1, refundPrice: '9.95',
      addTime: Date.parse('2026-10-12T00:00:00+08:00') / 1000 + (o.id - 11) * 86400,
      cartInfo: o.id === 13 ? '{' : JSON.stringify([snapshot(o.id)]), refundImg: 'private-image', refundGoodsImg: 'private-return',
    })));
    initial = await state();
  }, 30000);
  beforeEach(() => { session.mockClear(); f.session.close.mockClear(); });
  afterEach(async () => {
    expect(await state()).toEqual(initial);
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

  async function read(path: string, role: string | null, headers?: Record<string, string>) {
    const response = await f.request(path, role, 'GET', undefined, headers);
    expect(response.status, path).toBe(200);
    expect(response.headers.get('cache-control')).toContain('private, no-store');
    const body = await response.json<{ status: number; data: unknown }>();
    expect(JSON.stringify(body)).not.toMatch(/private-|disk_info|cart_info|card_number|revision|order_context/);
    if (body.status !== 200) expect(body.data).toBeNull();
    return body;
  }

  it('keeps financial domains distinct, rejects numeric URL menus and forbids ordinary writes and alternate mounts', async () => {
    for (const path of paths) {
      const invoice = path.includes('/invoice'), view = invoice ? iv : rv;
      for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, path)).toBe(view);
      expect(requiredAdminPermission('POST', path)).toBeNull();
      for (const role of [null, 'customer', other, numeric, invoice ? rm : im]) {
        expect((await read(path, role)).status, path).toBe(role === null ? ApiErrorCode.ERR_LOGIN
          : role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH);
      }
      expect((await read(path, view, { 'content-length': '3' })).status).toBe(400);
      expect((await f.request(path.replace('/adminapi/', '/api/admin/'), view)).status).toBe(404);
      expect(await (await f.request(path, view, 'POST', '{}')).json()).toMatchObject({ status: 501, data: null });
    }
    for (const path of [info + '01', info + '%31%31%31', detail + '2147483648', detail + '0',
      chart + '?supplier_id=7&supplier_%69d=8', refunds + '?keyword=%FF', refunds + '?keyword=%xx']) {
      expect((await read(path, path.includes('/invoice') ? iv : rv)).status, path).toBe(400);
    }
    expect(session).not.toHaveBeenCalled();
    for (const path of paths) {
      const response = await f.request(path, path.includes('/invoice') ? im : rm, 'HEAD');
      expect(response.headers.get('cache-control')).toContain('no-store');
      expect(await response.text()).toBe('');
    }
    expect(session).toHaveBeenCalledTimes(paths.length);
  });

  it('counts only attributable paid applications before pagination, excluding platform, duplicate and parent invoices', async () => {
    expect(await read(invoices + '?supplier_id=7&page=2&limit=1', iv)).toMatchObject({ status: 200, data: {
      count: 2, page: 2, limit: 1, list: [{ id: 111, order_db_id: 11, order_number: 'order-11', template_id: 211,
        supplier_id: 7, name: '抬头%_', invoice_amount: '9.95' }],
    } });
    expect(await read(chart + '?supplier_id=0&page=2&limit=1', im)).toMatchObject({ status: 200, data: {
      all: 3, pending: 1, issued: 1, unissued: 1, rejected: 1, refunded: 1,
    } });
    expect((await read(chart + '?supplier_id=7', iv)).data).toMatchObject({ all: 2, issued: 0, refunded: 1 });
    for (const suffix of ['?status=1&supplier_id=7', '?field=order_number&keyword=order-12&supplier_id=7',
      '?supplier_id=8&keyword=%25_', '?supplier_id=99']) {
      expect((await read(invoices + suffix, iv)).data).toMatchObject({ list: [], count: 0 });
      expect((await read(chart + suffix, iv)).data).toMatchObject({ all: 0 });
    }
    expect((await read(invoices + '?keyword=%25_', iv)).data).toMatchObject({ count: 1, list: [{ id: 111 }] });
  });

  it('resolves application IDs only and never follows a sibling or mixed payment root', async () => {
    expect((await read(info + '111?supplier_id=7', im)).data).toMatchObject({
      invoice_id: 111, supplier_id: 7, order: { id: 11, order_number: 'order-11' }, user: { nickname: '样本' },
      cart_items: [{ product_id: 11, product_name: '商品11', sku: '蓝' }],
    });
    expect((await read(info + '112?supplier_id=8', iv)).data).toMatchObject({ supplier_id: 8, order: { id: 12 } });
    const missing = await read(info + '999', iv);
    expect(missing.status).toBe(404);
    for (const id of ['11', '211', '111?supplier_id=8', '112?supplier_id=7', '135', '136', '137', '140', '201',
      ...invalidOrderIds.map(n => String(n + 100))]) expect(await read(info + id, iv), id).toEqual(missing);
  });

  it('filters the platform refund list by the exact linked owner, reason, status, literal number and page', async () => {
    expect((await read(refunds + '?supplier_id=7&limit=1&page=2', rm)).data).toMatchObject({
      count: 2, list: [{ id: 311, supplier_id: 7, supplier_name: '供应商七', store_order_id: 11, order_id: 'order-11', refund_order_id: 'refund%_11' }],
    });
    for (const suffix of ['?refund_type=0&apply_type=1&refund_reason=错发', '?order_id=%25_', '?keyword=order-11',
      '?time=2026/10/12-2026/10/12', '?data=2026/10/12-2026/10/13&supplier_id=7']) {
      expect((await read(refunds + suffix, rv)).data).toMatchObject({ count: 1, list: [{ id: 311 }] });
    }
    expect((await read(refunds + '?status=6&supplier_id=7', rv)).data).toMatchObject({ count: 0, list: [] });
    expect((await read(refunds + '?supplier_id=0', rv)).data).toMatchObject({
      count: 3, list: [{ id: 313 }, { id: 312, supplier_name: null }, { id: 311 }],
    });
  });

  it('reads only authorized refund claims, never substitutes current carts or exposes recipient and attachment data', async () => {
    const result = await read(detail + '311?supplier_id=7', rv);
    expect(result.data).toMatchObject({ id: 311, supplier_id: 7, store_order_id: 11, refundHistory: null,
      application_review: { state: 'recorded', basis: 'php_legacy_snapshot', items: [{ product_name: '商品11', quantity: 1 }] } });
    expect(JSON.stringify(result)).not.toContain('收件地址');
    expect((await read(detail + '313', rm)).data).toMatchObject({ application_review: { state: 'unavailable', items: [] } });
    const missing = await read(detail + '999', rv);
    expect(missing.status).toBe(404);
    for (const id of ['11', '111', '311?supplier_id=8', '312?supplier_id=7', '335', '336', '337',
      ...invalidOrderIds.map(n => String(n + 300))]) expect(await read(detail + id, rv), id).toEqual(missing);
  });

  it('rejects ambiguous or unknown parameters and stale actors', async () => {
    for (const path of [invoices + '?supplier_id=07', chart + '?supplier_id=2147483648', chart + '?status=2',
      invoices + '?limit=101', info + '111?uid=5', info + '111?order_id=11', detail + '311?store_id=9',
      refunds + '?apply_type=0', refunds + '?refund_type=7', refunds + '?limit=0', refunds + '?page=502',
      refunds + '?time=2026/02/29-2026/03/01', refunds + '?time=&data=',
      refunds + '?keyword=1&order_id=2', refunds + '?status=0&refund_type=0', refunds + '?supplier_id=-1']) {
      expect((await read(path, path.includes('/invoice') ? iv : rv)).status, path).toBe(400);
    }
    for (const [i, role] of [iv, rv].entries()) {
      await f.db.update(systemAdmin).set({ status: 0 }).where(eq(systemAdmin.id, 8100 + i));
      try { expect((await read(role === iv ? chart : refunds, role)).status).toBe(ApiErrorCode.ERR_BANNED); }
      finally { await f.db.update(systemAdmin).set({ status: 1 }).where(eq(systemAdmin.id, 8100 + i)); }
    }
  });

  it('rechecks the financial grant inside the actual read snapshot after successful middleware authentication', async () => {
    for (const [index, role] of [iv, rv].entries()) {
      const roleId = 8100 + index;
      const db = new Proxy(f.db, {
        get(target, key, receiver) {
          if (key !== 'transaction') return Reflect.get(target, key, receiver);
          return async (...args: Parameters<typeof f.db.transaction>) => {
            await f.db.update(systemRole).set({ rules: other }).where(eq(systemRole.id, roleId));
            return f.db.transaction(...args);
          };
        },
      });
      session.mockReturnValueOnce({ ...f.session, container: { ...f.session.container, db } });
      try {
        expect((await read(role === iv ? info + '111' : detail + '311', role)).status).toBe(ApiErrorCode.ERR_AUTH);
      } finally {
        await f.db.update(systemRole).set({ rules: role }).where(eq(systemRole.id, roleId));
      }
    }
    expect(session).toHaveBeenCalledTimes(2);
  });
});
