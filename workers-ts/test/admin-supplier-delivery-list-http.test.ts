import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { deliveryService, systemAdmin, systemMenus, systemRole, systemSupplier } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const path = '/adminapi/supplier/order/delivery/list', grant = 'supplier_delivery.view';
const base = 'order.manage,supplier_directory.view', all = base + ',' + grant;
const denied = [all + ',config.view', base, base + ',90501', base + ',supplier_waybill_sender.view',
  'order.view,supplier_directory.view,' + grant, 'order.manage,' + grant];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('Network disabled'));
  f = await adminLegacyHttp([deliveryService, systemSupplier], [all, ...denied]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 5 }).where(eq(systemAdmin.id, 8101));
  await f.db.insert(systemMenus).values({ id: 90501, authType: 2, type: 1, access: 1, methods: 'GET',
    uniqueAuth: grant, apiUrl: path.slice(10) });
  await f.db.insert(systemSupplier).values([{ id: 7, supplierName: '甲' }, { id: 8, supplierName: '乙' },
    { id: 9, supplierName: '停用', isShow: 0 }, { id: 10, supplierName: '删除', isDel: 1 },
    { id: 11, supplierName: ' ' }, { id: 12, supplierName: '无配送员' }]);
  const own = { type: 2, relationId: 7, uid: 71, nickname: '配送甲', phone: '000071', avatar: 'PRIVATE' };
  await f.db.insert(deliveryService).values([
    { ...own, id: 1 }, { ...own, id: 2, uid: 72, nickname: '配送乙', phone: '000072' },
    { ...own, id: 3, relationId: 8, uid: 81, nickname: '配送丙', phone: '000081' },
    { ...own, id: 4, type: 1 }, { ...own, id: 5, type: 0 }, { ...own, id: 6, isDel: 1 },
    { ...own, id: 7, status: 0 }, { ...own, id: 8, uid: 0 },
  ]);
}, 30000);
afterAll(async () => {
  expect(fetch).not.toHaveBeenCalled();
  vi.restoreAllMocks();
  await f?.close();
});
async function read(query: string, role: string | null = all, extra?: Record<string, string>) {
  const res = await f.request(path + query, role, 'GET', undefined, extra);
  expect(res.headers.get('cache-control')).toContain('private, no-store');
  const body = await res.json<{ status: number; data: unknown }>();
  expect(JSON.stringify(body)).not.toMatch(/PRIVATE|supplier_id|relation_id|avatar|account/u);
  if (body.status !== 200) expect(body.data).toBeNull();
  return body;
}

it('separates supplier delivery contacts from the platform, stores, disabled staff and unrelated tenants', async () => {
  const list = [{ id: 2, uid: 72, wx_name: '配送乙', phone: '000072' }, { id: 1, uid: 71, wx_name: '配送甲', phone: '000071' }];
  expect((await read('?supplier_id=7')).data).toEqual({ count: 2, list });
  expect((await read('?supplier_id=7&page=2&limit=1')).data).toEqual({ count: 2, list: list.slice(1) });
  expect((await read('?supplier_id=8')).data).toEqual({ count: 1, list: [{ id: 3, uid: 81, wx_name: '配送丙', phone: '000081' }] });
  expect((await read('?supplier_id=12')).data).toEqual({ count: 0, list: [] });
  expect(await (await f.request(path + '?supplier_id=7', all, 'HEAD')).text()).toBe('');
});

it('demands one explicit, active supplier with bounded pagination', async () => {
  for (const bad of ['', '?supplier_id=0', '?supplier_id=07', '?supplier_id=2147483648', '?supplier_id=7&supplier_id=8',
    '?supplier_id=7&uid=71', '?supplier_id=7&limit=101', '?supplier_id=7&limit=100&page=102', '?supplier_id=7&page=1&page=2'])
    expect((await read(bad)).status, bad).toBe(400);
  for (const header of ['X-Tenant-Id', 'X-Store-Id', 'X-Supplier-Id', 'X-Merchant-Id', 'Content-Length'])
    expect((await read('?supplier_id=7', all, { [header]: '8' })).status).toBe(400);
  for (const id of [9, 10, 11, 13]) expect((await read('?supplier_id=' + id)).status).toBe(404);
});

it('requires platform, order, directory and explicit contact permissions with no numeric inheritance', async () => {
  for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, path)).toBe(grant);
  for (const role of denied) expect((await read('?supplier_id=7', role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
  expect((await read('?supplier_id=7', null)).status).toBe(ApiErrorCode.ERR_LOGIN);
  expect((await read('?supplier_id=7', 'customer')).status).toBe(ApiErrorCode.ERR_BANNED);
  await f.db.update(systemRole).set({ rules: base }).where(eq(systemRole.id, 8100));
  try { expect((await read('?supplier_id=7')).status).toBe(ApiErrorCode.ERR_AUTH); }
  finally { await f.db.update(systemRole).set({ rules: all }).where(eq(systemRole.id, 8100)); }
});
