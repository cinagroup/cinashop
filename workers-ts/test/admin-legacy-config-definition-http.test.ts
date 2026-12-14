import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemConfig as config, systemConfigTab as tab, systemLog, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const path = '/adminapi/setting/config';
const manage = 'config_definition.manage', view = 'config_definition.view', full = manage + ',config.manage';
const reader = view + ',config.view', other = full + ',user.view';
const denied = ['config.manage', manage, 'config.manage,9810', 'config.manage,9811', full + ',order.manage'];
const configDelete = vi.fn(async () => {});
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const state = async () => ({
  rows: await f.db.select().from(config).orderBy(config.id),
  audit: await f.db.select().from(systemLog).orderBy(systemLog.id),
});
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No network for config metadata'));
  f = await adminLegacyHttp([tab, config, systemLog], [full, reader, other, ...denied], crypto.randomUUID(), { configDelete });
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 4 }).where(eq(systemAdmin.id, 8107));
  await f.db.insert(systemMenus).values([
    { id: 9810, type: 1, authType: 2, access: 1, methods: 'GET', apiUrl: path, uniqueAuth: view },
    { id: 9811, type: 1, authType: 2, access: 1, methods: 'PUT', apiUrl: path + '/:id', uniqueAuth: manage },
  ]);
}, 30000);
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  await f.db.delete(config); await f.db.delete(tab); await f.db.delete(systemLog);
  await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id, 8100));
  await f.db.insert(tab).values({ id: 26, title: 'PRIVATE tab' });
  const common = { configTabId: 26, info: 'PRIVATE info', desc: '<script>', parameter: 'PRIVATE parameters',
    required: 'PRIVATE rules', value: 'PRIVATE value', status: 1 };
  await f.db.insert(config).values([
    { ...common, id: 11, menuName: 'site_name', sort: 16 }, { ...common, id: 12, menuName: 'login_logo', sort: 16 },
    { ...common, id: 13, menuName: 'seo_title', status: 0 }, { ...common, id: 14, menuName: 'system_password_type' },
    { ...common, id: 15, menuName: 'site_name', isStore: 1, sort: 200 },
    { ...common, id: 16, menuName: 'site_logo', configTabId: 29 },
    { ...common, id: 17, menuName: 'wx_secret' },
  ]);
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(configDelete).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
type Item = { id: number; revision: string; sort: number; status: number };
type Result = { status: number; msg: string; data: Item & { list: Item[]; action: string; method: string;
  rules: { field: string; value: string | number }[] } };
async function call(suffix = '', role: string | null = full, method = 'GET', body?: object | string, extra?: Record<string, string>) {
  const res = await f.request(path + suffix, role, method, typeof body === 'object' ? JSON.stringify(body) : body, extra);
  expect(res.headers.get('cache-control')).toContain('no-store');
  const result = await res.json<Result>();
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|<script>|system_password_type|wx_secret|parameter|input_type|authVersion/u);
  if (result.status !== 200) expect(result.data).toBeNull();
  return result;
}
async function definition(id = 11) {
  const response = await call();
  expect(response.status, response.msg).toBe(200);
  return response.data.list.find(row => row.id === id)!;
}
const status = (id: number, target: number, revision: string, role = full) =>
  call('/set_status/' + id + '/' + target, role, 'PUT', undefined, { 'If-Match': '"' + revision + '"' });

it('limits the catalog to known site fields and paginates only after scope and status filtering', async () => {
  expect(requiredAdminPermission('GET', path)).toBe(view);
  expect(requiredAdminPermission('GET', path + '/11/edit')).toBe(manage);
  expect(requiredAdminPermission('PUT', path + '/:id')).toBe(manage);
  expect(requiredAdminPermission('PUT', path + '/set_status/:id/:status')).toBe(manage);
  expect(requiredAdminPermission('GET', path + '/header_basics')).toBe('config.view');
  expect(requiredAdminPermission('GET', path + '/:menuName')).toBe('config.view');
  const before = await state();
  const result = await call('?config_tab_id=26', reader);
  expect(result, result.msg).toMatchObject({ status: 200, data: { count: 3, list: [
    { id: 12, menu_name: 'login_logo', info: '登录标志' }, { id: 11, menu_name: 'site_name', sort: 16 }, { id: 13, status: 0 },
  ] } });
  expect(Object.keys(result.data.list[0]).sort()).toEqual(['config_tab_id', 'id', 'info', 'menu_name', 'revision', 'sort', 'status']);
  expect((await call('?page=2&limit=1&status=1')).data).toMatchObject({ count: 2, list: [{ id: 11 }] });
  expect((await call('?menu_name=seo_title')).data).toMatchObject({ count: 1, list: [{ id: 13 }] });
  const head = await f.request(path, reader, 'HEAD');
  expect(head.status).toBe(200); expect(await head.text()).toBe('');
  expect(await state()).toEqual(before);
});

it('round trips the dynamic edit form and writes just the reviewed order with a single audit', async () => {
  const before = await state(), opened = await call('/11/edit');
  expect(opened, opened.msg).toMatchObject({ status: 200, data: { method: 'PUT', action: 'setting/config/11', rules: [
    { field: 'revision', value: (await definition()).revision }, { field: 'sort', value: 16 },
  ] } });
  const body = Object.fromEntries(opened.data.rules.map(row => [row.field, row.value]));
  body.sort = 40;
  const response = await call('/11', full, opened.data.method, body);
  expect(response, response.msg).toMatchObject({ status: 200, data: { id: 11, sort: 40, status: 1, changed: true } });
  expect(response.data.revision).not.toBe(body.revision);
  expect((await call()).data.list[0]).toMatchObject({ id: 11, sort: 40, revision: response.data.revision });
  expect((await call('/11', full, 'PUT', body)).status).toBe(409);
  const same = await call('/11', full, 'PUT', { sort: 40, revision: response.data.revision });
  expect(same.data).toMatchObject({ changed: false, revision: response.data.revision });
  before.rows[0].sort = 40;
  const saved = await state();
  expect(saved.rows).toEqual(before.rows);
  expect(saved.audit).toMatchObject([{ method: 'PUT', type: 'config_definition', action: '11:sort:16:40' }]);
  expect(JSON.stringify(saved.audit)).not.toContain('PRIVATE');
});

it('changes display status independently of the stored value, sort and other fields', async () => {
  const before = await state(), { revision } = await definition(13);
  const result = await status(13, 1, revision);
  expect(result, result.msg).toMatchObject({ status: 200, data: { id: 13, changed: true, status: 1 } });
  expect((await status(13, 0, revision)).status).toBe(409);
  expect((await status(13, 1, result.data.revision)).data).toMatchObject({ changed: false });
  expect((await call('?status=0')).data).toEqual({ count: 0, list: [] });
  expect((await status(13, 0, result.data.revision)).status).toBe(200);
  const after = await state();
  expect(after.rows).toEqual(before.rows);
  expect(after.audit.map(row => row.action)).toEqual(['13:status:0:1', '13:status:1:0']);
});

it('rejects single and copied authorities, division scope and revisions from other actors or fields', async () => {
  const before = await state(), { revision } = await definition();
  for (const role of denied) {
    expect((await call('', role)).status).toBe(ApiErrorCode.ERR_AUTH);
    expect((await status(11, 0, revision, role)).status).toBe(ApiErrorCode.ERR_AUTH);
  }
  expect((await call('/11/edit', reader)).status).toBe(ApiErrorCode.ERR_AUTH);
  expect((await status(11, 0, revision, reader)).status).toBe(ApiErrorCode.ERR_AUTH);
  expect((await status(11, 0, revision, other)).status).toBe(409);
  expect((await status(12, 0, revision)).status).toBe(409);
  for (const id of [14, 15, 16, 17, 88]) {
    expect((await call('/' + id + '/edit')).status).toBe(404);
    expect((await status(id, 0, revision)).status).toBe(404);
  }
  await f.db.update(systemRole).set({ rules: reader }).where(eq(systemRole.id, 8100));
  expect((await status(11, 0, revision)).status).toBe(ApiErrorCode.ERR_AUTH);
  expect(await state()).toEqual(before);
});

it('rejects malformed selectors, extra fields, duplicate keys, mismatched status bodies and foreign scope', async () => {
  const before = await state(), { revision } = await definition();
  for (const suffix of ['?page=01', '?limit=101', '?menu_name=unknown', '?status=2', '?status=1&status=0', '?config_tab_id=25',
    '?is_store=1', '/11/edit?id=11', '/011/edit', '/%31%31/edit'])
    expect((await call(suffix)).status).toBe(400);
  expect((await call('', full, 'GET', undefined, { 'X-Store-Id': '2' })).status).toBe(400);
  for (const body of [{ sort: 5, value: 'override', revision }, { sort: -1, revision }, { sort: 1, revision, status: 0 },
    '{"sort":2,"sort":3,"revision":"' + revision + '"}', { sort: 2147483648, revision }])
    expect((await call('/11', full, 'PUT', body)).status).toBe(400);
  expect((await call('/set_status/11/0', full, 'PUT')).status).toBe(400);
  expect((await call('/set_status/11/0', full, 'PUT', {}, { 'If-Match': '"' + revision + '"' })).status).toBe(400);
  expect((await status(11, 2, revision)).status).toBe(400);
  expect(await state()).toEqual(before);
});

it.each([
  ["UPDATE system_config SET value='changed' WHERE id=11", 409],
  ["UPDATE system_config_tab SET title='changed'", 409],
  ['UPDATE system_config_tab SET is_store=1', 404],
  ['UPDATE system_config_tab SET status=0', 404],
  ["INSERT INTO system_config(menu_name,config_tab_id) VALUES ('site_name',29)", 409],
])('rejects stale or ambiguous selections after %s', async (change, code) => {
  const { revision } = await definition();
  await f.exec(change);
  const before = await state();
  expect((await status(11, 0, revision)).status).toBe(code);
  expect(await state()).toEqual(before);
});

it.each(["UPDATE system_config SET value='unexpected' WHERE id=11", 'UPDATE system_config SET sort=99 WHERE id=12',
  'DELETE FROM system_log', "UPDATE system_role SET rules='config.view' WHERE id=8100"])
('rolls back after an audit trigger attempts %s', async change => {
  const { revision } = await definition(), before = await state();
  await f.exec('CREATE FUNCTION damage_field() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ' + change +
    '; RETURN NEW; END $$; CREATE TRIGGER damage_field AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION damage_field()');
  try {
    expect([409, 500, ApiErrorCode.ERR_AUTH]).toContain((await status(11, 0, revision)).status);
    expect(await state()).toEqual(before);
  } finally { await f.exec('DROP TRIGGER damage_field ON system_log; DROP FUNCTION damage_field()'); }
});
