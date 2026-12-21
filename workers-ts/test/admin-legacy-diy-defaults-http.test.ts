import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import { pageLink, systemAdmin, systemDise as page, systemLog, systemMenus } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { DiyHomeCompatibilityService } from '@/services/content/DiyHomeCompatibilityService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { open } = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: open,
}));
const set = 'set_default_data', restore = 'recovery', root = '/adminapi/diy/';
const grants = { [set]: 'diy_default.manage', [restore]: 'diy_restore.manage' };
const manage = 'dise.manage', save = 'diy_save.manage', base = manage + ',' + save;
const both = Object.values(grants).join(','), author = base + ',' + both + ',diy_delete.manage';
const division = author + ',product.view', merchant = author + ',order.view';
const denied = [division, merchant, base, both, manage + ',' + both, save + ',' + both, base + ',1014,1015', base + ',7812'];
const only = (mode: keyof typeof grants) => base + ',' + grants[mode];
const value = ' [ {"name":"titles","titleConfig":{"value":"原稿"},"x":1.00} ] ';
const backup = '[{"name":"blankPage","timestamp":9}]';
const draft = { isDiy: 1, status: 0, type: 2, name: '名称', title: '独立标题', version: 'seed-8', value, defaultValue: backup,
  content: 'PRIVATE-content', coverImage: 'PRIVATE-cover', colorPicker: '#abcdef', isShow: 1, isBgColor: 1, updateTime: 30 };
const excluded = [{ status: 1 }, { isDel: 1 }, { isDiy: 0 }, { type: 0 }, { type: 3 }, { templateName: 'member' },
  { templateName: ' Default ' }, { templateName: 'category' }, { templateName: 'suspended_window' }];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const pages = () => f.db.select().from(page).orderBy(page.id);
const logs = () => f.db.select().from(systemLog).orderBy(systemLog.id);
let initial: Awaited<ReturnType<typeof pages>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No network'));
  f = await adminLegacyHttp([page, pageLink, systemLog], [author, ...denied, only(set), only(restore)]);
  open.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 8 }).where(eq(systemAdmin.id, 8101));
  await f.db.update(systemAdmin).set({ relationId: 8 }).where(eq(systemAdmin.id, 8102));
  const menu = { pid: 657, type: 1, module: 'admin', methods: 'GET', sort: 0, isShow: 0, access: 1, path: '12/656/657', authType: 2 };
  await f.db.insert(systemMenus).values([
    { ...menu, id: 1014, menuName: '设置Diy默认数据', apiUrl: 'diy/set_default_data/<id>' },
    { ...menu, id: 1015, menuName: '还原Diy默认数据', apiUrl: 'diy/recovery/<id>' },
    { ...menu, id: 7812, apiUrl: 'diy/recovery/:id', uniqueAuth: grants[restore] },
  ]);
  await f.db.insert(page).values([
    { ...draft, id: 1 }, { ...draft, id: 2 }, { ...draft, id: 3, defaultValue: null, type: 1 },
    { ...draft, id: 4, status: 1, type: 1, templateName: 'default' }, { ...draft, id: 5, updateTime: 2147483647 },
    ...excluded.map((item, index) => ({ ...draft, ...item, id: 10 + index })),
  ]);
  initial = await pages();
}, 30000);
beforeEach(async () => {
  await f.db.delete(systemLog);
  await f.db.delete(page);
  await f.db.insert(page).values(initial);
});
afterEach(() => {
  expect(f.session.close).toHaveBeenCalledTimes(open.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

type Receipt = { id: number; version: string; update_time: number; request_id: string; replayed: boolean };
function headers(mode: string, id: number | string, original = draft.version) {
  return { 'X-Admin-Confirmed': 'diy:' + mode + ':' + id, 'If-Match': '"' + original + '"', 'Idempotency-Key': crypto.randomUUID() };
}
async function run(mode: string, id: string | number = 2, role: string | null = author,
  extra: Record<string, string> = headers(mode, id)) {
  const response = await f.request(root + mode + '/' + id, role, 'GET', undefined, extra);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get('pragma')).toBe('no-cache');
  const result = await response.json<{ status: number; data: Receipt }>();
  if (result.status !== 200) expect(result.data).toBeNull();
  if (result.status === 409) expect(response.status).toBe(409);
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|原稿|seed-8|blankPage|system_dise|system_log|SELECT /i);
  return result;
}
async function unchanged() {
  expect(await pages()).toEqual(initial);
  expect(await logs()).toEqual([]);
}

it('requires explicit separate live grants and never maps the old GET menus to mutations', async () => {
  const permissions = new AdminPermissionService(f.session.container);
  for (const id of ['1014', '1015']) expect(await permissions.resolveRulePermissionKeys(id)).toEqual(['dise.view']);
  expect(await permissions.resolveRulePermissionKeys('7812')).toEqual([]);
  for (const mode of [set, restore] as const) {
    for (const id of [2, ':id']) {
      expect(requiredAdminPermission('GET', root + mode + '/' + id)).toBe(grants[mode]);
      for (const verb of ['HEAD', 'PUT', 'POST', 'DELETE']) expect(requiredAdminPermission(verb, root + mode + '/' + id)).toBeNull();
    }
    for (const role of [null, 'customer', ...denied, only(mode === set ? restore : set)]) {
      const expected = role === null ? ApiErrorCode.ERR_LOGIN :
        role === 'customer' || role === merchant ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
      expect((await run(mode, 2, role)).status, mode + ':' + role).toBe(expected);
    }
  }
  await unchanged();
  expect((await run(set, 3, only(set))).status).toBe(200);
  expect((await run(restore, 2, only(restore))).status).toBe(200);
});

it('never writes on navigation, prefetch, HEAD, wrong targets, invalid versions or ambiguous bearer requests', async () => {
  for (const mode of [set, restore]) {
    const h = headers(mode, 2);
    const invalid: Record<string, string>[] = [{}, { 'X-Admin-Confirmed': h['X-Admin-Confirmed'] },
      { ...h, 'If-Match': '*' }, { ...h, 'Idempotency-Key': 'bad' }, { ...h, 'Sec-Purpose': 'prefetch' },
      { ...h, 'X-Tenant-Id': '0' }, { ...h, 'Sec-Fetch-Mode': 'navigate' }, { ...h, 'X-Admin-Confirmed': 'diy:' + mode + ':3' },
      { ...h, Origin: 'https://elsewhere.invalid' }, headers(mode === set ? restore : set, 2)];
    for (const bad of invalid) expect((await run(mode, 2, author, bad)).status).toBe(400);
    expect((await run(mode, 2, author, { ...h, 'Authori-zation': 'Bearer other' })).status).toBe(ApiErrorCode.ERR_LOGIN);
    for (const id of ['0', '02', '%32', '2?confirm=1', '2147483648']) expect((await run(mode, id)).status).toBe(400);
    const head = await f.request(root + mode + '/2', author, 'HEAD', undefined, h);
    expect(await head.text()).toBe('');
    expect((await f.request('/api/admin/diy/' + mode + '/2', author, 'GET', undefined, h)).status).toBe(404);
  }
  await unchanged();
});

it('sets, edits and restores a byte-identical layout without restoring title, content, settings or publication', async () => {
  const first = headers(set, 2), a = await run(set, 2, author, first);
  expect(a.status).toBe(200);
  expect(a.data).toMatchObject({ id: 2, request_id: first['Idempotency-Key'], replayed: false });
  expect((await pages()).find(row => row.id === 2)).toMatchObject({ value, defaultValue: value, version: a.data.version });
  expect((await run(set, 2, author, first)).data).toEqual({ ...a.data, replayed: true });
  const response = await f.request(root + 'save/2', author, 'POST', JSON.stringify({ value: backup, title: '编辑过的标题', is_show: 0 }),
    { 'If-Match': '"' + a.data.version + '"', 'Idempotency-Key': crypto.randomUUID() });
  const edit = await response.json<{ status: number; data: Receipt }>();
  expect(edit.status).toBe(200);
  expect((await run(set, 2, author, first)).status).toBe(409);
  const next = headers(restore, 2, edit.data.version);
  expect((await run(restore, 2, author, { ...next, 'Idempotency-Key': first['Idempotency-Key'] })).status).toBe(409);
  const result = await run(restore, 2, author, next);
  expect(result.status).toBe(200);
  expect(result.data.update_time).toBeGreaterThan(edit.data.update_time);
  expect((await run(restore, 2, author, next)).data).toEqual({ ...result.data, replayed: true });
  expect(await pages()).toEqual(initial.map(row => row.id === 2 ? { ...row, value, defaultValue: value,
    title: '编辑过的标题', isShow: 0, version: result.data.version, updateTime: result.data.update_time } : row));
  const reader = new DiyHomeCompatibilityService(f.session.container, { CONFIG_KV: { get: async () => '0' } } as unknown as Env);
  expect(await reader.diyVersion(2)).toEqual({ version: result.data.version });
  expect(await reader.getDiy(2)).toMatchObject({ title: '编辑过的标题', value: [{ name: 'titles' }] });
  const entries = await logs();
  expect(entries.map(row => row.type)).toEqual(['diy_defaults', 'diy_save', 'diy_defaults']);
  expect(JSON.stringify(entries)).not.toMatch(/PRIVATE|原稿|seed-8|blankPage|编辑过的标题/);
});

it('rejects protected pages, stale writes, absent or corrupt backups and bad targets', async () => {
  for (const mode of [set, restore]) {
    for (const id of [1, 4, 999, ...excluded.map((_, index) => 10 + index)])
      expect((await run(mode, id)).status, mode + ':' + id).toBe(404);
    expect((await run(mode, 5)).status).toBe(409);
    expect((await run(mode, 2, author, headers(mode, 2, 'old'))).status).toBe(409);
  }
  expect((await run(restore, 3)).status).toBe(409);
  await unchanged();
  for (const raw of ['', '[', '{}', '[{"name":"unknown"}]', '[{"name":"titles","name":"titles"}]',
    '[{"name":"tabNav","microPage":{"id":11}}]', '[{"name":"titles","url":"/pages/diy/detail?id=2"}]']) {
    await f.db.update(page).set({ defaultValue: raw }).where(eq(page.id, 2));
    expect((await run(restore)).status, raw).toBe(409);
    expect((await pages()).find(row => row.id === 2)).toMatchObject({ defaultValue: raw, version: draft.version, value });
  }
  expect(await logs()).toEqual([]);
});

it('protects a page referenced only by the saved default until that layout is replaced', async () => {
  await f.db.update(page).set({ defaultValue: '[{"name":"tabNav","microPage":{"id":3}}]' }).where(eq(page.id, 2));
  const remove = async () => (await f.request(root + 'del/3', author, 'DELETE', undefined, { 'If-Match': '"seed-8"' })).json();
  expect(await remove()).toMatchObject({ status: 409 });
  expect((await run(set)).status).toBe(200);
  expect(await remove()).toMatchObject({ status: 200 });
});

it('admits one winner for a shared version and rolls back tampered writes, receipts or permissions', async () => {
  const probes: [string, string, number][] = [
    ['BEFORE', 'RETURN NULL;', 500],
    ['BEFORE', "NEW.action='PRIVATE'; RETURN NEW;", 500],
    ['AFTER', "UPDATE system_dise SET content='PRIVATE-altered' WHERE id=2; RETURN NEW;", 409],
    ['AFTER', "UPDATE system_role SET rules='dise.manage' WHERE id=8100; RETURN NEW;", ApiErrorCode.ERR_AUTH],
  ];
  for (const [timing, action, status] of probes) {
    const deferred = timing === 'AFTER';
    await f.exec('CREATE FUNCTION interfere() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN ' + action + ' END$$; CREATE ' +
      (deferred ? 'CONSTRAINT ' : '') + 'TRIGGER interfere_write ' + timing + ' INSERT ON system_log' +
      (deferred ? ' DEFERRABLE INITIALLY DEFERRED' : '') + ' FOR EACH ROW EXECUTE FUNCTION interfere()');
    try {
      for (const mode of [set, restore]) {
        expect((await run(mode)).status, mode + ':' + action).toBe(status);
        await unchanged();
      }
    } finally { await f.exec('DROP TRIGGER interfere_write ON system_log; DROP FUNCTION interfere()'); }
  }
  const race = await Promise.all([run(set), run(restore)]);
  expect(race.map(x => x.status).sort()).toEqual([200, 409]);
  expect(await logs()).toHaveLength(1);
});
