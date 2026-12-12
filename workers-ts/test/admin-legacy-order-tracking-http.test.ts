import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import { storeOrder, storeOrderCartInfo, systemAdmin, systemConfig, systemMenus, systemRole } from '@/models/schema';
import { readOrderTracking } from '@/services/admin/AdminLegacyOrderTrackingService';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ExpressService } from '@/services/order/ExpressService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken, md5 } from '@/utils/jwt';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const path = '/adminapi/order/express/', action = 'order_tracking.view', view = 'order.view';
const grant = action + ',' + view, manager = action + ',order.manage', menus = '7911,7912,' + view;
const divided = grant + ',user.view', foreign = grant + ',config.view';
const roles = [grant, manager, divided, foreign, action, view, 'order.manage', menus, 'order_picking_sheet.view,order.view', 'supplier_directory.manage'];
const key = crypto.randomUUID();
const order = {
  uid: 21, paid: 1, status: 1, totalNum: 3, shippingType: 1, deliveryType: 'express', deliveryCode: 'SF',
  deliveryName: '顺丰速运', deliveryId: 'SF8729090123', tradeNo: 'private-trade', userAddress: 'private-address',
  userPhone: '13900001111', verifyCode: '999991111100', realName: 'private-name', customForm: 'private-answer',
  payPrice: '912.23', mark: 'private-buyer', remark: 'private-remark', expressDump: 'private-dump', virtualInfo: 'private-virtual',
};
const cart = { oid: 11, uid: 21, cartId: '101', cartNum: 3, productId: 71,
  cartInfo: JSON.stringify({ uid: 21, productInfo: { id: 71, relation_id: 0, supplier_id: 0, store_id: 0 }, secret: 'private-line' }) };

let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const state = async () => [await f.db.select().from(storeOrder).orderBy(storeOrder.id),
  await f.db.select().from(storeOrderCartInfo).orderBy(storeOrderCartInfo.id),
  await f.db.select().from(systemConfig).orderBy(systemConfig.id)];
let before: Awaited<ReturnType<typeof state>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No carrier calls'));
  f = await adminLegacyHttp([storeOrder, storeOrderCartInfo, systemConfig], roles, key);
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values([
    { id: 7911, authType: 2, apiUrl: path + '11', methods: 'GET', uniqueAuth: action },
    { id: 7912, authType: 2, apiUrl: 'order/express/<id>', methods: 'GET' },
  ]);
  await f.db.update(systemAdmin).set({ divisionId: 7 }).where(eq(systemAdmin.id, 8102));
  await f.db.update(systemAdmin).set({ relationId: 3 }).where(eq(systemAdmin.id, 8103));
  await f.db.insert(systemConfig).values([
    { id: 11, menuName: 'logistics_type', value: '2', isStore: 1 },
    { id: 12, menuName: 'logistics_type', value: '"1"', sort: 3 },
    { id: 13, menuName: 'logistics_type', value: '2', sort: 1 },
  ]);
  const cases = [
    { id: 11, supplierAllocationStatus: 2 }, { id: 12, status: 2 }, { id: 13, status: 3, deliveryCode: '' },
    { id: 14, pid: -1 }, { id: 15, pid: 14 }, { id: 16, supplierId: 1 }, { id: 17, storeId: 1 },
    { id: 18, merId: 1 }, { id: 19, supplierAllocationStatus: 1 }, { id: 20, isDel: 1 }, { id: 21, isSystemDel: 1 },
    { id: 22, staffId: 3 }, { id: 23, shippingType: 2 }, { id: 24, divisionId: 3 }, { id: 25, deliveryType: 'send' },
    { id: 26, deliveryType: 'fictitious' }, { id: 27, deliveryUid: 2 }, { id: 28 }, { id: 29, pid: 28, isDel: 1 },
    { id: 30, status: 0 }, { id: 31, paid: 0 }, { id: 32, status: 4 }, { id: 33, productType: 1 },
    { id: 34, deliveryId: '' }, { id: 35, deliveryName: 'https://private.invalid' },
    { id: 36, deliveryId: order.userPhone }, { id: 37, deliveryId: order.tradeNo }, { id: 38, deliveryCode: order.verifyCode },
    { id: 39, deliveryId: '13900002222' }, { id: 40, deliveryId: 'ABC?token=private' },
    ...Array.from({ length: 15 }, (_, i) => ({ id: 41 + i })),
    { id: 56, deliveryName: order.realName }, { id: 57, deliveryCode: order.userAddress },
  ];
  await f.db.insert(storeOrder).values(cases.map(row => ({ ...order, ...row, orderId: 'order-' + row.id })));
  await f.db.insert(storeOrderCartInfo).values([
    ...cases.filter(row => row.id <= 40 || row.id >= 56).map(row => ({ ...cart, oid: row.id })),
    { ...cart, oid: 41, uid: 22 }, { ...cart, oid: 42, type: 2 }, { ...cart, oid: 43, relationId: 3 },
    { ...cart, oid: 44, staffId: 1 }, { ...cart, oid: 45, splitStatus: 1 }, { ...cart, oid: 46, cartNum: 2 },
    { ...cart, oid: 47, cartNum: 1 }, { ...cart, oid: 47, cartNum: 2 },
    { ...cart, oid: 48, cartInfo: '{"product_info":{"id":72}}' }, { ...cart, oid: 49, cartInfo: '{"productInfo":{"supplier_id":9}}' },
    { ...cart, oid: 50, cartInfo: '{"product":{"store_id":7}}' }, { ...cart, oid: 51, cartInfo: '{"oid":4}' },
    { ...cart, oid: 52, cartInfo: '{"productInfo":{"id":[71]}}' }, { ...cart, oid: 53, cartInfo: '{' },
    { ...cart, oid: 54, cartInfo: ' '.repeat(65537) },
  ]);
  before = await state();
}, 30_000);
beforeEach(() => { session.mockClear(); f.session.close.mockClear(); });
afterEach(async () => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  expect(await state()).toEqual(before);
});
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

async function get(id: string | number = 11, role: string | null = grant, headers?: Record<string, string>) {
  const response = await f.request(path + id, role, 'GET', undefined, headers);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const result = await response.json<{ status: number; data: unknown }>();
  if (result.status !== 200) expect(result.data).toBeNull();
  expect(JSON.stringify(result)).not.toMatch(/private-|13900001111|999991111100|912\.23|cart_info|supplier_id|user_phone|trade_no|verify_code/);
  return result;
}

it('requires both grants, denies related accounts and retains the existing carrier directory permission', async () => {
  for (const method of ['GET', 'HEAD']) {
    for (const suffix of ['11', ':id']) expect(requiredAdminPermission(method, path + suffix)).toBe(action);
    expect(requiredAdminPermission(method, '/adminapi/order/express_list')).toBe(view);
  }
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys(menus)).not.toContain(action);
  for (const role of [null, 'customer', ...roles.slice(2)]) {
    const status = role === null ? ApiErrorCode.ERR_LOGIN : role === 'customer' || role === foreign ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
    expect((await get(11, role)).status, role ?? 'anonymous').toBe(status);
  }
  const supplier = await createToken(8100, 'supplier', 'synthetic', key);
  expect((await get(11, null, { authorization: 'Bearer ' + supplier.token })).status).toBe(ApiErrorCode.ERR_BANNED);
  expect((await get(11, manager)).status).toBe(200);
  const head = await f.request(path + '11', grant, 'HEAD');
  expect(head.headers.get('cache-control')).toBe('private, no-store');
  expect(await head.text()).toBe('');
  expect((await f.request('/api/admin/order/express/11', grant)).status).toBe(404);
  expect(await (await f.request(path + '11', grant, 'POST', '{}')).json()).toMatchObject({ status: 501, data: null });
});

it('returns the actual local parcel and the exact disabled-channel ExpressService projection, never synthetic scans', async () => {
  for (const id of [11, 12, 13]) {
    const [row] = await f.db.select().from(storeOrder).where(eq(storeOrder.id, id));
    const direct = await new ExpressService(f.session.container, {} as Env).queryScopedOrders([row], async () => {});
    const result = await get(id);
    expect(result.status).toBe(200);
    expect(result.data).toEqual({ ...direct, delivery_name: row.deliveryName, delivery_id: row.deliveryId, result: direct.express });
    expect(result.data).toMatchObject({ trackingSource: 'merchant', trackingState: 'not_configured', traces: [], lastUpdatedAt: 0,
      deliveryStatus: id === 11 ? '已发货' : '已收货', packages: [{ orderId: row.orderId, expressNo: row.deliveryId }] });
  }
});

it('rejects other storefronts, split families, deleted, pending, non-express and invalid or sensitive shipments', async () => {
  for (let id = 14; id <= 40; id++) expect((await get(id)).status, String(id)).toBe(404);
  for (const id of [56, 57, 999]) expect((await get(id)).status).toBe(404);
});

it('checks every line identity, quantity, snapshot and provenance before returning transport details', async () => {
  for (let id = 41; id <= 55; id++) {
    const malformed = [49, 50, 53].includes(id);
    expect((await get(id)).status, String(id)).toBe(malformed ? 400 : 404);
  }
});

it('rejects filters, actor overrides, ambiguous IDs, the separate template path and body framing', async () => {
  for (const id of ['011', '0', '2147483648', 'order-11', 'temp', '11?uid=21', '11?supplier_id=0', '11?url=private', '11?x=%ff'])
    expect((await get(id)).status, id).toBe(400);
  for (const key of ['x-supplier-id', 'x-store-id', 'x-merchant-id', 'content-length'])
    expect((await get(11, grant, { [key]: '1' })).status).toBe(400);
});

it('rejects external and unknown channels instead of consulting a provider or mislabeling them as disabled', async () => {
  try {
    for (const value of ['2', '"2"', 'unsupported']) {
      await f.db.update(systemConfig).set({ value }).where(eq(systemConfig.id, 12));
      expect((await get()).status).toBe(503);
    }
  } finally { await f.db.update(systemConfig).set({ value: '"1"' }).where(eq(systemConfig.id, 12)); }
});

it('blocks delegated packages and fails closed on an unreadable assignment catalog', async () => {
  await f.exec('CREATE TABLE public.store_order_fulfillment_assignment (order_id int, root_order_id int)');
  try {
    await f.exec('INSERT INTO public.store_order_fulfillment_assignment VALUES (11,11), (77,12)');
    for (const id of [11, 12]) expect((await get(id)).status).toBe(404);
    expect((await get(13)).status).toBe(200);
    await f.exec('ALTER TABLE public.store_order_fulfillment_assignment ENABLE ROW LEVEL SECURITY');
    expect((await get(13)).status).toBe(503);
  } finally { await f.exec('DROP TABLE public.store_order_fulfillment_assignment'); }
});

it('rereads both permissions after middleware admission inside the read-only transaction', async () => {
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

it('allows platform super-admin reads but never bypasses assignment, session or order checks', async () => {
  const [admin] = await f.db.select().from(systemAdmin).where(eq(systemAdmin.id, 8100));
  const actor = { id: admin.id, authVersion: md5(admin.pwd), expiresAt: Math.floor(Date.now() / 1000) + 3600 };
  try {
    await f.db.update(systemAdmin).set({ level: 0 }).where(eq(systemAdmin.id, actor.id));
    const read = (id: number, configured = false) => readOrderTracking(f.session.container, actor, id, configured);
    await expect(read(11)).resolves.toMatchObject({ delivery_id: order.deliveryId, trackingSource: 'merchant' });
    await expect(read(16)).rejects.toMatchObject({ code: 404 });
    await expect(read(11, true)).rejects.toMatchObject({ code: 503 });
    actor.expiresAt = 1;
    await expect(async () => read(11)).rejects.toMatchObject({ code: ApiErrorCode.ERR_EXPIRED });
  } finally { await f.db.update(systemAdmin).set({ level: admin.level }).where(eq(systemAdmin.id, actor.id)); }
});
