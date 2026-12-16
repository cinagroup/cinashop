import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemConfig as config, systemConfigTab as tab, systemLog, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { SystemConfigService } from '@/services/system/SystemConfigService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const root = '/adminapi/setting/config', form = root + '/edit_basics', target = form + '?tab_id=26', save = root + '/save_basics';
const grant = 'site_text.manage', ordinary = 'config.manage';
const full = grant + ',' + ordinary, other = full + ',user.view';
const denied = [full + ',order.view', ordinary, grant, 'config.manage,config_creation.manage,config_definition.manage', ordinary + ',9151,9152',
  'wechat_base.manage', 'pc_base.manage', 'wechat_app.manage', 'wechat_open.manage', 'wechat_routine.manage'];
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
    { id: 9152, type: 1, authType: 2, access: 1, methods: 'POST', apiUrl: save, uniqueAuth: grant },
  ]);
}, 30000);
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
beforeEach(async () => {
  cache.clear(); configDelete.mockClear(); session.mockClear(); f.session.close.mockClear();
  await f.db.delete(config); await f.db.delete(tab); await f.db.delete(systemLog);
  await f.db.insert(tab).values({ id: 26, title: 'PRIVATE tab' });
  await f.db.insert(config).values([
    { id: 301, menuName: 'site_name', value: '"原商店"', configTabId: 26, sort: 4, status: 1, info: 'PRIVATE label' },
    { id: 302, menuName: 'record_No', value: '原备案', configTabId: 26, sort: 5, status: 1, parameter: 'PRIVATE rule' },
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
  if (url.startsWith(form) || role === full) expect(res.headers.get('cache-control')).toContain('no-store');
  const body = await res.json<{ status: number; msg: string; data: { revision: string; action: string;
    rules: { field: string; value: unknown }[] } }>();
  expect(JSON.stringify(body)).not.toMatch(/PRIVATE|wx_secret/u);
  return body;
}

async function open() {
  const result = await call(target);
  expect(result, result.msg).toMatchObject({ status: 200, data: { action: 'setting/config/save_basics', method: 'POST', status: true } });
  expect(result.data.rules.map(rule => rule.field)).toEqual(['tab_id', 'request_id', 'revision', 'record_No', 'site_name']);
  return Object.fromEntries(result.data.rules.map(rule => [rule.field, rule.value]));
}

it('keeps the shared route default, separates all five other grants and rechecks the platform actor', async () => {
  expect(requiredAdminPermission('GET', form)).toBe(grant);
  expect(requiredAdminPermission('HEAD', form)).toBe(grant);
  expect(requiredAdminPermission('POST', save)).toBe('wechat_base.manage');
  expect(requiredAdminPermission('GET', root + '/site_name')).toBe('config.view');
  const before = await snapshot(), input = await open();
  expect(input).toMatchObject({ site_name: '原商店', record_No: '原备案', tab_id: 26 });
  for (const role of denied) {
    expect((await call(target, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
    expect((await call(save, role, input)).status, role).toBe(ApiErrorCode.ERR_AUTH);
  }
  // A complete, valid envelope for another owner must still pass its own live authorization.
  expect((await call(save, full, { request_id: crypto.randomUUID(), revision: 'a'.repeat(64),
    settings: { wechat_open_app_id: 'wx1234567890abcdef' }, secrets: { wechat_open_app_secret: { action: 'keep' } },
    database_credentials: false, confirmed: true })).status).toBe(ApiErrorCode.ERR_AUTH);
  expect((await call(target, null)).status).not.toBe(200);
  expect((await call(save, 'customer', input)).status).not.toBe(200);
  expect(await snapshot()).toEqual(before);
  expect(configDelete).not.toHaveBeenCalled();
});

it('submits the returned form, keeps unedited bytes and refreshes only the two store reads', async () => {
  const store = new SystemConfigService(f.session.container, { CONFIG_KV: {
    get: async key => cache.get(key) ?? null, put: async (key, value) => { cache.set(key, value); }, delete: configDelete,
  } });
  const before = await snapshot(), input = await open();
  expect(await store.get('site_name')).toBe('原商店');
  expect(await store.get('record_No')).toBe('原备案');
  const original = await call(save, full, input);
  expect(original).toMatchObject({ status: 200, data: { revision: input.revision, committed: true, replayed: false } });
  const edit = { ...await open(), record_No: '' };
  const updated = await call(save, full, edit);
  expect(updated, updated.msg).toMatchObject({ status: 200, data: { cache_status: 'cleared', committed: true } });
  expect((await snapshot()).settings).toEqual(before.settings.map(row => row.id === 302 ? { ...row, value: '' } : row));
  const next = await open();
  expect(next).toMatchObject({ site_name: '原商店', record_No: '', revision: updated.data.revision });
  expect((await call(save, full, { ...next, site_name: '具体商店' })).status).toBe(200);
  expect(await store.get('site_name')).toBe('具体商店');
  expect(await store.get('record_No')).toBe('');
  expect(configDelete.mock.calls).toEqual(Array(3).fill([['cfg_site_name'], ['cfg_record_No']]).flat());
  expect(JSON.stringify((await snapshot()).logs)).not.toMatch(/原商店|具体商店|原备案|PRIVATE/u);
});

it('rejects mixed or partial saves and prevents crossing menu namespaces or sessions', async () => {
  const before = await snapshot(), input = await open();
  for (const url of [form, form + '?tab_id=11', target + '&tab_id=26', target + '&type=0'])
    expect((await call(url)).status).toBe(400);
  for (const patch of [{ tab_id: '26' }, { tab_id: 11 }, { site_name: ' ' }, { site_name: '<script>' },
    { site_name: 'a'.repeat(101) }, { record_No: undefined }, { record_No: [] }, { request_id: 'x' }, { revision: null },
    { settings: {} }, { wechat_appid: 'test' }, { integral_ratio: '2' }, { system_password_length: 6 }, { site_logo: 'a' }])
    expect((await call(save, full, { ...input, ...patch })).status, JSON.stringify(patch)).toBe(400);
  expect((await call(save, full, JSON.stringify(input).replace('{', '{"site_name":"z",'))).status).toBe(400);
  expect((await call(save, full, ' '.repeat(2049) + JSON.stringify(input))).status).toBe(400);
  expect((await call(save, full, input, { 'content-type': 'text/plain' })).status).toBe(400);
  expect((await call(save, full, input, { 'X-Store-ID': '1' })).status).toBe(400);
  expect((await call(save + '?tab_id=26', full, input)).status).toBe(400);
  expect((await call(save, other, input)).status).toBe(409);
  expect(await snapshot()).toEqual(before);
  expect(configDelete).not.toHaveBeenCalled();
});

it('distinguishes replay from a stale new request and repairs invalidation without resetting newer data', async () => {
  const old = await open(), input = { ...await open(), site_name: '新名称', record_No: '新备案' };
  configDelete.mockRejectedValueOnce(Error('synthetic invalidation'));
  const first = await call(save, full, input);
  expect(first).toMatchObject({ status: 200, data: { committed: true, cache_status: 'pending' } });
  expect((await call(save, full, old)).status).toBe(409);
  expect((await call(save, full, { ...input, site_name: '改名' })).status).toBe(409);
  await f.db.update(config).set({ value: '后续改名' }).where(eq(config.id, 301));
  const before = await snapshot();
  expect(await call(save, full, input)).toMatchObject({ status: 200, data: { replayed: true, revision: first.data.revision, cache_status: 'cleared' } });
  expect((await open()).site_name).toBe('后续改名');
  expect(await snapshot()).toEqual(before);
});

it.each([
  "UPDATE system_config SET value='<script>' WHERE id=301", 'UPDATE system_config SET status=0 WHERE id=302',
  "INSERT INTO system_config(menu_name,config_tab_id) VALUES ('record_No',11)", 'DELETE FROM system_config WHERE id=302',
])('rejects unsafe, hidden, duplicate and missing fields after %s', async sql => {
  const input = await open();
  await f.exec(sql);
  expect((await call(target)).status).toBe(409);
  expect((await call(save, full, input)).status).toBe(409);
  expect(configDelete).not.toHaveBeenCalled();
});

it.each([
  'DELETE FROM system_log', "UPDATE system_role SET rules='config.manage' WHERE id=8100",
  "UPDATE system_config SET value='bad' WHERE id=302", 'UPDATE system_config SET sort=100 WHERE id=301',
])('rolls back both texts and the receipt before cache invalidation after %s', async sql => {
  const before = await snapshot(), input = { ...await open(), site_name: '新名称', record_No: '新备案' };
  await f.exec(`CREATE FUNCTION disrupt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ${sql}; RETURN NEW; END $$;
    CREATE TRIGGER disrupt AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION disrupt()`);
  try {
    expect((await call(save, full, input)).status).not.toBe(200);
    expect(await snapshot()).toEqual(before);
    expect(configDelete).not.toHaveBeenCalled();
  } finally { await f.exec('DROP TRIGGER disrupt ON system_log; DROP FUNCTION disrupt()'); }
});
