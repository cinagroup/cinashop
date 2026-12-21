import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { systemGroup, systemMenus, systemRole } from '@/models/schema';
import { AdminPermissionService, normalizeRoleRules, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const root = '/adminapi/setting/group', permission = 'group_definition.view';
const neighbors = 'config.manage,operational_group.manage,sign_day_config.manage';
const menus = [root, root + '_all', root + '/<id>'].map((apiUrl, index) => ({
  id: 1_900_023_001 + index, type: 1, access: 1, authType: 2, methods: 'GET', apiUrl,
  uniqueAuth: index === 2 ? permission : '',
}));
const numeric = menus.map(item => item.id).join(',');
const fields = [
  { title: 'day', name: '第几天', type: 'input' }, { title: 'sign_num', name: '获取积分', type: 'input' },
];
const row = { id: 3, cateId: 1, configName: 'sign_day_num', name: '签到天数', info: '积分 50%',
  fields: JSON.stringify(fields.map(field => ({ ...field, param: 'PRIVATE-param', value: 'PRIVATE-default' }))) };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  // No group_data table, system config or secret storage in this fixture.
  f = await adminLegacyHttp([systemGroup], [permission, neighbors, numeric]);
  session.mockReturnValue(f.session);
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No remote definitions'));
  await f.db.insert(systemMenus).values(menus);
  await f.db.insert(systemGroup).values([row,
    { id: 5, cateId: 0, name: '轮播图', configName: 'pc_home_banner', info: '首页' },
    { id: 8, cateId: 1, name: '活动', configName: 'summer', info: '签到活动', fields: 'PRIVATE-broken' },
  ]);
}, 30_000);
afterEach(() => {
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });
async function read(path: string, role: string | null = permission, extra?: Record<string, string>) {
  const response = await f.request(root + path, role, 'GET', undefined, extra);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const result = await response.json<{ status: number; data: unknown }>();
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE-|system_group|SELECT |INSERT /);
  if (result.status !== 200) expect(result.data).toBeNull();
  return result;
}
it('only delegates metadata via an explicit permission and preserves the original group-data boundary', async () => {
  const service = new AdminPermissionService(f.session.container);
  expect(await service.resolveRulePermissionKeys(numeric)).not.toContain(permission);
  expect(normalizeRoleRules([permission])).toContain(permission);
  for (const path of ['', '_all', '/3']) {
    for (const verb of ['GET', 'HEAD']) expect(requiredAdminPermission(verb, root + path)).toBe(permission);
    for (const verb of ['POST', 'PUT', 'DELETE']) {
      const required = requiredAdminPermission(verb, root + path);
      if (verb === 'POST' && path === '') {
        expect(required).toBe('group_creation.manage');
        const denied = await f.request(root, permission, 'POST', '{}');
        expect((await denied.json<{ status: number }>()).status).toBe(ApiErrorCode.ERR_AUTH);
      } else if (path === '/3' && verb === 'PUT') {
        expect(required).toBe('group_metadata.manage');
        const denied = await f.request(root + path, permission, verb, '{}');
        expect((await denied.json<{ status: number }>()).status).toBe(ApiErrorCode.ERR_AUTH);
      } else if (path === '/3' && verb === 'DELETE') {
        expect(required).toBe('group_removal.manage');
        const denied = await f.request(root + path, permission, verb);
        expect((await denied.json<{ status: number }>()).status).toBe(ApiErrorCode.ERR_AUTH);
      } else expect(required).toBeNull();
    }
    for (const role of [null, 'customer', neighbors, numeric]) {
      const denied = await read(path, role);
      if (role === numeric || role === neighbors) expect(denied.status).toBe(ApiErrorCode.ERR_AUTH);
      else expect(denied.status).not.toBe(200);
    }
    const head = await f.request(root + path, permission, 'HEAD');
    expect(head.status).toBe(200); expect(await head.text()).toBe('');
    expect(head.headers.get('cache-control')).toBe('private, no-store');
    expect((await f.request('/api/admin/setting/group' + path, permission)).status).toBe(404);
  }
  expect(requiredAdminPermission('GET', root + '_data')).toBe('operational_group.view');
  expect((await (await f.request(root + '_data?gid=3', permission)).json<{status:number}>()).status).toBe(ApiErrorCode.ERR_AUTH);
  await f.db.update(systemRole).set({ rules: neighbors }).where(eq(systemRole.id, 8100));
  try { expect((await read('/3')).status).toBe(ApiErrorCode.ERR_AUTH); }
  finally { await f.db.update(systemRole).set({ rules: permission }).where(eq(systemRole.id, 8100)); }
});

it('searches literal names, keys and descriptions, and never returns raw widgets, parameters or values', async () => {
  const before = await f.db.select().from(systemGroup).orderBy(systemGroup.id);
  const meta = { id: 3, cate_id: 1, config_name: 'sign_day_num', name: '签到天数', info: '积分 50%' };
  expect((await read('?keyword=签到&limit=1&page=2')).data).toEqual({ page: 2, limit: 1, count: 2, list: [meta] });
  expect((await read('?keyword=DAY_NUM')).data).toMatchObject({ count: 1, list: [meta] });
  expect((await read('?keyword=%25')).data).toMatchObject({ count: 1, list: [meta] });
  expect((await read('?cate_id=0')).data).toMatchObject({ count: 1, list: [{ id: 5 }] });
  expect((await read('?keyword=%25&cate_id=0')).data).toMatchObject({ count: 0, list: [] });
  expect((await read('_all')).data).toEqual(before.map(item => ({ id: item.id, value: item.id, label: item.name,
    name: item.name, cate_id: item.cateId, config_name: item.configName })));
  expect((await read('/3')).data).toEqual({ ...meta, fields });
  expect((await read('/5')).data).toMatchObject({ id: 5, fields: [] });
  expect((await read('/8')).status).toBe(409);
  expect((await read('/99')).status).toBe(404);
  expect(await f.db.select().from(systemGroup).orderBy(systemGroup.id)).toEqual(before);
});

it('rejects invalid paths, unbounded queries, ambiguous JSON and incomplete metadata without repairs', async () => {
  for (const path of ['/03', '/0', '/%33', '/2147483648', '/3?fields=1', '_all?page=1', '?page=0', '?page=2&page=3',
    '?page=102&limit=100', '?limit=101', '?cate_id=-1', '?keyword=' + '甲'.repeat(101), '?gid=1'])
    expect((await read(path)).status, path).toBe(400);
  expect((await read('/3', permission, { 'Content-Length': '2' })).status).toBe(400);
  for (const source of ['[{"name":"N","title":"a","title":"b","type":"input"}]', JSON.stringify([fields[0], fields[0]]),
    '[{"name":"bad","type":"input","title":"__proto__"}]', ' '.repeat(65537), '{"value":"PRIVATE-text"}']) {
    await f.db.update(systemGroup).set({ fields: source }).where(eq(systemGroup.id, 8));
    expect((await read('/8')).status).toBe(409);
    expect((await f.db.select().from(systemGroup).where(eq(systemGroup.id, 8)))[0].fields).toBe(source);
  }
});
