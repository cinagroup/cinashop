import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import { outAccount, outInterface, systemAdmin, systemLog, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { OutApiService } from '@/services/out/OutApiService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const root = '/adminapi/setting/system_out/interface/';
const grant = 'external_catalog.manage', names = 'external_interface_name.manage', manage = 'external_api.manage';
const full = [grant,names,manage].join(','), other = full+',user.view';
const denied = [full+',order.manage',names+','+manage,grant+','+manage,grant+','+names,
  'external_account.manage,'+manage,names+','+manage+',9161,9162'];
const item = { id: 21, type: 1, pid: 20, method: 'GET', url: '/product/list',
  name: '商品列表', requestExample: '{"secret":"PRIVATE"}', returnParams: 'PRIVATE' };
const uuid = () => crypto.randomUUID();
const add = () => ({ id: 0, pid: 20, type: 1, method: 'GET', url: '/category/list', name: '分类列表',
  describe: '分页读取分类', request_params: [{ name: 'page', type: 'int', required: false }],
  return_params: { data: { list: 'array' } }, request_example: { page: 1 }, return_example: { status: 200 },
  error_code: { code: 400 }, request_id: uuid() });
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('No remote services'));
  f = await adminLegacyHttp([outInterface,outAccount,systemLog],[full,other,...denied]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 2 }).where(eq(systemAdmin.id,8102));
  await f.db.insert(systemMenus).values(['save','del'].map((path,i) => ({ id: 9161+i,type: 1,authType: 2,access: 1,
    methods: i ? 'DELETE' : 'POST',apiUrl: 'setting/system_out/interface/'+path+'/<id>',uniqueAuth: grant })));
},30000);
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
beforeEach(async () => {
  await f.db.delete(outAccount); await f.db.delete(outInterface); await f.db.delete(systemLog);
  await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id,8100));
  await f.db.insert(outInterface).values([{ id:20,name:'商品' },item,{id:30,name:'空分组'}]);
  await f.db.insert(outAccount).values({ id:7,appid:'sample',appsecret:'PRIVATE',rules:'[21]' });
  await f.exec("SELECT setval('out_interface_id_seq',101,false)");
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
async function snapshot() {
  return { catalog: await f.db.select().from(outInterface).orderBy(outInterface.id),
    accounts: await f.db.select().from(outAccount).orderBy(outAccount.id), logs: await f.db.select().from(systemLog),
    roles: await f.db.select().from(systemRole).orderBy(systemRole.id) };
}
async function read(id: number) {
  const res = await f.request(root+'info/'+id,full);
  const result = await res.json<{status:number;data:unknown}>();
  expect(JSON.stringify(result)).not.toContain('PRIVATE');
  return { ...result, tag: res.headers.get('etag') ?? '' };
}
async function write(url: string, input: unknown, version = '', role: string | null = full,
  extra: Record<string,string> = {}) {
  const remove = url.startsWith('del/');
  const res = await f.request(root+url,role,remove?'DELETE':'POST',input === undefined ? undefined :
    typeof input === 'string' ? input : JSON.stringify(input), { ...(version ? { 'If-Match': version } : {}),...extra });
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  const result = await res.json<{status:number;msg:string;data:unknown}>();
  if (result.status !== 200) expect(result.data).toBeNull();
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|out_interface|out_account|SELECT |UPDATE |INSERT /);
  return result;
}
function remove(id: number,tag: string,request = uuid()) {
  return write('del/'+id,undefined,tag,full,{ 'Idempotency-Key': request });
}

it('requires explicit catalog and name grants, live platform scope and exact routes', async () => {
  const before = await snapshot();
  for (const [method,path] of [['POST','save/0'],['POST','save/21'],['DELETE','del/21']])
    expect(requiredAdminPermission(method,root+path)).toBe(grant);
  for (const role of denied) {
    expect((await write('save/0',add(),'',role)).status,role).toBe(ApiErrorCode.ERR_AUTH);
    expect((await write('del/21',undefined,'',role)).status,role).toBe(ApiErrorCode.ERR_AUTH);
    expect((await write('del/21',undefined,(await read(21)).tag,role,{ 'Idempotency-Key':uuid() })).status,role)
      .toBe(ApiErrorCode.ERR_AUTH);
  }
  expect((await write('save/0',add(),'',null)).status).toBe(ApiErrorCode.ERR_LOGIN);
  expect((await write('save/0',add(),'','customer')).status).toBe(ApiErrorCode.ERR_BANNED);
  for (const path of ['save/00','save/%30','del/0','save/0?pid=20']) expect((await write(path,add())).status,path).toBe(400);
  expect((await write('save/0',add(),'',full,{ 'X-Tenant-Id':'1' })).status).toBe(400);
  expect((await f.request(root.replace('/adminapi/','/api/admin/')+'save/0',full,'POST','{}')).status).toBe(404);
  expect(await snapshot()).toEqual(before);
});
it('creates a group and a supported child, round trips the safe detail and soft deletes in dependency order', async () => {
  const before = await snapshot();
  const group = { id:0,pid:0,type:0,name:'目录',request_id:uuid() };
  const created = await write('save/0',group);
  expect(created,created.msg).toMatchObject({ status:200,data:{id:101,replayed:false} });
  expect((await write('save/0',group)).data).toMatchObject({id:101,replayed:true});
  expect((await write('save/0',Object.fromEntries(Object.entries(group).reverse()))).data)
    .toMatchObject({id:101,replayed:true});
  expect((await write('save/0',{...group,name:'改变名称'})).status).toBe(409);
  const input = { ...add(),pid:101 };
  expect((await write('save/0',input)).data).toMatchObject({id:102,replayed:false});
  const { request_id, ...detail } = input;
  expect((await write('save/0',input)).data).toEqual({id:102,request_id,replayed:true});
  expect((await read(102)).data).toMatchObject({ ...detail,id:102 });
  expect((await read(102)).data).not.toHaveProperty('request_id');
  const parent = await read(101), leaf = await read(102);
  expect((await remove(101,parent.tag)).status).toBe(409);
  const key = uuid();
  expect((await remove(102,leaf.tag,key)).data).toMatchObject({id:102,replayed:false});
  expect((await remove(102,leaf.tag,key)).data).toMatchObject({id:102,replayed:true});
  expect((await read(102)).status).toBe(404);
  expect((await remove(101,parent.tag)).status).toBe(200);
  const after = await snapshot();
  expect(after.accounts).toEqual(before.accounts);
  expect(after.catalog.slice(0,3)).toEqual(before.catalog);
  expect(after.catalog.slice(3).map(row => row.isDel)).toEqual([1,1]);
  expect(after.logs).toHaveLength(4);
  expect(JSON.stringify(after.logs)).not.toMatch(/分类列表|PRIVATE/);
});
it('preserves assigned identity and untouched private documents, checks prior receipt and current version', async () => {
  const before = await snapshot(), { tag } = await read(21);
  const input = {id:21,name:'商品清单',describe:'分页',request_id:uuid()};
  for (const patch of [{pid:30},{method:'POST'},{url:'/order/list'},{type:0}])
    expect((await write('save/21',{ ...input,...patch },tag)).status).toBe(409);
  for (const patch of [{is_del:1},{id:20}])
    expect((await write('save/21',{ ...input,...patch },tag)).status).toBe(400);
  expect((await write('save/21',input,tag,other)).status).toBe(409);
  expect((await write('save/21',input,tag)).data).toMatchObject({id:21,replayed:false});
  expect((await write('save/21',input,tag)).data).toMatchObject({id:21,replayed:true});
  expect((await write('save/21',{...input,name:'不同'},tag)).status).toBe(409);
  expect((await write('save/21',{...input,request_id:uuid()},tag)).status).toBe(409);
  const after = await snapshot();
  expect(after.catalog[1]).toEqual({...before.catalog[1],name:input.name,describe:input.describe});
  expect(after.accounts).toEqual(before.accounts);
  expect(after.logs).toHaveLength(1);
  await f.db.update(systemRole).set({rules:manage}).where(eq(systemRole.id,8100));
  expect((await write('save/21',input,tag)).status).toBe(ApiErrorCode.ERR_AUTH);
});
it('rejects stale, unregistered, duplicate, orphan and unsafe catalog edits', async () => {
  const before = await snapshot(), { tag } = await read(21);
  for (const patch of [{url:'https://example.invalid/'},{url:'/get_token'},{url:'/not-supported'},{name:'密钥'},
    {method:'ALL'},{request_params:[{name:'secret'}]},{return_example:{authorization:'PRIVATE'}},{pid:0},{request_id:'x'}])
    expect((await write('save/0',{ ...add(),...patch })).status).toBe(400);
  for (const patch of [{pid:999},{pid:21},{url:'/product/list'},{name:item.name}])
    expect((await write('save/0',{ ...add(),...patch })).status).toBe(409);
  expect((await write('save/0',add(),tag)).status).toBe(400);
  expect((await write('save/21',{ id:21,name:'改名',request_id:uuid() })).status).toBe(400);
  expect((await write('del/21',{},tag)).status).toBe(400);
  expect((await write('del/21',undefined,tag)).status).toBe(400);
  expect(await snapshot()).toEqual(before);
});
it('checks disabled accounts, CSV, malformed records, and unassigned IDs on the second page', async () => {
  const { tag } = await read(21);
  await f.db.insert(outAccount).values(Array.from({length:64},(_,i) => ({id:100+i,appid:'item-'+i,rules:'[]'})));
  for (const rules of ['[21]','21,35','["21"]','[999,21]','[bad', '1'.repeat(65537)]) {
    await f.db.update(outAccount).set({status:2,rules}).where(eq(outAccount.id,163));
    await f.db.update(outAccount).set({rules:'[]'}).where(eq(outAccount.id,7));
    expect((await remove(21,tag)).status).toBe(409);
  }
  await f.db.update(outAccount).set({rules:'[101]'}).where(eq(outAccount.id,163));
  expect((await write('save/0',add())).status).toBe(409);
  expect((await snapshot()).logs).toHaveLength(0);
  expect((await read(21)).status).toBe(200);
});
it('does not adopt dangling children when allocating an imported group ID', async () => {
  await f.db.insert(outInterface).values({...item,id:55,pid:101});
  expect((await write('save/0',{id:0,pid:0,type:0,name:'补建',request_id:uuid()})).status).toBe(409);
  expect((await read(101)).status).toBe(404);
});
it('revalidates modern account selections inside the transaction after an interleaved catalog retirement', async () => {
  await f.db.update(outAccount).set({rules:'[]'}).where(eq(outAccount.id,7));
  const { tag } = await read(21);
  const service = new OutApiService(f.session.container,{ APP_KEY:uuid() } as Env);
  const api = service as unknown as { validateRuleIds: (ids:number[], db?: unknown)=>Promise<void> };
  const original = api.validateRuleIds.bind(service);
  const guard = vi.spyOn(api,'validateRuleIds').mockImplementationOnce(async ids => {
    await original(ids);
    expect((await remove(21,tag)).status).toBe(200);
  });
  try {
    await expect(service.saveAdminAccount(7,{rules:[21]})).rejects.toThrow('接口权限不存在');
    expect(guard).toHaveBeenCalledTimes(2);
    expect((await snapshot()).accounts[0].rules).toBe('[]');
  } finally { guard.mockRestore(); }
});
it.each(['DELETE FROM system_log', "UPDATE system_role SET rules='external_api.manage' WHERE id=8100",
  "UPDATE out_interface SET url='/order/list' WHERE id=101", "UPDATE out_account SET rules='[101]' WHERE id=7",
])('rolls back all changes following %s', async sql => {
  const before = await snapshot();
  await f.exec(`CREATE FUNCTION disrupt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ${sql}; RETURN NEW; END $$;
    CREATE TRIGGER disrupt AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION disrupt()`);
  try {
    expect((await write('save/0',add())).status).not.toBe(200);
    expect(await snapshot()).toEqual(before);
  } finally { await f.exec('DROP TRIGGER disrupt ON system_log; DROP FUNCTION disrupt()'); }
});

it('saves, edits and retires using only reviewed catalog privileges in the isolated database', async () => {
  await f.exec(`CREATE ROLE docs_writer NOINHERIT;
    GRANT SELECT ON system_admin,system_role,system_menus,system_log,out_account,out_interface TO docs_writer;
    GRANT UPDATE ON system_admin,system_role TO docs_writer;
    GRANT INSERT ON system_log,out_interface TO docs_writer;
    GRANT USAGE ON system_log_id_seq,out_interface_id_seq TO docs_writer;
    GRANT UPDATE(name,describe,request_params,return_params,request_example,return_example,error_code,is_del)
    ON out_interface TO docs_writer; SET ROLE docs_writer`);
  try {
    expect((await write('save/0',add())).status).toBe(200);
    const tag = (await read(101)).tag;
    expect((await write('save/101',{id:101,describe:'新说明',request_id:uuid()},tag)).status).toBe(200);
    expect((await remove(101,(await read(101)).tag)).status).toBe(200);
  } finally { await f.exec('RESET ROLE'); }
});
