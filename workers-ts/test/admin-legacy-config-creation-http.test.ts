import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemConfig as config, systemConfigTab as tab, systemLog, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { SystemConfigService } from '@/services/system/SystemConfigService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const root = '/adminapi/setting/config', form = root + '/create';
const grant = 'config_creation.manage', ordinary = 'config.manage,config_definition.manage';
const full = grant + ',' + ordinary, other = full + ',user.view';
const denied = [full + ',order.view', ordinary, grant, grant + ',config.manage', grant + ',config_definition.manage', ordinary + ',9151,9152'];
const cache = new Map<string, string>();
const configDelete = vi.fn(async (name: string) => { cache.delete(name); });
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No network for platform settings'));
  f = await adminLegacyHttp([tab, config, systemLog], [full, other, ...denied], crypto.randomUUID(), { configDelete });
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 9 }).where(eq(systemAdmin.id, 8102));
  await f.db.insert(systemMenus).values([
    { id: 9151, type: 1, authType: 2, access: 1, methods: 'GET', apiUrl: form, uniqueAuth: grant },
    { id: 9152, type: 1, authType: 2, access: 1, methods: 'POST', apiUrl: root, uniqueAuth: grant },
  ]);
}, 30000);
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
beforeEach(async () => {
  cache.clear(); configDelete.mockClear(); session.mockClear(); f.session.close.mockClear();
  await f.db.delete(config); await f.db.delete(tab); await f.db.delete(systemLog);
  await f.db.insert(tab).values({ id: 26, title: 'PRIVATE tab' });
  await f.db.insert(config).values([
    { id: 310, menuName: 'site_name', isStore: 1, value: 'PRIVATE shop', configTabId: 26 },
    { id: 311, menuName: 'site_logo', value: 'PRIVATE logo', configTabId: 26, status: 1 },
    { id: 312, menuName: 'wx_secret', value: 'PRIVATE secret', configTabId: 26 },
  ]);
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
async function snapshot() {
  return { settings: await f.db.select().from(config).orderBy(config.id), logs: await f.db.select().from(systemLog),
    roles: await f.db.select().from(systemRole).orderBy(systemRole.id) };
}
async function call(url: string, role: string | null = full, input?: unknown, extra?: Record<string, string>) {
  const res = await f.request(url, role, input === undefined ? 'GET' : 'POST',
    typeof input === 'string' ? input : JSON.stringify(input), extra);
  expect(res.headers.get('cache-control')).toContain('no-store');
  const body = await res.json<{ status: number; msg: string; data: { id: number; list: { id: number; menu_name: string }[];
    rules: { field: string; value: unknown }[] } }>();
  expect(JSON.stringify(body)).not.toMatch(/PRIVATE|wx_secret|具体商店/u);
  return body;
}
async function open(name = 'site_name') {
  const result = await call(form + '?menu_name=' + name);
  expect(result, result.msg).toMatchObject({ status: 200, data: { action: 'setting/config', method: 'POST' } });
  const body = Object.fromEntries(result.data.rules.map(rule => [rule.field, rule.value]));
  expect(body).toMatchObject({ config_tab_id: 26, menu_name: name, value: '', sort: 0 });
  return { ...body, value: name === 'site_name' ? '具体商店' : '备案示例-2', sort: 98 };
}

it('reserves the create path without granting it to readers, inherited menus, divisions or config writers', async () => {
  expect(requiredAdminPermission('GET', root)).toBe('config_definition.view');
  expect(requiredAdminPermission('GET', root + '/site_name')).toBe('config.view');
  for (const verb of ['GET', 'HEAD']) expect(requiredAdminPermission(verb, form)).toBe(grant);
  expect(requiredAdminPermission('POST', root)).toBe(grant);
  expect(requiredAdminPermission('PUT', form)).toBeNull();
  const before = await snapshot(), input = await open();
  for (const role of denied) {
    expect((await call(form, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
    expect((await call(root, role, input)).status, role).toBe(ApiErrorCode.ERR_AUTH);
  }
  expect((await call(form, null)).status).not.toBe(200);
  expect((await call(root, 'customer', input)).status).not.toBe(200);
  expect(await snapshot()).toEqual(before);
  expect(configDelete).not.toHaveBeenCalled();
});

it('creates only absent text definitions and exposes the committed value to the cached storefront and metadata editor', async () => {
  const store = new SystemConfigService(f.session.container, { CONFIG_KV: {
    get: async key => cache.get(key) ?? null, put: async (key, value) => { cache.set(key, value); }, delete: configDelete,
  } });
  const before = await snapshot(), stale = await open('record_No');
  for (const name of ['site_name', 'record_No']) {
    const input = await open(name);
    expect(await store.get(name)).toBe('');
    const result = await call(root, full, input);
    expect(result, result.msg).toMatchObject({ status: 200, data: { committed: true, replayed: false, menu_name: name, cache_status: 'cleared' } });
    expect(await store.get(name)).toBe(input.value);
    expect((await call(root)).data.list).toContainEqual(expect.objectContaining({ id: result.data.id, menu_name: name, sort: 98, status: 1 }));
    expect((await call(root + '/' + result.data.id + '/edit')).data.rules).toContainEqual(expect.objectContaining({ field: 'sort', value: 98 }));
    expect((await call(form + '?menu_name=' + name)).status).toBe(409);
    if (name === 'site_name') expect((await call(root, full, stale)).status).toBe(409);
  }
  expect((await call(form)).status).toBe(409);
  expect(configDelete.mock.calls).toEqual([['cfg_site_name'], ['cfg_record_No']]);
  const after = await snapshot();
  expect(after.settings.filter(row => row.id >= 310)).toEqual(before.settings);
  expect(after.logs).toHaveLength(2);
  expect(JSON.stringify(after.logs)).not.toMatch(/具体商店|备案示例|PRIVATE/u);
});

it('retries a committed invalidation without overwriting later edits or accepting a different request', async () => {
  const input = await open();
  configDelete.mockRejectedValueOnce(Error('synthetic cache error'));
  const first = await call(root, full, input);
  expect(first).toMatchObject({ status: 200, data: { committed: true, cache_status: 'pending' } });
  await f.db.update(config).set({ value: '后来修改' }).where(eq(config.id, first.data.id));
  const before = await snapshot();
  expect((await call(root, full, { ...input, sort: 1 })).status).toBe(409);
  expect((await call(root, other, input)).status).toBe(409);
  expect(await call(root, full, input)).toMatchObject({ status: 200, data: { id: first.data.id, replayed: true, cache_status: 'cleared' } });
  expect(configDelete).toHaveBeenCalledTimes(2);
  expect(await snapshot()).toEqual(before);
});

it('rejects ambiguous scalar values, unexpected controls, foreign tabs and stale form versions', async () => {
  const input = await open();
  for (const q of ['?menu_name=site_url', '?menu_name=seo_title', '?type=text', '?menu_name=site_name&menu_name=site_name'])
    expect((await call(form + q)).status).toBe(400);
  for (const patch of [{ menu_name: 'site_logo' }, { config_tab_id: 0 }, { value: '"JSON"' }, { value: '<svg>' },
    { value: 'a\nb' }, { value: '' }, { value: ' 甲' }, { value: 'a'.repeat(101) }, { value: 1 }, { value: '\uD800' },
    { status: 0 }, { id: 4 }, { type: 'password' }, { sort: '1' }, { sort: -1 }, { request_id: '' }])
    expect((await call(root, full, { ...input, ...patch })).status, JSON.stringify(patch)).toBe(400);
  expect((await call(root, full, JSON.stringify(input).replace('{', '{"value":"bad",'))).status).toBe(400);
  expect((await call(root, full, input, { 'X-Store-Id': '0' })).status).toBe(400);
  expect((await call(root + '?id=3', full, input)).status).toBe(400);
  expect((await call(root, other, input)).status).toBe(409);
  await f.db.insert(config).values({ menuName: 'site_name', configTabId: 42, status: 0 });
  expect((await call(root, full, input)).status).toBe(409);
  expect((await call(form + '?menu_name=site_name')).status).toBe(409);
  await f.db.update(tab).set({ status: 0 });
  expect((await call(form)).status).toBe(404);
  expect(configDelete).not.toHaveBeenCalled();
  expect((await snapshot()).logs).toHaveLength(0);
});

it.each([
  'DELETE FROM system_log', "UPDATE system_role SET rules='config.manage' WHERE id=8100",
  "UPDATE system_config SET value='bad' WHERE menu_name='record_No'",
  "UPDATE system_config SET sort=100 WHERE id=311",
])('rolls back without touching cache after %s', async sql => {
  const before = await snapshot(), input = await open('record_No');
  await f.exec(`CREATE FUNCTION disrupt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ${sql}; RETURN NEW; END $$;
    CREATE TRIGGER disrupt AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION disrupt()`);
  try {
    expect((await call(root, full, input)).status).not.toBe(200);
    expect(await snapshot()).toEqual(before);
    expect(configDelete).not.toHaveBeenCalled();
  } finally { await f.exec('DROP TRIGGER disrupt ON system_log; DROP FUNCTION disrupt()'); }
});
