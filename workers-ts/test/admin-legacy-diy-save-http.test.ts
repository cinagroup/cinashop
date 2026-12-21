import { resolve } from 'node:path';
import { build } from 'esbuild';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import { pageLink, systemAdmin, systemDise as page, systemLog, systemMenus, systemRole } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { DiyHomeCompatibilityService } from '@/services/content/DiyHomeCompatibilityService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { open } = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: open,
}));
const base = '/adminapi/diy/save';
const grant = 'diy_save.manage', manage = 'dise.manage';
const author = [grant, manage, 'diy_draft.view', 'diy_delete.manage'].join(',');
const division = author + ',product.view', merchant = author + ',order.view';
const denied = [division, merchant, grant, manage, 'dise.view,' + grant, manage + ',diy_home.manage', '665', manage + ',7665'];
const draft = { isDiy: 1, status: 0, type: 2, version: 'seed-7', name: '原名称', title: '独立标题', updateTime: 30,
  value: ' [ {"name":"titles","extension":"PRIVATE-field","value":1.00} ] ', content: 'PRIVATE-content', coverImage: 'PRIVATE-cover' };
const excluded = [{ status: 1 }, { isDel: 1 }, { isDiy: 0 }, { type: 0 }, { type: 3 },
  ...['default', ' Default ', 'member', 'product_detail', 'color_change', 'category', 'suspended_window', ' '].map(templateName => ({ templateName }))];
const create = { create_kind: 'diy_page', name: '精选', title: '上新', value: '[]', content: '', status: 0, is_show: 0 };
const patch = { name: '新名称', color_picker: '#112233' };
const version = { 'If-Match': '"seed-7"' };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const pages = () => f.db.select().from(page).orderBy(page.id);
const logs = () => f.db.select().from(systemLog).orderBy(systemLog.id);
let initial: Awaited<ReturnType<typeof pages>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No network'));
  const bundle = await build({ stdin: { resolveDir: resolve(import.meta.dirname, '../../view/admin-ts/src'),
    contents: "export * from './utils/diyPresentationEditor';" }, bundle: true, write: false, format: 'esm', platform: 'browser' });
  const editor: typeof import('../../view/admin-ts/src/utils/diyPresentationEditor') =
    await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));
  const title = editor.newPresentationBlock('titles', 10);
  title.titleConfig = { value: '上新 · 长袖' };
  create.value = JSON.stringify([title, editor.newPresentationBlock('blankPage', 11)]);
  f = await adminLegacyHttp([page, pageLink, systemLog], [author, ...denied]);
  open.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 8 }).where(eq(systemAdmin.id, 8101));
  await f.db.update(systemAdmin).set({ relationId: 8 }).where(eq(systemAdmin.id, 8102));
  // pc-base-author-source-binding-20261028, verified install SQL line 9129.
  const menu = { pid: 663, type: 1, icon: '', menuName: '保存和修改页面', module: 'admin', controller: '', action: '',
    apiUrl: 'diy/save/<id?>', methods: 'POST', params: '[]', sort: 0, isShow: 0, isShowPath: 0, access: 1,
    menuPath: '', path: '', authType: 2, header: '', isHeader: 0, uniqueAuth: 'admin-setting-pages-diy-save', isDel: 0 };
  await f.db.insert(systemMenus).values([{ ...menu, id: 665 }, { ...menu, id: 7665, uniqueAuth: grant }]);
  await f.db.insert(page).values([
    { ...draft, id: 1 }, { ...draft, id: 2 }, { ...draft, id: 3, type: 1 },
    { ...draft, id: 4, status: 1, type: 1, title: '首页', templateName: 'default' },
    { ...draft, id: 5, updateTime: 2147483647 },
    ...excluded.map((x, i) => ({ ...draft, id: 10 + i, ...x })),
  ]);
  await f.exec("SELECT setval(pg_get_serial_sequence('system_dise','id'), 100, true)");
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
async function post(suffix: string, body: unknown, headers: Record<string, string> = {}, role: string | null = author) {
  const r = await f.request(base + suffix, role, 'POST', typeof body === 'string' ? body : JSON.stringify(body),
    { 'Idempotency-Key': crypto.randomUUID(), ...headers });
  expect(r.headers.get('cache-control')).toBe('private, no-store');
  expect(r.headers.get('pragma')).toBe('no-cache');
  const result = await r.json<{ status: number; data: Receipt }>();
  if (result.status !== 200) expect(result.data).toBeNull();
  if (result.status === 409) expect(r.status).toBe(409);
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|seed-7|system_dise|system_log|SELECT |标题|长袖/i);
  return result;
}
async function unchanged() {
  expect(await pages()).toEqual(initial);
  expect(await logs()).toEqual([]);
}

it('checks both optional path forms, original menu meaning, method and live platform roles', async () => {
  for (const suffix of ['', '/2', '/:id?', '/[:id]']) {
    expect(requiredAdminPermission('POST', base + suffix)).toBe(grant);
    for (const verb of ['GET', 'HEAD', 'PUT', 'DELETE']) expect(requiredAdminPermission(verb, base + suffix)).toBeNull();
  }
  const permissions = new AdminPermissionService(f.session.container);
  expect(await permissions.resolveRulePermissionKeys('665')).toContain(manage);
  for (const id of ['665', '7665']) expect(await permissions.resolveRulePermissionKeys(id)).not.toContain(grant);
  for (const role of [null, 'customer', ...denied]) {
    const expected = role === null ? ApiErrorCode.ERR_LOGIN :
      role === 'customer' || role === merchant ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
    expect((await post('', create, {}, role)).status, String(role)).toBe(expected);
    expect((await post('/2', patch, version, role)).status, String(role)).toBe(expected);
  }
  expect((await f.request('/api/admin/diy/save/2', author, 'POST', '{}')).status).toBe(404);
  await unchanged();
});

it('round-trips real editor components, replays only an identical request, then edits using the returned version', async () => {
  const key = crypto.randomUUID(), headers = { 'Idempotency-Key': key };
  const created = await post('', create, headers);
  expect(created.status).toBe(200);
  const { id, version: original } = created.data;
  expect(created.data).toMatchObject({ request_id: key, replayed: false, version: expect.any(String) });
  expect((await pages()).find(row => row.id === id)).toMatchObject({ isDel: 0, isDiy: 1, isShow: 0, type: 1,
    status: 0, templateName: '', name: create.name, title: create.title, version: original });
  const read = await f.request('/adminapi/diy/get_info/' + id, author);
  expect(await read.json()).toMatchObject({ status: 200, data: { id, value: create.value, version: original } });
  const reader = new DiyHomeCompatibilityService(f.session.container, { CONFIG_KV: { get: async () => '0' } } as unknown as Env);
  expect(await reader.getDiy(id)).toMatchObject({ title: create.title });
  expect(await reader.getDiy(0)).toMatchObject({ title: '首页' });
  expect((await post('', create, headers)).data).toEqual({ ...created.data, replayed: true });
  expect((await post('', { ...create, title: '其他' }, headers)).status).toBe(409);
  expect((await pages()).length).toBe(initial.length + 1);
  const edit = { 'Idempotency-Key': crypto.randomUUID(), 'If-Match': '"' + original + '"' };
  const change = { id, name: '节日', value: '[]', content: '独立正文', status: 0 };
  const updated = await post('/' + id, change, edit);
  expect(updated.status).toBe(200);
  expect(updated.data.version).not.toBe(original);
  expect(updated.data.update_time).toBeGreaterThan(created.data.update_time);
  expect((await post('/' + id, change, edit)).data).toEqual({ ...updated.data, replayed: true });
  expect((await post('', create, headers)).status).toBe(409);
  expect((await post('/' + id, change, { 'If-Match': edit['If-Match'] })).status).toBe(409);
  expect(await reader.diyVersion(id)).toEqual({ version: updated.data.version });
  expect(await logs()).toHaveLength(2);
  expect(JSON.stringify(await logs())).not.toMatch(/长袖|节日|独立正文|PRIVATE|seed-7|blankPage/);
});

it('preserves imported component bytes on metadata patches and admits one competing version', async () => {
  const results = await Promise.all([post('/2', patch, version), post('/2', patch, version)]);
  expect(results.map(x => x.status).sort()).toEqual([200, 409]);
  const saved = results.find(x => x.status === 200)!.data;
  expect(await pages()).toEqual(initial.map(row => row.id === 2 ? { ...row, name: patch.name, colorPicker: patch.color_picker,
    version: saved.version, updateTime: saved.update_time } : row));
  expect(await logs()).toHaveLength(1);
});

it('rejects invalid identity, bodies, publication, protected pages and version drift without side effects', async () => {
  for (const suffix of ['/0', '/02', '/%32', '/-1', '/2147483648', '?force=1', '/2?force=1'])
    expect((await post(suffix, patch, version)).status, suffix).toBe(400);
  for (const body of [{ ...create, id: 2 }, { ...create, status: 1 }, { ...create, is_show: 1 }, { name: '无类型', value: '[]' },
    { ...create, type: 2 }, { ...create, template_name: 'default' }, { ...create, value: 'null' },
    { ...create, value: '[{"name":"blankPage","name":"titles"}]' }, { ...create, value: '[{"name":"unknown"}]' },
    { ...create, value: '[{"name":"pageFoot"},{"name":"pageFoot"}]' }, { ...create, value: '{}'},
    { ...create, name: 'x\u0000y' }, { ...create, title: '\ud800' }, { ...create, value: '[{"name":"titles","v":1e999}]' },
    { ...create, value: '[{"name":"titles","__proto__":true}]' }, '{"name":"a","name":"b"}'])
    expect((await post('', body)).status, JSON.stringify(body).slice(0, 50)).toBe(400);
  expect((await post('', create, version)).status).toBe(400);
  expect((await post('', create, { 'Idempotency-Key': 'bad' })).status).toBe(400);
  expect((await post('', create, { 'X-Tenant-Id': '7' })).status).toBe(400);
  expect((await post('/2', patch)).status).toBe(400);
  for (const change of [{ id: 3, ...patch }, { status: 1 }, { is_del: 1 }, create, { content: draft.value }])
    expect((await post('/2', change, version)).status).toBe(400);
  for (const id of [1, 4, 999, ...excluded.map((_, i) => 10 + i)])
    expect((await post('/' + id, patch, version)).status, String(id)).toBe(404);
  expect((await post('/5', patch, version)).status).toBe(409);
  expect((await post('/2', patch, { 'If-Match': '"other"' })).status).toBe(409);
  await unchanged();
});

it('prevents reattaching missing and deleted pages and blocks deleting a new tab target', async () => {
  const tab = (id: number) => JSON.stringify([{ name: 'tabNav', tabListConfig: { list: [{ microPage: { id } }] } }]);
  for (const id of [999, 11, 2]) expect((await post('/2', { value: tab(id) }, version)).status).toBe(409);
  expect((await post('', { ...create, value: '[{"name":"titles","url":"/pages/diy/detail?id=11"}]' })).status).toBe(409);
  await unchanged();
  expect((await post('/2', { value: tab(3) }, version)).status).toBe(200);
  const removed = await f.request('/adminapi/diy/del/3', author, 'DELETE', undefined, version);
  expect(await removed.json()).toMatchObject({ status: 409 });
});

it('deduplicates concurrent new pages and refuses retries after the stored title changes without a version bump', async () => {
  const headers = { 'Idempotency-Key': crypto.randomUUID() };
  const attempts = await Promise.all([post('', create, headers), post('', create, headers)]);
  expect(attempts.map(r => r.status)).toEqual([200, 200]);
  expect(attempts.map(r => r.data.replayed).sort()).toEqual([false, true]);
  const { id, version } = attempts[0].data;
  expect(attempts[1].data).toMatchObject({ id, version });
  expect(await logs()).toHaveLength(1);
  await f.db.update(page).set({ title: '变更' }).where(eq(page.id, id));
  expect((await post('', create, headers)).status).toBe(409);
  expect(await pages()).toHaveLength(initial.length + 1);
});

it('rejects suppressed inserts, altered immutable columns, and missing grants before any write', async () => {
  for (const [event, action, suffix] of [
    ['INSERT', 'RETURN NULL;', ''],
    ['INSERT', 'NEW.status=1; RETURN NEW;', ''],
    ['UPDATE', "NEW.cover_image='PRIVATE-changed'; RETURN NEW;", '/2'],
  ]) {
    await f.exec('CREATE FUNCTION alter_page() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN ' + action + ' END$$; ' +
      'CREATE TRIGGER alter_page BEFORE ' + event + ' ON system_dise FOR EACH ROW EXECUTE FUNCTION alter_page()');
    try {
      expect((await post(suffix, suffix ? patch : create, suffix ? version : {})).status).toBe(409);
      await unchanged();
    } finally { await f.exec('DROP TRIGGER alter_page ON system_dise; DROP FUNCTION alter_page()'); }
  }
  const db = f.session.container.db, run = db.transaction.bind(db);
  const gate = vi.spyOn(db, 'transaction').mockImplementationOnce(async callback => {
    await f.db.update(systemRole).set({ rules: manage }).where(eq(systemRole.id, 8100));
    return run(callback);
  });
  try { expect((await post('', create)).status).toBe(ApiErrorCode.ERR_AUTH); }
  finally { gate.mockRestore(); await f.db.update(systemRole).set({ rules: author }).where(eq(systemRole.id, 8100)); }
  await unchanged();
});

it('rolls back missing audit, trigger edits, new references lost at commit and revoked grants', async () => {
  const probes: [string, string, number][] = [
    ['BEFORE', 'RETURN NULL;', 500],
    ['BEFORE', "NEW.action='PRIVATE'; RETURN NEW;", 500],
    ['AFTER', "UPDATE system_dise SET content='PRIVATE-altered' WHERE id=2; RETURN NEW;", 409],
    ['AFTER', "UPDATE system_dise SET is_del=1 WHERE id=3; RETURN NEW;", 409],
    ['AFTER', "UPDATE system_role SET rules='dise.manage' WHERE id=8100; RETURN NEW;", ApiErrorCode.ERR_AUTH],
  ];
  for (const [timing, action, status] of probes) {
    const deferred = timing === 'AFTER';
    await f.exec('CREATE FUNCTION interfere() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN ' + action + ' END$$; CREATE ' +
      (deferred ? 'CONSTRAINT ' : '') + 'TRIGGER interfere_write ' + timing + ' INSERT ON system_log' +
      (deferred ? ' DEFERRABLE INITIALLY DEFERRED' : '') + ' FOR EACH ROW EXECUTE FUNCTION interfere()');
    try {
      expect((await post('/2', { value: '[{"name":"titles","url":"/pages/annex/special/index?id=3"}]' }, version)).status,
        action).toBe(status);
      await unchanged();
    } finally { await f.exec('DROP TRIGGER interfere_write ON system_log; DROP FUNCTION interfere()'); }
  }
});
