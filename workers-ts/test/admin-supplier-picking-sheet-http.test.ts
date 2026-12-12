import { readFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { transform } from 'esbuild';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { storeOrder, storeOrderCartInfo, systemMenus, systemRole, systemSupplier } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken } from '@/utils/jwt';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';
import { mixedSupplierPickingPromotion } from './helpers/supplierPickingPromotion';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const path = '/adminapi/supplier/order/distribution_info', action = 'supplier_picking_sheet.view';
const view = 'order.view', grant = view + ',' + action, manager = 'order.manage,' + action;
const roles = [grant, manager, view, action, 'order.manage', 'supplier_directory.manage', view + ',7555'];
const appKey = crypto.randomUUID();
const normal = JSON.stringify({ productInfo: { id: 81, store_name: '旧规格', attrInfo: { suk: '白色', disk_info: 'private-disk' } },
  sum_price: '0.29', vip_true_price: '0.03', cart_num: 900, secret: 'private-snapshot' });

describe('platform supplier picking sheets', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  let reader: { parsePickingSheets: (value: unknown, ids: number[]) => unknown };
  const state = async () => [await f.db.select().from(systemSupplier).orderBy(systemSupplier.id),
    await f.db.select().from(storeOrder).orderBy(storeOrder.id), await f.db.select().from(storeOrderCartInfo).orderBy(storeOrderCartInfo.id)];
  let before: Awaited<ReturnType<typeof state>>;
  beforeAll(async () => {
    const result = await transform(readFileSync('../view/supplier-ts/src/utils/pickingSheet.ts', 'utf8'), { loader: 'ts', format: 'esm' });
    reader = await import('data:text/javascript;base64,' + Buffer.from(result.code).toString('base64'));
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no external requests'));
    f = await adminLegacyHttp([storeOrder, storeOrderCartInfo, systemSupplier], roles, appKey);
    session.mockReturnValue(f.session);
    await f.db.insert(systemMenus).values({ id: 7555, authType: 2, apiUrl: path, uniqueAuth: action, methods: 'GET' });
    await f.db.insert(systemSupplier).values([
      { id: 7, supplierName: '甲公司', address: 'private-address', phone: 'private-phone', bankCode: 'private-bank' },
      { id: 8, supplierName: '乙公司' }, { id: 9, supplierName: 'private-deleted', isDel: 1 },
    ]);
    const common = { supplierId: 7, storeId: 0, uid: 33, paid: 1, totalNum: 3, payPrice: '0.87', payType: 'yue',
      realName: 'private-name', userPhone: 'private-phone', userAddress: 'private-home', remark: 'private-remark',
      mark: 'private-mark', virtualInfo: 'private-virtual', transactionId: 'private-transaction' };
    const allocated = { pid: -1, supplierId: 0, supplierAllocationStatus: 2 };
    const orders = [
      { id: 10, ...allocated }, { id: 11, pid: 10 }, { id: 12, pid: 10, supplierId: 8 },
      { id: 13, pid: 10, uid: 34 }, { id: 14, pid: 99 }, { id: 15, pid: -1, storeId: 5 },
      { id: 16, pid: 15 }, { id: 17, supplierId: 0 }, { id: 18, supplierId: 9 }, { id: 19, isDel: 1 },
      { id: 20, isSystemDel: 1 }, { id: 21, paid: 0, totalNum: 2, payPrice: '1.30' },
      { id: 22, ...allocated, supplierAllocationStatus: 0 }, { id: 23, pid: 22 },
      ...Array.from({ length: 22 }, (_, index) => ({ id: 30 + index })),
    ];
    await f.db.insert(storeOrder).values(orders.map(row => ({ ...common, ...row, orderId: 'order-' + row.id })));
    const cart = { uid: 33, relationId: 7, type: 2, productId: 81, cartNum: 3, settlePrice: '987.65', cartInfo: normal };
    await f.db.insert(storeOrderCartInfo).values([
      { ...cart, oid: 11 }, { ...cart, oid: 12, relationId: 8 },
      { ...cart, oid: 21, type: 0, relationId: 0, cartNum: 2, cartInfo: JSON.stringify(mixedSupplierPickingPromotion()) },
      { ...cart, oid: 31, relationId: 8 }, { ...cart, oid: 32, uid: 34 }, { ...cart, oid: 33, cartNum: 2 },
      { ...cart, oid: 34, cartInfo: JSON.stringify({ product: { storeName: '缺售价' } }) },
      { ...cart, oid: 35, cartInfo: '{bad' }, { ...cart, oid: 36, productId: 82 },
      { ...cart, oid: 37, cartInfo: JSON.stringify({ ...JSON.parse(normal), supplier_id: 8 }) },
      { ...cart, oid: 38, cartInfo: ' '.repeat(65537) }, { ...cart, oid: 39, isGift: 4 },
      { ...cart, oid: 40, cartNum: 1, type: 0, relationId: 0 }, { ...cart, oid: 40, cartNum: 2 },
      ...Array.from({ length: 10 }, (_, index) => ({ ...cart, oid: 41 + index })),
      ...Array.from({ length: 201 }, () => ({ ...cart, oid: 51 })),
    ]);
    before = await state();
  }, 30000);
  beforeEach(() => { session.mockClear(); f.session.close.mockClear(); });
  afterEach(async () => {
    expect(await state()).toEqual(before);
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

  async function get(params = '?ids=11', role: string | null = grant, headers?: Record<string, string>) {
    const response = await f.request(path + params, role, 'GET', undefined, headers);
    expect(response.headers.get('cache-control')).toContain('no-store');
    const result = await response.json<{ status: number; data: unknown }>();
    if (result.status !== 200) expect(result.data).toBeNull();
    expect(JSON.stringify(result)).not.toMatch(/private-|987\.65|disk_info|cart_info|transaction_id|settle_price|supplier_id|uid/);
    return result;
  }

  it('requires both current platform capabilities, never tenant credentials, regular order management or a copied menu', async () => {
    for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, path)).toBe(action);
    for (const role of [null, 'customer', ...roles.slice(2)]) expect((await get('?ids=11', role)).status, String(role))
      .toBe(role === null ? ApiErrorCode.ERR_LOGIN : role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH);
    const tenant = await createToken(8100, 'supplier', 'test-only', appKey);
    expect((await get('?ids=11', null, { authorization: 'Bearer ' + tenant.token })).status).toBe(ApiErrorCode.ERR_BANNED);
    expect((await get('?ids=11', manager)).status).toBe(200);
    const head = await f.request(path + '?ids=11', grant, 'HEAD');
    expect(head.headers.get('cache-control')).toContain('no-store');
    expect(await head.text()).toBe('');
    expect((await f.request('/api/admin/supplier/order/distribution_info?ids=11', grant)).status).toBe(404);
    expect(await (await f.request(path, grant, 'POST', '{}')).json()).toMatchObject({ status: 501, data: null });
  });

  it('returns exact units and allocated subtotals in input order with no recipient, supplier contact or notes', async () => {
    const receipt = await get('?ids=21%2C+11');
    expect(receipt.status).toBe(200);
    expect(reader.parsePickingSheets(receipt.data, [21, 11])).toMatchObject({
      supplier: { name: '甲公司', phone: '', address: '' },
      list: [
        { id: 21, pay_price: '1.30', vip_true_price: '0.15', items: [
          { index: 1, product_name: '混合折扣商品', unit_price: '0.67', quantity: 2, subtotal: '1.35' }] },
        { id: 11, order_id: 'order-11', real_name: '', user_phone: '', user_address: '', mark: '', supplier_remark: '',
          vip_true_price: '0.09', items: [{ index: 1, product_name: '旧规格', sku: '白色', unit_price: '0.29', quantity: 3, subtotal: '0.87' }] },
      ],
    });
    expect((await get('?ids=12')).data).toMatchObject({ supplier: { name: '乙公司' }, list: [{ id: 12 }] });
    const ten = Array.from({ length: 10 }, (_, i) => 50 - i);
    const batch = await get('?ids=' + ten.join(','));
    expect(batch.status).toBe(200);
    expect(reader.parsePickingSheets(batch.data, ten)).toMatchObject({ list: ten.map(id => ({ id })) });
  });

  it('rejects an entire batch for absent, cross-supplier, deleted, parent, orphan and misattributed rows', async () => {
    for (const id of [10, 12, 13, 14, 15, 16, 17, 18, 19, 20, 22, 23, 99]) {
      expect((await get('?ids=11,' + id)).status, 'order ' + id).toBe(404);
    }
    for (const id of [30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 51]) {
      expect((await get('?ids=11,' + id)).status, 'cart ' + id).toBe(400);
    }
  });

  it('accepts only exact unique positive internal IDs and a bounded request', async () => {
    for (const query of ['', '?ids=11&supplier_id=7', '?ids=11&%69ds=12', '?ids=%ff', '?ids=11,11', '?ids=11,',
      '?ids=11,,21', '?ids=011', '?ids=0', '?ids=1e1', '?ids=0xB', '?ids=2147483648', '?ids=1,2,3,4,5,6,7,8,9,10,11']) {
      expect((await get(query)).status, query).toBe(400);
    }
    expect((await get('?ids=11', grant, { 'content-length': '1' })).status).toBe(400);
  });

  it('denies either permission being removed before the read transaction begins', async () => {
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
