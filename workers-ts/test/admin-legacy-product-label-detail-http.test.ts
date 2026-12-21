import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { legacyCategory as group, storeProductLabel as label, systemAdmin, systemLog, systemMenus, systemRole } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { AdminProductLabelService } from '@/services/admin/AdminProductLabelService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';
import { labelTables, seedProductLabels } from './helpers/adminProductLabels';

const { open } = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: open,
}));
const root = '/adminapi/product/label_cate', grant = 'product_label_detail.view';
const view = 'label.view', manage = 'label.manage', reader = view + ',' + grant;
const division = reader + ',product.view', merchant = reader + ',order.view';
const denied = [division, merchant, view, manage, grant, 'user.manage,product.manage', '1388', manage + ',1388', view + ',9388'];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const snapshot = async () => ({
  groups: await f.db.select().from(group).orderBy(group.id),
  labels: await f.db.select().from(label).orderBy(label.id),
  logs: await f.db.select().from(systemLog),
});
let initial: Awaited<ReturnType<typeof snapshot>>;

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No network'));
  f = await adminLegacyHttp(labelTables, [reader, ...denied, manage + ',' + grant]);
  open.mockReturnValue(f.session);
  await seedProductLabels(f.db);
  await f.db.update(systemAdmin).set({ divisionId: 7 }).where(eq(systemAdmin.id, 8101));
  await f.db.update(systemAdmin).set({ relationId: 7 }).where(eq(systemAdmin.id, 8102));
  const menu = { methods: 'GET', authType: 2, type: 1, access: 1, apiUrl: 'product/label_cate/:id' };
  await f.db.insert(systemMenus).values([{ ...menu, id: 1388 }, { ...menu, id: 9388, uniqueAuth: grant }]);
  await f.db.insert(group).values([
    { id: 7, name: 'PRIVATE-user', group: 0 },
    { id: 8, name: 'PRIVATE-other', group: 2, relationId: 10 },
    { id: 9, name: 'PRIVATE-shop', group: 2, type: 1 },
    { id: 10, name: '保留分组', group: 2, isShow: 0 },
  ]);
  await f.db.insert(label).values([
    { id: 21, labelCate: 2, labelName: 'PRIVATE-supplier', type: 2, relationId: 11 },
    { id: 22, labelCate: 2, labelName: 'PRIVATE-related', relationId: 11 },
    { id: 23, labelCate: 2, labelName: 'PRIVATE-shop', type: 1 },
    { id: 24, labelCate: 2, labelName: '同序', sort: 10 },
    { id: 25, labelCate: 1, labelName: '另一组', sort: 99 },
  ]);
  initial = await snapshot();
}, 30000);
afterEach(async () => {
  expect(await snapshot()).toEqual(initial);
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(open.mock.calls.length);
});
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

type Group = { id: number; name: string; group: number; is_show: number; product_label: { id: number; label_cate: number }[] };
async function read(id: number | string, role: string | null = reader, headers?: Record<string, string>) {
  const r = await f.request(root + '/' + id, role, 'GET', undefined, headers);
  expect(r.headers.get('cache-control')).toBe('private, no-store');
  expect(r.headers.get('pragma')).toBe('no-cache');
  const result = await r.json<{ status: number; data: Group }>();
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|秘密|synthetic-|system_admin|SELECT |password/i);
  if (result.status !== 200) expect(result.data).toBeNull();
  return result;
}

it('keeps the old relative rule unresolved, rejects menu claims and preserves the create, edit and mutation resolvers', async () => {
  const permissions = new AdminPermissionService(f.session.container);
  expect(await permissions.resolveManyRulePermissionKeys(['1388', '9388'])).toEqual([[], []]);
  expect(requiredAdminPermission('GET', 'product/label_cate/2')).toBeNull();
  for (const suffix of ['2', ':id']) {
    const path = root + '/' + suffix;
    for (const verb of ['GET', 'HEAD']) expect(requiredAdminPermission(verb, path)).toBe(grant);
    for (const verb of ['PUT', 'DELETE']) expect(requiredAdminPermission(verb, path)).toBe(manage);
    expect(requiredAdminPermission('POST', path)).toBeNull();
  }
  expect(requiredAdminPermission('GET', root + '/create')).toBe(view);
  expect(requiredAdminPermission('GET', root + '/2/edit')).toBe(view);
  for (const role of [null, 'customer', ...denied]) {
    const expected = role === null ? ApiErrorCode.ERR_LOGIN :
      role === 'customer' || role === merchant ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
    expect((await read(2, role)).status, String(role)).toBe(expected);
  }
  expect((await read(2, manage + ',' + grant)).status).toBe(200);
  expect((await f.request('/api/admin/product/label_cate/2', reader)).status).toBe(404);
});

it('matches the complete directory row with the same order, disabled labels and empty groups', async () => {
  const directory = await (await f.request(root, view)).json<{ status: number; data: { list: Group[] } }>();
  expect(directory.status).toBe(200);
  expect(directory.data.list.map(row => row.id).sort((a, b) => a - b)).toEqual([1, 2, 3, 10]);
  for (const row of directory.data.list) expect((await read(row.id)).data).toEqual(row);
  const result = (await read(2)).data;
  expect(result).toMatchObject({ id: 2, name: '常用', group: 2, type: 0, relation_id: 0, owner_id: 0 });
  expect(result.product_label.map(row => row.id)).toEqual([24, 10, 11]);
  expect(result.product_label[1]).toMatchObject({ label_name: '旧标签', add_time: '1970-01-01 08:00:01', icon_preview: '' });
  expect(result.product_label[2]).toMatchObject({ label_cate: 2, is_show: 0, status: 0 });
  expect((await read(10)).data).toMatchObject({ is_show: 0, product_label: [] });
  const head = await f.request(root + '/2', reader, 'HEAD');
  expect(head.status).toBe(200);
  expect(head.headers.get('cache-control')).toBe('private, no-store');
  expect(await head.text()).toBe('');
});

it('rejects malformed paths, selector overrides and every non-platform group', async () => {
  for (const id of ['0', '02', '-1', '%32', '2147483648', '2?owner_id=0', '2?limit=1', '2?id=3', '2?x=%FF'])
    expect((await read(id)).status, id).toBe(400);
  expect((await read(2, reader, { 'content-length': '1' })).status).toBe(400);
  for (const id of [4, 5, 6, 7, 8, 9, 999]) expect((await read(id)).status, String(id)).toBe(404);
});

it('requires both grants in the transaction and rejects expired identities', async () => {
  const db = f.session.container.db, run = db.transaction.bind(db);
  for (const rules of [grant, view]) {
    const gate = vi.spyOn(db, 'transaction').mockImplementationOnce(async callback => {
      await f.db.update(systemRole).set({ rules }).where(eq(systemRole.id, 8100));
      return run(callback);
    });
    try { expect((await read(2)).status).toBe(ApiErrorCode.ERR_AUTH); }
    finally { gate.mockRestore(); await f.db.update(systemRole).set({ rules: reader }).where(eq(systemRole.id, 8100)); }
  }
  await expect(new AdminProductLabelService(f.session.container).categoryDetail(2, new URLSearchParams(),
    { id: 8100, authVersion: 'a'.repeat(32), expiresAt: 1 })).rejects.toThrow('登录已过期');
});

it('bounds only owned children and refuses to return partial detail', async () => {
  try {
    await f.exec("INSERT INTO store_product_label(id,label_cate,label_name) SELECT i,3,'label' FROM generate_series(1001,3000) AS i");
    expect((await read(3)).data.product_label).toHaveLength(2000);
    await f.db.insert(label).values({ id: 3001, labelCate: 3, labelName: 'overflow' });
    expect((await read(3)).status).toBe(503);
    expect((await read(2)).data.product_label).toHaveLength(3);
  } finally { await f.exec('DELETE FROM store_product_label WHERE id>=1001'); }
});
