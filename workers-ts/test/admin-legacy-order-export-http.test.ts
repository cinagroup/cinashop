import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { storeOrder as order, storeOrderCartInfo as cart, systemAdmin, systemMenus, systemRole } from '@/models/schema';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const path = '/adminapi/export/storeOrder';
const action = 'order.export', grant = action + ',order.view', other = action + ',order.manage';
const denied = [grant + ',user.view', action, 'order.view', 'order.manage', 'order.manage,division.export',
  'order.view,integral_order_export.view', 'order.view,9255'];
const at = Date.parse('2026-12-01T00:01:00+08:00') / 1000;
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const snapshot = async () => [await f.db.select().from(order).orderBy(order.id), await f.db.select().from(cart).orderBy(cart.id)];
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No remote export jobs'));
  f = await adminLegacyHttp([order, cart], [grant, other, ...denied]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 2 }).where(eq(systemAdmin.id, 8102));
  await f.db.insert(systemMenus).values({ id: 9255, authType: 2, apiUrl: path, methods: 'GET', uniqueAuth: action });
}, 30000);
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  await f.db.delete(cart); await f.db.delete(order);
  await f.db.update(systemRole).set({ rules: grant }).where(eq(systemRole.id, 8100));
  const common = { uid: 61, paid: 1, totalNum: 2, totalPrice: '23.10', payPrice: '21.00', deductionPrice: '0.10',
    payTime: at + 60, addTime: at, couponPrice: '2.00', userPhone: '13811112222', userAddress: 'PRIVATE address',
    realName: 'PRIVATE name', mark: 'PRIVATE mark', virtualInfo: 'PRIVATE virtual', transactionId: 'PRIVATE txn' };
  const rows = [
    { id: 11, supplierAllocationStatus: 2 }, { id: 12, paid: 0, payTime: 0, orderId: '-UNPAID' },
    { id: 13, pid: -1 }, { id: 14, pid: 13 }, { id: 15, supplierId: 2 }, { id: 16, storeId: 1 },
    { id: 17, isSystemDel: 1 }, { id: 18, isDel: 1 }, { id: 19, merId: 3 }, { id: 20, divisionId: 1 },
    { id: 21, supplierAllocationStatus: 1 }, { id: 22, shippingType: 2 }, { id: 23, type: 4 }, { id: 24, productType: 2 },
    { id: 25 }, { id: 26, pid: 25 }, { id: 27, staffId: 7 }, { id: 28, divisionAgentId: 1 }, { id: 29, divisionStaffId: 1 },
    { id: 30 }, { id: 31 }, { id: 32 }, { id: 33 }, { id: 34 }, { id: 35 }, { id: 36 }, { id: 37 },
    { id: 41, orderId: '13912345678' }, { id: 42, orderId: 'VERIFY', verifyCode: 'VERIFY' },
    { id: 38, payPrice: '-1.00' }, { id: 39, orderId: 'PRIVATE order' }, { id: 40, addTime: at + 1, refundStatus: 3 },
  ];
  await f.db.insert(order).values(rows.map(row => ({ ...common, orderId: 'SN-' + row.id, ...row })));
  const line = { uid: 61, cartId: 'c1', productId: 1, cartNum: 2, cartInfo: '{"productInfo":{"id":1},"secret":"PRIVATE cart"}' };
  await f.db.insert(cart).values([
    ...rows.filter(row => row.id < 30 || row.id >= 38).map(row => ({ ...line, oid: row.id })),
    { ...line, oid: 30, uid: 62 }, { ...line, oid: 31, relationId: 3 }, { ...line, oid: 32, cartNum: 1 },
    { ...line, oid: 33, cartInfo: '{"product_info":{"supplierId":4}}' }, { ...line, oid: 34, splitStatus: 2 },
    { ...line, oid: 35, cartInfo: 'x'.repeat(65537) }, { ...line, oid: 36, cartInfo: '{"oid":11}' },
  ]);
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
type Manifest = { snapshot: string; export: Record<string, string>[]; filekey: string[]; header: string[]; csv_bytes: number };
async function get(query: string, role: string | null = grant, headers?: Record<string, string>) {
  const res = await f.request(path + '?' + query, role, 'GET', undefined, headers);
  expect(res.headers.get('cache-control')).toContain('no-store');
  const result = await res.json<{ status: number; msg: string; data: Manifest }>();
  if (result.status !== 200) expect(result.data).toBeNull();
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|13811112222|real_name|user_address|transaction_id|virtual_info/u);
  return result;
}
const exact = 'selection=exact&ids=';

it('needs export and order read in the same platform role, without numeric or division escalation', async () => {
  for (const role of denied) expect((await get(exact + '11', role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
  expect((await get(exact + '11', null)).status).toBe(ApiErrorCode.ERR_LOGIN);
  expect((await get(exact + '11', 'customer')).status).not.toBe(200);
  expect((await f.request(path + '?' + exact + '11', other, 'HEAD')).status).toBe(200);
  expect((await get(exact + '11', grant, { 'X-Store-ID': '1' })).status).toBe(400);
  await f.db.update(systemRole).set({ rules: 'order.view' }).where(eq(systemRole.id, 8100));
  expect((await get(exact + '11')).status).toBe(ApiErrorCode.ERR_AUTH);
});

it('returns a complete ordinary manifest ordered by creation and id, with formula-safe cells and exact CSV bytes', async () => {
  const before = await snapshot();
  const result = await get(exact + '11,40,12&type=0');
  expect(result, result.msg).toMatchObject({ status: 200, data: { count: 3, has_more: false, page: 1, max_rows: 250 } });
  const data = result.data;
  expect(data.filekey).toEqual(['id', 'order_id', 'total_num', 'total_price', 'pay_price', 'pay_postage', 'coupon_price',
    'deduction_price', 'paid', 'status', 'refund_status', 'pay_time', 'add_time']);
  expect(data.export.map(row => row.id)).toEqual(['40', '12', '11']);
  expect(data.export[0].refund_status).toBe('3');
  expect(data.export[1]).toMatchObject({ order_id: "'-UNPAID", paid: '未支付', pay_time: '—' });
  expect(data.export[2]).toMatchObject({ order_id: 'SN-11', total_num: '2', pay_price: '21.00', deduction_price: '0.10',
    paid: '已支付', pay_time: '2026/12/01 00:02', add_time: '2026/12/01 00:01' });
  const csv = '\ufeff' + [data.header, ...data.export.map(row => data.filekey.map(key => row[key]))]
    .map(row => row.map(value => '"' + value.replaceAll('"', '""') + '"').join(',') + '\r\n').join('');
  expect(new TextEncoder().encode(csv).byteLength).toBe(data.csv_bytes);
  expect(await snapshot()).toEqual(before);
  const retry = exact + '12,11,40&snapshot=' + data.snapshot;
  expect((await get(retry)).data).toEqual(data);
  expect((await get(retry, other)).status).toBe(400);
  await f.db.update(order).set({ paid: 1 }).where(eq(order.id, 12));
  expect((await get(retry)).status).toBe(400);
});

it('never exports part of a selection or falls back to all rows or a shipment file', async () => {
  for (const query of ['', 'ids=11', 'selection=all&ids=11', exact, exact + '11,11', exact + '11,', exact + '01',
    exact + '2147483648', exact + '11&ids=12', exact + '11&type=1', exact + '11&uid=61', exact + '11&page=2',
    exact + '11,12&limit=1', exact + Array.from({ length: 251 }, (_, i) => i + 1).join(',')])
    expect((await get(query)).status, query).toBe(400);
  for (const id of [999, 41, 42, ...Array.from({ length: 27 }, (_, i) => i + 13)]) {
    const result = await get(exact + '11,' + id);
    expect(result.status, String(id)).toBe([33, 38].includes(id) ? 400 : 404);
    expect(result.data).toBeNull();
  }
});

it('rejects delegated orders and unreadable assignment history even when the header says platform', async () => {
  await f.exec('CREATE TABLE public.store_order_fulfillment_assignment (root_order_id int, order_id int)');
  try {
    await f.exec('INSERT INTO public.store_order_fulfillment_assignment VALUES (99,11),(12,98)');
    for (const id of [11, 12]) expect((await get(exact + '40,' + id)).status).toBe(404);
    expect((await get(exact + '40')).status).toBe(200);
    await f.exec('ALTER TABLE public.store_order_fulfillment_assignment ENABLE ROW LEVEL SECURITY');
    expect((await get(exact + '40')).status).toBe(503);
  } finally { await f.exec('DROP TABLE public.store_order_fulfillment_assignment'); }
});
