import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { notificationTemplate as t, systemAdmin, systemLog, systemMenus, systemNotification as notice, systemRole } from '@/models/schema';
import { ApiErrorCode } from '@/utils/errors';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const channels = [
  { base: '/adminapi/app/routine', id: 71, channel: 'routine', type: 0 },
  { base: '/adminapi/app/wechat/template', id: 72, channel: 'wechat', type: 1 },
];
const inputs = channels.map(({ id, type, channel, base }) => {
  const view = channel + '_template.view', grant = channel + '_template_delete.manage';
  const editor = 'notification.manage,' + view, full = editor + ',' + grant, menu = String(1900041200 + type);
  return { id, type, grant, full, url: base + '/' + id, base, editor, menu,
    denied: [editor, grant, view + ',' + grant, 'notification.manage,' + grant, editor + ',' + menu] };
});
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const rows = () => f.db.select().from(t).orderBy(t.id);
const logs = () => f.db.select().from(systemLog);
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('no WeChat requests'));
  f = await adminLegacyHttp([t, notice, systemLog], [...inputs.map(x => x.full), ...inputs.flatMap(x => x.denied)]);
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values(inputs.map(({ grant, menu, base }) => ({
    id: Number(menu), methods: 'DELETE', apiUrl: base + '/:id', uniqueAuth: grant, authType: 2, type: 1, access: 1,
  })));
}, 30000);
beforeEach(async () => {
  await f.exec('TRUNCATE notification_template, system_notification, system_log RESTART IDENTITY');
  await f.db.insert(t).values(inputs.map(({ id, type }) => ({
    id, legacyType: type, title: '测试模板', mark: type ? 'welcome' : '3098', status: 0, tempid: 'private-provider',
    content: 'private-mapping', example: 'private-example', kid: 'private-keywords',
  })));
  await f.db.insert(notice).values({ mark: 'unrelated', routineId: '9,8', wechatId: '15' });
});
afterEach(() => { expect(fetch).not.toHaveBeenCalled(); });
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
async function edit(url: string, role: string) {
  const res = await f.request(url + '/edit', role);
  expect(await res.json()).toMatchObject({ status: 200 });
  return res.headers.get('etag');
}
async function remove(url: string, role: string | null, version: string | null, key = crypto.randomUUID() as string,
  extra: Record<string, string> = {}, body?: string) {
  const res = await f.request(url, role, 'DELETE', body, {
    'Idempotency-Key': key, ...(version ? { 'If-Match': version } : {}), ...extra,
  });
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  const result = await res.json<{ status: number; data: unknown }>();
  if (result.status !== 200) expect(result.data).toBeNull();
  expect(JSON.stringify(result)).not.toMatch(/private-|测试模板/);
  return result;
}

it.each(inputs)('deletes only disabled and unlinked $base rows and replays a single audit receipt', async item => {
  const { url, full, id, type, editor } = item;
  const before = await rows(), request = crypto.randomUUID();
  expect(await edit(url, editor)).toBeNull();
  const version = await edit(url, full);
  expect(version).toMatch(/^"[0-9a-f]{64}"$/u);
  expect(await remove(url, full, version, request)).toMatchObject({ status: 200, data: { id, type, request_id: request, replayed: false } });
  expect(await remove(url, full, version, request)).toMatchObject({ status: 200, data: { id, type, request_id: request, replayed: true } });
  expect((await remove(url, full, '"' + 'f'.repeat(64) + '"', request)).status).toBe(409);
  expect((await remove(url, full, version)).status).toBe(404);
  expect(await rows()).toEqual(before.filter(row => row.id !== id));
  const audit = await logs();
  expect(audit).toMatchObject([{ method: 'DELETE', type: 'template_delete', path: '/app/template/delete/' + request }]);
  expect(JSON.stringify(audit)).not.toMatch(/private-|测试模板/);
  expect(await f.db.select().from(notice)).toMatchObject([{ mark: 'unrelated', routineId: '9,8', wechatId: '15' }]);
  expect(await (await f.request(url, full)).json()).toMatchObject({ status: 404 });
});

it.each(inputs)('isolates $base by numeric channel, live role and platform', async item => {
  const { url, full, type, menu, grant, denied, base } = item, other = inputs[1 - type];
  expect(requiredAdminPermission('DELETE', base + '/:id')).toBe(grant);
  expect(requiredAdminPermission('DELETE', url)).toBe(grant);
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys(menu)).not.toContain(grant);
  const before = await rows(), version = await edit(url, full);
  for (const role of [...denied, other.full])
    expect((await remove(url, role, version)).status, role).toBe(ApiErrorCode.ERR_AUTH);
  expect((await remove(base + '/' + other.id, full, version)).status).toBe(404);
  expect((await remove(other.url, other.full, version)).status).toBe(409);
  const actor = 8100 + type;
  try {
    await f.db.update(systemAdmin).set({ divisionId: 8 }).where(eq(systemAdmin.id, actor));
    expect((await remove(url, full, version)).status).toBe(ApiErrorCode.ERR_AUTH);
    await f.db.update(systemAdmin).set({ divisionId: 0 }).where(eq(systemAdmin.id, actor));
    await f.db.update(systemRole).set({ rules: item.editor }).where(eq(systemRole.id, actor));
    expect((await remove(url, full, version)).status).toBe(ApiErrorCode.ERR_AUTH);
  } finally {
    await f.db.update(systemAdmin).set({ divisionId: 0 }).where(eq(systemAdmin.id, actor));
    await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id, actor));
  }
  expect(await rows()).toEqual(before);
  expect(await logs()).toEqual([]);
});

it('rejects malformed and stale requests including disabled-enabled-disabled changes', async () => {
  const { url, full, base, id } = inputs[0], version = await edit(url, full);
  for (const path of [base + '/071', base + '/0', base + '/2147483648', url + '?id=71'])
    expect((await remove(path, full, version)).status).toBe(400);
  expect((await remove(url, full, null)).status).toBe(400);
  expect((await remove(url, full, version, '')).status).toBe(400);
  expect((await remove(url, full, version, undefined, { 'x-supplier-id': '1' })).status).toBe(400);
  expect((await remove(url, full, version, undefined, {}, '{}')).status).toBe(400);
  await f.db.update(t).set({ status: 1 }).where(eq(t.id, id));
  expect(await edit(url, full)).toBeNull();
  expect((await remove(url, full, version)).status).toBe(409);
  await f.db.update(t).set({ status: 0 }).where(eq(t.id, id));
  expect((await remove(url, full, version)).status).toBe(409);
  await f.db.update(t).set({ notificationId: '1' }).where(eq(t.id, id));
  expect(await edit(url, full)).toBeNull();
  expect(await rows()).toHaveLength(2);
  expect(await logs()).toEqual([]);
});

it('refuses direct, imported, aliased, ambiguous and provider references without mutation', async () => {
  const { url, full } = inputs[0], before = await rows(), version = await edit(url, full);
  for (const link of [{ mark: '3098' }, { mark: 'order_user_groups_success' }, { routineId: '71' },
    { routineId: '68,71' }, { wechatId: '71' }, { routineId: 'private-provider' }, { routineId: '[71]' }]) {
    await f.db.update(notice).set({ mark: 'other', routineId: '0', wechatId: '0', ...link });
    expect((await remove(url, full, version)).status).toBe(409);
  }
  expect(await rows()).toEqual(before);
  expect(await logs()).toEqual([]);
});

it.each([
  ["INSERT INTO system_notification(mark) VALUES ('welcome')", 409],
  ['DELETE FROM system_log', 500],
  ['UPDATE system_admin SET division_id=9 WHERE id=8101', ApiErrorCode.ERR_AUTH],
] as const)('rolls back changes at final verification after %s', async (change, status) => {
  const { url, full } = inputs[1], before = await rows(), version = await edit(url, full);
  await f.exec('CREATE FUNCTION damage() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ' + change +
    '; RETURN NEW; END $$; CREATE TRIGGER damage AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION damage()');
  try {
    expect((await remove(url, full, version)).status).toBe(status);
    expect(await rows()).toEqual(before);
    expect(await logs()).toEqual([]);
    expect(await f.db.select().from(notice)).toHaveLength(1);
  } finally { await f.exec('DROP TRIGGER damage ON system_log; DROP FUNCTION damage()'); }
});

it('denies the default SQL role and permits the identical request after the reviewed DELETE grant', async () => {
  const { url, full } = inputs[0];
  const before = await rows(), key = crypto.randomUUID(), version = await edit(url, full);
  await f.exec(`CREATE ROLE local_template_writer NOINHERIT;
    GRANT SELECT ON system_admin,system_role,system_menus,system_log,system_notification,notification_template TO local_template_writer;
    GRANT UPDATE ON system_admin,system_role,system_notification,notification_template TO local_template_writer;
    GRANT INSERT ON system_log,system_notification,notification_template TO local_template_writer;
    GRANT USAGE ON system_log_id_seq TO local_template_writer; SET ROLE local_template_writer`);
  try {
    expect((await remove(url, full, version, key)).status).toBe(503);
    expect(await rows()).toEqual(before);
    expect(await logs()).toEqual([]);
    await f.exec('RESET ROLE; GRANT DELETE ON notification_template TO local_template_writer; SET ROLE local_template_writer');
    expect(await remove(url, full, version, key)).toMatchObject({ status: 200, data: { replayed: false } });
    expect(await rows()).toEqual([before[1]]);
    expect(await logs()).toHaveLength(1);
  } finally { await f.exec('RESET ROLE'); }
});
