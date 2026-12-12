import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import { systemAdmin, systemDise as page, systemLog, systemMenus, systemRole } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { DiyHomeCompatibilityService } from '@/services/content/DiyHomeCompatibilityService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { open } = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: open,
}));
const base = '/adminapi/diy/update/name/';
const manage = 'dise.manage', view = 'dise.view', other = manage + ',config.view';
const division = manage + ',order.view', merchant = manage + ',product.view', author = '7953';
const readMenu = '7951', writeMenu = '7952', adjacent = 'product.manage,config.manage,fab_settings.manage';
const roles = [manage, view, other, division, merchant, readMenu, writeMenu, author, adjacent];
const command = { name: '  新名称 🛒  ', expected_version: 'seed-7' };
const draft = { isDiy: 1, status: 0, type: 1, name: '旧名称', title: '独立标题', version: 'seed-7',
  value: '  [ { "name": "unrecognized", "raw": "PRIVATE-embedded", "n": 1.020 } ]  ',
  content: 'PRIVATE-content', defaultValue: 'PRIVATE-default', coverImage: 'PRIVATE-cover',
  colorPicker: '#f5f5f5', addTime: 10, updateTime: 20 };
const protectedRows = [{ isDel: 1 }, { status: 1 }, { type: 2, status: 1 }, { status: -1 }, { type: 3 }, { type: 0 }, { isDiy: 0 },
  ...['default', ' Default ', ' suspended_window ', ' MEMBER ', 'category', 'product_detail', 'color_change', 'unknown', ' ']
    .map(templateName => ({ templateName }))];
const invalidRows = [{ value: null }, { value: 'null' }, { value: '{}' }, { value: '[' }, { value: '[{"name":"x","name":"y"}]' },
  { value: '[{"__proto__":{}}]' }, { version: '' }, { updateTime: 2147483647 }];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const pages = () => f.db.select().from(page).orderBy(page.id);
const logs = () => f.db.select().from(systemLog).orderBy(systemLog.id);
let initial: Awaited<ReturnType<typeof pages>>;
const snapshot = async () => ({ pages: await pages(), logs: await logs() });
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No network'));
  f = await adminLegacyHttp([page, systemLog], roles);
  open.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 8 }).where(eq(systemAdmin.id, 8103));
  await f.db.update(systemAdmin).set({ relationId: 8 }).where(eq(systemAdmin.id, 8104));
  await f.db.insert(systemMenus).values([
    { id: 7951, apiUrl: base + ':id', methods: 'GET' },
    { id: 7952, apiUrl: base + ':id', methods: 'POST' },
    { id: 7953, apiUrl: '/adminapi/dise/author-options/list-products', methods: 'GET' },
  ].map(row => ({ ...row, type: 1, authType: 2, access: 1 })));
  await f.db.insert(page).values([
    { ...draft, id: 1 }, { ...draft, id: 2 }, { ...draft, id: 3, type: 2, updateTime: 2147483639, isShow: 1 },
    ...protectedRows.map((item, index) => ({ ...draft, ...item, id: 20 + index })),
    ...invalidRows.map((item, index) => ({ ...draft, ...item, id: 60 + index })),
  ]);
  initial = await pages();
}, 30000);
beforeEach(async () => {
  open.mockClear(); f.session.close.mockClear();
  await f.db.delete(systemLog);
  await f.db.delete(page);
  await f.db.insert(page).values(initial);
});
afterEach(() => {
  expect(f.session.close).toHaveBeenCalledTimes(open.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

type Receipt = { id: number; version: string; update_time: number };
async function post(id: string | number, data: unknown = command, role: string | null = manage, headers?: Record<string, string>) {
  const r = await f.request(base + id, role, 'POST', typeof data === 'string' ? data : JSON.stringify(data), headers);
  expect(r.headers.get('cache-control')).toBe('private, no-store');
  expect(r.headers.get('pragma')).toBe('no-cache');
  const body = await r.json<{ status: number; data: Receipt | null }>();
  if (body.status !== 200) {
    expect(body.data).toBeNull();
    expect(JSON.stringify(body)).not.toMatch(/seed-7|SQL/i);
  } else {
    expect(body.data).toEqual({ id: Number(id), version: expect.any(String), update_time: expect.any(Number) });
  }
  if (body.status === 409) expect(r.status).toBe(409);
  expect(JSON.stringify(body)).not.toMatch(/PRIVATE|旧名称|新名称|独立标题|system_dise|system_log|__proto__/i);
  return body;
}

it('uses only the old POST and retains the prior meaning of numeric menu rules', async () => {
  for (const suffix of [':id', '2']) {
    expect(requiredAdminPermission('POST', base + suffix)).toBe(manage);
    for (const verb of ['GET', 'HEAD', 'PUT', 'DELETE']) expect(requiredAdminPermission(verb, base + suffix)).toBeNull();
  }
  const permissions = new AdminPermissionService(f.session.container);
  expect(await permissions.resolveRulePermissionKeys(readMenu)).toEqual([view]);
  expect(await permissions.resolveRulePermissionKeys(writeMenu)).toContain(manage);
  for (const role of [null, 'customer', view, author, adjacent, division, merchant, readMenu]) {
    const expected = role === null ? ApiErrorCode.ERR_LOGIN :
      role === 'customer' || role === merchant ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
    expect((await post(2, command, role)).status, String(role)).toBe(expected);
  }
  for (const verb of ['GET', 'PUT', 'DELETE']) expect(await (await f.request(base + '2', manage, verb)).json()).toMatchObject({ status: 501 });
  expect((await f.request('/api/admin/diy/update/name/2', manage, 'POST', JSON.stringify(command))).status).toBe(404);
  expect(await snapshot()).toEqual({ pages: initial, logs: [] });
  expect((await post(2, command, writeMenu)).status).toBe(200);
});

it('rejects missing, repeated, encoded or overlong inputs and never treats metadata as a full save', async () => {
  for (const id of ['0', '002', '2147483648', '-1', '%32', '2?name=x', '2?status=1'])
    expect((await post(id)).status, id).toBe(400);
  for (const bad of ['', '{}', '[]', 'null', '{"name":"a","na\\u006de":"b","expected_version":"seed-7"}',
    { name: 'x' }, { expected_version: 'seed-7' }, { ...command, expected_version: '' },
    { ...command, expected_version: 7 }, { ...command, expected_version: 'seed-7 ' },
    ...['id', 'status', 'type', 'title', 'value', 'content', 'is_show', 'template_name', 'version', 'is_del'].map(key => ({ ...command, [key]: 2 })),
    ...[0, {}, [], true, null, '', '   ', '<script>', 'x\n', '\u0000', '\ud800', '名'.repeat(86), 'x'.repeat(4096)]
      .map(name => ({ ...command, name }))]) expect((await post(2, bad)).status).toBe(400);
  for (const [k, v] of Object.entries({ 'content-type': 'text/plain', 'content-encoding': 'gzip', 'content-length': '4097' }))
    expect((await post(2, command, manage, { [k]: v })).status).toBe(400);
  expect(await snapshot()).toEqual({ pages: initial, logs: [] });
});

it('does not edit active, default, system, deleted, non-author, malformed or unversioned records', async () => {
  for (const id of [1, 999, ...protectedRows.map((_, i) => 20 + i)]) expect((await post(id)).status, String(id)).toBe(404);
  for (const id of invalidRows.map((_, i) => 60 + i)) expect((await post(id)).status, String(id)).toBe(409);
  expect(await snapshot()).toEqual({ pages: initial, logs: [] });
});

it('renames exactly one page using its directory version and leaves rendered content and home selection unchanged', async () => {
  const env = { CONFIG_KV: { get: async () => '0' } } as unknown as Env;
  const reader = new DiyHomeCompatibilityService(f.session.container, env);
  const rendered = await reader.getDiy(2), home = await reader.diyVersion(0);
  expect(rendered).toMatchObject({ title: draft.title, value: [{ name: 'unrecognized', raw: 'PRIVATE-embedded' }] });
  const directory = await f.request('/adminapi/diy/get_list', manage);
  const rows = (await directory.json<{ data: Array<{ id: number; version: string }> }>()).data;
  const expected_version = rows.find(row => row.id === 2)!.version;
  const response = await post(2, { name: command.name, expected_version });
  expect(response.status).toBe(200);
  const { version, update_time } = response.data!;
  expect(response.data).toEqual({ id: 2, version: expect.stringMatching(/^[0-9a-z]+-[a-f0-9-]{36}$/), update_time: expect.any(Number) });
  expect(update_time).toBeGreaterThan(20);
  expect(await pages()).toEqual(initial.map(row => row.id === 2 ? { ...row, name: '新名称 🛒', version, updateTime: update_time } : row));
  expect(await reader.diyVersion(2)).toEqual({ version });
  expect(await reader.diyVersion(0)).toEqual(home);
  expect(await reader.getDiy(2)).toEqual(rendered);
  const audit = await logs();
  expect(audit).toMatchObject([{ adminId: 8100, type: 'diy_rename', path: base + ':id', method: 'POST', page: '装修页面重命名' }]);
  expect(JSON.parse(audit[0].action)).toEqual({ id: 2, version, previous: expect.stringMatching(/^[a-f0-9]{64}$/) });
  expect(JSON.stringify(audit)).not.toMatch(/seed-7|PRIVATE|旧名称|新名称|独立标题/);
});

it('allows exact replays only for the same actor and never overwrites an intervening change', async () => {
  const original = await post(3, { name: '旧名称', expected_version: draft.version });
  expect(original.data).toEqual({ id: 3, version: draft.version, update_time: 2147483639 });
  expect(await logs()).toEqual([]);
  const a = await post(3);
  expect(a.data?.update_time).toBe(2147483640);
  expect(await post(3)).toEqual(a);
  expect((await post(3, command, other)).status).toBe(409);
  expect((await post(3, { ...command, expected_version: 'future' })).status).toBe(409);
  const b = await post(3, { expected_version: a.data!.version, name: '稿'.repeat(85) }, other);
  expect(b.data?.update_time).toBe(2147483641);
  expect((await post(3)).status).toBe(409);
  expect((await pages()).find(row => row.id === 3)?.name).toBe('稿'.repeat(85));
  expect(await logs()).toHaveLength(2);
});

it('serializes two competing names from the same version without splitting the audit and row', async () => {
  const candidates = ['甲', '乙'];
  const results = await Promise.all(candidates.map(name => post(2, { ...command, name })));
  expect(results.map(x => x.status).sort()).toEqual([200, 409]);
  const winner = results.findIndex(x => x.status === 200);
  expect((await pages()).find(r => r.id === 2)).toMatchObject({ name: candidates[winner], version: results[winner].data!.version });
  expect(await logs()).toHaveLength(1);
});

it('rechecks the role after admission and rolls back suppressed or altered writes and deferred changes', async () => {
  const db = f.session.container.db, run = db.transaction.bind(db);
  const gate = vi.spyOn(db, 'transaction').mockImplementationOnce(async callback => {
    await f.db.update(systemRole).set({ rules: view }).where(eq(systemRole.id, 8100));
    return run(callback);
  });
  try { expect((await post(2)).status).toBe(ApiErrorCode.ERR_AUTH); }
  finally { gate.mockRestore(); await f.db.update(systemRole).set({ rules: manage }).where(eq(systemRole.id, 8100)); }
  expect(await snapshot()).toEqual({ pages: initial, logs: [] });
  const probes: [string, string, number][] = [
    ['BEFORE UPDATE ON system_dise', 'RETURN NULL;', 409],
    ['BEFORE INSERT ON system_log', 'RETURN NULL;', 500],
    ['BEFORE INSERT ON system_log', "NEW.action='PRIVATE'; RETURN NEW;", 500],
    ['AFTER INSERT ON system_log', "UPDATE system_dise SET value='[]' WHERE id=2; RETURN NEW;", 409],
    ['AFTER INSERT ON system_log', "UPDATE system_dise SET status=1 WHERE id=2; RETURN NEW;", 409],
    ['AFTER INSERT ON system_log', "UPDATE system_role SET rules='dise.view' WHERE id=8100; RETURN NEW;", ApiErrorCode.ERR_AUTH],
  ];
  for (const [event, run, status] of probes) {
    const deferred = event.startsWith('AFTER');
    const table = event.endsWith('system_log') ? 'system_log' : 'system_dise';
    await f.exec('CREATE FUNCTION interfere() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN ' + run + ' END$$; CREATE ' +
      (deferred ? 'CONSTRAINT ' : '') + 'TRIGGER interfere_write ' + event +
      (deferred ? ' DEFERRABLE INITIALLY DEFERRED' : '') + ' FOR EACH ROW EXECUTE FUNCTION interfere()');
    try {
      expect((await post(2)).status, run).toBe(status);
      expect(await snapshot()).toEqual({ pages: initial, logs: [] });
    } finally { await f.exec('DROP TRIGGER interfere_write ON ' + table + '; DROP FUNCTION interfere()'); }
  }
});
