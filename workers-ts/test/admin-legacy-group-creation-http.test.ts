import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemGroup, systemGroupData, systemLog, systemMenus, systemRole } from '@/models/schema';
import { OPERATIONAL_GROUPS, operationalFields } from '@/services/admin/AdminOperationalGroupDataInput';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const root = '/adminapi/setting/group', form = root + '/create', name = 'combination_banner', target = form + '?config_name=' + name;
const grant = 'group_creation.manage', ordinary = 'config.manage,operational_group.manage,group_definition.view';
const full = ordinary + ',' + grant, other = full + ',user.view';
const denied = [full + ',order.manage', ordinary, grant, full.replace('config.manage', 'config.view'),
  full.replace('operational_group.manage', 'operational_group.view'), full.replace('group_definition.view', 'sign_day_config.manage'),
  ordinary + ',9100,9101'];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external I/O'));
  f = await adminLegacyHttp([systemGroup, systemGroupData, systemLog], [full, other, ...denied]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 2 }).where(eq(systemAdmin.id, 8102));
  await f.db.insert(systemMenus).values([form, root].map((url, i) => ({
    id: 9100 + i, type: 1, authType: 2, access: 1, methods: i ? 'POST' : 'GET', apiUrl: url.slice(10), uniqueAuth: grant,
  })));
}, 30000);
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  await f.db.delete(systemGroupData); await f.db.delete(systemGroup); await f.db.delete(systemLog);
  await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id, 8100));
  await f.db.insert(systemGroup).values({ id: 411, configName: 'sign_day_num', fields: 'PRIVATE' });
  await f.db.insert(systemGroupData).values({ gid: 411, value: 'PRIVATE' });
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
async function snapshot() {
  return { groups: await f.db.select().from(systemGroup).orderBy(systemGroup.id),
    entries: await f.db.select().from(systemGroupData), logs: await f.db.select().from(systemLog),
    roles: await f.db.select().from(systemRole).orderBy(systemRole.id) };
}
async function call(url: string, role: string | null = full, input?: unknown, headers: Record<string, string> = {}) {
  const res = await f.request(url, role, input === undefined ? 'GET' : 'POST',
    typeof input === 'string' ? input : JSON.stringify(input), headers);
  expect(res.headers.get('cache-control')).toContain('no-store');
  const body = await res.json<{ status: number; msg: string; data: { id: number; rules: { field: string; value: unknown }[] } }>();
  expect(JSON.stringify(body)).not.toContain('PRIVATE');
  return body;
}
async function open(url = target) {
  const result = await call(url);
  expect(result, result.msg).toMatchObject({ status: 200, data: { action: 'setting/group', method: 'POST',
    fields: [{ title: 'img', type: 'upload' }, { title: 'comment', type: 'input' }, { title: 'link', type: 'input' }] } });
  return Object.fromEntries(result.data.rules.map(rule => [rule.field, rule.value]));
}

it('keeps creation separate from metadata reads, numeric roles and group entry management', async () => {
  for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, form)).toBe(grant);
  expect(requiredAdminPermission('POST', root)).toBe(grant);
  expect(requiredAdminPermission('GET', root)).toBe('group_definition.view');
  expect(requiredAdminPermission('POST', form)).toBeNull();
  const before = await snapshot(), body = await open();
  expect(body).toMatchObject({ config_name: name, name: '拼团轮播图', cate_id: 0, info: '' });
  for (const role of denied) {
    expect((await call(form, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
    expect((await call(root, role, body)).status, role).toBe(ApiErrorCode.ERR_AUTH);
  }
  for (const role of [null, 'customer']) expect((await call(form, role)).status).not.toBe(200);
  expect((await f.request(form, full, 'HEAD')).status).toBe(200);
  expect(await snapshot()).toEqual(before);
});

it('creates all six definitions with usable headers and forms without creating, swallowing or editing any entries', async () => {
  const before = await snapshot();
  for (const [key, label] of Object.entries(OPERATIONAL_GROUPS)) {
    const body = await open(form);
    expect(body).toMatchObject({ name: label, config_name: key });
    const saved = await call(root, full, body);
    expect(saved, saved.msg).toMatchObject({ status: 200, data: { config_name: key, replayed: false, request_id: body.request_id } });
    const { id } = saved.data;
    const meta = await call(root + '/' + id);
    expect(meta.data).toMatchObject({ id, name: label, cate_id: 0, config_name: key });
    const [row] = await f.db.select().from(systemGroup).where(eq(systemGroup.id, id));
    expect(operationalFields(row.fields).map(field => field.title)).toEqual(['img', 'comment', 'link']);
    const header = await call(root + '_data/header?config_name=' + key);
    expect(header, header.msg).toMatchObject({ status: 200, data: { header: expect.arrayContaining([
      expect.objectContaining({ key: 'img', type: 'img' }), expect.objectContaining({ key: 'link' }),
    ]) } });
    const edit = await call(root + '_data/create?gid=' + id);
    expect(edit.status, edit.msg).toBe(200);
    expect((await call(form + '?config_name=' + key)).status).toBe(409);
    expect(await call(root, full, body)).toMatchObject({ status: 200, data: { id, replayed: true } });
  }
  expect((await call(form)).status).toBe(409);
  const after = await snapshot();
  expect(after.entries).toEqual(before.entries);
  expect(after.groups).toHaveLength(7);
  expect(after.logs).toHaveLength(6);
  expect(after.groups.find(row => row.id === 411)).toEqual(before.groups[0]);
});

it('accepts inert labels and rejects metadata injection, changed payloads, foreign sessions and stale choices', async () => {
  const body = { ...await open(), name: '新拼团轮播', info: '运营栏目' };
  for (const url of [form + '?config_name=sign_day_num', form + '?gid=51', target + '&config_name=' + name])
    expect((await call(url)).status).toBe(400);
  for (const patch of [{ name: ' ' }, { info: '<b>' }, { name: '甲'.repeat(51) }, { config_name: 'routine_my_menus' },
    { fields: [] }, { data: [] }, { id: 1 }, { cate_id: 1 }, { request_id: 'unknown' }])
    expect((await call(root, full, { ...body, ...patch })).status).toBe(400);
  expect((await call(root, full, body, { 'X-Supplier-Id': '1' })).status).toBe(400);
  expect((await call(root, other, body)).status).toBe(409);
  const another = await open(form);
  expect((await call(root, full, body)).status).toBe(200);
  expect((await call(root, full, { ...body, info: '第二次' })).status).toBe(409);
  expect((await call(root, full, another)).status).toBe(409);
  await f.db.update(systemRole).set({ rules: ordinary }).where(eq(systemRole.id, 8100));
  expect((await call(root, full, body)).status).toBe(ApiErrorCode.ERR_AUTH);
  expect((await snapshot()).logs).toHaveLength(1);
});

it('does not bind an orphaned data row to an allocated group ID', async () => {
  await f.exec("SELECT setval('system_group_id_seq', 640, false)");
  await f.db.insert(systemGroupData).values({ gid: 640, value: 'orphan' });
  const before = await snapshot();
  expect((await call(root, full, await open())).status).toBe(409);
  expect(await snapshot()).toEqual(before);
});
it.each([
  'DELETE FROM system_log', "UPDATE system_role SET rules='config.manage' WHERE id=8100",
  "UPDATE system_group SET fields='[]' WHERE config_name='combination_banner'",
  "INSERT INTO system_group_data(gid) SELECT id FROM system_group WHERE config_name='combination_banner'",
])('rolls back the group, entries and journal after %s', async sql => {
  const before = await snapshot(), input = await open();
  await f.exec(`CREATE FUNCTION disrupt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ${sql}; RETURN NEW; END $$;
    CREATE TRIGGER disrupt AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION disrupt()`);
  try {
    expect((await call(root, full, input)).status).not.toBe(200);
    expect(await snapshot()).toEqual(before);
  } finally { await f.exec('DROP TRIGGER disrupt ON system_log; DROP FUNCTION disrupt()'); }
});
