import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemGroup, systemGroupData, systemLog, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const root = '/adminapi/setting/group', target = root + '/31', form = target + '/edit';
const grant = 'group_metadata.manage', base = 'config.manage,group_definition.view', full = grant + ',' + base;
const other = full + ',user.view';
const denied = [full + ',order.manage', base, base + ',group_creation.manage,operational_group.manage',
  grant + ',config.manage', grant + ',group_definition.view', base + ',9201,9202'];
const group = { id: 31, name: '拼团轮播图', info: '首页', configName: 'combination_banner', cateId: 7,
  fields: ' [ { "name":"图片","title":"img","type":"upload","param":"PRIVATE-option","default":"PRIVATE-default" } ] ' };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No network'));
  f = await adminLegacyHttp([systemGroup, systemGroupData, systemLog], [full,other,...denied]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 2 }).where(eq(systemAdmin.id,8102));
  await f.db.insert(systemMenus).values([form,target].map((url,i) => ({
    id: 9201+i, type: 1, authType: 2, access: 1, methods: i ? 'PUT' : 'GET', apiUrl: url.slice(10), uniqueAuth: grant,
  })));
}, 30000);
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
beforeEach(async () => {
  await f.db.delete(systemGroupData); await f.db.delete(systemGroup); await f.db.delete(systemLog);
  await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id,8100));
  await f.db.insert(systemGroup).values([group, { id: 32, configName: 'sign_day_num', name: '签到天数' },
    { id: 33, configName: 'broken', fields: 'PRIVATE-broken' }]);
  await f.db.insert(systemGroupData).values({ gid: 31, value: 'PRIVATE-content' });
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
async function call(url: string, role: string | null = full, input?: unknown, headers: Record<string,string> = {}) {
  const response = await f.request(url, role, input === undefined ? 'GET' : 'PUT',
    typeof input === 'string' ? input : JSON.stringify(input), headers);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const result = await response.json<{ status: number; data: { rules: { field: string; value: unknown }[] } }>();
  if (result.status !== 200) expect(result.data).toBeNull();
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|system_group|UPDATE |SELECT /);
  return result;
}
async function open() {
  const result = await call(form);
  expect(result).toMatchObject({ status: 200, data: { action: 'setting/group/31', method: 'PUT',
    config_name: group.configName, id: 31, cate_id: 7 } });
  expect(result.data.rules.map(item => item.field)).toEqual(['name','info','revision','request_id']);
  return Object.fromEntries(result.data.rules.map(item => [item.field,item.value]));
}

it('separates editing metadata from creating groups, reading, managing their values and numeric menus', async () => {
  const before = await snapshot(), input = await open();
  for (const method of ['GET','HEAD']) expect(requiredAdminPermission(method,form)).toBe(grant);
  expect(requiredAdminPermission('PUT',target)).toBe(grant);
  expect(requiredAdminPermission('DELETE',target)).toBe('group_removal.manage');
  const removal = await f.request(target,full,'DELETE');
  expect(await removal.json()).toMatchObject({status:ApiErrorCode.ERR_AUTH,data:null});
  for (const role of denied) {
    expect((await call(form,role)).status,role).toBe(ApiErrorCode.ERR_AUTH);
    expect((await call(target,role,input)).status,role).toBe(ApiErrorCode.ERR_AUTH);
  }
  for (const role of [null,'customer']) expect((await call(form,role)).status).not.toBe(200);
  const head = await f.request(form,full,'HEAD');
  expect(head.headers.get('cache-control')).toContain('no-store');
  expect(await head.text()).toBe('');
  expect((await f.request(form.replace('/adminapi/', '/api/admin/'),full)).status).toBe(404);
  expect((await call(root+'/33/edit')).status).toBe(409);
  expect((await call(root+'/34/edit')).status).toBe(404);
  expect(await snapshot()).toEqual(before);
});

it('round-trips the form and leaves opaque options, data, group identity and neighboring groups unchanged', async () => {
  const before = await snapshot(), fields = await open(), stale = await open();
  expect(fields).toMatchObject({ name: group.name, info: group.info });
  const input = { ...fields, name: '编辑后的拼团图', info: '仅作说明' };
  const saved = await call(target,full,input);
  expect(saved).toMatchObject({ status: 200, data: { id: 31, request_id: fields.request_id, replayed: false } });
  expect((await call(target)).data).toMatchObject({ id: 31, name: input.name, info: input.info });
  expect((await call(target,full,input)).data).toMatchObject({ id: 31, replayed: true });
  expect((await call(target,full,{ ...input, name: '改变载荷' })).status).toBe(409);
  expect((await call(target,full,stale)).status).toBe(409);
  const after = await snapshot();
  expect(after.groups).toEqual([{ ...group, name: input.name, info: input.info }, ...before.groups.slice(1)]);
  expect(after.entries).toEqual(before.entries);
  expect(after.logs).toHaveLength(1);
  expect(JSON.stringify(after.logs)).not.toMatch(/编辑后的拼团图|仅作说明|PRIVATE/);
  await f.db.update(systemGroup).set({ fields: group.fields + ' ' }).where(eq(systemGroup.id,31));
  expect((await call(target,full,input)).status).toBe(409);
});

it('refuses overposting, unsafe names, ambiguous bodies and stale or foreign versions', async () => {
  const input = await open(), before = await snapshot();
  for (const patch of [{ id: 32 }, { config_name: 'other' }, { cate_id: 7 }, { fields: [] }, { name: '<b>' },
    { name: '' }, { info: 'x'.repeat(257) }, { name: '𠮷'.repeat(51) }, { request_id: 'bad' }, { revision: 'x' }])
    expect((await call(target,full,{ ...input,...patch })).status).toBe(400);
  expect((await call(target,full,'{"name":"x",'+JSON.stringify(input).slice(1))).status).toBe(400);
  expect((await call(target,full,input,{ 'X-Store-Id': '1' })).status).toBe(400);
  for (const url of [form+'?gid=31',root+'/031/edit',root+'/%33%31/edit']) expect((await call(url)).status).toBe(400);
  expect((await call(target,other,input)).status).toBe(409);
  expect((await call(root+'/32',full,input)).status).toBe(409);
  expect(await snapshot()).toEqual(before);
  await f.db.update(systemGroup).set({ fields: group.fields + ' ' }).where(eq(systemGroup.id,31));
  expect((await call(target,full,input)).status).toBe(409);
});

it.each(['DELETE FROM system_log',
  "IF pg_trigger_depth()=1 THEN INSERT INTO system_log(admin_id,type,path) VALUES (NEW.admin_id,NEW.type,NEW.path); END IF", "UPDATE system_role SET rules='config.manage' WHERE id=8100",
  "UPDATE system_group SET fields='[]' WHERE id=31", "UPDATE system_group SET info='changed' WHERE id=31",
])('rolls back the write and journal after %s', async sql => {
  const before = await snapshot(), input = { ...await open(), name: '提交' };
  await f.exec(`CREATE FUNCTION disrupt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ${sql}; RETURN NEW; END $$;
    CREATE TRIGGER disrupt AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION disrupt()`);
  try {
    expect((await call(target,full,input)).status).not.toBe(200);
    expect(await snapshot()).toEqual(before);
  } finally { await f.exec('DROP TRIGGER disrupt ON system_log; DROP FUNCTION disrupt()'); }
});

it('requires both update columns on top of the row lock permission in an isolated database', async () => {
  await f.exec(`CREATE ROLE metadata_writer NOINHERIT;
    GRANT SELECT ON system_admin,system_role,system_menus,system_log,system_group TO metadata_writer;
    GRANT UPDATE ON system_admin,system_role TO metadata_writer;
    GRANT INSERT ON system_log TO metadata_writer;
    GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO metadata_writer;
    GRANT UPDATE(id) ON system_group TO metadata_writer`);
  const input = { ...await open(), name: '新名称' };
  async function change() {
    await f.exec('SET ROLE metadata_writer');
    try { return await call(target,full,input); }
    finally { await f.exec('RESET ROLE'); }
  }
  const before = await snapshot();
  expect((await change()).status).toBe(503);
  await f.exec('GRANT UPDATE(name) ON system_group TO metadata_writer');
  expect((await change()).status).toBe(503);
  expect(await snapshot()).toEqual(before);
  await f.exec('GRANT UPDATE(info) ON system_group TO metadata_writer');
  expect((await change()).status).toBe(200);
});
