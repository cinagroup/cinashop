import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { sql } from 'drizzle-orm';
import { systemConfig,systemLog,systemMenus,workGroupChatCurrent,workMemberCurrent,workGroupTemplate,
  workGroupMsgRelation,workGroupMsgTask,workGroupMsgSendResult } from '@/models/schema';
import { ADMIN_AUTHORITY_OPERATION_SQL } from '@/migrations/adminAuthorityOperation';
import { ADMIN_WORK_CHAT_CREATE_SQL } from '@/migrations/adminWorkChatCreate';
import { requiredAdminPermission, AdminPermissionService } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const {open}=vi.hoisted(()=>({open:vi.fn()}));
vi.mock('@/lib/di',async original=>({...await original<typeof import('@/lib/di')>(),createAdminDatabaseSession:open}));
const path='/adminapi/work/group_template_chat',grant='work_chat_template_create.manage';
const grants=['enterprise_wechat.manage','work_history.view',grant],role=grants.join(',');
const partial=grants.map(drop=>grants.filter(k=>k!==drop).join(',')),numeric=partial[2]+',1900024008';
const corpId='private-corp',alice='private-alice',bob='private-bob',msgid='private-msg';
const create='/cgi-bin/externalcontact/add_msg_template',get='/cgi-bin/externalcontact/groupchat/get';
const groups=['一群','二群','三群','其他','解散'].map((name,i)=>({corpId:i===3?'other':corpId,chatId:'private-'+i,
  name,owner:i===2?bob:alice,groupCreatedTime:20,providerStatus:0,lifecycleState:i===4?'DISMISSED' as const:'ACTIVE' as const,
  profileComplete:true,membersComplete:true,memberCount:2}));
const calls:{url:URL;body:any}[]=[];
const transport=vi.fn(),writes=()=>calls.filter(c=>c.url.pathname===create);
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
function mock(url:URL) {
  if (url.pathname==='/cgi-bin/gettoken') return Response.json({errcode:0,access_token:'private-token',expires_in:7200});
  if (url.pathname===create) return Response.json({errcode:0,msgid,fail_list:[]});
  if (url.pathname===get) {
    const {chat_id}=calls.at(-1)?.body,group=groups.find(g=>g.chatId===chat_id)!;
    return Response.json({errcode:0,group_chat:{chat_id,name:group.name,owner:group.owner,create_time:20,status:0,
      notice:'',admin_list:[],member_list:[group.owner,'private-client'].map((userid,i)=>({userid,type:i+1,join_time:20,join_scene:1}))}});
  }
  if (url.pathname==='/cgi-bin/externalcontact/get_groupmsg_task')
    return Response.json({errcode:0,task_list:[{userid:alice,status:0,send_time:0}]});
  throw Error('Unexpected operation');
}
beforeAll(async()=>{
  vi.spyOn(globalThis,'fetch').mockImplementation(async(input,init)=>{
    const url=new URL(String(input));
    calls.push({url,body:JSON.parse(String(init?.body??'{}'))});
    return transport(url);
  });
  f=await adminLegacyHttp([systemConfig,systemLog,workGroupChatCurrent,workMemberCurrent,workGroupTemplate,
    workGroupMsgRelation,workGroupMsgTask,workGroupMsgSendResult],[role,...partial,numeric]);
  open.mockReturnValue(f.session);
  await f.exec(ADMIN_AUTHORITY_OPERATION_SQL);
  await f.db.insert(systemMenus).values({id:1900024008,apiUrl:'work/group_template_chat',methods:'POST',authType:2,access:1,uniqueAuth:grant});
  await f.db.insert(systemConfig).values({id:1,menuName:'wechat_work_corpid',value:JSON.stringify(corpId)});
  await f.exec('ALTER TABLE work_member_current ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY; ALTER TABLE work_group_chat_current ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY');
  await f.db.insert(workMemberCurrent).values([alice,bob].map((userid,i)=>({userid,canonicalUserid:userid,
    name:['甲','乙'][i],corpId,enable:1,status:1,profileComplete:true})));
},30000);
beforeEach(async()=>{
  calls.length=0;
  transport.mockReset().mockImplementation(mock);
  const cache=new Map<string,string>();
  Object.assign(f.env,{WECHAT_WORK_CHAT_CREATE_CORP_ID:corpId,WECHAT_WORK_EXTERNAL_CONTACT_SECRET:'private-secret',
    WECHAT_WORK_MEMBER_CURRENT_AUTHORITY:'verified',WECHAT_WORK_DIRECTORY_FULL_VISIBILITY:'verified',
    WECHAT_WORK_GROUP_CHAT_CURRENT_AUTHORITY:'verified',WECHAT_WORK_CHAT_EXPLICIT_LIST:'verified',
    WECHAT_WORK_EXTERNAL_CONTACT_FULL_VISIBILITY:'verified',CONFIG_KV:{
      get:async(k:string)=>JSON.parse(cache.get(k)??'null'),put:async(k:string,v:string)=>cache.set(k,v),
    }});
  await f.exec(`DROP TABLE IF EXISTS work_chat_create_ack,work_chat_create_intent;
    TRUNCATE system_log,work_group_chat_current,work_group_template,work_group_msg_relation,work_group_msg_task,work_group_msg_send_result RESTART IDENTITY;`);
  await f.exec(ADMIN_WORK_CHAT_CREATE_SQL);
  await f.db.insert(workGroupChatCurrent).values(groups);
});
afterAll(async()=>{vi.restoreAllMocks();await f?.close();});
async function payload(response:Response){
  expect(response.headers.get('cache-control')).toContain('no-store');
  const raw=await response.text();
  expect(raw).not.toMatch(/private-|work_chat_|work_member|system_log|access_token|msgid|corp_id|userid|测试正文/iu);
  return JSON.parse(raw);
}
const review=async(who:string|null=role)=>payload(await f.request(path,who,'GET',undefined,{'X-Admin-Confirmed':'review-work-chat'}));
async function prepare(){
  const response=await review();
  expect(response).toMatchObject({status:200,data:{groups:[{name:'一群',staff:'甲'},{name:'二群'},{name:'三群',staff:'乙'}]}});
  const {groups,issued_at,revision}=response.data,key=crypto.randomUUID();
  return {groups,body:{name:'活动',content:'测试正文',groups:[groups[0].key,groups[1].key],issued_at},
    headers:{'X-Admin-Confirmed':'create-work-chat:'+key,'Idempotency-Key':key,'If-Match':'"'+revision+'"'}};
}
const submit=async(r:Awaited<ReturnType<typeof prepare>>,changes:Record<string,unknown>={},who:string|null=role,h:Record<string,string>={})=>
  payload(await f.request(path,who,'POST',JSON.stringify({...r.body,...changes}),{...r.headers,...h}));
const receipt=async()=>[...await f.db.execute(sql`select i.template_id,a.msg_id from work_chat_create_intent i left join work_chat_create_ack a using(request_key)`)];

it('requires three explicit permissions and a signed, nonempty same-owner selection',async()=>{
  expect(requiredAdminPermission('POST',path)).toBe(grant);
  expect(requiredAdminPermission('GET',path)).toBe('enterprise_wechat.view');
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys('1900024008')).not.toContain(grant);
  const r=await prepare();
  for (const who of [...partial,numeric,null,'customer']) {
    expect((await review(who)).status).not.toBe(200);
    expect((await submit(r,{},who)).status).not.toBe(200);
  }
  for(const h of ['If-Match','Idempotency-Key','X-Admin-Confirmed','x-admin-id','x-store-id','origin','purpose'])
    expect((await submit(r,{},role,{[h]:'bad'})).status).toBe(400);
  for (const bad of [{name:' '},{content:' '},{content:'中'.repeat(1334)},{sender:alice},{chat_id_list:[]},{groups:[]},
    {groups:[r.groups[0].key,r.groups[2].key]},{groups:['private-0']},{groups:Array(2).fill(r.groups[0].key)},
    {groups:['0'.repeat(32)]},{template_type:1},{attachments:[]}]) expect([400,409]).toContain((await submit(r,bad)).status);
  expect(calls).toHaveLength(0);
  expect(await receipt()).toHaveLength(0);
});

it('assigns exactly the selected groups once, with no inferred delivery records',async()=>{
  const r=await prepare();
  expect(await submit(r)).toMatchObject({status:200,data:{id:1,assigned:true,replayed:false,group_count:2}});
  expect(writes().map(c=>c.body)).toEqual([{chat_type:'group',sender:alice,chat_id_list:['private-0','private-1'],text:{content:'测试正文'}}]);
  expect(calls.every(c=>c.url.origin==='https://qyapi.weixin.qq.com')).toBe(true);
  expect(calls.at(-1)?.body).toEqual({msgid,limit:100});
  expect(await receipt()).toEqual([{template_id:1,msg_id:msgid}]);
  expect(await f.db.select().from(workGroupTemplate)).toMatchObject([{type:1,sendType:1,clientType:1,name:'活动'}]);
  expect(await f.db.select().from(workGroupMsgRelation)).toEqual([{templateId:1,msgId:msgid}]);
  expect(await f.db.select().from(workGroupMsgTask)).toMatchObject([{userid:alice,msgId:msgid,status:0,sendTime:0}]);
  expect(await f.db.select().from(workGroupMsgSendResult)).toEqual([]);
  expect(JSON.stringify(await f.db.select().from(systemLog))).not.toMatch(/private-|测试正文/u);
  expect(await submit(r)).toMatchObject({status:200,data:{id:1,replayed:true}});
  expect((await submit(r,{content:'不同'})).status).toBe(409);
  expect((await submit(await prepare(),{name:'新名称'})).status).toBe(409);
  expect(calls).toHaveLength(5);
  await expect(f.exec('DELETE FROM work_chat_create_intent')).rejects.toThrow();
  await expect(f.exec('UPDATE work_chat_create_ack SET created_at=1')).rejects.toThrow();
});
it('rejects changed local or provider scope before sending',async()=>{
  const r=await prepare();
  await f.exec("update work_group_chat_current set owner='private-bob' where id=1");
  expect((await submit(r)).status).toBe(409);
  expect(calls).toHaveLength(0);
  Object.assign(f.env,{WECHAT_WORK_CHAT_EXPLICIT_LIST:''});
  expect((await review()).status).toBe(503);
  Object.assign(f.env,{WECHAT_WORK_CHAT_EXPLICIT_LIST:'verified'});
  const revised=await prepareWithMovedOwner();
  expect([409,503]).toContain((await submit(revised)).status);
  expect(writes()).toHaveLength(0);
  expect(await receipt()).toHaveLength(0);
});
async function prepareWithMovedOwner(){
  await f.exec("update work_group_chat_current set owner='private-alice' where id=1");
  transport.mockImplementation(async(url:URL)=>{
    if (url.pathname!==get) return mock(url);
    const d=await mock(url).json() as any;
    d.group_chat.owner=d.group_chat.member_list[0].userid=bob;
    return Response.json(d);
  });
  return prepare();
}
it.each(['timeout','expired','partial','duplicate','wrong owner','lost ack'])('holds uncertain assignments after %s',async mode=>{
  const r=await prepare();
  transport.mockImplementation(async(url:URL)=>{
    if (url.pathname===create) {
      if (mode==='timeout') throw Error('private-timeout');
      if (mode==='expired') return Response.json({errcode:42001});
      if (mode==='partial') return Response.json({errcode:0,msgid,fail_list:['private-0']});
      if (mode==='duplicate') return new Response('{"errcode":1,"errcode":0,"msgid":"private-msg"}');
      if (mode==='lost ack') await f.exec('alter table work_chat_create_ack add constraint lost check(false)');
    }
    if (mode==='wrong owner' && url.pathname.endsWith('get_groupmsg_task'))
      return Response.json({errcode:0,task_list:[{userid:bob,status:0,send_time:0}]});
    return mock(url);
  });
  expect((await submit(r)).status).toBe(409);
  expect((await submit(r)).status).toBe(409);
  expect((await submit(await prepare(),{content:'另一个请求'})).status).toBe(409);
  expect(writes()).toHaveLength(1);
  expect(await receipt()).toEqual([{template_id:1,msg_id:null}]);
  expect(await f.db.select().from(workGroupTemplate)).toMatchObject([{sendType:2}]);
  expect(await f.db.select().from(workGroupMsgRelation)).toEqual([]);
  expect(await f.db.select().from(workGroupMsgTask)).toEqual([]);
});

it('submits the real Axios draft with a fixed key, rejects changed sessions and never repeats the provider effect',async()=>{
  const root=resolve(import.meta.dirname,'../../view/admin-ts');
  const bundle=await build({absWorkingDir:root,bundle:true,platform:'node',format:'cjs',write:false,
    alias:{'@':resolve(root,'src')},external:['axios','vue'],define:{'import.meta.env.DEV':'false'},
    stdin:{loader:'ts',resolveDir:root,contents:"export * from '@/api/workChatCreate';export {default as http} from '@/utils/request';"}});
  const mod={exports:{} as any};
  new Function('require','module','exports',bundle.outputFiles[0].text)(createRequire(resolve(root,'package.json')),mod,mod.exports);
  const {http,reviewChat}=mod.exports;
  const session=JSON.stringify({userInfo:{id:8100,level:1,division_id:0},uniqueAuth:grants,menus:[]});
  let token='synthetic-token';
  vi.stubGlobal('window',{});
  vi.stubGlobal('localStorage',{getItem:(k:string)=>k==='admin_token'?token:session});
  http.defaults.adapter=async(config:any)=>{
    const h:Record<string,string>={};
    for(const name of ['X-Admin-Confirmed','If-Match','Idempotency-Key']) if(config.headers[name]) h[name]=config.headers[name];
    const response=await f.request(http.getUri(config),role,config.method.toUpperCase(),config.data,h);
    return {config,data:await response.json(),status:response.status,headers:{}};
  };
  try {
    const review=await reviewChat(()=>true,new AbortController().signal);
    const draft={name:'活动',content:'测试正文',groups:[review.options.groups[0].key]};
    expect(()=>review.prepare({...draft,groups:[...draft.groups,review.options.groups[2].key]})).toThrow();
    const send=review.prepare(draft);
    expect(await send()).toMatchObject({id:1,replayed:false,assigned:true});
    draft.name='篡改';
    expect(await send()).toMatchObject({id:1,replayed:true,assigned:true});
    token='different-session';
    await expect(send()).rejects.toThrow('会话');
    expect(writes()).toHaveLength(1);
  } finally {vi.unstubAllGlobals();}
});

it.each(['before','after'])('rechecks permissions %s dispatch',async stage=>{
  const r=await prepare();
  transport.mockImplementation(async(url:URL)=>{
    if (url.pathname===(stage==='before'?get:create))
      await f.exec("UPDATE system_role SET rules='enterprise_wechat.manage' WHERE id=8100");
    return mock(url);
  });
  try { expect((await submit(r)).status).not.toBe(200); }
  finally {await f.exec("UPDATE system_role SET rules='"+role+"' WHERE id=8100");}
  expect(writes()).toHaveLength(stage==='before'?0:1);
  expect(await receipt()).toEqual(stage==='before'?[]:[{template_id:1,msg_id:null}]);
});
it('checks publication barriers and holds concurrent requests across administrators',async()=>{
  const r=await prepare(),another=await prepare();
  await f.exec('ALTER TABLE work_chat_create_ack DISABLE TRIGGER wcta_immutable');
  expect((await submit(r)).status).toBe(503);
  expect(calls).toHaveLength(0);
  await f.exec('ALTER TABLE work_chat_create_ack ENABLE TRIGGER wcta_immutable');
  transport.mockImplementation(async(url:URL)=>{
    if (url.pathname===create) {
      expect((await submit(another,{content:'新内容'})).status).toBe(409);
      expect((await submit(r)).status).toBe(409);
    }
    return mock(url);
  });
  expect((await submit(r)).status).toBe(200);
  expect(writes()).toHaveLength(1);
});
