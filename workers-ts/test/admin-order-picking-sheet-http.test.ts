import { readFileSync } from 'node:fs';
import { eq, sql } from 'drizzle-orm';
import { transform } from 'esbuild';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { storeOrder, storeOrderCartInfo, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken } from '@/utils/jwt';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';
import { mixedSupplierPickingPromotion } from './helpers/supplierPickingPromotion';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const path = '/adminapi/order/distribution_info', action = 'order_picking_sheet.view';
const view = 'order.view', grant = view + ',' + action, manager = 'order.manage,' + action;
const supplier = 'supplier_picking_sheet.view,order.view';
const roles = [grant, manager, view, action, 'order.manage', supplier, 'supplier_directory.manage', view + ',7556'];
const appKey = crypto.randomUUID();
const snapshot = { productInfo: { id: 81, type: 0, relation_id: 0, store_name: '茶杯',
  attrInfo: { suk: '白色', disk_info: 'private-disk' } }, sum_price: '0.29', vip_true_price: '0.03', secret: 'private-data' };

describe('self-operated order picking sheets', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  let decoder: { parsePickingSheets: (value: unknown, ids: number[]) => unknown };
  const state = async () => [await f.db.select().from(storeOrder).orderBy(storeOrder.id),
    await f.db.select().from(storeOrderCartInfo).orderBy(storeOrderCartInfo.id)];
  let initial: Awaited<ReturnType<typeof state>>;
  beforeAll(async () => {
    const result = await transform(readFileSync('../view/supplier-ts/src/utils/pickingSheet.ts', 'utf8'), { loader: 'ts', format: 'esm' });
    decoder = await import('data:text/javascript;base64,' + Buffer.from(result.code).toString('base64'));
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no external requests'));
    f = await adminLegacyHttp([storeOrder, storeOrderCartInfo], roles, appKey);
    session.mockReturnValue(f.session);
    await f.db.insert(systemMenus).values({ id: 7556, authType: 2, apiUrl: path, uniqueAuth: action, methods: 'GET' });
    const common = { uid: 33, paid: 1, totalNum: 3, payPrice: '0.87', payType: 'yue', userPhone: 'private-phone',
      realName: 'private-name', userAddress: 'private-home', remark: 'private-remark', mark: 'private-mark',
      virtualInfo: 'private-virtual', transactionId: 'private-transaction', customForm: 'private-form', verifyCode: '119911991199' };
    const orders = [
      { id: 11, supplierAllocationStatus: 2 }, { id: 12, paid: 0, totalNum: 2, payPrice: '1.30' },
      { id: 13, pid: -1 }, { id: 14, pid: 13 }, { id: 15, pid: 13, supplierId: 8 }, { id: 16, supplierId: 7 },
      { id: 17, storeId: 5 }, { id: 18, supplierAllocationStatus: 1 }, { id: 19, isDel: 1 }, { id: 20, isSystemDel: 1 },
      { id: 21, type: 1 }, { id: 22, productType: 1 }, { id: 23, shippingType: 2 }, { id: 24, deliveryType: 'send' },
      { id: 25, staffId: 2 }, { id: 26, merId: 2 }, { id: 27, uid: 0 }, { id: 28 }, { id: 29, pid: 28, isDel: 1 },
      ...Array.from({ length: 33 }, (_, i) => ({ id: 30 + i })),
    ];
    await f.db.insert(storeOrder).values(orders.map(row => ({ ...common, ...row, orderId: 'test-' + row.id })));
    const cart = { uid: 33, cartId: '1', productId: 81, cartNum: 3, settlePrice: '987.65', cartInfo: JSON.stringify(snapshot) };
    const bad = (part: object) => JSON.stringify({ ...snapshot, ...part });
    await f.db.insert(storeOrderCartInfo).values([
      { ...cart, oid: 11 }, { ...cart, oid: 12, cartNum: 2, cartInfo: JSON.stringify(mixedSupplierPickingPromotion()) },
      { ...cart, oid: 31, relationId: 8 }, { ...cart, oid: 32, type: 2 }, { ...cart, oid: 33, type: 1, relationId: 8 },
      { ...cart, oid: 34, uid: 44 }, { ...cart, oid: 35, cartNum: 2 }, { ...cart, oid: 36, splitStatus: 2 },
      { ...cart, oid: 37, productType: 1 }, { ...cart, oid: 38, productId: 82 }, { ...cart, oid: 39, isGift: 2 },
      { ...cart, oid: 40, cartInfo: bad({ supplier_id: 8 }) }, { ...cart, oid: 41, cartInfo: bad({ storeId: 8 }) },
      { ...cart, oid: 42, cartInfo: bad({ productInfo: { ...snapshot.productInfo, relation_id: 8 } }) },
      { ...cart, oid: 43, cartInfo: bad({ sum_price: undefined }) }, { ...cart, oid: 44, cartInfo: '{malformed' },
      { ...cart, oid: 45, cartInfo: ' '.repeat(65537) }, { ...cart, oid: 46, cartNum: 1 }, { ...cart, oid: 46, cartNum: 2 },
      { ...cart, oid: 47, staffId: 10 }, { ...cart, oid: 48, deliveryId: 5 },
      { ...cart, oid: 49, cartNum: 1 }, { ...cart, oid: 49, cartId: '2', cartNum: 2, type: 2, relationId: 7 },
      ...Array.from({ length: 10 }, (_, index) => ({ ...cart, oid: 50 + index })),
      { ...cart, oid: 61, oldCartId: 'source-row' }, { ...cart, oid: 62, cartId: '1 ' },
      ...Array.from({ length: 201 }, (_, index) => ({ ...cart, cartId: String(index + 1), oid: 60 })),
    ]);
    initial = await state();
  }, 30000);
  beforeEach(() => { session.mockClear(); f.session.close.mockClear(); });
  afterEach(async () => {
    expect(await state()).toEqual(initial);
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

  async function get(query = '?ids=11', role: string | null = grant, headers?: Record<string, string>) {
    const response = await f.request(path + query, role, 'GET', undefined, headers);
    expect(response.headers.get('cache-control')).toContain('no-store');
    const result = await response.json<{ status: number; data: unknown }>();
    if (result.status !== 200) expect(result.data).toBeNull();
    expect(JSON.stringify(result)).not.toMatch(/private-|119911991199|987\.65|cart_info|transaction_id|supplier_id|uid|disk_info/);
    return result;
  }

  it('requires a dedicated platform grant plus order viewing and keeps the Supplier preview separate', async () => {
    for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, path)).toBe(action);
    for (const role of [null, 'customer', ...roles.slice(2)]) expect((await get('?ids=11', role)).status, String(role))
      .toBe(role === null ? ApiErrorCode.ERR_LOGIN : role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH);
    const token = await createToken(8100, 'supplier', 'test-only', appKey);
    expect((await get('?ids=11', null, { authorization: 'Bearer ' + token.token })).status).toBe(ApiErrorCode.ERR_BANNED);
    expect((await get('?ids=11', manager)).status).toBe(200);
    const separate = await f.request('/adminapi/supplier/order/distribution_info?ids=11', grant);
    expect(await separate.json()).toMatchObject({ status: ApiErrorCode.ERR_AUTH, data: null });
    const head = await f.request(path + '?ids=11', grant, 'HEAD');
    expect(head.headers.get('cache-control')).toContain('no-store');
    expect(await head.text()).toBe('');
    expect((await f.request('/api/admin/order/distribution_info?ids=11', grant)).status).toBe(404);
    expect(await (await f.request(path, grant, 'POST', '{}')).json()).toMatchObject({ status: 501, data: null });
  });

  it('feeds real redacted preview data to the picking decoder in selection order, including precise promotion segments', async () => {
    const result = await get('?ids=12%2C+11');
    expect(result.status).toBe(200);
    expect(decoder.parsePickingSheets(result.data, [12, 11])).toMatchObject({
      supplier: { name: '平台自营', phone: '', address: '' },
      list: [
        { id: 12, pay_price: '1.30', vip_true_price: '0.15', items: [
          { index: 1, product_name: '混合折扣商品', unit_price: '0.67', quantity: 2, subtotal: '1.35' }] },
        { id: 11, order_id: 'test-11', real_name: '', user_phone: '', user_address: '', mark: '', supplier_remark: '',
          vip_true_price: '0.09', items: [{ index: 1, product_name: '茶杯', sku: '白色', unit_price: '0.29', quantity: 3, subtotal: '0.87' }] },
      ],
    });
    const ids = Array.from({ length: 10 }, (_, i) => 59 - i);
    expect(decoder.parsePickingSheets((await get('?ids=' + ids.join(','))).data, ids))
      .toMatchObject({ list: ids.map(id => ({ id })) });
  });

  it('uses the same platform, store and supplier cart identities as the existing Admin detail reader', async () => {
    const detail = async (id: number) => (await f.request('/adminapi/order/info/' + id, view))
      .json<{ status: number; data: { id: number; order_id: string; cart_info: { cart_num: number }[] } }>();
    const source = await detail(11);
    expect(source).toMatchObject({ status: 200, data: { supplier_id: 0, store_id: 0, cart_info: [{ cart_num: 3 }] } });
    expect((await get()).data).toMatchObject({ list: [{ id: source.data.id, order_id: source.data.order_id,
      items: [{ quantity: source.data.cart_info[0].cart_num }] }] });
    for (const id of [31, 32, 33, 34, 49]) {
      expect((await detail(id)).status, String(id)).toBe(400);
      expect((await get('?ids=' + id)).status).toBe(400);
    }
  });

  it('refuses ambiguous identities, invalid snapshots, mixed ownership, partial or missing lines as an entire batch', async () => {
    for (const id of [...Array.from({ length: 17 }, (_, i) => 13 + i), 47, 48, 61, 99]) {
      expect((await get('?ids=11,' + id)).status, 'order ' + id).toBe(404);
    }
    for (const id of [...Array.from({ length: 17 }, (_, i) => 30 + i), 49, 60, 62]) {
      expect((await get('?ids=11,' + id)).status, 'cart ' + id).toBe(400);
    }
  });

  it('does not authorize missing or ambiguous requests by interpreting IDs as public order numbers or broad filters', async () => {
    for (const query of ['', '?ids=test-11', '?ids=11&store_id=0', '?ids=11&%69ds=12', '?ids=%ff', '?ids=11,11',
      '?ids=11,', '?ids=11,,12', '?ids=011', '?ids=0', '?ids=1e1', '?ids=2147483648', '?ids=1,2,3,4,5,6,7,8,9,10,11']) {
      expect((await get(query)).status, query).toBe(400);
    }
    expect((await get('?ids=11', grant, { 'content-length': '1' })).status).toBe(400);
  });

  it('excludes assigned orders even when the financial header still belongs to the platform', async () => {
    await f.db.execute(sql`CREATE TABLE public.store_order_fulfillment_assignment (root_order_id int, order_id int)`);
    try {
      await f.db.execute(sql`INSERT INTO public.store_order_fulfillment_assignment VALUES (11,11),(12,99)`);
      expect((await get('?ids=50')).status).toBe(200);
      for (const id of [11, 12]) expect((await get('?ids=50,' + id)).status).toBe(404);
      await f.db.execute(sql`ALTER TABLE public.store_order_fulfillment_assignment ENABLE ROW LEVEL SECURITY`);
      expect((await get('?ids=50')).status).toBe(503);
    } finally { await f.db.execute(sql`DROP TABLE public.store_order_fulfillment_assignment`); }
    await f.db.execute(sql`CREATE TABLE public.manager_assigned_fulfillment_request (order_id int)`);
    try { expect((await get('?ids=50')).status).toBe(503); }
    finally { await f.db.execute(sql`DROP TABLE public.manager_assigned_fulfillment_request`); }
  });

  it('rechecks both grants in the read transaction after middleware admission', async () => {
    for (const rules of [view, action]) {
      const db = new Proxy(f.db, { get(target, key, receiver) {
        if (key !== 'transaction') return Reflect.get(target, key, receiver);
        return async (...args: Parameters<typeof f.db.transaction>) => {
          await f.db.update(systemRole).set({ rules }).where(eq(systemRole.id, 8100));
          return f.db.transaction(...args);
        };
      } });
      session.mockReturnValueOnce({ ...f.session, container: { ...f.session.container, db } });
      try { expect((await get()).status).toBe(ApiErrorCode.ERR_AUTH); }
      finally { await f.db.update(systemRole).set({ rules: grant }).where(eq(systemRole.id, 8100)); }
    }
  });
});
