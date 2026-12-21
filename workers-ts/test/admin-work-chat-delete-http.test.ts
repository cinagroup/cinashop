import { afterAll,beforeAll,expect,it,vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { systemMenus,systemLog,workGroupTemplate as template,workGroupMsgRelation as relation } from '@/models/schema';
import { AdminPermissionService,requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ADMIN_WORK_CHAT_DELETE,inspectAdminWorkChatDelete } from '@/migrations/adminWorkChatDelete';
import { ADMIN_WORK_DELIVERY_READER } from '@/migrations/adminWorkDailyReader';
import { auditRuntimeBusinessPrivileges } from '@/migrations/auditRuntimeBusinessPrivileges';
import { runtimeBusinessPrivilegePlan } from '@/migrations/runtimeBusinessPrivilegePlan';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { open }=vi.hoisted(()=>({open:vi.fn()}));
vi.mock('@/lib/di',async original=>({...await original<typeof import('@/lib/di')>(),createAdminDatabaseSession:open}));
const key='work_chat_template_delete.manage',path='/adminapi/work/group_template_chat/';
const grants=['enterprise_wechat.manage','work_history.view',key], role=grants.join(',');
const partial=grants.map(drop=>grants.filter(v=>v!==drop).join(','));
const numeric=partial[2]+',1900041951';
const fence=readFileSync('scripts/admin-work-chat-template-reference.sql','utf8');
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
const logs=()=>f.db.select().from(systemLog);
const rows=()=>f.db.select().from(template).orderBy(template.id);
const review=async(id:number,who=role)=>{
  const response=await f.request(path+id,who,'GET',undefined,{'X-Admin-Confirmed':'review-chat-template:'+id});
  expect(response.headers.get('cache-control')).toContain('no-store');
  expect(await response.text()).not.toContain('PRIVATE');
  return response.headers.get('ETag')??'';
};
const headers=(id:number,tag:string)=>({'If-Match':tag,'Idempotency-Key':crypto.randomUUID(),'X-Admin-Confirmed':'delete-chat-template:'+id});
const remove=async(id:number,h:Record<string,string>,who:string|null=role,body?:string)=>{
  const response=await f.request(path+id,who,'DELETE',body,h);
  expect(response.headers.get('cache-control')).toContain('no-store');
  const raw=await response.text();
  expect(raw).not.toMatch(/PRIVATE|work_group_msg|system_log|SQLSTATE/u);
  return JSON.parse(raw);
};
beforeAll(async()=>{
  vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('unexpected remote call'));
  f=await adminLegacyHttp([template,relation,systemLog],[role,...partial,key,numeric]);
  open.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values({id:1900041951,apiUrl:'work/group_template_chat/<id>',methods:'DELETE',authType:2,access:1,uniqueAuth:key});
  await f.db.insert(template).values([
    {id:1,type:1,name:'未发送',welcomeWords:'{"media_id":"PRIVATE"}',userids:'PRIVATE'},
    {id:2,type:0},{id:3,type:1,sendType:1},{id:4,type:1,sendType:2},
    {id:5,type:1,failMessage:'PRIVATE'},{id:6,type:1,failExternalUserid:'PRIVATE'},
    {id:7,type:1,templateType:1,sendTime:99},{id:8,type:1,templateType:2},
    {id:9,type:1,sendTime:199},{id:10,type:1,templateType:1,sendTime:Math.floor(Date.now()/1000)+3600},
    {id:11,type:1},{id:12,type:1},{id:13,type:1,name:'年会'},
  ]);
  await f.db.insert(relation).values({templateId:11,msgId:'PRIVATE'});
  await f.exec(fence);
},30000);
afterAll(async()=>{
  try {expect(fetch).not.toHaveBeenCalled();expect(f.session.close).toHaveBeenCalledTimes(open.mock.calls.length);}
  finally {vi.restoreAllMocks();await f?.close();}
});

it('pins the installed type and delivery flags and the reference to template_id',()=>{
  const ddl=require('../audit/product-unit-author-source-binding-20261026.json').PHP_sources.find((r:{file:string})=>r.file.endsWith('crmeb.sql')).raw_utf8;
  expect(createHash('sha256').update(ddl).digest('hex')).toBe('0096d86464b81935106311e4bb4092b647ab3acaf2bab0febe5695f8f66c593a');
  const lines=ddl.split('\n');
  expect(lines[271]).toContain('0=客户群发，1=客户群群发');
  expect(lines[278]).toContain('0=立即发送，1=定时发送');
  expect(lines[280]).toContain('是否发送1=已发送，2=正在发送中，0=没有发送');
  expect(ddl).toContain("COMMENT '群发模板id'");
});

it('limits removal to separately granted platform actors with exact confirmation and a reviewed version',async()=>{
  expect(requiredAdminPermission('DELETE',path+':id')).toBe('enterprise_wechat.manage');
  expect(requiredAdminPermission('DELETE',path+'1')).toBe('enterprise_wechat.manage');
  expect(requiredAdminPermission('GET',path+'1')).toBe('work_history.view');
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys('1900041951')).not.toContain(key);
  const h=headers(1,await review(1));
  expect(h['If-Match']).toMatch(/^"[0-9a-f]{64}"$/);
  expect(await review(1,partial[2])).toBe('');
  for(const who of [null,'customer',...partial,numeric,key]) expect((await remove(1,h,who)).status).not.toBe(200);
  for(const header of ['If-Match','Idempotency-Key','X-Admin-Confirmed','Origin','x-admin-id','x-method-override','purpose'])
    expect((await remove(1,{...h,[header]:'wrong'})).status).toBe(400);
  expect((await remove(1,h,role,'{}')).status).toBe(400);
  await f.exec('UPDATE system_admin SET division_id=5 WHERE id=8100');
  try {expect((await remove(1,h)).status).toBe(400011);} finally {await f.exec('UPDATE system_admin SET division_id=0 WHERE id=8100');}
  expect(await logs()).toHaveLength(0);
});

it('blocks the other target type, in-flight, failed, expired, malformed or linked history and stale hidden fields',async()=>{
  for (const id of [2,3,4,5,6,7,8,9]) {
    expect(await review(id)).toBe('');
    expect((await remove(id,headers(id,await review(1)))).status).toBe(id===2?404:409);
  }
  expect((await remove(11,headers(11,await review(11)))).status).toBe(409);
  const h=headers(1,await review(1));
  await f.exec("UPDATE work_group_template SET userids='PRIVATE-2' WHERE id=1");
  expect((await remove(1,h)).status).toBe(409);
  expect(await rows()).toHaveLength(13);
  expect(await logs()).toHaveLength(0);
});

it('requires database enforcement and rolls back deletions when the audit cannot be saved',async()=>{
  const h=headers(12,await review(12));
  await f.exec('ALTER TABLE work_group_msg_relation DROP CONSTRAINT work_group_msg_template_reference');
  try {expect((await remove(12,h)).status).toBe(503);} finally {await f.exec(fence);}
  await f.exec(`CREATE FUNCTION lose_log() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END $$;
    CREATE TRIGGER lose_log BEFORE INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION lose_log();`);
  try {expect((await remove(12,h)).status).not.toBe(200);} finally {await f.exec('DROP TRIGGER lose_log ON system_log; DROP FUNCTION lose_log()');}
  expect(await rows()).toHaveLength(13);
  expect(await logs()).toHaveLength(0);
});

it('deletes only the approved local unsent template and replays only the same operation',async()=>{
  for (const id of [1,10]) {
    const h=headers(id,await review(id));
    for(const replayed of [false,true]) expect(await remove(id,h)).toMatchObject({status:200,
      data:{id,type:1,request_id:h['Idempotency-Key'],replayed}});
    expect((await remove(12,{...h,'X-Admin-Confirmed':'delete-chat-template:12'})).status).toBe(409);
    await expect(f.db.insert(relation).values({templateId:id,msgId:'PRIVATE'})).rejects.toMatchObject({cause:{code:'23503'}});
  }
  expect((await rows()).map(row=>row.id)).toEqual([2,3,4,5,6,7,8,9,11,12,13]);
  expect(await logs()).toHaveLength(2);
  expect(JSON.stringify(await logs())).not.toContain('PRIVATE');
});

it('keeps the default catalog read-only and binds the optional capability to one reviewed role, schema and FK',async()=>{
  const names={admin:'chat_writer',app:'chat_app',maintenance:'postgres'};
  for(const kind of ['app','admin'] as const) {
    expect(runtimeBusinessPrivilegePlan(kind).tables.work_group_template).toEqual(['SELECT']);
    await expect(auditRuntimeBusinessPrivileges(f.db,kind,names,undefined,undefined,undefined,undefined,
      kind==='admin'?undefined:ADMIN_WORK_DELIVERY_READER,undefined,undefined,undefined,undefined,ADMIN_WORK_CHAT_DELETE))
      .rejects.toThrow('Explicit Admin chat template delete');
  }
  const check=()=>inspectAdminWorkChatDelete(f.db,names.admin,names.maintenance);
  await f.exec('CREATE ROLE chat_writer LOGIN NOINHERIT; GRANT SELECT ON work_group_template TO chat_writer');
  expect(await check()).toBe(false);
  await f.exec('GRANT DELETE ON work_group_template TO chat_writer');
  expect(await check()).toBe(true);
  for(const [apply,undo] of [
    ['GRANT DELETE ON work_group_template TO PUBLIC','REVOKE DELETE ON work_group_template FROM PUBLIC'],
    ['GRANT UPDATE ON work_group_template TO chat_writer','REVOKE UPDATE ON work_group_template FROM chat_writer'],
    ['ALTER TABLE work_group_template ENABLE ROW LEVEL SECURITY','ALTER TABLE work_group_template DISABLE ROW LEVEL SECURITY'],
    ['CREATE TABLE collateral(id integer REFERENCES work_group_template ON DELETE CASCADE)','DROP TABLE collateral'],
    ['ALTER TABLE work_group_msg_relation DROP CONSTRAINT work_group_msg_template_reference',fence],
  ]) {
    await f.exec(apply);
    expect(await check(),apply).toBe(false);
    await f.exec(undo);
    expect(await check(),undo).toBe(true);
  }
},30000);

it('checks the visible row and active session before issuing a confirmed DELETE through the actual Admin client',async()=>{
  const root=resolve(import.meta.dirname,'../../view/admin-ts');
  const bundle=await build({absWorkingDir:root,bundle:true,platform:'node',format:'cjs',write:false,
    alias:{'@':resolve(root,'src')},external:['axios','vue'],define:{'import.meta.env.DEV':'false'},
    stdin:{loader:'ts',resolveDir:root,contents:"export * from '@/api/workChatTemplateDelete';export {default as http} from '@/utils/request';"}});
  const mod={exports:{} as any};
  new Function('require','module','exports',bundle.outputFiles[0].text)(createRequire(resolve(root,'package.json')),mod,mod.exports);
  const {http,removeLocalChat,mayRemoveChat}=mod.exports;
  const row={id:13,type:1,send_type:0,template_type:0,send_time:0,update_time:0,name:'年会',has_failure_detail:false};
  const session=JSON.stringify({userInfo:{id:8100,level:1,division_id:0},uniqueAuth:grants,menus:[]});
  const confirm=vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
  let token='synthetic-token',change=false;
  vi.stubGlobal('window',{confirm});
  vi.stubGlobal('localStorage',{getItem:(k:string)=>k==='admin_token'?token:session});
  const methods:string[]=[];
  http.defaults.adapter=async (config:any)=>{
    const method=config.method.toUpperCase();methods.push(method);
    const h:Record<string,string>={};
    for (const name of ['X-Admin-Confirmed','If-Match','Idempotency-Key']) if (config.headers[name]) h[name]=config.headers[name];
    const response=await f.request(http.getUri(config),role,method,config.data,h);
    if(change) token='different-session';
    return {config,data:await response.json(),status:response.status,headers:{etag:response.headers.get('etag')}};
  };
  const run=(selected=row)=>removeLocalChat(selected,()=>true,new AbortController().signal);
  try {
    expect(mayRemoveChat({...row,type:0})).toBe(false);
    expect(mayRemoveChat({...row,send_type:1})).toBe(false);
    await expect(run({...row,name:'不同'})).rejects.toThrow('刷新');
    expect(await run()).toBe(false);
    change=true;
    await expect(run()).rejects.toThrow('刷新');
    change=false;
    expect(methods).toEqual(['GET','GET','GET']);
    expect(await run()).toBe(true);
    expect(methods.slice(3)).toEqual(['GET','DELETE']);
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('年会'));
    expect((await rows()).some(r=>r.id===13)).toBe(false);
  } finally {vi.unstubAllGlobals();}
});

it('works under the scoped SQL role without UPDATE on templates and rechecks grants after review',async()=>{
  await f.db.insert(template).values({id:91,type:1,name:'受限角色'});
  const h=headers(91,await review(91));
  await f.exec("UPDATE system_role SET rules='enterprise_wechat.manage,work_history.view' WHERE id=8100");
  try {expect((await remove(91,h)).status).toBe(400011);}
  finally {await f.exec("UPDATE system_role SET rules='"+role+"' WHERE id=8100");}
  await f.exec(`CREATE ROLE scoped_chat_writer NOLOGIN;
    GRANT SELECT,UPDATE ON system_admin,system_role TO scoped_chat_writer;
    GRANT SELECT ON system_menus,work_group_template,work_group_msg_relation TO scoped_chat_writer;
    GRANT SELECT,INSERT ON system_log TO scoped_chat_writer;
    GRANT USAGE ON SEQUENCE system_log_id_seq TO scoped_chat_writer;`);
  try {
    await f.exec('SET ROLE scoped_chat_writer');
    expect((await remove(91,h)).status).toBe(503);
    await f.exec('RESET ROLE; GRANT DELETE ON work_group_template TO scoped_chat_writer; SET ROLE scoped_chat_writer');
    expect(await review(91)).toBe(h['If-Match']);
    expect(await remove(91,h)).toMatchObject({status:200,data:{id:91,replayed:false}});
    expect(await remove(91,h)).toMatchObject({status:200,data:{id:91,replayed:true}});
  } finally {await f.exec('RESET ROLE; DROP OWNED BY scoped_chat_writer; DROP ROLE scoped_chat_writer');}
},30000);
