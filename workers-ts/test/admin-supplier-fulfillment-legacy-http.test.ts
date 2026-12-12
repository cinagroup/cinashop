import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq, gt } from 'drizzle-orm';
import { expressCompany, storeOrder, storeOrderCartInfo, storeOrderRefund, systemAdmin, systemMenus } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const platformCarriers = '/adminapi/order/express_list';
const base = '/adminapi/supplier/order/', couriers = base + 'express_list', split = base + 'split_cart_info/';
const view = 'order.view', manage = 'order.manage', numeric = '8711,8712';
const other = 'supplier_order_statistics.view,supplier_bill.view,supplier_directory.manage,supplier_capital.manage,invoice.manage';
const owner = { uid: 5, supplierId: 7, storeId: 9, paid: 1, status: 0 };
const cart = { uid: 5, cartNum: 3, splitSurplusNum: 2, splitStatus: 1, type: 2, relationId: 7, productId: 52, isGift: 1 };
const snapshot = JSON.stringify({ productInfo: { store_name: '商品', image: 'item.png',
  attrInfo: { suk: '蓝色', disk_info: 'private-disk' } }, secret: 'private-snapshot' });

describe('Admin supplier carrier and split selectors', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  async function state() {
    return {
      carriers: await f.db.select().from(expressCompany).orderBy(expressCompany.id),
      orders: await f.db.select().from(storeOrder).orderBy(storeOrder.id),
      carts: await f.db.select().from(storeOrderCartInfo).orderBy(storeOrderCartInfo.id),
      refunds: await f.db.select().from(storeOrderRefund).orderBy(storeOrderRefund.id),
    };
  }
  let initial: Awaited<ReturnType<typeof state>>;
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No tracking, printing or provider reads'));
    f = await adminLegacyHttp([expressCompany, storeOrder, storeOrderCartInfo, storeOrderRefund], [view, manage, numeric, other]);
    session.mockReturnValue(f.session);
    await f.db.insert(systemMenus).values([
      { id: 8711, authType: 2, apiUrl: couriers, methods: 'GET' },
      { id: 8712, authType: 2, apiUrl: 'supplier/order/split_cart_info/<id>', methods: 'GET' },
    ]);
    await f.db.insert(expressCompany).values([
      { id: 1, code: 'SF', name: '顺丰', sort: 2, account: 'private-account', key: 'private-key' },
      { id: 2, code: 'ZTO', name: '中通', sort: 2, netName: 'private-site' },
      { id: 3, code: 'YTO', name: '圆通', sort: 9, customerName: 'private-customer' },
      { id: 4, code: 'H', name: 'private-hidden', sort: 15, isShow: 0 },
      { id: 5, code: 'D', name: 'private-disabled', sort: 18, status: 0 },
    ]);
    const root = { pid: -1, uid: 5, supplierId: 0, storeId: 0, supplierAllocationStatus: 2 };
    const child = { ...owner, pid: 20 };
    const orders = [
      { ...root, id: 10 }, { ...owner, id: 11, pid: 10, refundStatus: 3 },
      { ...owner, id: 12, pid: 10, supplierId: 8 }, { ...owner, id: 13, pid: 10, uid: 6 },
      { ...root, id: 14, supplierAllocationStatus: 1 }, { ...owner, id: 15, pid: 14 },
      { ...owner, id: 16, pid: 999 }, { ...owner, id: 17, isDel: 1 }, { ...owner, id: 18, isSystemDel: 1 },
      { ...owner, id: 19, supplierId: 0 },
      { ...owner, id: 20, pid: -1 }, { ...child, id: 21 }, { ...child, id: 22, refundStatus: 2 },
      { ...child, id: 23, status: 1 }, { ...child, id: 24, supplierId: 8 }, { ...child, id: 25, storeId: 10 },
      { ...child, id: 26, uid: 6 }, { ...child, id: 27, isDel: 1 },
      { ...owner, id: 30, pid: -1 }, { ...owner, id: 31, pid: 30 }, { ...owner, id: 32, pid: 30 },
      { ...owner, id: 33, pid: -1 }, { ...owner, id: 34, paid: 0 }, { ...owner, id: 35, shippingType: 2 },
      { ...owner, id: 36, refundStatus: 1 }, { ...owner, id: 37, productType: 2 }, { ...owner, id: 38, productType: 3 },
      ...Array.from({ length: 14 }, (_, i) => ({ ...owner, id: 40 + i })),
    ];
    await f.db.insert(storeOrder).values(orders.map(order => ({ ...order, orderId: 'test-' + order.id,
      userPhone: 'private-phone', virtualInfo: 'private-info' })));
    await f.db.insert(storeOrderRefund).values([
      { id: 1, storeOrderId: 40, supplierId: 7, refundType: 4 },
      { id: 2, storeOrderId: 41, supplierId: 8, refundType: 1 },
      { id: 3, storeOrderId: 21, supplierId: 7, refundType: 0, isCancel: 1 },
      { id: 4, storeOrderId: 21, supplierId: 7, refundType: 0, isDel: 1 },
      { id: 5, storeOrderId: 21, supplierId: 7, refundType: 6 },
    ]);
    const items = [
      { ...cart, oid: 11, cartInfo: snapshot }, { ...cart, oid: 12, relationId: 8 },
      { ...cart, oid: 21, cartInfo: snapshot }, { ...cart, oid: 21, splitStatus: 2, splitSurplusNum: 0 },
      { ...cart, oid: 21, splitSurplusNum: 0 }, { ...cart, oid: 22 }, { ...cart, oid: 23 },
      { ...cart, oid: 31 }, { ...cart, oid: 32 }, { ...cart, oid: 42, relationId: 8 },
      { ...cart, oid: 43, uid: 6 }, { ...cart, oid: 44, splitSurplusNum: 4 },
      { ...cart, oid: 45, refundNum: 4 }, { ...cart, oid: 46, splitStatus: 3 },
      { ...cart, oid: 47, cartId: 'dup' }, { ...cart, oid: 47, cartId: 'dup' },
      { ...cart, oid: 48, cartInfo: 'x'.repeat(65537) }, { ...cart, oid: 49, cartInfo: '{' },
      { ...cart, oid: 50 }, { ...cart, oid: 50, splitStatus: 2, splitSurplusNum: 0, relationId: 8 },
      { ...cart, oid: 51, type: 1, relationId: 9 }, { ...cart, oid: 52, cartId: ' 12' },
      { ...cart, oid: 53, type: 0, relationId: 0 },
    ];
    await f.db.insert(storeOrderCartInfo).values(items.map((item, i) => ({
      id: i + 1, unique: 'item-' + i, cartId: 'cart-' + i, ...item,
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
  async function read(path: string, role: string | null = view, headers?: Record<string, string>) {
    const response = await f.request(path, role, 'GET', undefined, headers);
    expect(response.status, path).toBe(200);
    expect(response.headers.get('cache-control')).toContain('private, no-store');
    const body = await response.json<{ status: number; data: unknown }>();
    expect(JSON.stringify(body)).not.toMatch(/private-|cart_info|disk_info/);
    if (body.status !== 200) expect(body.data).toBeNull();
    return body;
  }

  it('requires platform order authority on the two exact reads and rejects alternate paths, duplicate queries and GET bodies', async () => {
    for (const path of [couriers, split + '11']) {
      for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, path)).toBe(view);
      expect(requiredAdminPermission('POST', path)).toBeNull();
      for (const denied of [null, 'customer', other, numeric]) {
        expect(await read(path, denied)).toMatchObject({ status: denied === null ? ApiErrorCode.ERR_LOGIN
          : denied === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH });
      }
      expect((await read(path, view, { 'content-length': '1' })).status).toBe(400);
      expect((await f.request(path.replace('/adminapi/', '/api/admin/'), view)).status).toBe(404);
    }
    for (const id of ['0', '01', '%31%31', '2147483648', '11?supplier_id=%xx', '11?supplier_id=7&supplier_%69d=8'])
      expect((await read(split + id)).status, id).toBe(400);
    expect(session).not.toHaveBeenCalled();
    for (const path of [couriers, split + '11']) {
      const head = await f.request(path, manage, 'HEAD');
      expect(head.headers.get('cache-control')).toContain('no-store');
      expect(await head.text()).toBe('');
    }
    expect(session).toHaveBeenCalledTimes(2);
  });

  it('checks live order permissions on the exact platform carrier selector', async () => {
    expect(requiredAdminPermission('GET', platformCarriers)).toBe(view);
    expect(requiredAdminPermission('PUT', platformCarriers)).toBeNull();
    for (const role of [other, numeric, 'customer', null]) {
      expect((await read(platformCarriers, role)).status).not.toBe(200);
    }
    const head = await f.request(platformCarriers, manage, 'HEAD');
    expect(head.headers.get('cache-control')).toContain('no-store');
    expect(await head.text()).toBe('');
    expect((await read(platformCarriers, view, { 'content-length': '1' })).status).toBe(400);
  });

  it.each([couriers, platformCarriers])('projects enabled local carriers only and enforces the size cap on %s', async route => {
    expect((await read(route)).data).toEqual([
      { id: 3, code: 'YTO', name: '圆通' }, { id: 1, code: 'SF', name: '顺丰' }, { id: 2, code: 'ZTO', name: '中通' },
    ]);
    for (const query of ['?page=1', '?supplier_id=7', '?code=SF']) expect((await read(route + query)).status).toBe(400);
    await f.exec('INSERT INTO express_company (id) SELECT generate_series(10,2055)');
    try { expect((await read(route)).status).toBe(400); }
    finally { await f.db.delete(expressCompany).where(gt(expressCompany.id, 5)); }
  });

  it('limits mixed allocations to the addressed owner and resolves a unique pending child on supplier roots', async () => {
    expect((await read(split + '11?supplier_id=7', manage)).data).toEqual([{
      id: 1, cart_id: 'cart-0', product_id: 52, sku_unique: '', cart_num: 3, refund_num: 0, surplus_num: 2,
      is_gift: 1, product_name: '商品', image: 'item.png', sku: '蓝色',
    }]);
    expect((await read(split + '12?supplier_id=8')).data).toMatchObject([{ id: 2 }]);
    const rootResult = await read(split + '20?supplier_id=7');
    expect(rootResult).toMatchObject({ status: 200, data: [{ id: 3, cart_id: 'cart-2', surplus_num: 2 }] });
    expect(await read(split + '21')).toEqual(rootResult);
    expect((await read(split + '31')).data).toMatchObject([{ id: 8 }]);
    expect((await read(split + '53')).data).toMatchObject([{ id: 23, cart_id: 'cart-22', surplus_num: 2 }]);
    for (const id of ['22', '23', '33']) expect((await read(split + id)).data).toEqual([]);
    for (const id of ['10', '11?supplier_id=8', '12?supplier_id=7', '13', '15', '16', '17', '18', '19', '24', '25', '26', '27', '99'])
      expect((await read(split + id)).status, id).toBe(404);
  });

  it('rejects ambiguous pending children, open refunds, virtual and unpaid orders, unowned or malformed carts', async () => {
    for (const id of ['11?uid=5', '11?page=1', '11?supplier_id=07', '30', '34', '35', '36', '37', '38',
      '40', '41', '42', '43', '44', '45', '46', '47', '48', '49', '50', '51', '52'])
      expect((await read(split + id)).status, id).toBe(400);
    await f.db.update(systemAdmin).set({ status: 0 }).where(eq(systemAdmin.id, 8100));
    try {
      for (const path of [couriers, split + '11']) expect((await read(path)).status).toBe(ApiErrorCode.ERR_BANNED);
    } finally { await f.db.update(systemAdmin).set({ status: 1 }).where(eq(systemAdmin.id, 8100)); }
  });
});
