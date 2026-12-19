import { build } from 'esbuild';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemAttachment, systemLog, systemMenus, systemRole, systemStorage } from '@/models/schema';
import { readPriorStorageFields } from '@/services/admin/AdminStorageHistory';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const base = '/adminapi/setting/config/storage', form = base+'/domain/11', target = base+'/11';
const edit = 'storage_domain.manage', remove = 'storage_delete.manage', manager = 'attachment.manage';
const editor = manager+','+edit, full = editor+','+remove, other = full+',user.view';
const denied = [full+',config.manage', 'config.manage', manager, edit+','+remove, manager+','+remove, manager+',444,445,446'];
const source = { id:11, name:'旧空间', type:2, domain:'old.example.com', isSsl:1, accessKey:'SYNTHETIC-SECRET',
  acl:'private', region:'R-PRIVATE', cname:'hidden.example.com', updateTime:123 };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const bucket = { get:vi.fn(), put:vi.fn(), delete:vi.fn(), list:vi.fn() };
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No network'));
  f = await adminLegacyHttp([systemStorage,systemAttachment,systemLog], [full,other,...denied,editor]);
  session.mockReturnValue(f.session);
  f.env.ASSETS_BUCKET = bucket as unknown as typeof f.env.ASSETS_BUCKET;
  await f.db.update(systemAdmin).set({ divisionId:2 }).where(eq(systemAdmin.id,8102));
  await f.db.insert(systemMenus).values([form,form,target].map((url,i)=>({
    id:444+i, type:1, authType:2, access:1, methods:['GET','POST','DELETE'][i], apiUrl:url.slice(10), uniqueAuth:i===2?remove:edit,
  })));
},30000);
beforeEach(async () => {
  await f.exec('TRUNCATE system_storage,system_attachment,system_log RESTART IDENTITY');
  await f.db.update(systemRole).set({ rules:full }).where(eq(systemRole.id,8100));
  await f.db.insert(systemStorage).values([source,
    { id:12, name:'启用', type:3, status:1, domain:'active.example.com' },
    { id:13, name:'R2', type:8 }, { id:14, name:'本地', type:1 },
    { id:15, name:'已删除', type:4, isDelete:1 }, { id:16, name:'新空间', type:4 },
  ]);
  await f.db.insert(systemAttachment).values({name:'unrelated',imageType:8});
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  for (const call of Object.values(bucket)) expect(call).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });

type HeadersMap = Record<string,string>;
type Result = {status:number; data:{rules:{field:string;value:string}[]; removal?:{etag:string;request_id:string}}};
async function call(url:string, verb='GET', input?:unknown, headers:HeadersMap={}, role:string|null=full) {
  const response = await f.request(url,role,verb,typeof input === 'string' ? input : JSON.stringify(input),headers);
  expect(response.headers.get('cache-control')).toContain('no-store');
  const raw = await response.text();
  expect(raw).not.toMatch(/SYNTHETIC|system_storage|system_attachment|SELECT |UPDATE |R-PRIVATE|hidden\.example\.com|accessKey|"access_key"/);
  const result = JSON.parse(raw) as Result;
  if (result.status!==200) expect(result.data).toBeNull();
  return result;
}
async function open(role=full) {
  const result = await call(form,'GET',undefined,{},role);
  expect(result).toMatchObject({status:200,data:{id:11,name:source.name,type:2,is_ssl:1,runtime_authority:false,
    action:'setting/config/storage/domain/11',method:'POST',status:true}});
  expect(result.data.rules.map(row=>row.field)).toEqual(['domain','revision','request_id']);
  const [domain,revision,request_id] = result.data.rules.map(row=>row.value);
  expect(domain).toBe(source.domain);
  return { domain:'new.example.com',revision,request_id,removal:result.data.removal };
}
async function draft(role=full) {
  const {removal,...input} = await open(role);
  const headers = {'If-Match':removal?.etag ?? '', 'Idempotency-Key':input.request_id};
  return {input,headers};
}
async function state() {
  return { rows:await f.db.select().from(systemStorage).orderBy(systemStorage.id),
    logs:await f.db.select().from(systemLog), attachments:await f.db.select().from(systemAttachment),
    roles:await f.db.select().from(systemRole).orderBy(systemRole.id) };
}

it('separates exact actions from numeric menus, configuration, attachments and division scope',async()=>{
  for (const method of ['GET','HEAD','POST']) expect(requiredAdminPermission(method,form)).toBe(edit);
  expect(requiredAdminPermission('DELETE',target)).toBe(remove);
  for (const method of ['DELETE','PUT']) expect(requiredAdminPermission(method,form)).toBeNull();
  const before = await state(), {input,headers} = await draft();
  for (const role of [...denied,null,'customer']) {
    expect((await call(form,'GET',undefined,{},role)).status).not.toBe(200);
    expect((await call(form,'POST',input,{},role)).status).not.toBe(200);
    expect((await call(target,'DELETE',undefined,headers,role)).status).not.toBe(200);
  }
  expect((await open(editor)).removal).toBeUndefined();
  expect((await call(target,'DELETE',undefined,headers,editor)).status).toBe(400011);
  expect((await call(form,'POST',input,{},other)).status).toBe(409);
  expect((await call(target,'DELETE',undefined,headers,other)).status).toBe(409);
  expect(await state()).toEqual(before);
});

it('updates only the historical hostname and timestamp, preserves private settings and never changes R2',async()=>{
  const before = await state(), {input} = await draft(editor);
  expect(await call(form,'POST',input,{},editor)).toMatchObject({status:200,data:{
    id:11,deleted:false,runtime_authority:false,replayed:false,request_id:input.request_id}});
  expect(await call(form,'POST',input,{},editor)).toMatchObject({status:200,data:{replayed:true}});
  expect((await call(form,'POST',{...input,domain:'another.example.com'},{},editor)).status).toBe(409);
  const after = await state();
  expect(after.rows).toEqual(before.rows.map(row=>row.id===11?{...row,domain:input.domain,updateTime:expect.any(Number)}:row));
  expect(after.rows[0].updateTime).toBeGreaterThan(123);
  expect(after.logs).toHaveLength(1);
  const event = after.logs[0];
  const context = {id:11,adminId:event.adminId,requestId:input.request_id,method:'POST'};
  expect(await readPriorStorageFields(f.env.APP_KEY, context, event.action))
    .toEqual({domain:source.domain,update_time:123,is_delete:0});
  await expect(readPriorStorageFields(f.env.APP_KEY, {...context,method:'DELETE'}, event.action)).rejects.toThrow();
  await expect(readPriorStorageFields(f.env.APP_KEY, {...context,requestId:crypto.randomUUID()}, event.action)).rejects.toThrow();
  expect(JSON.stringify(after.logs)).not.toMatch(/example\.com|SYNTHETIC|R-PRIVATE|revision/);
  expect(after.attachments).toEqual(before.attachments);
  expect(await call(base+'/config')).toMatchObject({status:200,data:{type:8,binding:'ASSETS_BUCKET',configured:true,private:true}});
  await f.db.update(systemStorage).set({region:'changed'}).where(eq(systemStorage.id,11));
  expect((await call(form,'POST',input,{},editor)).status).toBe(409);
});

it('soft deletes once, excludes the tombstone from the directory and rejects reuse across operations', async()=>{
  const before = await state(), {input,headers} = await draft();
  expect(await call(target,'DELETE',undefined,headers)).toMatchObject({status:200,data:{deleted:true,id:11,replayed:false}});
  expect(await call(target,'DELETE',undefined,headers)).toMatchObject({status:200,data:{deleted:true,replayed:true}});
  expect((await call(form,'POST',input)).status).toBe(409);
  expect((await call(form)).status).toBe(404);
  const list = await call(base);
  expect(list).toMatchObject({status:200,data:{count:4}});
  expect(JSON.stringify(list)).not.toContain(source.name);
  const after = await state();
  expect(after.rows).toEqual(before.rows.map(row=>row.id===11?{...row,isDelete:1,updateTime:expect.any(Number)}:row));
  expect(after.attachments).toEqual(before.attachments);
  expect(after.logs).toHaveLength(1);
  expect(await readPriorStorageFields(f.env.APP_KEY,{id:11,adminId:8100,requestId:input.request_id,method:'DELETE'},after.logs[0].action))
    .toEqual({domain:source.domain,update_time:123,is_delete:0});
});

it('archives the longest supported previous host and identifier without truncating the receipt',async()=>{
  const domain = 'a'.repeat(63)+'.'+'b'.repeat(32)+'.com';
  const id = 2147483647;
  await f.db.insert(systemStorage).values({...source,id,domain});
  const url = base+'/domain/'+id;
  const [,revision,request_id] = (await call(url)).data.rules.map(row=>row.value);
  const input = {domain:'changed.example.com',revision,request_id};
  expect(await call(url,'POST',input)).toMatchObject({status:200,data:{replayed:false}});
  expect(await call(url,'POST',input)).toMatchObject({status:200,data:{replayed:true}});
  const [event] = (await state()).logs;
  expect(event.action.length).toBe(255);
  expect(await readPriorStorageFields(f.env.APP_KEY,{id,adminId:8100,requestId:request_id,method:'POST'},event.action))
    .toEqual({domain,update_time:123,is_delete:0});
});

it('rejects active, local, R2, missing and referenced rows at read and commit',async()=>{
  for (const id of [12,13,14]) expect((await call(base+'/domain/'+id)).status).toBe(409);
  for (const id of [15,999]) expect((await call(base+'/domain/'+id)).status).toBe(404);
  const {input,headers} = await draft();
  await f.db.insert(systemAttachment).values({imageType:2,attDir:'relative.jpg'});
  const before = await state();
  expect((await call(form)).status).toBe(409);
  expect((await call(form,'POST',input)).status).toBe(409);
  expect((await call(target,'DELETE',undefined,headers)).status).toBe(409);
  expect(await state()).toEqual(before);
  expect((await call(base+'/domain/16')).status).toBe(200);
});

it('binds row identity and operation and rejects host ambiguity, body smuggling, queries and stale forms',async()=>{
  const {input,headers} = await draft(), before = await state();
  for (const suffix of ['011','0','2147483648','%31%31','11?type=2'])
    expect((await call(base+'/domain/'+suffix)).status).toBe(400);
  for (const domain of [source.domain,'','a.local',' localhost','127.0.0.1','https://assets.example.com','assets.example.com/path',
    'user@assets.example.com','*.example.com','a..example.com','a.example.com:8080','A.example.com','a'.repeat(64)+'.example.com',
    'a.example.com\n','a.example.com?test','a.example.com#foo'])
    expect((await call(form,'POST',{...input,domain})).status,domain).toBe(400);
  for (const change of [{access_key:'test'},{cname:'test'},{acl:'public-read'},{status:1},{is_ssl:0},{type:8},{id:12}])
    expect((await call(form,'POST',{...input,...change})).status).toBe(400);
  expect((await call(form,'POST',{...input,domain:'active.example.com'})).status).toBe(409);
  expect((await call(form,'POST',JSON.stringify(input).replace('{','{"domain":"a.com",'))).status).toBe(400);
  expect((await call(form,'POST',input,{'x-tenant-id':'1'})).status).toBe(400);
  expect((await call(form,'POST',input,headers)).status).toBe(400);
  expect((await call(base+'/domain/16','POST',input)).status).toBe(409);
  expect((await call(target,'DELETE',input,headers)).status).toBe(400);
  expect((await call(target,'DELETE',undefined,{})).status).toBe(400);
  expect((await call(target,'DELETE',undefined,{...headers,'If-Match':'"'+input.revision+'"'})).status).toBe(409);
  expect((await call(base+'/16','DELETE',undefined,headers)).status).toBe(409);
  expect(await state()).toEqual(before);
  await f.db.update(systemStorage).set({accessKey:'rotated'}).where(eq(systemStorage.id,11));
  expect((await call(form,'POST',input)).status).toBe(409);
  expect((await call(target,'DELETE',undefined,headers)).status).toBe(409);
});

it.each(["UPDATE system_storage SET access_key='altered' WHERE id=11", "UPDATE system_storage SET is_ssl=0 WHERE id=11",
  "UPDATE system_storage SET domain='new.example.com' WHERE id=12", "INSERT INTO system_attachment(image_type) VALUES (2)",
  "UPDATE system_role SET rules='attachment.manage' WHERE id=8100","RAISE EXCEPTION 'audit unavailable'"])('rolls back drift at audit %s',async sql=>{
  const before = await state(), {input} = await draft();
  await f.exec(`CREATE FUNCTION disrupt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ${sql}; RETURN NEW; END $$;
    CREATE TRIGGER disrupt AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION disrupt()`);
  try {
    expect((await call(form,'POST',input)).status).not.toBe(200);
    expect(await state()).toEqual(before);
  } finally { await f.exec('DROP TRIGGER disrupt ON system_log; DROP FUNCTION disrupt()'); }
});

it('checks isolated writer grants for the domain and tombstone independently',async()=>{
  await f.exec(`CREATE ROLE storage_writer NOINHERIT;
    GRANT SELECT ON system_admin,system_role,system_menus,system_log,system_storage,system_attachment TO storage_writer;
    GRANT UPDATE ON system_admin,system_role TO storage_writer;
    GRANT INSERT ON system_log TO storage_writer;
    GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO storage_writer;
    GRANT UPDATE(id) ON system_storage TO storage_writer`);
  async function write(operation:()=>Promise<Result>) {
    await f.exec('SET ROLE storage_writer');
    try { return await operation(); }
    finally { await f.exec('RESET ROLE'); }
  }
  const {input} = await draft(), before = await state();
  const save = () => call(form,'POST',input);
  expect((await write(save)).status).toBe(503);
  expect(await state()).toEqual(before);
  await f.exec('GRANT UPDATE(domain,update_time) ON system_storage TO storage_writer');
  expect((await write(save)).status).toBe(200);
  const confirm = (await call(form)).data.removal!;
  const erase = () => call(target,'DELETE',undefined,{'If-Match':confirm.etag,'Idempotency-Key':confirm.request_id});
  expect((await write(erase)).status).toBe(503);
  await f.exec('GRANT UPDATE(is_delete) ON system_storage TO storage_writer');
  expect((await write(erase)).status).toBe(200);
});

it('runs the Admin client against the mounted handlers and requires explicit name confirmation', async () => {
  const bundle = await build({entryPoints:['../view/admin-ts/src/api/storageHistory.ts'], bundle:true,
    external:['@/utils/request'], write:false, platform:'node', format:'cjs'});
  type Draft = { name:string; domain:string };
  const module = { exports:{} as {
    storageDomainForm(id:number):Promise<Draft>;
    updateStorageDomain(draft:Draft,host:string):Promise<{replayed:boolean}>;
    removeStorageRecord(draft:Draft,confirmed:string):Promise<{deleted:boolean}>;
  } };
  new Function('module','require',bundle.outputFiles[0].text)(module,(specifier:string)=>{
    expect(specifier).toBe('@/utils/request');
    return {get:(url:string)=>call('/adminapi'+url),post:(url:string,body:unknown)=>call('/adminapi'+url,'POST',body),
      delete:(url:string,options:{headers:HeadersMap})=>call('/adminapi'+url,'DELETE',undefined,options.headers),
      getData:async(pending:Promise<Result>)=>{
        const result = await pending;
        expect(result.status).toBe(200);
        return result.data;
      }};
  });
  const api = module.exports, initial = await api.storageDomainForm(11);
  expect(initial.domain).toBe(source.domain);
  expect(await api.updateStorageDomain(initial,'next.example.com')).toMatchObject({replayed:false});
  expect(await api.updateStorageDomain(initial,'next.example.com')).toMatchObject({replayed:true});
  const fresh = await api.storageDomainForm(11);
  await expect(api.removeStorageRecord(fresh,'wrong')).rejects.toThrow('历史云存储');
  expect((await state()).logs).toHaveLength(1);
  expect(await api.removeStorageRecord(fresh,fresh.name)).toMatchObject({deleted:true});
});
