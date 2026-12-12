import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { storeOrder, storeOrderCartInfo, storeOrderRefund, systemMenus } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const base = '/adminapi/order/';
const detail = base + 'info/', split = base + 'split_order/', cart = base + 'split_cart_info/';
const paths = [detail, split, cart], view = 'order.view', manage = 'order.manage';
const other = 'supplier_order_statistics.view,supplier_directory.manage,invoice.manage,capital_flow.manage';
const menus = paths.map((path, i) => ({ id: 1_900_040_700 + i, authType: 2, apiUrl: path + '1', methods: 'GET' }));
const numeric = menus.map(row => row.id).join(',');

describe('desktop Admin order detail and shipment reads', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external resources'));
    f = await adminLegacyHttp([storeOrder, storeOrderCartInfo, storeOrderRefund], [view, manage, other, numeric]);
    session.mockReturnValue(f.session);
    await f.db.insert(systemMenus).values(menus);
    const order = { uid: 101, paid: 1, shippingType: 1, payPrice: '8.00' };
    const child = { ...order, pid: 1 };
    await f.db.insert(storeOrder).values([
      { ...order, id: 1, orderId: 'root', pid: -1, supplierAllocationStatus: 2, tradeNo: 'private-trade',
        verifyCode: 'private-key', virtualInfo: 'private-card', userIp: 'private-ip' },
      { ...child, id: 2, orderId: 'pending' },
      { ...child, id: 3, orderId: 'shipped', status: 1 },
      { ...child, id: 4, orderId: 'refunded', refundStatus: 2, refundType: 6 },
      { ...child, id: 5, orderId: 'supplier', supplierId: 81 },
      { ...child, id: 6, orderId: 'store', storeId: 82 },
      { ...child, id: 7, orderId: 'different-buyer', uid: 102 },
      { ...child, id: 8, orderId: 'hidden', isDel: 1 },
      { ...child, id: 9, orderId: 'system-hidden', isSystemDel: 1 },
      { ...order, id: 10, orderId: 'ambiguous', pid: -1 },
      { ...order, id: 11, orderId: 'pending-1', pid: 10 },
      { ...order, id: 12, orderId: 'pending-2', pid: 10 },
      { ...order, id: 13, orderId: 'foreign-supplier', pid: 10, supplierId: 81 },
      { ...order, id: 14, orderId: 'foreign-store', pid: 10, storeId: 82 },
      { ...order, id: 15, orderId: 'orphan', pid: 999 },
      { ...order, id: 16, orderId: 'wrong-cart-user' },
      { ...order, id: 17, orderId: 'wrong-cart-supplier' },
      { ...order, id: 18, orderId: 'broken-json' },
      { ...order, id: 19, orderId: 'oversize' },
      { ...order, id: 20, orderId: '1', paid: 0 },
      { ...order, id: 21, orderId: 'writeoff', shippingType: 2 },
      { ...order, id: 22, orderId: 'open-refund', refundStatus: 1 },
      { ...order, id: 23, orderId: 'open-refund-record' },
      { ...order, id: 24, orderId: 'duplicate-cart' },
      { ...order, id: 25, orderId: 'impossible-quantity' },
      { ...order, id: 26, orderId: 'quantity-limit' },
    ]);
    await f.db.insert(storeOrderRefund).values([
      { id: 1, storeOrderId: 23, orderId: 'refund-1', refundType: 1 },
      { id: 2, storeOrderId: 2, orderId: 'refund-2', refundType: 1, isCancel: 1 },
    ]);
    const line = { uid: 101, cartNum: 2, splitSurplusNum: 1, cartId: 'line', productId: 901 };
    await f.db.insert(storeOrderCartInfo).values([
      { ...line, id: 1, oid: 1, cartId: 'source', type: 2, relationId: 81 },
      { ...line, id: 2, oid: 2, cartId: 'active', splitStatus: 1, isGift: 1, cartInfo: JSON.stringify({
        productInfo: { store_name: '商品', attrInfo: { suk: '蓝色', disk_info: 'private-key' } }, other: 'private-field' }) },
      { ...line, id: 3, oid: 2, cartId: 'done', splitStatus: 2, splitSurplusNum: 0 },
      { ...line, id: 4, oid: 2, cartId: 'none', splitSurplusNum: 0 },
      { ...line, id: 5, oid: 5, type: 2, relationId: 81 },
      { ...line, id: 6, oid: 6, type: 1, relationId: 82 },
      { ...line, id: 7, oid: 16, uid: 102 },
      { ...line, id: 8, oid: 17, type: 2, relationId: 81 },
      { ...line, id: 9, oid: 18, cartInfo: 'invalid' },
      { ...line, id: 10, oid: 19, cartInfo: JSON.stringify({ text: 'a'.repeat(65536) }) },
      { ...line, id: 11, oid: 24 }, { ...line, id: 12, oid: 24 },
      { ...line, id: 13, oid: 25, splitSurplusNum: 3 },
    ]);
    await f.exec('INSERT INTO store_order_cart_info(id,oid,uid) SELECT 100+n,26,101 FROM generate_series(1,201) n');
  }, 30000);
  beforeEach(() => { session.mockClear(); f.session.close.mockClear(); });
  afterEach(() => {
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

  async function read(path: string, role: string | null = view) {
    const response = await f.request(path, role);
    expect(response.status, path).toBe(200);
    expect(response.headers.get('cache-control')).toContain('private, no-store');
    return response.json();
  }

  it('preserves the existing order.view numeric menu resolution and rejects unrelated users before opening a session', async () => {
    const permissions = new AdminPermissionService(f.session.container);
    expect(new Set(await permissions.resolveRulePermissionKeys(numeric))).toEqual(new Set([view]));
    for (const path of paths) {
      for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, path + '1')).toBe(view);
      for (const denied of [null, 'customer', other]) {
        expect(await read(path + '1', denied)).toMatchObject({ status: denied === null ? ApiErrorCode.ERR_LOGIN
          : denied === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH, data: null });
      }
    }
    expect(session).not.toHaveBeenCalled();
    for (const path of paths) {
      expect(await read(path + '1', numeric)).toMatchObject({ status: 200 });
      expect(await (await f.request(path + '1', manage, 'HEAD')).text()).toBe('');
    }
    expect(session).toHaveBeenCalledTimes(6);
  });

  it('uses the internal ID and separates original cart snapshots from all current visible fulfillment children', async () => {
    const result = await read(detail + '1');
    expect(result).toMatchObject({ status: 200, data: { id: 1, order_id: 'root', cart_info: [{ cart_id: 'source' }],
      split_order: [{ id: 2 }, { id: 3 }, { id: 4 }, { id: 5 }, { id: 6 }] } });
    const family = await read(split + '1');
    expect(family).toMatchObject({ status: 200, data: [
      { id: 2, cart_info: [{ id: 2, cart_id: 'active', product_name: '商品', sku: '蓝色', is_gift: 1 }, { id: 3 }, { id: 4 }] },
      { id: 3, status: 1 }, { id: 4, refund_status: 2 }, { id: 5, supplier_id: 81 }, { id: 6, store_id: 82 },
    ] });
    expect(JSON.stringify([result, family])).not.toMatch(/private-|hidden|different-buyer/);
    expect(await read(split + '1?page=2&limit=2')).toMatchObject({ status: 200, data: [{ id: 4 }, { id: 5 }] });
    expect(await read(split + '2')).toMatchObject({ status: 200, data: [{ id: 2 }] });
    expect(await read(split + '10')).toMatchObject({ status: 200, data: [{ id: 11 }, { id: 12 }] });
    expect(await read(detail + '20')).toMatchObject({ status: 200, data: { id: 20, order_id: '1' } });
  });

  it('reads only the unique dispatchable child, keeps positive surplus and rejects ambiguous or blocked orders', async () => {
    const before = await f.db.select().from(storeOrderCartInfo).orderBy(storeOrderCartInfo.id);
    const pending = await read(cart + '1');
    expect(pending).toMatchObject({ status: 200, data: [
      { id: 2, cart_id: 'active', product_name: '商品', cart_num: 2, surplus_num: 1, is_gift: 1 },
    ] });
    expect(JSON.stringify(pending)).not.toContain('private-');
    expect(await read(cart + '2')).toEqual(pending);
    for (const id of [3, 4]) expect(await read(cart + id)).toMatchObject({ status: 200, data: [] });
    for (const id of [10, 20, 21, 22, 23, 24, 25]) {
      expect(await read(cart + id)).toMatchObject({ status: 400, data: null });
    }
    expect(await f.db.select().from(storeOrderCartInfo).orderBy(storeOrderCartInfo.id)).toEqual(before);
  });

  it('rejects hidden or wrong-family rows, invalid inputs, corrupt snapshots and complete sets over the size limit', async () => {
    for (const path of paths) {
      for (const id of [7, 8, 9, 13, 14, 15, 999]) {
        expect(await read(path + id)).toMatchObject({ status: 404, data: null });
      }
      for (const suffix of ['01', '%31', '0', '2147483648', '1?uid=101', '1?limit=0', '1?page=1&page=2',
        '16', '17', '18', '19', '26']) {
        expect(await read(path + suffix)).toMatchObject({ status: 400, data: null });
      }
    }
  });
});
