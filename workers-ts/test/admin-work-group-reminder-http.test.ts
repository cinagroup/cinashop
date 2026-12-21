import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { afterAll,beforeAll,beforeEach,expect,it,vi } from 'vitest';
import { systemConfig,systemLog,systemMenus,workMember,workMemberCurrent,workMemberIdentityAlias,
  workGroupChatCurrent,workGroupChatMemberCurrent,workGroupChatProjectionFence,
  workGroupTemplate,workGroupMsgRelation,workGroupMsgTask,workClientCurrent,
  workClientFollowCurrent,workClientFollowProjectionFence,workClientFollowTagCurrent,workClientProjectionFence } from '@/models/schema';
import { requiredAdminPermission,AdminPermissionService } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const {open}=vi.hoisted(()=>({open:vi.fn()}));
vi.mock('@/lib/di',async original=>({...await original<typeof import('@/lib/di')>(),createAdminDatabaseSession:open}));
const key='work_group_reminder.manage',path='/adminapi/work/group_template/sendMessage';
const grants=['work_history.view','enterprise_wechat.manage',key];
const role=grants.join(','),partial=grants.map(drop=>grants.filter(k=>k!==drop).join(',')),numeric=partial[2]+',1900042169';
const corpId='private-corp',userid='private-employee',peer='private-peer',msgId='private-message';
const tasks='/cgi-bin/externalcontact/get_groupmsg_task',write='/cgi-bin/externalcontact/remind_groupmsg_send';
const first={userid,status:0,send_time:0},last={userid:peer,status:2,send_time:111};
const pages=[{errcode:0,next_cursor:'cursor-2',task_list:[first]},{errcode:0,next_cursor:'',task_list:[last]}];
const calls:{url:URL;init:RequestInit}[]=[];
const transport=vi.fn();
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
const logs=()=>f.db.select().from(systemLog).orderBy(systemLog.id);
const writes=()=>calls.filter(row=>row.url.pathname===write);
const mock=async(url:URL,init:RequestInit)=>{
  const body=JSON.parse(String(init.body??'{}'));
  if (url.pathname==='/cgi-bin/gettoken') return Response.json({errcode:0,access_token:'private-token',expires_in:7200});
  if (url.pathname===tasks) return Response.json(pages[body.cursor?1:0]);
  if (url.pathname===write) return Response.json({errcode:0,errmsg:'ok'});
  throw Error('Unexpected provider request');
};
beforeAll(async()=>{
  vi.spyOn(globalThis,'fetch').mockImplementation(async(input,init)=>{
    const url=new URL(String(input));
    calls.push({url,init:init??{}});
    return transport(url,init);
  });
  f=await adminLegacyHttp([systemConfig,systemLog,workMember,workMemberCurrent,workMemberIdentityAlias,
    workGroupChatCurrent,workGroupChatMemberCurrent,workGroupChatProjectionFence,workGroupTemplate,
    workGroupMsgRelation,workGroupMsgTask,workClientCurrent,workClientFollowCurrent,
    workClientFollowProjectionFence,workClientFollowTagCurrent,workClientProjectionFence],[role,...partial,numeric,key]);
  open.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values({id:1900042169,apiUrl:path.slice(10),methods:'POST',authType:2,access:1,uniqueAuth:key});
  await f.db.insert(systemConfig).values({id:1,menuName:'wechat_work_corpid',value:JSON.stringify(corpId)});
  await f.db.insert(workMember).values([userid,peer].map((name,i)=>({id:i+1,corpId,userid:name,enable:1,status:1})));
  await f.db.insert(workGroupTemplate).values([{id:1,type:0,name:'客户',sendType:1},{id:2,type:1,name:'客户群',sendType:1}]);
  const a={templateId:1,msgId};
  await f.db.insert(workGroupMsgRelation).values([a,a,{templateId:2,msgId:msgId+'2'}]);
  for(const id of [1,2]){
    const msg=id===1?msgId:msgId+'2';
    await f.db.insert(workGroupMsgTask).values([{id:id*10,userid,msgId:msg},{id:id*10+1,userid:peer,msgId:msg,status:2,sendTime:111}]);
  }
},30000);
beforeEach(async()=>{
  calls.length=0;
  transport.mockReset().mockImplementation(mock);
  const cache=new Map<string,string>();
  Object.assign(f.env,{WECHAT_WORK_GROUP_REMINDER_CORP_ID:corpId,WECHAT_WORK_EXTERNAL_CONTACT_SECRET:'private-secret',
    WECHAT_WORK_EXTERNAL_CONTACT_FULL_VISIBILITY:'verified',CONFIG_KV:{
      get:async(k:string)=>JSON.parse(cache.get(k)??'null'),put:async(k:string,v:string)=>cache.set(k,v),
      delete:async(k:string)=>cache.delete(k),
    }});
  await f.exec('DELETE FROM system_log');
});
afterAll(async()=>{
  try {expect(f.session.close).toHaveBeenCalledTimes(open.mock.calls.length);}
  finally {vi.restoreAllMocks();await f?.close();}
});
async function payload(res:Response) {
  expect(res.headers.get('cache-control')).toContain('no-store');
  const raw=await res.text();
  expect(raw).not.toMatch(/private-|userid|corp_id|msg_id|msgid|work_group_msg|access_token|system_log|cursor-2/iu);
  return JSON.parse(raw);
}
async function review(type=0,who=role){
  const id=type+1;
  return payload(await f.request('/adminapi/work/group_template'+(type?'_chat':'')+'/'+id,who,'GET',undefined,
    {'X-Admin-Confirmed':'review-work-reminder:'+type+':'+id}));
}
async function request(type=0) {
  const res=await review(type);
  expect(res.status).toBe(200);
  const {choices,issued_at,revision}=res.data.reminder;
  const {task_id}=choices[0],id=type+1,requestId=crypto.randomUUID();
  return {requestId,body:JSON.stringify({id,type,task_id,issued_at}),headers:{'If-Match':'"'+revision+'"','Idempotency-Key':requestId,
    'X-Admin-Confirmed':['remind-group',type,id,task_id,requestId].join(':')}};
}
const submit=async(r:Awaited<ReturnType<typeof request>>,who:string|null=role,extra:Record<string,string>={})=>
  payload(await f.request(path,who,'POST',r.body,{...r.headers,...extra}));

it('requires the explicit grant, platform identity, scope, confirmation and exact local task',async()=>{
  expect(requiredAdminPermission('POST',path)).toBe(key);
  for(const method of ['GET','PUT','DELETE']) expect(requiredAdminPermission(method,path)).toBeNull();
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys('1900042169')).not.toContain(key);
  const r=await request();
  for(const who of [...partial,numeric,key,null,'customer']) expect((await submit(r,who)).status).not.toBe(200);
  for(const h of ['x-admin-id','x-store-id','x-tenant-id','origin','purpose','x-http-method-override','If-Match','Idempotency-Key','X-Admin-Confirmed'])
    expect((await submit(r,role,{[h]:'bad'})).status).toBe(400);
  for(const body of [r.body.replace('{','{"msgid":"private-x",'),r.body.replace('{','{"id":1,'),r.body.replace('"id":1','"id":"1"')])
    expect((await submit({...r,body})).status).toBe(400);
  await f.exec('UPDATE system_admin SET division_id=1 WHERE id=8100');
  try {expect((await submit(r)).status).toBe(400011);} finally {await f.exec('UPDATE system_admin SET division_id=0 WHERE id=8100');}
  expect(calls).toEqual([]);
});

it('refuses ambiguous links, cross-corporation staff, changed versions and missing visibility before I/O',async()=>{
  const r=await request();
  for(const [apply,undo] of [
    ["UPDATE work_member SET corp_id='other' WHERE id=2","UPDATE work_member SET corp_id='private-corp' WHERE id=2"],
    ["UPDATE work_member SET enable=0 WHERE id=1","UPDATE work_member SET enable=1 WHERE id=1"],
    ["INSERT INTO work_group_msg_relation VALUES (2,'private-message')","DELETE FROM work_group_msg_relation WHERE template_id=2 AND msg_id='private-message'"],
    ["UPDATE work_group_template SET send_type=2 WHERE id=1","UPDATE work_group_template SET send_type=1 WHERE id=1"],
  ]) {
    await f.exec(apply);
    try {expect((await submit(r)).status).toBe(409);} finally {await f.exec(undo);}
  }
  expect((await submit(r)).status).toBe(409);
  const fresh=await request();
  f.env.WECHAT_WORK_EXTERNAL_CONTACT_FULL_VISIBILITY='';
  expect((await submit(fresh)).status).toBe(503);
  expect(calls).toHaveLength(0);
});

it('checks all task pages and sends only the server-resolved message once for either target',async()=>{
  for(const type of [0,1]){
    const r=await request(type);
    expect((await submit(r))).toMatchObject({status:200,data:{id:type+1,type,task_id:(type+1)*10,request_id:r.requestId,replayed:false,reminded:true}});
    const n=calls.length;
    expect(await submit(r)).toMatchObject({status:200,data:{replayed:true}});
    expect(calls).toHaveLength(n);
    const msgid=type?msgId+'2':msgId;
    expect(calls.slice(-3).map(c=>[c.url.pathname,JSON.parse(String(c.init.body))])).toEqual([
      [tasks,{msgid,limit:100}],[tasks,{msgid,limit:100,cursor:'cursor-2'}],[write,{msgid}],
    ]);
  }
  for(const {url,init} of calls){
    expect(url.origin).toBe('https://qyapi.weixin.qq.com');
    expect(init.redirect).toBe('manual');
    expect(init.signal).toBeInstanceOf(AbortSignal);
    if(url.pathname==='/cgi-bin/gettoken'){
      expect(url.searchParams.get('corpsecret')).toBe('private-secret');
      expect(url.searchParams.get('corpid')).toBe(corpId);
    } else expect(url.searchParams.get('access_token')).toBe('private-token');
  }
  expect(writes()).toHaveLength(2);
  expect(JSON.stringify(await logs())).not.toContain('private-');
});

it('refuses partial, repeated or changed task pages and does not loop on a cursor',async()=>{
  const r=await request();
  for(const page of [{task_list:[]},{task_list:[first,first]},{task_list:[{...first,status:2},last]},
    {task_list:[first,{...last,userid:'other'}]},{task_list:[first],next_cursor:'repeat'}]){
    transport.mockImplementation((url:URL,init:RequestInit)=>url.pathname===tasks?Response.json({errcode:0,...page}):mock(url,init));
    expect((await submit(r)).status).not.toBe(200);
  }
  expect(writes()).toHaveLength(0);
  expect(await logs()).toHaveLength(0);
});

it('checks permissions again after the provider read and commits the intent before notifying',async()=>{
  const r=await request();
  transport.mockImplementation(async(url:URL,init:RequestInit)=>{
    if(url.pathname===tasks) await f.exec("UPDATE system_role SET rules='enterprise_wechat.manage' WHERE id=8100");
    return mock(url,init);
  });
  try {expect((await submit(r)).status).toBe(400011);} finally {await f.exec("UPDATE system_role SET rules='"+role+"' WHERE id=8100");}
  transport.mockImplementation(mock);
  await f.exec(`CREATE FUNCTION lose_log() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END $$;
    CREATE TRIGGER lose_log BEFORE INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION lose_log();`);
  try {expect((await submit(r)).status).not.toBe(200);} finally {await f.exec('DROP TRIGGER lose_log ON system_log;DROP FUNCTION lose_log()');}
  expect(writes()).toHaveLength(0);
});

it.each(['timeout','duplicate','invalid','lost-ack'])('fences both identical and fresh attempts on %s',async(mode)=>{
  const r=await request();
  transport.mockImplementation(async(url:URL,init:RequestInit)=>{
    if(url.pathname===write){
      if(mode==='timeout') throw Error('private-timeout');
      if(mode==='duplicate') return new Response('{"errcode":123,"errcode":0}');
      if(mode==='invalid') return Response.json({errcode:40014});
      await f.exec("UPDATE system_role SET rules='enterprise_wechat.manage' WHERE id=8100");
    }
    return mock(url,init);
  });
  try {expect((await submit(r)).status).toBe(409);} finally {await f.exec("UPDATE system_role SET rules='"+role+"' WHERE id=8100");}
  expect((await submit(r)).status).toBe(409);
  expect((await submit(await request())).status).toBe(409);
  expect(writes()).toHaveLength(1);
  expect((await logs()).map(row=>row.type)).toEqual(['work_remind_intent']);
});
it('counts confirmed messages over a rolling day independently of request number',async()=>{
  for(let i=0;i<3;i++) expect((await submit(await request())).status).toBe(200);
  const fourth=await request();
  const response=await f.request(path,role,'POST',fourth.body,fourth.headers);
  expect(response.status).toBe(429);
  expect(Number(response.headers.get('retry-after'))).toBeGreaterThan(86300);
  expect((await payload(response)).status).toBe(429);
  expect(writes()).toHaveLength(3);
  await f.exec('UPDATE system_log SET add_time=add_time-86402');
  expect((await submit(await request())).status).toBe(200);
});

it('blocks concurrent callers while the first reminder is awaiting a receipt',async()=>{
  const r=await request(),another=await request();
  transport.mockImplementation(async(url:URL,init:RequestInit)=>{
    if(url.pathname===write) {
      expect((await submit(r)).status).toBe(409);
      expect((await submit(another)).status).toBe(409);
    }
    return mock(url,init);
  });
  expect((await submit(r)).status).toBe(200);
  expect(writes()).toHaveLength(1);
  const otherTask={...r,body:r.body.replace('"task_id":10','"task_id":11')};
  expect((await submit(otherTask)).status).toBe(400);
  expect((await submit(otherTask,role,{'X-Admin-Confirmed':'remind-group:0:1:11:'+r.requestId})).status).toBe(409);
  expect(writes()).toHaveLength(1);
});

it('checks the session, confirmation and both real Axios contracts without passing remote ids',async()=>{
  const root=resolve(import.meta.dirname,'../../view/admin-ts');
  const bundle=await build({absWorkingDir:root,bundle:true,platform:'node',format:'cjs',write:false,
    alias:{'@':resolve(root,'src')},external:['axios','vue'],define:{'import.meta.env.DEV':'false'},
    stdin:{loader:'ts',resolveDir:root,contents:"export * from '@/api/workGroupReminder';export {default as http} from '@/utils/request';"}});
  const mod={exports:{} as any};
  new Function('require','module','exports',bundle.outputFiles[0].text)(createRequire(resolve(root,'package.json')),mod,mod.exports);
  const {http,remindMembers,mayRemind}=mod.exports;
  const row={id:1,type:0,send_type:1,template_type:0,send_time:0,update_time:0,name:'客户',has_failure_detail:false};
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

  const run=(selected=row)=>remindMembers(selected,()=>true,new AbortController().signal);
  try {
    expect(mayRemind({...row,send_type:0})).toBe(false);
    await expect(run({...row,name:'不同'})).rejects.toThrow('刷新');
    expect(await run()).toBe('cancelled');
    change=true;
    await expect(run()).rejects.toThrow('刷新');
    change=false;
    expect(writes()).toHaveLength(0);
    expect(await run()).toBe('confirmed');
    expect(await run({...row,id:2,type:1,name:'客户群'})).toBe('confirmed');
    expect(methods).toEqual(['GET','GET','GET','GET','POST','GET','POST']);
    expect(writes()).toHaveLength(2);
  } finally {vi.unstubAllGlobals();}
});

it('checks the pinned corporation and credential version and never accepts a stale selection',async()=>{
  const r=await request();
  Object.assign(f.env,{WECHAT_WORK_GROUP_REMINDER_CORP_ID:'other'});
  expect((await submit(r)).status).toBe(503);
  Object.assign(f.env,{WECHAT_WORK_GROUP_REMINDER_CORP_ID:corpId});
  f.env.WECHAT_WORK_EXTERNAL_CONTACT_SECRET='rotated';
  expect((await submit(r)).status).toBe(409);
  f.env.WECHAT_WORK_EXTERNAL_CONTACT_SECRET='private-secret';
  const clock=vi.spyOn(Date,'now').mockReturnValue(Date.now()+301000);
  try {expect((await submit(r)).status).toBe(409);}
  finally {clock.mockRestore();}
  expect(calls).toHaveLength(0);
});

it('selects one local message among several and rejects changes during the provider read',async()=>{
  const msg=msgId+'3';
  await f.db.insert(workGroupMsgRelation).values({templateId:1,msgId:msg});
  await f.db.insert(workGroupMsgTask).values([{id:30,userid,msgId:msg},{id:31,userid:peer,msgId:msg,status:2,sendTime:111}]);
  try {
    expect((await review()).data.reminder.choices).toEqual([{task_id:10,pending:1,members:2},{task_id:30,pending:1,members:2}]);
    const r=await request();
    const other={...r,body:r.body.replace('"task_id":10','"task_id":30')};
    const h={'X-Admin-Confirmed':'remind-group:0:1:30:'+r.requestId};
    transport.mockImplementation(async(url:URL,init:RequestInit)=>{
      if(url.pathname===tasks) await f.exec('UPDATE work_group_msg_task SET status=2,send_time=222 WHERE id=30');
      return mock(url,init);
    });
    expect((await submit(other,role,h)).status).toBe(409);
    expect(writes()).toHaveLength(0);
    expect((await review()).data.reminder.choices).toEqual([{task_id:10,pending:1,members:2}]);
    await f.exec('UPDATE work_group_msg_task SET status=0,send_time=0 WHERE id=30');
    transport.mockImplementation(mock);
    expect((await submit(other,role,h)).status).toBe(200);
    expect(writes().map(c=>JSON.parse(String(c.init.body)))).toEqual([{msgid:msg}]);
  } finally {
    await f.exec("DELETE FROM work_group_msg_task WHERE id IN (30,31);DELETE FROM work_group_msg_relation WHERE template_id=1 AND msg_id='private-message3'");
  }
});
