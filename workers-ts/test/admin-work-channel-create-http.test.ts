import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { sql } from 'drizzle-orm';
import { legacyCategory as category, systemConfig, systemLog, systemMenus, workChannelCode as code, workChannelCycle,
  workChannelLimit, workClientFollow, workClientFollowCurrent, workMemberCurrent, workExternalTagCurrent,
  workExternalTagGroupCurrent } from '@/models/schema';
import { ADMIN_AUTHORITY_OPERATION_SQL } from '@/migrations/adminAuthorityOperation';
import { ADMIN_WORK_CHANNEL_CREATE_SQL } from '@/migrations/adminWorkChannelCreate';
import { requiredAdminPermission, AdminPermissionService } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const {open}=vi.hoisted(()=>({open:vi.fn()}));
vi.mock('@/lib/di',async original=>({...await original<typeof import('@/lib/di')>(),createAdminDatabaseSession:open}));
const path='/adminapi/work/channel/code',grant='work_channel_create.manage';
const grants=['enterprise_wechat.manage','work_history.view',grant],role=grants.join(',');
const partial=grants.map(drop=>grants.filter(k=>k!==drop).join(',')),numeric=partial[2]+',1900024007';
const corpId='private-corp',alice='private-alice',bob='private-bob',tag='private-tag';
const config_id='private-config',qr_code='https://wework.qpic.cn/wwpic/example/0';
const create='/cgi-bin/externalcontact/add_contact_way',get='/cgi-bin/externalcontact/get_contact_way';
const calls:{url:URL;body:any}[]=[];
const transport=vi.fn(),writes=()=>calls.filter(c=>c.url.pathname===create);
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
const mock=(url:URL)=>{
  if(url.pathname==='/cgi-bin/gettoken') return Response.json({errcode:0,access_token:'private-token',expires_in:7200});
  if(url.pathname===create) return Response.json({errcode:0,config_id,qr_code});
  if(url.pathname===get) return Response.json({errcode:0,contact_way:{...writes().at(-1)?.body,config_id,qr_code}});
  throw Error('Unexpected operation');
};
beforeAll(async()=>{
  vi.spyOn(globalThis,'fetch').mockImplementation(async(input,init)=>{
    const url=new URL(String(input));
    calls.push({url,body:JSON.parse(String(init?.body??'{}'))});
    return transport(url);
  });
  f=await adminLegacyHttp([systemConfig,systemLog,category,code,workChannelCycle,workChannelLimit,workClientFollow,
    workClientFollowCurrent,workMemberCurrent,workExternalTagCurrent,workExternalTagGroupCurrent],[role,...partial,numeric]);
  open.mockReturnValue(f.session);
  await f.exec(ADMIN_AUTHORITY_OPERATION_SQL);
  await f.db.insert(systemMenus).values({id:1900024007,apiUrl:'work/channel/code',methods:'POST',authType:2,access:1,uniqueAuth:grant});
  await f.db.insert(systemConfig).values({id:1,menuName:'wechat_work_corpid',value:JSON.stringify(corpId)});
  await f.db.insert(category).values([{id:1,name:'直营',group:4},{id:2,name:'外部',group:4,ownerId:5}]);
  // The in-memory table helper omits generated identities.
  await f.exec('ALTER TABLE work_member_current ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY');
  await f.db.insert(workMemberCurrent).values([alice,bob,'other'].map((userid,i)=>({userid,canonicalUserid:userid,
    name:['甲','乙','丙'][i],corpId:i===2?'other':corpId,enable:1,status:1,profileComplete:true})));
  const stamp={corpId,groupId:'private-group',lifecycleState:'ACTIVE' as const,snapshotComplete:true,lastEventId:1,
    lastEventKey:'a'.repeat(64),lastEventSubjectKeyHash:'b'.repeat(64),lastEventTime:100,lastSequenceRank:1};
  await f.db.insert(workExternalTagGroupCurrent).values({...stamp,groupName:'客户'});
  await f.db.insert(workExternalTagCurrent).values({...stamp,tagId:tag,name:'门店'});
},30000);
beforeEach(async()=>{
  calls.length=0;
  transport.mockReset().mockImplementation(mock);
  const cache=new Map<string,string>();
  Object.assign(f.env,{WECHAT_WORK_CHANNEL_CREATE_CORP_ID:corpId,WECHAT_WORK_EXTERNAL_CONTACT_SECRET:'private-secret',
    WECHAT_WORK_MEMBER_CURRENT_AUTHORITY:'verified',WECHAT_WORK_DIRECTORY_FULL_VISIBILITY:'verified',
    WECHAT_WORK_TAG_CURRENT_AUTHORITY:'verified',WECHAT_WORK_CLIENT_CURRENT_AUTHORITY:'verified',
    WECHAT_WORK_EXTERNAL_CONTACT_FULL_VISIBILITY:'verified',CONFIG_KV:{
      get:async(k:string)=>JSON.parse(cache.get(k)??'null'),put:async(k:string,v:string)=>cache.set(k,v),
    }});
  await f.exec(`DROP TABLE IF EXISTS work_channel_create_ack,work_channel_create_intent;
    TRUNCATE system_log,work_channel_code,work_channel_cycle,work_channel_limit,work_client_follow_current RESTART IDENTITY;`);
  await f.exec(ADMIN_WORK_CHANNEL_CREATE_SQL);
});
afterAll(async()=>{vi.restoreAllMocks();await f?.close();});
async function payload(response:Response){
  expect(response.headers.get('cache-control')).toContain('no-store');
  const raw=await response.text();
  expect(raw).not.toMatch(/private-|work_channel_|work_member|system_log|access_token|config_id|corp_id|userid/iu);
  return JSON.parse(raw);
}
const review=async(who:string|null=role)=>payload(await f.request(path,who,'GET',undefined,{'X-Admin-Confirmed':'review-work-channel'}));
async function prepare(){
  const response=await review();
  expect(response).toMatchObject({status:200,data:{categories:[{key:'1',name:'直营'}],members:[{name:'甲'},{name:'乙'}],tags:[{name:'门店'}]}});
  const {members,tags,issued_at,revision}=response.data;
  const key=crypto.randomUUID();
  const author={type:0,name:'春季活动',cate_id:1,label_id:[tags[0].key],userids:[members[0].key],
    reserve_userid:[members[1].key],welcome_type:1,status:1,skip_verify:1};
  return {body:{author,issued_at},headers:{'X-Admin-Confirmed':'create-work-channel:'+key,'Idempotency-Key':key,'If-Match':'"'+revision+'"'}};
}
const submit=async(r:Awaited<ReturnType<typeof prepare>>,changes:Record<string,unknown>={},who:string|null=role,h:Record<string,string>={})=>
  payload(await f.request(path,who,'POST',JSON.stringify({...r.body,author:{...r.body.author,...changes}}),{...r.headers,...h}));
const receipt=async()=>[...await f.db.execute(sql`select i.channel_id,a.binding_hash from work_channel_create_intent i left join work_channel_create_ack a using(operation_id)`)];

it('keeps the directory independent of create permissions and requires a signed same-origin selection',async()=>{
  expect(requiredAdminPermission('POST',path)).toBe(grant);
  expect(requiredAdminPermission('GET',path)).toBe('enterprise_wechat.view');
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys('1900024007')).not.toContain(grant);
  const r=await prepare();
  for (const who of [...partial,numeric,null,'customer']) {
    expect((await review(who)).status).not.toBe(200);
    expect((await submit(r,{},who)).status).not.toBe(200);
  }
  for(const h of ['If-Match','Idempotency-Key','X-Admin-Confirmed','x-admin-id','x-store-id','origin','purpose'])
    expect((await submit(r,{},role,{[h]:'bad'})).status).toBe(400);
  for (const bad of [{cate_id:2},{label_id:[tag]},{userids:[alice]},{config_id},{status:2},{name:' '},
    {type:1},{welcome_type:0,welcome_words:{text:{content:'活动'},attachments:[{msgtype:'image',image:{pic_url:'/x'}}]}}])
    expect([400,409]).toContain((await submit(r,bad)).status);
  expect(calls).toHaveLength(0);
  expect(await receipt()).toHaveLength(0);
});

it('confirms one persistent QR and replays solely from the matching receipt',async()=>{
  const r=await prepare();
  expect(await submit(r)).toMatchObject({status:200,data:{id:1,qr_code,status:1,remote_created:true,replayed:false}});
  expect(calls.map(c=>c.url.pathname)).toEqual(['/cgi-bin/gettoken',create,get]);
  expect(writes()[0].body).toEqual({state:'channelCode-1',party:[],user:[alice],type:2,scene:2,skip_verify:true});
  expect(calls.at(-1)?.body).toEqual({config_id});
  expect(calls.every(c=>c.url.origin==='https://qyapi.weixin.qq.com')).toBe(true);
  expect(await f.db.select().from(code)).toMatchObject([{name:'春季活动',configId:config_id,qrcodeUrl:qr_code,labelId:JSON.stringify([tag])}]);
  expect(await submit(r)).toMatchObject({status:200,data:{replayed:true,qr_code}});
  expect((await submit(r,{name:'夏季活动'})).status).toBe(409);
  expect((await submit(await prepare())).status).toBe(409);
  expect(calls).toHaveLength(3);
  expect(JSON.stringify(await f.db.select().from(systemLog))).not.toContain('private-');
});

it('saves a closed channel with text locally and never creates a remote contact way',async()=>{
  const a={welcome_type:0,welcome_words:{text:{content:'欢迎'},attachments:[]},status:0};
  const r=await prepare();
  expect(await submit(r,a)).toMatchObject({status:200,data:{id:1,status:0,remote_created:false,qr_code:''}});
  expect(await submit(r,a)).toMatchObject({status:200,data:{replayed:true}});
  expect(calls).toHaveLength(0);
  expect(await f.db.select().from(code)).toMatchObject([{status:0,welcomeWords:JSON.stringify(a.welcome_words),qrcodeUrl:'',configId:''}]);
});

it('applies Shanghai shifts and cumulative limits including deleted follows, then falls back to reserve',async()=>{
  const r=await prepare();
  await f.db.insert(workClientFollowCurrent).values({corpId,clientId:10,userid:alice,lifecycleState:'DELETED',
    lastEventId:1,lastEventKey:'a'.repeat(64),lastEventSubjectKeyHash:'b'.repeat(64),lastEventTime:100,lastSequenceRank:1});
  const {userids}=r.body.author;
  const changes={type:1,userids:[],add_upper_limit:1,useridLimit:[{userid:userids[0],max:1}],
    cycle:[{userids,wokr_time:[0,1,2,3,4,5,6],start_time:'00:00',end_time:'00:00'}]};
  expect(await submit(r,changes)).toMatchObject({status:200,data:{id:1,remote_created:true}});
  expect(writes()[0].body.user).toEqual([bob]);
  expect(await f.db.select().from(workChannelLimit)).toEqual([{channelId:1,userid:alice,max:1}]);
  expect(await f.db.select().from(workChannelCycle)).toEqual([{channelId:1,userids:JSON.stringify([alice]),
    wokrTime:'[0,1,2,3,4,5,6]',startTime:'00:00',endTime:'00:00'}]);
});

it('rejects stale category, member, credential and cross-corp bindings before intent',async()=>{
  for (const [update,restore] of [
    ['UPDATE category SET is_show=0','UPDATE category SET is_show=1'],
    ['UPDATE work_member_current SET status=0','UPDATE work_member_current SET status=1'],
    ['UPDATE work_external_tag_current SET snapshot_complete=false','UPDATE work_external_tag_current SET snapshot_complete=true'],
  ]) {
    const r=await prepare();
    await f.exec(update);
    try {expect((await submit(r)).status).toBe(409);} finally {await f.exec(restore);}
  }
  const r=await prepare();
  f.env.WECHAT_WORK_EXTERNAL_CONTACT_SECRET='rotated';
  expect((await submit(r)).status).toBe(409);
  Object.assign(f.env,{WECHAT_WORK_CHANNEL_CREATE_CORP_ID:'other'});
  expect((await submit(r)).status).toBe(503);
  expect(await receipt()).toHaveLength(0);
  expect(calls).toEqual([]);
});

it.each(['withdraw','ambiguous','duplicate','foreign-qr','wrong-members','wrong-state','ack-loss','role-loss'])(
  'leaves a durable non-retryable create on %s',async mode=>{
    const r=await prepare(),fresh=await prepare();
    transport.mockImplementation(async(url:URL)=>{
      if (url.pathname==='/cgi-bin/gettoken' && mode==='withdraw')
        await f.exec("UPDATE system_role SET rules='enterprise_wechat.manage' WHERE id=8100");
      if (url.pathname===create) {
        if (mode==='ambiguous') throw Error('private-network');
        if (mode==='duplicate') return new Response('{"errcode":1,"errcode":0,"config_id":"private-config","qr_code":"'+qr_code+'"}');
        if (mode==='foreign-qr') return Response.json({errcode:0,config_id,qr_code:'https://wework.qpic.cn.example.org/bad'});
        if (mode==='role-loss') await f.exec("UPDATE system_role SET rules='enterprise_wechat.manage' WHERE id=8100");
        if (mode==='ack-loss') await f.exec('DROP TABLE work_channel_create_ack');
      }
      if (url.pathname===get && mode.startsWith('wrong-')) return Response.json({errcode:0,
        contact_way:{...writes()[0].body,config_id,qr_code,...(mode==='wrong-state'?{state:'channelCode-2'}:{user:[bob]})}});
      return mock(url);
    });
    try {expect((await submit(r)).status).toBe(409);}
    finally {await f.exec("UPDATE system_role SET rules='"+role+"' WHERE id=8100");}
    if(mode==='ack-loss'){
      expect((await submit(r)).status).toBe(503);
    } else {
      expect(await receipt()).toMatchObject([{channel_id:1,binding_hash:null}]);
      expect((await submit(r)).status).toBe(409);
      expect((await submit(fresh,{name:'另一个渠道'})).status).toBe(409);
    }
    expect(writes()).toHaveLength(mode==='withdraw'?0:1);
    expect(await f.db.select().from(code)).toHaveLength(0);
    expect((await f.db.select().from(systemLog)).map(row=>row.type)).toEqual(['work_channel_intent']);
  });

it('rolls back a closed channel completely on trigger tampering, and holds a failed remote publication',async()=>{
  await f.exec(`CREATE FUNCTION change_name() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.name='修改'; RETURN NEW; END $$;
    CREATE TRIGGER tamper BEFORE INSERT ON work_channel_code FOR EACH ROW EXECUTE FUNCTION change_name()`);
  try {
    const r=await prepare();
    expect((await submit(r,{status:0})).status).toBe(409);
    expect(await receipt()).toHaveLength(0);
    expect((await submit(r)).status).toBe(409);
    expect(await receipt()).toMatchObject([{binding_hash:null}]);
    expect(writes()).toHaveLength(1);
    expect(await f.db.select().from(code)).toHaveLength(0);
  } finally {await f.exec('DROP TRIGGER tamper ON work_channel_code; DROP FUNCTION change_name()');}
});

it('blocks another request during delivery, preserves immutable evidence and keeps legacy channel_code closed',async()=>{
  const r=await prepare(),other=await prepare();
  transport.mockImplementation(async(url:URL)=>{
    if(url.pathname===create) {
      expect((await submit(other)).status).toBe(409);
      expect((await submit(r)).status).toBe(409);
    }
    return mock(url);
  });
  expect((await submit(r)).status).toBe(200);
  expect(writes()).toHaveLength(1);
  await expect(f.exec('DELETE FROM work_channel_create_intent')).rejects.toThrow();
  await expect(f.exec('UPDATE work_channel_create_ack SET created_at=1')).rejects.toThrow();
  const guarded=await f.request('/adminapi/work/channel_code',role,'POST','{}');
  expect((await guarded.json() as {status:number}).status).toBe(501);
});

it('submits the real Axios draft with a fixed key, rejects changed sessions and never repeats the provider effect',async()=>{
  const root=resolve(import.meta.dirname,'../../view/admin-ts');
  const bundle=await build({absWorkingDir:root,bundle:true,platform:'node',format:'cjs',write:false,
    alias:{'@':resolve(root,'src')},external:['axios','vue'],define:{'import.meta.env.DEV':'false'},
    stdin:{loader:'ts',resolveDir:root,contents:"export * from '@/api/workChannelCreate';export {default as http} from '@/utils/request';"}});
  const mod={exports:{} as any};
  new Function('require','module','exports',bundle.outputFiles[0].text)(createRequire(resolve(root,'package.json')),mod,mod.exports);
  const {http,reviewChannel}=mod.exports;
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
    const review=await reviewChannel(()=>true,new AbortController().signal);
    const draft={name:'活动',status:1,cate_id:1,userids:[review.options.members[0].key],reserve_userid:[review.options.members[1].key],
      label_id:[review.options.tags[0].key],welcome_type:1};
    const send=review.prepare(draft);
    expect(await send()).toMatchObject({id:1,replayed:false,qr_code});
    draft.name='篡改';
    expect(await send()).toMatchObject({id:1,replayed:true,qr_code});
    token='different-session';
    await expect(send()).rejects.toThrow('会话');
    expect(writes()).toHaveLength(1);
  } finally {vi.unstubAllGlobals();}
});

it('requires the immutable ACK guard and menu lock to exist before any provider traffic',async()=>{
  const r=await prepare();
  await f.exec('ALTER TABLE work_channel_create_ack DISABLE TRIGGER wcca_immutable');
  expect((await submit(r)).status).toBe(503);
  await f.exec('ALTER TABLE work_channel_create_ack ENABLE TRIGGER wcca_immutable; ALTER FUNCTION admin_authority_menu_lock_v1() SECURITY INVOKER');
  try {expect((await submit(r)).status).toBe(503);}
  finally {await f.exec('ALTER FUNCTION admin_authority_menu_lock_v1() SECURITY DEFINER');}
  expect(calls).toHaveLength(0);
  expect(await receipt()).toHaveLength(0);
});

it('checks current authority again after the provider explicitly rejects an expired token',async()=>{
  const r=await prepare();
  transport.mockImplementation(async(url:URL)=>{
    if(url.pathname===create){
      await f.exec('UPDATE work_member_current SET enable=0');
      return Response.json({errcode:40014});
    }
    return mock(url);
  });
  try {expect((await submit(r)).status).toBe(409);}
  finally {await f.exec('UPDATE work_member_current SET enable=1');}
  expect(writes()).toHaveLength(1);
  expect(await receipt()).toMatchObject([{binding_hash:null}]);
});

it('requires publication privileges before allocating a remote QR and works with scoped SQL grants',async()=>{
  const r=await prepare();
  await f.exec(`CREATE ROLE channel_admin_fixture NOLOGIN;
    GRANT SELECT,UPDATE ON system_admin,system_role TO channel_admin_fixture;
    GRANT SELECT ON system_menus,system_config,category,work_member_current,work_external_tag_current,
      work_external_tag_group_current,work_client_follow,work_client_follow_current,work_channel_create_ack TO channel_admin_fixture;
    GRANT SELECT,INSERT ON admin_authority_operation,system_log,work_channel_code,work_channel_create_intent,
      work_channel_cycle,work_channel_limit TO channel_admin_fixture;
    GRANT UPDATE ON work_channel_code TO channel_admin_fixture;
    GRANT USAGE ON SEQUENCE system_log_id_seq,work_channel_code_id_seq TO channel_admin_fixture;
    GRANT EXECUTE ON FUNCTION admin_authority_menu_lock_v1() TO channel_admin_fixture;`);
  try {
    await f.exec('SET ROLE channel_admin_fixture');
    expect((await submit(r)).status).toBe(503);
    expect(await receipt()).toHaveLength(0);
    expect(calls).toHaveLength(0);
    await f.exec('RESET ROLE; GRANT INSERT ON work_channel_create_ack TO channel_admin_fixture; SET ROLE channel_admin_fixture');
    expect(await submit(r)).toMatchObject({status:200,data:{replayed:false,qr_code}});
    expect(await submit(r)).toMatchObject({status:200,data:{replayed:true,qr_code}});
    expect(writes()).toHaveLength(1);
  } finally {
    await f.exec('RESET ROLE; DROP OWNED BY channel_admin_fixture; DROP ROLE channel_admin_fixture');
  }
});
