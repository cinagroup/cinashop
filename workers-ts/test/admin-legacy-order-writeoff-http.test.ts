import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { storeOrder, storeOrderCartInfo, storeOrderRefund, storeOrderWriteoff, storePink, systemMenus, systemRole, systemStore } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { AdminLegacyOrderWriteoffService } from '@/services/admin/AdminLegacyOrderWriteoffService';
import { StoreOrderWriteoffService } from '@/services/order/StoreOrderWriteoffService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const base = '/adminapi/order/', records = base + 'writeoff/records/', cart = base + 'writeOff/cartInfo';
const view = 'order.view', manage = 'order.manage', other = 'writeoff_order.view,store.manage,invoice.manage';
const numeric = '1920901,1920902';
const time = Date.parse('2026-08-31T16:03:31Z') / 1000;
const code = '990000000002';
const product = JSON.stringify({ productInfo: { id: 801, store_name: '测试商品一二三四五六七八九', price: '12.30',
  image: '/static/goods.png', attrInfo: { image: '/api/assets/44', disk_info: 'private-key' } },
  sku: { disk_info: 'private-sku' }, ip: 'private-ip', virtual_info: 'private-card', token: 'private-token' });

describe('desktop Admin GET writeoff history and bounded item preview', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  const snapshot = async () => ({
    orders: await f.db.select().from(storeOrder).orderBy(storeOrder.id),
    items: await f.db.select().from(storeOrderCartInfo).orderBy(storeOrderCartInfo.id),
    history: await f.db.select().from(storeOrderWriteoff).orderBy(storeOrderWriteoff.id),
  });
  let before: Awaited<ReturnType<typeof snapshot>>;
  const execute = vi.spyOn(StoreOrderWriteoffService.prototype, 'execute');
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external requests'));
    f = await adminLegacyHttp([storeOrder, storeOrderCartInfo, storeOrderWriteoff, storeOrderRefund, storePink, systemStore],
      [view, manage, other, numeric]);
    session.mockReturnValue(f.session);
    await f.db.insert(systemMenus).values([
      { id: 1920901, authType: 2, apiUrl: records + '2', methods: 'GET' },
      { id: 1920902, authType: 2, apiUrl: cart, methods: 'GET' },
    ]);
    await f.db.insert(systemStore).values({ id: 12, name: 'Store' });
    const order = { uid: 101, paid: 1, shippingType: 2, storeId: 12, status: 5, totalNum: 3, userPhone: '13812345678',
      realName: 'Buyer', userAddress: 'private-address', virtualInfo: 'private-pin', fictitiousContent: 'private-virtual', tradeNo: 'private-trade' };
    await f.db.insert(storeOrder).values([
      { ...order, id: 1, pid: -1, orderId: 'root' },
      { ...order, id: 2, pid: 1, orderId: 'target', verifyCode: code },
      { ...order, id: 3, orderId: '2', verifyCode: '990000000003', status: 2 },
      { ...order, id: 4, orderId: 'orphan', pid: 999 },
      { ...order, id: 5, orderId: 'other-buyer', pid: 1, uid: 102 },
      { ...order, id: 6, orderId: 'other-store', pid: 1, storeId: 13 },
      { ...order, id: 7, orderId: 'other-supplier', pid: 1, supplierId: 29 },
      { ...order, id: 8, orderId: 'user-deleted', isDel: 1 },
      { ...order, id: 9, orderId: 'deleted', isSystemDel: 1 },
      { ...order, id: 10, orderId: 'virtual', productType: 1, verifyCode: '990000000010' },
      { ...order, id: 11, orderId: 'delivery', shippingType: 1, storeId: 0, deliveryType: 'send', deliveryUid: 211,
        status: 1, verifyCode: '990000000011', supplierId: 81 },
    ]);
    const line = { uid: 101, cartNum: 2, productId: 801, writeTimes: 4, writeSurplusTimes: 2, type: 1, relationId: 12, cartInfo: product };
    await f.db.insert(storeOrderCartInfo).values([
      { ...line, id: 21, oid: 2, cartId: 'first' },
      { ...line, id: 22, oid: 2, cartId: 'card', cartNum: 1, productId: 802, productType: 4, cartInfo: JSON.stringify({
        product: { id: 802, storeName: '次卡', image: 'https://fixture.invalid/image?token=private-ticket' }, truePrice: '6.00' }) },
      { ...line, id: 31, oid: 3, cartId: 'completed' },
      { ...line, id: 101, oid: 10, cartId: 'virtual', productType: 1, cartInfo: '{"productInfo":{"store_name":"private-pin"}}' },
      { ...line, id: 111, oid: 11, cartId: 'delivery', type: 2, relationId: 81 },
    ]);
    const row = { oid: 2, uid: 101, orderCartId: 21, productId: 801, type: 1, relationId: 12, writeoffNum: 1,
      writeoffPrice: '12.30', writeoffCode: code, isAdmin: 1, adminId: 2001, addTime: time };
    await f.db.insert(storeOrderWriteoff).values([
      { ...row, id: 71, addTime: time - 60 }, { ...row, id: 72 },
      { ...row, id: 73, orderCartId: 22, productId: 802, productType: 4, writeoffPrice: '6.00' },
      { ...row, id: 74, oid: 3, orderCartId: 31 }, { ...row, id: 75, oid: 10, orderCartId: 101, productType: 1 },
    ]);
    before = await snapshot();
  }, 30_000);
  beforeEach(() => { session.mockClear(); f.session.close.mockClear(); });
  afterEach(async () => {
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
    expect(await snapshot()).toEqual(before);
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

  async function read(path: string, actor: string | null = manage) {
    const response = await f.request(path, actor);
    expect(response.status, path).toBe(200);
    expect(response.headers.get('cache-control'), path).toBe('private, no-store');
    const data = await response.json();
    expect(JSON.stringify(data)).not.toMatch(/private-|9900000000|13812345678|writeoff_code|admin_id|disk_info|verify_code|virtual_info/);
    return data;
  }
  const preview = (id: number) => cart + '?oid=' + id;

  it('distinguishes the order history from a manager preview without promoting old numeric menus', async () => {
    const service = new AdminPermissionService(f.session.container);
    expect(new Set(await service.resolveRulePermissionKeys(numeric))).toEqual(new Set([view]));
    for (const [path, role] of [[records + '2', view], [cart, manage]]) {
      for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, path)).toBe(role);
      const url = role === view ? path : preview(2);
      for (const denied of [null, 'customer', other, ...(role === manage ? [view, numeric] : [])]) {
        expect(await read(url, denied)).toMatchObject({ status: denied === null ? ApiErrorCode.ERR_LOGIN
          : denied === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH, data: null });
      }
      expect((await f.request(url.replace('/adminapi/', '/api/admin/'), manage)).status).toBe(404);
    }
    expect(session).not.toHaveBeenCalled();
    expect(await read(records + '2', numeric)).toMatchObject({ status: 200 });
    for (const path of [records + '2', preview(2)]) {
      const head = await f.request(path, manage, 'HEAD');
      expect(head.headers.get('cache-control')).toBe('private, no-store');
      expect(await head.text()).toBe('');
    }
    expect(session).toHaveBeenCalledTimes(3);
  });

  it('uses the primary key, descending minute groups, mobile record projection and second-card special response', async () => {
    const first = await read(records + '2?limit=2', view);
    expect(first).toMatchObject({ status: 200, data: { count: 3, time: ['2026-09-01 00:03'], list: [
      { id: 73, product_type: 4, cartInfo: { productInfo: { store_name: '次卡', image: '' } } },
      { id: 72, product_type: 0, writeoff_num: 1, writeoff_price: '12.30', cartInfo: { productInfo: {
        store_name: '测试商品一二三四五六', price: '12.30', image: '/static/goods.png', attrInfo: { image: '' } } } },
    ] } });
    expect(await read(records + '2?product_type=0&page=2&limit=2')).toMatchObject({ data: {
      count: 3, time: ['2026-09-01 00:02'], list: [{ id: 71, order_cart_id: 21 }] } });
    expect(await read(records + '2?product_type=4')).toMatchObject({ data: { count: 0, time: [], list: [{ id: 73 }] } });
    expect(JSON.stringify(await read(records + '2?product_type=4'))).not.toContain('cartInfo');
    expect(await read(records + '3')).toMatchObject({ data: { count: 1, list: [{ id: 74 }] } });
    const virtual = await read(records + '10');
    expect(virtual).toMatchObject({ status: 200, data: { count: 1, list: [{ id: 75, product_type: 1 }] } });
    expect(JSON.stringify(virtual)).not.toContain('cartInfo');
    expect(await read(records + '11')).toMatchObject({ data: { count: 0, list: [], time: [] } });
  });

  it('returns only display fields on eligible pickup and delivery orders, without performing writeoff', async () => {
    expect(await read(preview(2))).toMatchObject({ status: 200, data: {
      id: 2, order_id: 'target', actor_kind: 'admin', user_phone: '138****5678', cart_count: 2, writeoff_count: 4,
      cart_info: [{ id: 21, cart_id: 'first', write_surplus_times: 2, cart_info: { product: { storeName: '测试商品一二三四五六七八九' } } },
        { id: 22, product_type: 4, cart_info: { productInfo: { image: '', store_name: '次卡' } } }],
    } });
    expect(await read(preview(11))).toMatchObject({ status: 200, data: { delivery_type: 'send', cart_info: [{ id: 111 }] } });
    for (const id of [3, 10]) expect(await read(preview(id))).toMatchObject({ status: 400, data: null });
  });

  it('rejects invalid input, invisible payment roots and wrong buyer, supplier or store links', async () => {
    for (const suffix of ['0', '02', '%32', '2147483648', '2?oid=2', '2?page=0', '2?page=1&%70age=2', '2?limit=101',
      '2?limit=0', '2?page=102&limit=100', '2?product_type=1', '2?product_type=04', '2?product_type=', '2?page=%FF'])
      expect(await read(records + suffix)).toMatchObject({ status: 400, data: null });
    for (const suffix of ['', '?oid=0', '?oid=02', '?oid=2&oid=3', '?oid=2147483648', '?oid=2&auth=0', '?oid=2&code=1',
      '?id=2', '?oid=2&uid=101', '?oid=2&page=1'])
      expect(await read(cart + suffix)).toMatchObject({ status: 400, data: null });
    for (const id of [1, 4, 5, 6, 7, 8, 9, 999]) {
      expect(await read(records + id)).toMatchObject({ status: 404, data: null });
      expect(await read(preview(id))).toMatchObject({ status: 404, data: null });
    }
  });

  it('fails closed for a hidden off-page mismatch and for malformed or oversized carts', async () => {
    const selected = eq(storeOrderWriteoff.id, 71);
    for (const patch of [{ uid: 201 }, { orderCartId: 31 }, { productId: 802 }, { productType: 4 },
      { relationId: 33 }, { type: 2 }, { writeoffNum: 0 }]) {
      try {
        await f.db.update(storeOrderWriteoff).set(patch).where(selected);
        expect(await read(records + '2?limit=1')).toMatchObject({ status: 400, data: null });
      } finally { await f.db.update(storeOrderWriteoff).set(before.history[0]).where(selected); }
    }
    const cartRow = eq(storeOrderCartInfo.id, 21);
    for (const patch of [{ uid: 999 }, { relationId: 13 }, { type: 0, relationId: 0 }, { cartInfo: 'invalid' },
      { cartInfo: '{"productInfo":{"id":999}}' }, { cartInfo: JSON.stringify({ label: 'x'.repeat(65_536) }) }]) {
      try {
        await f.db.update(storeOrderCartInfo).set(patch).where(cartRow);
        for (const path of [records + '2', preview(2)]) expect(await read(path)).toMatchObject({ status: 400, data: null });
      } finally { await f.db.update(storeOrderCartInfo).set(before.items[0]).where(cartRow); }
    }
  });

  it('rejects ambiguous codes, unresolved refunds and orders not eligible for fulfillment', async () => {
    const target = eq(storeOrder.id, 2);
    for (const patch of [{ paid: 0 }, { refundType: 6 }, { refundStatus: 1 }, { type: 3 }, { storeId: 0, pid: 0 },
      { supplierAllocationStatus: 1 }, { verifyCode: '' }, { verifyCode: '990000000003' }, { virtualInfo: 'x'.repeat(262145) }]) {
      try {
        await f.db.update(storeOrder).set(patch).where(target);
        expect(await read(preview(2))).toMatchObject({ status: 400, data: null });
      } finally { await f.db.update(storeOrder).set(before.orders[1]).where(target); }
    }
    await f.db.insert(storeOrderRefund).values({ id: 131, storeOrderId: 2, orderId: 'pending', refundType: 1 });
    try {
      expect(await read(preview(2))).toMatchObject({ status: 400, data: null });
      expect(await read(records + '2')).toMatchObject({ status: 200 });
    } finally { await f.db.delete(storeOrderRefund).where(eq(storeOrderRefund.id, 131)); }
  });

  it('rechecks the manager in the read-only snapshot and conceals SQL failures', async () => {
    const manager = eq(systemRole.id, 8101);
    const original = AdminLegacyOrderWriteoffService.prototype.cartInfo;
    const revoked = vi.spyOn(AdminLegacyOrderWriteoffService.prototype, 'cartInfo').mockImplementationOnce(async function (
      this: AdminLegacyOrderWriteoffService, oid: number,
    ) {
      await f.db.update(systemRole).set({ rules: view }).where(manager);
      return original.call(this, oid);
    });
    try { expect(await read(preview(2))).toMatchObject({ status: ApiErrorCode.ERR_AUTH, data: null }); }
    finally {
      revoked.mockRestore();
      await f.db.update(systemRole).set({ rules: manage }).where(manager);
    }
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    await f.exec('ALTER TABLE store_order_cart_info RENAME TO hidden_cart_rows');
    try {
      for (const path of [records + '2', preview(2)])
        expect(await read(path)).toEqual({ status: 500, msg: '系统繁忙,请稍后再试', data: null });
    } finally {
      await f.exec('ALTER TABLE hidden_cart_rows RENAME TO store_order_cart_info');
      quiet.mockRestore();
    }
  });
});
