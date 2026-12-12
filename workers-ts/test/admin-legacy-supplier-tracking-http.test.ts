import { eq } from 'drizzle-orm';
import { build } from 'esbuild';
import { resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { storeOrder, storeOrderCartInfo, systemAdmin, systemConfig, systemMenus, systemRole, systemSupplier } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { open } = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: open,
}));

const base = '/adminapi/supplier/order/', path = base + 'express/';
const action = 'supplier_order_tracking.view', view = 'order.view', grant = action + ',' + view;
const manager = action + ',order.manage', numeric = '7901,7902,' + view;
const denied = [view, action, 'order.manage', numeric, 'order_tracking.view,' + view, 'supplier_picking_sheet.view,' + view,
  'supplier_directory.manage,supplier_order_statistics.view,' + view];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const snapshot = async () => [await f.db.select().from(storeOrder).orderBy(storeOrder.id),
  await f.db.select().from(storeOrderCartInfo).orderBy(storeOrderCartInfo.id),
  await f.db.select().from(systemSupplier).orderBy(systemSupplier.id), await f.db.select().from(systemConfig)];
let before: Awaited<ReturnType<typeof snapshot>>;
const carrier = { deliveryType: 'express', deliveryId: 'YT8867234987', deliveryCode: 'YTO', deliveryName: '圆通速递' };
const parcel = { ...carrier, uid: 104, supplierId: 7, status: 1, totalNum: 2, paid: 1, shippingType: 1,
  tradeNo: 'PRIVATE-trade', userPhone: '13912345678', userAddress: 'PRIVATE-address', verifyCode: '883491781200',
  mark: 'PRIVATE-note', expressDump: 'PRIVATE-label', virtualInfo: 'PRIVATE-content' };
const line = { uid: 104, type: 2, relationId: 7, cartId: 'cart', cartNum: 2, productId: 50,
  cartInfo: JSON.stringify({ productInfo: { id: 50, store_name: '合成商品', relation_id: 7 }, supplier_id: 7, secret: 'PRIVATE' }) };
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No carrier reads'));
  f = await adminLegacyHttp([storeOrder, storeOrderCartInfo, systemConfig, systemSupplier], [grant, manager, ...denied]);
  open.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values([
    { id: 7901, authType: 2, apiUrl: path + '11', uniqueAuth: action, methods: 'GET' },
    { id: 7902, authType: 2, apiUrl: 'supplier/order/express/<id>', methods: 'GET' },
  ]);
  await f.db.insert(systemSupplier).values([
    { id: 7, adminId: 1, supplierName: 'PRIVATE-directory', phone: '13912345678' },
    { id: 8, adminId: 2, supplierName: 'PRIVATE-other' },
    { id: 9, adminId: 3, supplierName: 'PRIVATE-deleted', isDel: 1 },
    { id: 10, adminId: 4, supplierName: 'PRIVATE-hidden', isShow: 0 },
  ]);
  await f.db.insert(systemConfig).values({ id: 1, menuName: 'logistics_type', value: '0' });
  const root = { pid: -1, supplierId: 0, supplierAllocationStatus: 2, deliveryType: 'split' };
  const cases = [
    { id: 10, ...root }, { id: 11, pid: 10 }, { id: 12, pid: 10, supplierId: 8, deliveryId: 'SIBLING-123' },
    { id: 13, status: 3 }, { id: 14, pid: -1 }, { id: 15, pid: 14 }, { id: 16, pid: 14, supplierId: 8 },
    { id: 17, ...root, supplierAllocationStatus: 1 }, { id: 18, pid: 17 }, { id: 19, supplierId: 0 },
    { id: 20, storeId: 2 }, { id: 21, supplierId: 9 }, { id: 22, supplierId: 10 }, { id: 23, supplierId: 11 },
    { id: 24, paid: 0 }, { id: 25, isDel: 1 }, { id: 26, isSystemDel: 1 }, { id: 27, divisionId: 10 },
    { id: 28, pid: 10, uid: 901 }, { id: 29, deliveryId: parcel.tradeNo }, { id: 30, deliveryId: parcel.userPhone },
    { id: 31, deliveryType: 'send' }, { id: 32, deliveryId: '' }, { id: 33, status: 0 }, { id: 34, productType: 2 },
    { id: 35, pid: 20000 }, { id: 36 }, { id: 37, pid: 36, isDel: 1 },
    ...Array.from({ length: 12 }, (_, i) => ({ id: 38 + i })),
  ];
  await f.db.insert(storeOrder).values(cases.map(row => ({ ...parcel, ...row, orderId: 'SO-' + row.id })));
  await f.db.insert(storeOrderCartInfo).values([
    ...cases.filter(row => row.id < 38).map(row => ({ ...line, oid: row.id, uid: 'uid' in row ? row.uid : line.uid,
      relationId: 'supplierId' in row ? row.supplierId : 7, cartInfo: '{"productInfo":{"id":50,"store_name":"包裹"}}' })),
    { ...line, oid: 38, uid: 105 }, { ...line, oid: 39, relationId: 8 }, { ...line, oid: 40, relationId: 0, type: 0 },
    { ...line, oid: 41, cartInfo: '{"product":{"supplierId":8}}' }, { ...line, oid: 42, cartNum: 1 },
    { ...line, oid: 43, cartInfo: '{"product_info":{"id":80}}' }, { ...line, oid: 44, splitStatus: 2 },
    { ...line, oid: 45, cartInfo: '{"oid":11}' }, { ...line, oid: 46, cartInfo: 'x'.repeat(65537) },
    { ...line, oid: 47, cartNum: 1 }, { ...line, oid: 47, cartNum: 1 }, { ...line, oid: 48, staffId: 2 },
  ]);
  before = await snapshot();
}, 30000);
afterEach(async () => {
  expect(await snapshot()).toEqual(before);
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(open.mock.calls.length);
});
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

async function get(id: string | number, role: string | null = grant, headers?: Record<string, string>) {
  const response = await f.request(path + id, role, 'GET', undefined, headers);
  expect(response.headers.get('cache-control')).toContain('private, no-store');
  const result = await response.json<{ status: number; data: unknown }>();
  if (result.status !== 200) expect(result.data).toBeNull();
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|13912345678|883491781200|supplier_id|cart_info|verify_code|user_phone|trade_no/);
  return result;
}

it('requires platform order visibility plus a distinct supplier shipment grant', async () => {
  const permission = new AdminPermissionService(f.session.container);
  expect(await permission.resolveRulePermissionKeys(numeric)).not.toContain(action);
  expect(permission.permissionTree().filter(parent => parent.children.some(child => child.key === action)).map(parent => parent.key)).toEqual(['order']);
  for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, path + '11')).toBe(action);
  for (const method of ['POST', 'PUT', 'DELETE']) expect(requiredAdminPermission(method, path + '11')).toBeNull();
  expect((await get(11, null)).status).toBe(ApiErrorCode.ERR_LOGIN);
  expect((await get(11, 'customer')).status).toBe(ApiErrorCode.ERR_BANNED);
  for (const role of denied) expect((await get(11, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
  expect((await get(11, manager)).status).toBe(200);
  expect(await (await f.request('/adminapi/order/express/11', grant)).json()).toMatchObject({ status: ApiErrorCode.ERR_AUTH });
  const head = await f.request(path + '11', grant, 'HEAD');
  expect(head.headers.get('cache-control')).toContain('no-store');
  expect(await head.text()).toBe('');
});

it('returns just the requested leaf and validates it with the existing client decoder and platform detail', async () => {
  const detail = await (await f.request(base + 'info/11?supplier_id=7', grant)).json<{ status: number; data: unknown }>();
  expect(detail.status).toBe(200);
  const result = await get('11?supplier_id=7');
  expect(result).toEqual(await get(11));
  expect(JSON.stringify(result)).not.toMatch(/SIBLING|SO-10|SO-12/);
  const bundle = await build({ entryPoints: [resolve(import.meta.dirname, '../../view/supplier-ts/src/api/orderTracking.ts')],
    bundle: true, format: 'esm', write: false, plugins: [{ name: 'offline-client',
      setup(ctx) {
        ctx.onResolve({ filter: /^\.\/(http|supplier)$/ }, args => ({ path: args.path, namespace: 'offline' }));
        ctx.onLoad({ filter: /.*/, namespace: 'offline' }, () => ({
          contents: 'export const previewMode=false; export const apiRequest=()=>{throw Error("offline")};',
        }));
      },
    }] });
  const client = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));
  expect(client.parseSupplierOrderTracking(result.data, detail.data)).toMatchObject({
    orderId: 'SO-11', expressNo: carrier.deliveryId, trackingState: 'not_configured', trackingSource: 'merchant',
    deliveryStatus: '已发货', traces: [],
  });
  expect(() => client.parseSupplierOrderTracking(result.data, { ...Object(detail.data), order_id: 'SO-12' })).toThrow('身份不一致');
  expect(await get('12?supplier_id=8')).toMatchObject({ status: 200, data: { delivery_id: 'SIBLING-123' } });
  expect(await get(13)).toMatchObject({ status: 200, data: { deliveryStatus: '已收货' } });
  expect(await get(15)).toMatchObject({ status: 200, data: { orderId: 'SO-15' } });
});

it('rejects conflicting scopes, roots, invalid shipments and mixed or incomplete carts', async () => {
  for (const value of ['011', '%31%31', '11?supplier_id=07', '11?supplier_id=0', '11?supplier_id=7&supplier_id=7', '11?uid=104'])
    expect((await get(value)).status, value).toBe(400);
  for (const header of ['x-store-id', 'x-supplier-id', 'x-merchant-id']) expect((await get(11, grant, { [header]: '7' })).status).toBe(400);
  for (const value of ['11?supplier_id=8', 10, 14, ...Array.from({ length: 34 }, (_, i) => i + 16)])
    expect((await get(value)).status, String(value)).toBe([38, 39, 46].includes(Number(value)) ? 400 : 404);
}, 15000);

it('denies delegated roots, inaccessible actors and unsupported transport without a network request', async () => {
  await f.exec('CREATE TABLE public.store_order_fulfillment_assignment(order_id integer,root_order_id integer)');
  try {
    await f.exec('INSERT INTO public.store_order_fulfillment_assignment VALUES (12,10)');
    expect((await get(11)).status).toBe(404);
    expect((await get(13)).status).toBe(200);
  } finally { await f.exec('DROP TABLE public.store_order_fulfillment_assignment'); }
  try {
    await f.db.update(systemAdmin).set({ divisionId: 3 }).where(eq(systemAdmin.id, 8100));
    expect((await get(11)).status).toBe(ApiErrorCode.ERR_AUTH);
  } finally { await f.db.update(systemAdmin).set({ divisionId: 0 }).where(eq(systemAdmin.id, 8100)); }
  try {
    await f.db.update(systemConfig).set({ value: '2' });
    expect((await get(11)).status).toBe(503);
  } finally { await f.db.update(systemConfig).set({ value: '0' }); }
  for (const rules of [view, action]) {
    const db = f.session.container.db, run = db.transaction.bind(db);
    const gate = vi.spyOn(db, 'transaction').mockImplementationOnce(async callback => {
      await f.db.update(systemRole).set({ rules }).where(eq(systemRole.id, 8100));
      return run(callback);
    });
    try {
      expect((await get(11)).status).toBe(ApiErrorCode.ERR_AUTH);
      expect(gate).toHaveBeenCalledOnce();
    } finally {
      gate.mockRestore();
      await f.db.update(systemRole).set({ rules: grant }).where(eq(systemRole.id, 8100));
    }
  }
});
