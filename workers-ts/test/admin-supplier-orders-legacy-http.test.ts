import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { storeBargain, storeCombination, storeOrder, storeOrderCartInfo, storeOrderStatus, storeProduct,
  storeSeckill, systemMenus, user, userAddress } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const base = '/adminapi/supplier/order/', list = base + 'list', info = base + 'info/';
const history = base + 'status/', split = base + 'split_order/';
const paths = [list, info + '11', history + '11', split + '11'];
const menus = paths.map((apiUrl, i) => ({ id: 1_900_040_600 + i, authType: 2, apiUrl, methods: 'GET' }));
const numeric = menus.map(row => row.id).join(',');
const view = 'order.view', manage = 'order.manage';
const other = 'supplier_order_statistics.view,supplier_bill.view,supplier_directory.manage,supplier_capital.manage,invoice.manage';
const first = Date.parse('2026-10-02T00:00:00+08:00') / 1000;
const query = '?supplier_id=7&time=2026/10/02-2026/10/02';

describe('platform supplier order operations', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external resources'));
    f = await adminLegacyHttp([storeOrder, storeOrderCartInfo, storeOrderStatus,
      storeProduct, storeBargain, storeCombination, storeSeckill, user, userAddress], [view, manage, other, numeric]);
    session.mockReturnValue(f.session);
    await f.db.insert(systemMenus).values(menus);
    await f.db.insert(user).values([{ uid: 100, nickname: '联系昵称' }, { uid: 102, nickname: '注销昵称', isDel: 1 }]);
    await f.db.insert(userAddress).values([
      { id: 1, uid: 100, realName: '联系地址' }, { id: 2, uid: 100, realName: '删除地址', isDel: 1 },
      { id: 3, uid: 102, realName: '注销地址' },
    ]);
    await f.db.insert(storeProduct).values({ id: 13, type: 2, relationId: 7, storeName: '目录项目%_' });
    const leaf = { supplierId: 7, uid: 100, paid: 1, payType: 'weixin', addTime: first, type: 4, pid: 10 };
    await f.db.insert(storeOrder).values([
      { id: 1, orderId: 'platform', addTime: first },
      { id: 10, orderId: 'payment', supplierId: 0, supplierAllocationStatus: 2, pid: -1, uid: 100, realName: 'private-parent' },
      { ...leaf, id: 11, orderId: 'partial', status: 4, refundStatus: 3, payPrice: '6.00',
        tradeNo: 'private-trade', verifyCode: 'private-key', virtualInfo: 'private-virtual' },
      { ...leaf, id: 12, orderId: 'shipped', status: 1, payPrice: '2.00', addTime: first + 86399 },
      { ...leaf, id: 13, orderId: 'different-supplier', supplierId: 8 },
      { ...leaf, id: 14, orderId: 'different-store', storeId: 9, addTime: first + 86400 },
      { ...leaf, id: 15, orderId: 'different-user', uid: 101 },
      { ...leaf, id: 16, orderId: 'system-hidden', isSystemDel: 1 },
      { ...leaf, id: 17, orderId: 'user-hidden', isDel: 1 },
      { ...leaf, id: 18, orderId: 'orphan', pid: 999 },
      { ...leaf, id: 19, orderId: 'unpaid', paid: 0, pid: 0, payType: '' },
      { ...leaf, id: 20, orderId: 'owned-root', pid: -1 },
      { ...leaf, id: 21, orderId: 'owned-child', pid: 20, addTime: first - 1 },
      { ...leaf, id: 22, orderId: 'foreign-parent', pid: 20, supplierId: 8 },
      { ...leaf, id: 23, orderId: 'bad-cart', pid: 0, addTime: first - 1 },
      { ...leaf, id: 24, orderId: 'former-member', pid: 0, uid: 102, addTime: first - 1 },
    ]);
    await f.db.insert(storeOrderCartInfo).values([
      { id: 1, oid: 11, uid: 100, type: 2, relationId: 7, cartId: '41', productId: 13, cartNum: 2, isGift: 1,
        cartInfo: JSON.stringify({ productInfo: { store_name: '测试商品', attrInfo: { suk: '蓝色', disk_info: 'private-code' } } }) },
      { id: 2, oid: 12, uid: 100, cartId: '42', cartNum: 1 },
      { id: 3, oid: 23, uid: 100, type: 2, relationId: 99, cartId: '43', cartNum: 1 },
    ]);
    await f.db.insert(storeOrderStatus).values([
      { id: 2, oid: 11, changeTime: first + 1, changeType: 'next', changeMessage: '后' },
      { id: 1, oid: 11, changeTime: first + 1, changeType: 'custom', changeMessage: '  先  ' },
      { id: 3, oid: 12, changeTime: first, changeMessage: 'other-order' },
      { id: 4, oid: 1, changeTime: first, changeMessage: 'platform' },
    ]);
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

  it('requires platform order permission even when the caller has all supplier reports or numeric API menus', async () => {
    for (const path of paths) {
      for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, path)).toBe(view);
      for (const denied of [null, 'customer', other, numeric]) {
        expect(await read(path, denied)).toMatchObject({ status: denied === null ? ApiErrorCode.ERR_LOGIN
          : denied === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH, data: null });
      }
      expect((await f.request(path.replace('/adminapi/', '/api/admin/'), view)).status).toBe(404);
    }
    expect(session).not.toHaveBeenCalled();
    for (const path of paths) {
      expect(await (await f.request(path, manage, 'HEAD')).text()).toBe('');
    }
    expect(session).toHaveBeenCalledTimes(paths.length);
  });

  it('filters physical fulfillments by supplier, Shanghai date, payment, business state and exact parent number', async () => {
    expect(await read(list + query)).toMatchObject({ status: 200, data: { count: 3, list: [{ id: 19 }, { id: 12 }, { id: 11 }] } });
    expect(await read(list + query.replace('supplier_id=7', 'supplier_id=0'))).toMatchObject({ status: 200, data: {
      count: 4, list: [{ id: 19 }, { id: 13, supplier_id: 8 }, { id: 12 }, { id: 11 }],
    } });
    expect(await read(list + query + '&type=4&pay_type=1&status=1', manage)).toMatchObject({ status: 200,
      data: { count: 1, list: [{ id: 11, order_id: 'partial', status: 4, refund_status: 3, pay_price: '6.00' }] } });
    expect(await read(list + query + '&status=0')).toMatchObject({ data: { count: 1, list: [{ id: 19 }] } });
    expect(await read(list + query + '&order_id=payment&page=2&limit=1')).toMatchObject({ data: {
      count: 2, page: 2, limit: 1, list: [{ id: 11 }],
    } });
    expect(await read(list + '?start_time=' + first + '&end_time=' + first + '&supplier_id=7&paid=1&uid=100'))
      .toMatchObject({ data: { count: 1, list: [{ id: 11 }] } });
  });

  it('uses literal product search and excludes deleted user or address metadata from all-field matches', async () => {
    for (const keyword of ['联系昵称', '联系地址']) {
      expect(await read(list + query + '&order=' + keyword)).toMatchObject({ status: 200, data: { count: 3 } });
    }
    for (const keyword of ['删除地址', '注销地址', '注销昵称']) {
      expect(await read(list + '?real_name=' + keyword)).toMatchObject({ status: 200, data: { count: 0 } });
    }
    expect(await read(list + query + '&field_key=title&order=%25_')).toMatchObject({ status: 200,
      data: { count: 1, list: [{ id: 11 }] } });
  });

  it('projects only owned items and limits split history to one supplier, buyer and store', async () => {
    const detail = await read(info + '11?supplier_id=7');
    expect(detail).toMatchObject({ status: 200, data: { order_id: 'partial', supplier_id: 7, cart_info: [
      { cart_id: '41', product_name: '测试商品', sku: '蓝色', is_gift: 1, cart_num: 2 },
    ] } });
    const rows = await read(split + '11');
    expect(rows).toMatchObject({ status: 200, data: [{ id: 11, cart_info: [{ id: 1 }] }, { id: 12, cart_info: [{ id: 2 }] }] });
    expect(await read(split + '11?page=2&limit=1')).toMatchObject({ status: 200, data: [{ id: 12 }] });
    expect(await read(split + '20')).toMatchObject({ status: 200, data: [{ id: 21 }] });
    expect(await read(split + '19')).toMatchObject({ status: 200, data: [{ id: 19 }] });
    expect(JSON.stringify([detail, rows, await read(list + query)])).not.toMatch(/private-|different-|hidden|orphan/);
    for (const path of [info, split]) {
      expect(await read(path + '23')).toMatchObject({ status: 400, data: null });
    }
  });

  it('uses the exact oid with stable chronological order and never merges sibling or parent messages', async () => {
    const rows = await read(history + '11?page=2&limit=1');
    expect(rows).toMatchObject({ status: 200, data: [
      { id: 1, oid: 11, change_type: 'custom', change_message: '  先  ', change_time: '2026-10-02 00:00:01' },
      { id: 2, oid: 11, change_type: 'next', change_message: '后', change_time: '2026-10-02 00:00:01' },
    ] });
    const general = await f.request('/adminapi/order/status/11', view);
    expect(await general.json()).toEqual(rows);
    expect(await read(history + '19')).toMatchObject({ status: 200, data: [] });
  });

  it('fails closed on missing references, unowned rows, malformed selectors and wrong IDs', async () => {
    for (const path of [info, split, history]) {
      for (const id of ['1', '10', '11?supplier_id=8', '15', '16', '17', '18', '22', '999']) {
        expect(await read(path + id)).toMatchObject({ status: 404, data: null });
      }
      for (const value of ['01', '%31%31', '0', '11?supplier_id=07', '11?uid=100']) {
        expect(await read(path + value)).toMatchObject({ status: 400, data: null });
      }
    }
    for (const suffix of ['&time=', '&status=1&business_status=1', '&status=-4', '&pay_type=6', '&supplier_id=7',
      '&type=9', '&uid=0', '&uid=10&order_id=11', '&start_time=1', '&field_key=unknown', '&unexpected=1']) {
      expect(await read(list + query + suffix)).toMatchObject({ status: 400, data: null });
    }
  });
});
