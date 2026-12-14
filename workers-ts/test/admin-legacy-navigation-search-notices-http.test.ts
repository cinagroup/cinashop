import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { storeOrder, storeProduct, storeProductReply, systemAdmin, systemMenus, systemRole, userExtract } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { parseAdminPendingCounts } from '../../view/admin-ts/src/utils/admin-todos';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const menus = '/adminapi/menusList', notices = '/adminapi/jnotice';
const visible = 'distribution.manage,system.legacy_role_view,system.legacy_admin_view';
const shared = 'coupon_template.view,coupon_template_issue.manage,combination.view,combination_export.view';
const counters = 'order.view,product.view,reply.view,extract.manage', numeric = '7821,7822';
const roles = [visible, shared, counters, 'order.view', 'reply.manage', 'product.view', 'extract.manage', 'dashboard.view',
  'invoice.export', numeric, 'order.manage', 'config.manage', 'system.manage', 'user.view'];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external inbox'));
  f = await adminLegacyHttp([storeOrder, storeProduct, storeProductReply, userExtract], roles);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 2 }).where(eq(systemAdmin.id, 8110));
  await f.db.update(systemAdmin).set({ relationId: 4 }).where(eq(systemAdmin.id, 8111));
  await f.db.update(systemAdmin).set({ level: 0, roles: '' }).where(eq(systemAdmin.id, 8112));
  await f.db.update(systemAdmin).set({ adminType: 4 }).where(eq(systemAdmin.id, 8113));
  await f.db.insert(systemMenus).values([menus, notices].map((path, i) => ({
    id: 7821 + i, type: 1, authType: 2, access: 1, methods: 'GET', apiUrl: path, menuName: 'PRIVATE',
  })));
  await f.db.insert(storeOrder).values([{ paid: 1 }, { paid: 1, status: 4, refundStatus: 3 }, { paid: 0 },
    { paid: 1, pid: -1 }, { paid: 1, isDel: 1 }, { paid: 1, shippingType: 2 }, { paid: 1, refundStatus: 1 }]);
  const item = { isShow: 1, isDel: 0, isVerify: 1, isPolices: 1, stock: 4 };
  await f.db.insert(storeProduct).values([item, { ...item, stock: 0 }, { ...item, isPolices: 0 }]);
  await f.db.insert(storeProductReply).values([{ isReply: 0 }, { isReply: 1 }, { isReply: 0, isDel: 1 }]);
  await f.db.insert(userExtract).values([{ status: 0, realName: 'PRIVATE' }, { status: 0 }, { status: -1 }, { status: 1 }]);
}, 30000);
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  await f.db.update(systemRole).set({ rules: counters, status: 1, relationId: 0 }).where(eq(systemRole.id, 8102));
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });

async function read(path: string, role: string | null, extra?: Record<string, string>) {
  const response = await f.request(path, role, 'GET', undefined, extra);
  expect(response.headers.get('cache-control')).toContain('no-store');
  const result = await response.json<{ status: number; msg: string; data: Record<string, unknown>[] }>();
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|SELECT |system_role|store_order|user_extract|synthetic-/u);
  if (result.status !== 200) expect(result.data).toBeNull();
  return result;
}

it.each([menus, notices])('admits only the exact current platform session and takes no parameters on %s', async path => {
  const service = new AdminPermissionService(f.session.container);
  const admin = { id: 8100, account: 'demo', realName: '', divisionId: 0, level: 1, roles: '8100' };
  for (const method of ['GET', 'HEAD']) {
    expect(requiredAdminPermission(method, path)).toBeNull();
    await service.assertAuthorized(admin, method, path);
    for (const different of [path + '/1', path + '/', path.toUpperCase(), path.replace('/adminapi/', '/api/admin/')])
      await expect(service.assertAuthorized(admin, method, different)).rejects.toThrow();
  }
  for (const method of ['POST', 'PUT', 'DELETE']) await expect(service.assertAuthorized(admin, method, path)).rejects.toThrow();
  expect((await read(path, null)).status).toBe(ApiErrorCode.ERR_LOGIN);
  for (const role of ['customer', 'order.manage', 'config.manage', 'user.view']) expect((await read(path, role)).status, role).not.toBe(200);
  for (const query of ['?id=1', '?roles=1', '?q=1&q=2', '?q=%FF']) expect((await read(path + query, counters)).status).not.toBe(200);
  for (const key of ['x-supplier-id', 'x-store-id', 'x-merchant-id', 'x-tenant-id', 'x-admin-id', 'content-length', 'transfer-encoding'])
    expect((await read(path, counters, { [key]: '1' })).status, key).not.toBe(200);
  const head = await f.request(path, counters, 'HEAD');
  expect(head.headers.get('cache-control')).toContain('no-store');
  expect(head.status).toBe(200);
  expect(await head.text()).toBe('');
  expect(await service.resolveRulePermissionKeys(numeric)).toEqual([]);
  for (const role of [numeric, 'invoice.export']) expect(await read(path, role)).toMatchObject({ status: 200, data: [] });
});

it('flattens exactly the visible login tree with its own parent references and no internal role tree', async () => {
  const result = await read(menus, visible);
  expect(result.status, result.msg).toBe(200);
  expect(result.data).toStrictEqual([
    { id: 1, pid: 0, menu_name: '分销管理', menu_path: '/agent', unique_auth: 'distribution.view', sort: expect.any(Number), type: 0 },
    { id: 10000, pid: 1, menu_name: '分销员申请', menu_path: '/agent/promoter-applications', unique_auth: 'distribution.view', sort: 0, type: 0 },
    { id: 20001, pid: 0, menu_name: '下一层级管理员', menu_path: '/system/legacy-staff', unique_auth: 'system.legacy_admin_view', sort: 0, type: 0 },
    { id: 20002, pid: 0, menu_name: '下一层级角色', menu_path: '/system/legacy-roles', unique_auth: 'system.legacy_role_view', sort: 0, type: 0 },
  ]);
  for (const role of [visible, shared, 'system.manage']) {
    const tree = (await read('/adminapi/menus', role)).data;
    const flat = tree.flatMap(row => [row, ...row.children as Record<string, unknown>[]]);
    expect(JSON.stringify(flat)).not.toContain('permission');
    const search = (await read(menus, role)).data;
    expect(search.map(x => [x.id, x.pid, x.menu_name, x.menu_path, x.sort]))
      .toStrictEqual(flat.map(x => [x.id, x.pid, x.name, x.path, x.sort]));
    expect(new Set(search.map(x => x.id)).size).toBe(search.length);
  }
});

it('keeps different permissions on a shared page distinct instead of deriving them from a path', async () => {
  const rows = (await read(menus, shared)).data;
  expect(rows).toHaveLength(4);
  const at = (path: string) => rows.filter(x => x.menu_path === path).map(x => x.unique_auth).sort();
  expect(at('/marketing/coupon-templates')).toEqual(['coupon_template.view','coupon_template_issue.view']);
  expect(at('/activity/combinations')).toEqual(['combination.view','combination_export.view']);
});

it('links only nonzero authorized counters to the four Admin todo destinations without marking anything read', async () => {
  const before = await f.db.select().from(userExtract).orderBy(userExtract.id);
  const counts = parseAdminPendingCounts((await (await f.request('/adminapi/new_push', counters)).json<{ data: unknown }>()).data);
  expect(counts).toMatchObject({ ordernum: 2, inventory: 1, commentnum: 1, reflectnum: 2, msgcount: 6 });
  const expected = [
    ['待发货订单（2）', '/order'], ['库存预警（1）', '/product'], ['待回复评价（1）', '/reply'], ['待审核提现（2）', '/finance/extract?status=0'],
  ].map(([title, url]) => ({ title, url, type: 'bulb', icon: 'md-bulb', iconColor: '#87d068', read: 0, time: 0 }));
  for (const role of [counters, 'system.manage', counters]) {
    const result = await read(notices, role);
    expect(result.status, result.msg).toBe(200);
    expect(result.data).toStrictEqual(expected);
  }
  for (const [index, role] of ['order.view', 'product.view', 'reply.manage', 'extract.manage'].entries())
    expect((await read(notices, role)).data).toStrictEqual([expected[index]]);
  expect((await read(notices, 'dashboard.view')).data).toEqual([]);
  expect(await f.db.select().from(userExtract).orderBy(userExtract.id)).toStrictEqual(before);
  await f.db.update(userExtract).set({ status: 1 }).where(eq(userExtract.status, 0));
  try { expect((await read(notices, 'extract.manage')).data).toEqual([]); }
  finally { await f.db.update(userExtract).set({ status: 0 }).where(eq(userExtract.id, 1));
    await f.db.update(userExtract).set({ status: 0 }).where(eq(userExtract.id, 2)); }
});

it('uses the live role, including revocation and foreign ownership, on the next read with the same token', async () => {
  const role = eq(systemRole.id, 8102);
  await f.db.update(systemRole).set({ rules: 'product.view' }).where(role);
  expect((await read(menus, counters)).data).toMatchObject([{ menu_path: '/product' }]);
  expect((await read(notices, counters)).data).toMatchObject([{ url: '/product' }]);
  await f.db.update(systemRole).set({ status: 0 }).where(role);
  for (const path of [menus, notices]) expect((await read(path, counters)).data).toEqual([]);
  await f.db.update(systemRole).set({ status: 1, relationId: 3 }).where(role);
  for (const path of [menus, notices]) expect((await read(path, counters)).status).not.toBe(200);
});

it('fails a missing counter source as a whole while search remains independent of the inbox', async () => {
  await f.exec('ALTER TABLE public.user_extract RENAME TO offline_extract');
  try {
    expect((await read(notices, counters)).status).not.toBe(200);
    expect((await read(menus, counters)).status).toBe(200);
  } finally { await f.exec('ALTER TABLE public.offline_extract RENAME TO user_extract'); }
});
