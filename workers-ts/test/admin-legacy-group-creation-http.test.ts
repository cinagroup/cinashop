import { build } from 'esbuild';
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
const removal = 'group_removal.manage', writer = full + ',' + removal;
const others = [writer+',user.view', full+',9102', ordinary+','+removal, grant+','+removal];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external I/O'));
  f = await adminLegacyHttp([systemGroup, systemGroupData, systemLog], [full, other, ...denied, writer, ...others]);
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values({id:9102,type:1,authType:2,access:1,methods:'DELETE',
    apiUrl:'setting/group/<id>',uniqueAuth:removal});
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
async function open(url = target, role = full) {
  const result = await call(url,role);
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

type Saved = { id: number; config_name:string; request_id:string; undo:string };
async function addEmpty() {
  const draft = await open(target,writer);
  const saved = await call(root,writer,draft);
  expect(saved).toMatchObject({status:200,data:{undo:expect.stringMatching(/^"[a-f0-9]{64}"$/),replayed:false}});
  expect(await call(root,writer,draft)).toMatchObject({status:200,data:{...saved.data,replayed:true}});
  return saved.data as unknown as Saved;
}
async function undo(saved:Saved, role:string|null=writer, path=root+'/'+saved.id, extra:Record<string,string>={},body?:string) {
  const res = await f.request(path,role,'DELETE',body,{'Idempotency-Key':saved.request_id,'If-Match':saved.undo,...extra});
  expect(res.headers.get('cache-control')).toContain('no-store');
  const result = await res.json<{status:number;data:unknown}>();
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|INSERT |system_group|system_log/);
  if (result.status !== 200) expect(result.data).toBeNull();
  return result;
}

it('requires separate removal authority, the exact creator and a strong, unmodified receipt',async()=>{
  const saved = await addEmpty(), before = await snapshot();
  for (const id of [':id','1','2147483647']) expect(requiredAdminPermission('DELETE',root+'/'+id)).toBe(removal);
  for (const role of [null,'customer',full,...others.slice(1)]) expect((await undo(saved,role)).status).not.toBe(200);
  expect((await undo(saved,others[0])).status).toBe(409);
  for (const change of [{id:411},{undo:'"'+ 'a'.repeat(64)+'"'},{request_id:crypto.randomUUID()}])
    expect((await undo({...saved,...change})).status).toBe(409);
  for (const id of ['0','01','%31','2147483648',saved.id+'?force=true'])
    expect((await undo(saved,writer,root+'/'+id)).status).toBe(400);
  expect((await undo(saved,writer,undefined,{'x-supplier-id':'3'})).status).toBe(400);
  expect((await undo(saved,writer,undefined,{},'{}')).status).toBe(400);
  expect((await undo({...saved,undo:'*'})).status).toBe(400);
  expect(await snapshot()).toEqual(before);
});

it('never upgrades older creation receipts to removal authority',async()=>{
  const draft = await open(), saved = await call(root,full,draft);
  expect(saved.status).toBe(200);
  expect(saved.data).not.toHaveProperty('undo');
  await f.db.update(systemRole).set({rules:writer}).where(eq(systemRole.id,8100));
  const replay = await call(root,full,draft);
  expect(replay).toMatchObject({status:200,data:{replayed:true}});
  expect(replay.data).not.toHaveProperty('undo');
});

it.each(['entry','history','changed','replaced'])('retains an operational group with %s',async reason=>{
  const saved = await addEmpty();
  if (reason === 'entry') await f.db.insert(systemGroupData).values({gid:saved.id,status:0,value:'PRIVATE'});
  if (reason === 'history') await f.db.insert(systemLog).values({type:'operational_group_data',page:name,action:'PRIVATE'});
  if (reason === 'changed') await f.db.update(systemGroup).set({name:'新名称'}).where(eq(systemGroup.id,saved.id));
  if (reason === 'replaced') {
    const [row] = await f.db.delete(systemGroup).where(eq(systemGroup.id,saved.id)).returning();
    await f.db.insert(systemGroup).values(row);
  }
  const before = await snapshot();
  expect((await undo(saved)).status).toBe(409);
  expect(await snapshot()).toEqual(before);
});

it.each(["RAISE EXCEPTION 'PRIVATE'", "UPDATE system_role SET rules='config.manage' WHERE id=NEW.admin_id",
  "DELETE FROM system_log WHERE method='POST'", "INSERT INTO system_group_data(gid) VALUES(TARGET)"])('rolls back removal and audit after %s',async sql=>{
  const saved = await addEmpty(), before = await snapshot();
  await f.exec(`CREATE FUNCTION break_removal() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ${sql.replace('TARGET',String(saved.id))}; RETURN NEW; END $$;
    CREATE TRIGGER break_removal AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION break_removal()`);
  try {
    expect((await undo(saved)).status).not.toBe(200);
    expect(await snapshot()).toEqual(before);
  } finally { await f.exec('DROP TRIGGER break_removal ON system_log; DROP FUNCTION break_removal()'); }
});

it('uses the Admin client to create and remove an empty group, safely replaying after recreation with a different ID',async()=>{
  const bundle = await build({entryPoints:['../view/admin-ts/src/api/groupDefinition.ts'],bundle:true,
    external:['@/utils/request'],write:false,platform:'node',format:'cjs'});
  const module = {exports:{} as {groupDraft(name:string):Promise<unknown>;createGroup(draft:unknown):Promise<Saved>;
    removeCreatedGroup(saved:Saved,confirmed:string):Promise<unknown>}};
  let corrupt = false;
  const transport = {
    get:(url:string,options:{params:Record<string,string>})=>call('/adminapi'+url+'?'+new URLSearchParams(options.params),writer),
    post:(url:string,body:unknown)=>call('/adminapi'+url,writer,body),
    delete:(url:string,options:{headers:Record<string,string>})=>undo({id:0,config_name:name,
      request_id:options.headers['Idempotency-Key'],undo:options.headers['If-Match']},writer,'/adminapi'+url),
    getData:async(pending:ReturnType<typeof undo>)=>{
      const result = await pending;
      expect(result.status).toBe(200);
      return corrupt ? {removed:false} : result.data;
    },
  };
  new Function('module','require',bundle.outputFiles[0].text)(module,()=>transport);
  const client = module.exports, before = await snapshot();
  const saved = await client.createGroup(await client.groupDraft(name));
  await expect(client.removeCreatedGroup(saved,'integral_shop_banner')).rejects.toThrow('核对');
  expect(await client.removeCreatedGroup(saved,name)).toEqual({id:saved.id,request_id:saved.request_id,removed:true,replayed:false});
  const after = await snapshot();
  expect(after.groups).toEqual(before.groups);
  expect(after.entries).toEqual(before.entries);
  expect(after.logs).toHaveLength(2);
  const next = await client.createGroup(await client.groupDraft(name));
  expect(next.id).not.toBe(saved.id);
  const recreated = await snapshot();
  expect(await client.removeCreatedGroup(saved,name)).toMatchObject({replayed:true});
  corrupt = true;
  await expect(client.removeCreatedGroup(saved,name)).rejects.toThrow('回执');
  expect(await snapshot()).toEqual(recreated);
});
