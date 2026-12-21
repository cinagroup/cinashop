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
const base = '/adminapi/diy/del/', manage = 'dise.manage', grant = 'diy_delete.manage', author = manage + ',' + grant;
const division = author + ',order.view', merchant = author + ',product.view';
const denied = [division, merchant, manage, grant, 'dise.view,' + grant, 'diy_home.manage,' + manage, '7250', manage + ',7251'];
const draft = { isDiy: 1, status: 0, type: 2, version: 'seed-7', name: '页面', title: 'PRIVATE-标题', updateTime: 30,
  value: '[{"name":"unrecognized","raw":"PRIVATE-body"}]', content: 'PRIVATE-meta', defaultValue: 'PRIVATE-source' };
const excluded = [{ status: 1 }, { isDel: 1 }, { isDiy: 0 }, { type: 0 }, { type: 3 },
  ...['default', ' Default ', 'member', 'product_detail', 'color_change', 'category', 'suspended_window', ' '].map(templateName => ({ templateName }))];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const pages = () => f.db.select().from(page).orderBy(page.id);
const logs = () => f.db.select().from(systemLog);
let initial: Awaited<ReturnType<typeof pages>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No network'));
  f = await adminLegacyHttp([page, pageLink, systemLog], [author, ...denied]);
  open.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 8 }).where(eq(systemAdmin.id, 8101));
  await f.db.update(systemAdmin).set({ relationId: 8 }).where(eq(systemAdmin.id, 8102));
  const menu = { type: 1, authType: 2, access: 1, apiUrl: 'diy/del/:id', methods: 'DELETE' };
  await f.db.insert(systemMenus).values([{ ...menu, id: 7250 }, { ...menu, id: 7251, uniqueAuth: grant }]);
  await f.db.insert(page).values([
    { ...draft, id: 1 }, { ...draft, id: 2 }, { ...draft, id: 3, type: 1, isShow: 1 },
    { ...draft, id: 4, status: 1, type: 1, title: '首页', templateName: 'default' },
    { ...draft, id: 5, updateTime: 2147483647 },
    ...excluded.map((x, i) => ({ ...draft, id: 10 + i, ...x })),
  ]);
  initial = await pages();
}, 30000);
beforeEach(async () => {
  await f.db.delete(systemLog);
  await f.db.delete(pageLink);
  await f.db.delete(page);
  await f.db.insert(page).values(initial);
});
afterEach(() => {
  expect(f.session.close).toHaveBeenCalledTimes(open.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

const match = { 'If-Match': '"seed-7"' };
async function remove(id: string | number, role: string | null = author, headers: Record<string, string> = match, body?: string) {
  const response = await f.request(base + id, role, 'DELETE', body, headers);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get('pragma')).toBe('no-cache');
  const result = await response.json<{ status: number; data: unknown }>();
  expect(result.data).toBeNull();
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|seed-7|system_dise|system_log|SELECT /i);
  if (result.status === 409) expect(response.status).toBe(409);
  return result.status;
}
async function unchanged() {
  expect(await pages()).toEqual(initial);
  expect(await logs()).toEqual([]);
}

it('requires independent delete and live platform author permission without deriving delete from numeric menus', async () => {
  for (const id of ['2', ':id']) {
    expect(requiredAdminPermission('DELETE', base + id)).toBe(grant);
    for (const verb of ['GET', 'HEAD', 'PUT', 'POST']) expect(requiredAdminPermission(verb, base + id)).toBeNull();
  }
  const permission = new AdminPermissionService(f.session.container);
  expect(await permission.resolveRulePermissionKeys('7250')).toContain(manage);
  for (const id of ['7250', '7251']) expect(await permission.resolveRulePermissionKeys(id)).not.toContain(grant);
  for (const role of [null, 'customer', ...denied]) {
    const expected = role === null ? ApiErrorCode.ERR_LOGIN :
      role === 'customer' || role === merchant ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
    expect(await remove(2, role), String(role)).toBe(expected);
  }
  expect((await f.request('/api/admin/diy/del/2', author, 'DELETE', undefined, match)).status).toBe(404);
  await unchanged();
});

it('checks the literal request, version, default identities, active and unsupported page types', async () => {
  for (const id of ['0', '02', '%32', '2?force=1', '2147483648']) expect(await remove(id), id).toBe(400);
  const invalid: Record<string, string>[] = [{}, { 'If-Match': '*' }, { 'If-Match': 'seed-7' }, { 'If-Match': '"seed-7", "another"' },
    { ...match, 'X-Store-Id': '2' }];
  for (const headers of invalid) expect(await remove(2, author, headers)).toBe(400);
  expect(await remove(2, author, match, '{}')).toBe(400);
  for (const id of [1, 4, 999, ...excluded.map((_, i) => 10 + i)]) expect(await remove(id), String(id)).toBe(404);
  expect(await remove(2, author, { 'If-Match': '"old"' })).toBe(409);
  expect(await remove(5)).toBe(409);
  await unchanged();
});

it('blocks live tab targets, encoded links and unverified documents, retaining unrelated destinations', async () => {
  for (const value of ['[{"tabListConfig":{"list":[{"microPage":{"id":"2"}}]}}]',
    '[{"microPage":{"id":2}}]', '[{"link":"/pages/diy/detail?mode=x&id=2"}]',
    JSON.stringify([encodeURIComponent('/pages/annex/special/index?id=2')]), '[{"name":"a","name":"b"}]', '[{']) {
    await f.db.update(page).set({ value }).where(eq(page.id, 3));
    expect(await remove(2), value).toBe(409);
  }
  await f.db.update(page).set({ value: '[{"link":"/pages/diy/detail?id=22"}]' }).where(eq(page.id, 3));
  await f.db.insert(pageLink).values({ url: '/pages/annex/special/index', param: 'id=2' });
  expect(await remove(2)).toBe(409);
  expect(await logs()).toEqual([]);
  await f.db.delete(pageLink);
  expect(await remove(2)).toBe(200);
});

it('refuses partial reference scans and verifies deleted rows cannot become the default', async () => {
  await f.exec("UPDATE system_dise SET value=repeat('x',4000001) WHERE id=3");
  expect(await remove(2)).toBe(409);
  await f.db.update(page).set({ value: '[]' }).where(eq(page.id, 3));
  await f.exec("INSERT INTO page_link(url) SELECT '/unused' FROM generate_series(1,2049)");
  expect(await remove(2)).toBe(409);
  expect(await logs()).toEqual([]);
  await f.db.update(page).set({ isDel: 1 }).where(eq(page.templateName, 'default'));
  const reader = new DiyHomeCompatibilityService(f.session.container, {} as Env);
  expect(await reader.getDiy(0)).toEqual([]);
  expect(await reader.diyVersion(0)).toEqual({ version: null });
  expect(await reader.getDiy(999)).toEqual([]);
});

it('soft deletes from a listed version, withdraws the explicit page and version without falling back to home', async () => {
  const env = { CONFIG_KV: { get: async () => '0' } } as unknown as Env;
  const reader = new DiyHomeCompatibilityService(f.session.container, env);
  const directory = async () => (await (await f.request('/adminapi/diy/get_list', author))
    .json<{ data: Array<{ id: number; version: string }> }>()).data;
  const before = (await directory()).find(item => item.id === 2)!;
  expect(await reader.getDiy(2)).toMatchObject({ title: draft.title });
  expect(await reader.diyVersion(2)).toEqual({ version: before.version });
  expect(await remove(2, author, { 'If-Match': '"' + before.version + '"' })).toBe(200);
  const saved = (await pages()).find(item => item.id === 2)!;
  expect(saved.version).not.toBe(before.version);
  expect(saved.updateTime).toBeGreaterThan(draft.updateTime);
  expect(await pages()).toEqual(initial.map(row => row.id === 2 ?
    { ...row, isDel: 1, version: saved.version, updateTime: saved.updateTime } : row));
  expect(await directory()).not.toContainEqual(expect.objectContaining({ id: 2 }));
  expect(await reader.diyVersion(2)).toEqual({ version: null });
  expect(await reader.getDiy(2)).toEqual([]);
  expect(await reader.getDiy(0)).toMatchObject({ title: '首页' });
  expect(await reader.getDiy(999)).toMatchObject({ title: '首页' });
  expect(await reader.getDiy(3)).toMatchObject({ title: draft.title });
  expect(await remove(2)).toBe(404);
  const entries = await logs();
  expect(entries).toMatchObject([{ type: 'diy_delete', method: 'DELETE', adminId: 8100 }]);
  expect(JSON.parse(entries[0].action)).toMatchObject({ id: 2, version: saved.version });
  expect(JSON.stringify(entries)).not.toMatch(/PRIVATE|seed-7/);
});

it('admits one deletion of a disabled type 1 page in competing requests', async () => {
  expect((await Promise.all([remove(3), remove(3)])).sort()).toEqual([200, 404]);
  expect(await logs()).toHaveLength(1);
});

it('rolls back suppressed audits, deferred links and content or permission changes', async () => {
  const probes: [string, string, number][] = [
    ['BEFORE', 'RETURN NULL;', 500],
    ['BEFORE', "NEW.action='PRIVATE'; RETURN NEW;", 500],
    ['AFTER', "UPDATE system_dise SET title='PRIVATE-altered' WHERE id=2; RETURN NEW;", 409],
    ['AFTER', "INSERT INTO page_link(url) VALUES('/pages/diy/detail?id=2'); RETURN NEW;", 409],
    ['AFTER', "UPDATE system_role SET rules='dise.manage' WHERE id=8100; RETURN NEW;", ApiErrorCode.ERR_AUTH],
  ];
  for (const [timing, action, status] of probes) {
    const deferred = timing === 'AFTER';
    await f.exec('CREATE FUNCTION interfere() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN ' + action + ' END$$; CREATE ' +
      (deferred ? 'CONSTRAINT ' : '') + 'TRIGGER interfere_write ' + timing + ' INSERT ON system_log' +
      (deferred ? ' DEFERRABLE INITIALLY DEFERRED' : '') + ' FOR EACH ROW EXECUTE FUNCTION interfere()');
    try {
      expect(await remove(2), action).toBe(status);
      await unchanged();
      expect(await f.db.select().from(pageLink)).toEqual([]);
      expect((await f.db.select().from(systemRole).where(eq(systemRole.id, 8100)))[0].rules).toBe(author);
    } finally { await f.exec('DROP TRIGGER interfere_write ON system_log; DROP FUNCTION interfere()'); }
  }
});
