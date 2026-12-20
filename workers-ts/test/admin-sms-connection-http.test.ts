import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemLog, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({session:vi.fn()}));
vi.mock('@/lib/di',async original=>({...await original<typeof import('@/lib/di')>(),createAdminDatabaseSession:session}));
const api='/adminapi/notify/sms/', base='https://sms.crmeb.net/api/';
const account='13800000005', token='bc37'.repeat(8);
const modern={CRMEB_ONEPASS_SMS_ACCOUNT:account,CRMEB_ONEPASS_SMS_ACCESS_KEY:'synthetic-key',CRMEB_ONEPASS_SMS_SECRET_KEY:'synthetic-secret'};
const legacy={CRMEB_LEGACY_SMS_ACCOUNT:account,CRMEB_LEGACY_SMS_WIRE_TOKEN:token};
const connect='sms_connect.manage', disconnect='sms_logout.manage', catalog='sms_public_templates.view';
const common=['notification.manage','sms_login.view','sms_account.view'];
const all=[...common,connect,disconnect,catalog,'sms_price.view','sms_templates.view','sms_notification_templates.view',
  'sms_applications.view','sms_application_form.view','sms_template_apply.manage','serve_sms_apply.manage',
  'serve_sms_open.manage','serve_sms_sign.manage','sms_quota.view'];
const full=all.join(','), division=full+',order.view', other=full+',user.view';
const without=(key:string)=>all.filter(k=>k!==key).join(',');
const numeric=[...common,catalog,1289,1297].join(',');
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
const item=(id:number)=>({id,templateid:'T00'+id,status:1,type:2,title:'订单通知'+id,content:'订单已发货',is_have:0});
const ok=(data:unknown)=>Response.json({status:200,msg:'private',data});
let rows:ReturnType<typeof item>[], loginId:string, logoutId:string;
let hook:((stage:string)=>Promise<unknown>)|undefined, lost:boolean, pending:boolean;
const provider=vi.fn<typeof fetch>(async(url,init)=>{
  const stage=String(url).slice(base.length);
  await hook?.(stage);
  if(stage==='v2/user/login') return ok({access_token:'synthetic-token'});
  if(stage==='v2/sms_v2/info') return ok({account,status:1,num:50,surp:7,sign:'测试商店',sign_status:1});
  if(stage==='sms/publictemp') {
    const p=Object.fromEntries((init?.body as FormData).entries());
    const offset=(Number(p.page)-1)*Number(p.limit);
    return ok({count:rows.length,data:rows.slice(offset,offset+Number(p.limit))});
  }
  if(stage==='sms/use') {
    const id=Number((init?.body as FormData).get('id'));
    const row=rows.find(t=>t.id===id)!;
    if(!pending) row.is_have=1;
    if(lost) throw Error(token);
    return ok({account,id,tempId:row.templateid});
  }
  throw Error('Unexpected remote action');
});
const claims=()=>provider.mock.calls.filter(([url])=>String(url)===base+'sms/use');
const logs=()=>f.db.select().from(systemLog).orderBy(systemLog.id);
const rules=(value:string)=>f.db.update(systemRole).set({rules:value}).where(eq(systemRole.id,8100));
beforeAll(async()=>{
  vi.stubGlobal('fetch',provider);
  f=await adminLegacyHttp([systemLog],[full,division,other,numeric,...[...common,catalog,connect,disconnect].map(without)]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({divisionId:3}).where(eq(systemAdmin.id,8101));
  await f.db.insert(systemMenus).values([connect,disconnect].map((uniqueAuth,i)=>({id:i?1297:1289,
    apiUrl:'notify/sms/'+(i?'logout':'config'),methods:i?'GET':'POST',access:1,authType:2,type:1,uniqueAuth})));
},30000);
beforeEach(async()=>{
  provider.mockReset();
  await rules(full);
  await f.db.delete(systemLog);
  Object.assign(f.env,legacy,modern);
  loginId=crypto.randomUUID();
  logoutId=crypto.randomUUID();
  rows=[item(1),{...item(2),is_have:1}];
  hook=undefined;
  pending=lost=false;
});
afterAll(async()=>{vi.unstubAllGlobals();await f?.close();});

type Preview={request_id:string;plan:string;templates:ReturnType<typeof item>[]};
async function call(path:string,method='GET',body?:unknown,headers:Record<string,string>={},role:string|null=full){
  expect(fetch).toBe(provider);
  const response=await f.request(path,role,method,body===undefined?undefined:typeof body==='string'?body:JSON.stringify(body),headers);
  expect(response.headers.get('cache-control')).toContain('no-store');
  const data=await response.json<{status:number;msg:string;data:unknown}>();
  expect(JSON.stringify(data)).not.toContain(token);
  expect(JSON.stringify(data)).not.toMatch(/synthetic|private|13800000005/u);
  return data;
}
const logout=(role:string|null=full,extra:Record<string,string>={})=>call(api+'logout','GET',undefined,
  {'X-Admin-Confirmed':'sms-logout','Idempotency-Key':logoutId,...extra},role);
const configure=(data:unknown,step='preview',role:string|null=full,extra:Record<string,string>={})=>
  call(api+'config','POST',data,{'X-Admin-Confirmed':'sms-'+step,'Idempotency-Key':loginId,...extra},role);
async function preview(){
  const result=await configure({sms_account:account});
  expect(result.status).toBe(200);
  const data=result.data as Preview;
  expect(data.request_id).toBe(loginId);
  return {sms_account:account,plan:data.plan,targets:data.templates.map(t=>t.id)};
}

it('requires distinct live privileges, protected GET and explicit confirmation without accepting credential writes',async()=>{
  expect(requiredAdminPermission('GET',api+'logout')).toBe(disconnect);
  expect(requiredAdminPermission('POST',api+'config')).toBe(connect);
  expect(requiredAdminPermission('GET',api+'config')).toBeNull();
  expect(requiredAdminPermission('POST',api+'logout')).toBeNull();
  for(const role of [null,'customer',division,numeric,...common.map(without)]){
    expect((await logout(role)).status).not.toBe(200);
    expect((await configure({sms_account:account},'preview',role)).status).not.toBe(200);
  }
  expect((await logout(without(disconnect))).status).not.toBe(200);
  for(const grant of [catalog,connect])expect((await configure({sms_account:account},'preview',without(grant))).status).not.toBe(200);
  const head=await f.request(api+'logout',full,'HEAD',undefined,{'X-Admin-Confirmed':'sms-logout','Idempotency-Key':logoutId});
  expect(head.status).toBe(405);
  expect(head.headers.get('allow')).toBe('GET');
  for(const key of ['idempotency-key','x-admin-confirmed','origin','x-user-id','x-store-id','x-supplier-id','x-division-id',
    'x-admin-id','x-method-override','sec-fetch-site','purpose','sec-purpose','range','if-none-match']){
    expect((await logout(full,{[key]:'other'})).status,key).toBe(400);
    expect((await configure({sms_account:account},'preview',full,{[key]:'other'})).status,key).toBe(400);
  }
  for(const data of [{sms_account:account,sms_token:token},{sms_account:account,password:'private'},{sms_account:'other'},
    '{"sms_account":"other","sms_account":"other"}'])expect((await configure(data)).status).toBe(400);
  expect((await configure({sms_account:account},'login')).status).toBe(400);
  expect((await call(api+'logout?force=1')).status).toBe(400);
  expect(await logs()).toEqual([]);
  expect(provider).not.toHaveBeenCalled();
});

it('logs out all administrators, blocks every SMS directory and mutation, and preserves Worker settings',async()=>{
  const result=await logout();
  expect(result).toEqual({status:200,msg:'退出成功',data:{request_id:logoutId,is_login:false}});
  expect(await logout()).toEqual(result);
  expect((await logout(other)).status).toBe(409);
  expect((await call(api+'is_login','GET',undefined,{},other)).data).toEqual({is_login:false});
  expect(f.env).toMatchObject({...legacy,...modern});
  for(const path of [api+'price',api+'public_temp',api+'number',api+'data',api+'temp','/adminapi/serve/sms/temps',
    '/adminapi/serve/sms/apply_record'])expect((await call(path)).status,path).toBe(412);
  const headers={'Idempotency-Key':crypto.randomUUID()};
  for(const url of [api+'temp','/adminapi/serve/sms/apply'])
    expect((await call(url,'POST',{title:'测试',content:'订单',type:1},headers)).status).toBe(412);
  expect((await call('/adminapi/serve/sms/open?sign=Test','GET',undefined,{...headers,'X-Admin-Confirmed':'sms-open'})).status).toBe(412);
  expect((await call('/adminapi/serve/sms/sign','PUT',{phone:account,sign:'Test',code:'001122'},
    {...headers,'X-Admin-Confirmed':'sms-sign'})).status).toBe(412);
  expect(provider).not.toHaveBeenCalled();
  expect(await logs()).toHaveLength(1);
});

it('previews only missing templates, adopts once and requires current ownership before login',async()=>{
  await logout();
  rows.push(item(3));
  const plan=await preview();
  expect(plan.targets).toEqual([1,3]);
  expect(claims()).toHaveLength(0);
  expect(await logs()).toHaveLength(1);
  for(const left of [2,1]){
    expect((await configure(plan,'login')).data).toEqual({request_id:loginId,is_login:false,remaining:left});
    expect((await call(api+'is_login')).data).toEqual({is_login:false});
  }
  const connected=await configure(plan,'login');
  expect(connected.data).toEqual({request_id:loginId,is_login:true,remaining:0});
  expect(claims()).toHaveLength(2);
  for(const [i,[,init]] of claims().entries()){
    expect(init).toMatchObject({method:'POST',redirect:'manual',cache:'no-store',signal:expect.any(AbortSignal)});
    expect(Object.fromEntries((init?.body as FormData).entries())).toEqual({account,token,id:i?'3':'1',tempId:i?'T003':'T001'});
  }
  expect((await call(api+'is_login')).data).toEqual({is_login:true});
  expect((await call(api+'number')).data).toEqual({number:7});
  provider.mockClear();
  expect(await configure(plan,'login')).toEqual(connected);
  expect((await configure(plan,'login',other)).status).toBe(409);
  expect((await logout()).status).toBe(409);
  logoutId=crypto.randomUUID();
  expect((await logout()).status).toBe(200);
  expect((await configure(plan,'login')).status).toBe(409);
  expect(provider).not.toHaveBeenCalled();
  expect(JSON.stringify(await logs())).not.toMatch(/13800000005|synthetic|订单通知|已发货|T001/u);
  expect(JSON.stringify(await logs())).not.toContain(token);
});

it.each(['actor','id','proof','catalog','membership','selection','logout','account'])('rejects a changed %s after approval',async change=>{
  const plan=await preview();
  if(change==='id')loginId=crypto.randomUUID();
  if(change==='proof')plan.plan='1000000000.'+'1'.repeat(64);
  if(change==='catalog')rows[0].content='已更改';
  if(change==='membership')rows[1].is_have=0;
  if(change==='selection')plan.targets.push(2);
  if(change==='logout')await logout();
  if(change==='account')Object.assign(f.env,{CRMEB_LEGACY_SMS_ACCOUNT:'13800000003'});
  expect((await configure(plan,'login',change==='actor'?other:full)).status).not.toBe(200);
  expect(claims()).toHaveLength(0);
});

it('survives an interrupted template receipt and does not submit again until ownership is independently verified',async()=>{
  await logout();
  const plan=await preview();
  lost=pending=true;
  expect((await configure(plan,'login')).status).toBe(502);
  expect((await configure(plan,'login')).status).toBe(409);
  const old=loginId;
  loginId=crypto.randomUUID();
  const second=await preview();
  expect((await configure(second,'login')).status).toBe(409);
  loginId=old;
  rows[0].is_have=1;
  expect((await configure(plan,'login')).status).toBe(200);
  expect(claims()).toHaveLength(1);
});

it('blocks a concurrent enrollment before leaving the process, including an overlapping logout',async()=>{
  const plan=await preview();
  let entered!:()=>void,release!:()=>void;
  const blocked=new Promise<void>(done=>{release=done;}), ready=new Promise<void>(done=>{entered=done;});
  hook=async stage=>{if(stage==='sms/use'){entered();await blocked;}};
  const first=configure(plan,'login');
  try {
    await Promise.race([ready,first.then(()=>{throw Error('did not reach enrollment');})]);
    expect((await configure(plan,'login')).status).toBe(409);
    expect((await logout()).status).toBe(200);
  }finally{release();}
  expect((await first).status).toBe(409);
  expect(claims()).toHaveLength(1);
  expect((await call(api+'is_login')).data).toEqual({is_login:false});
});

it.each(['v2/user/login','v2/sms_v2/info','sms/publictemp'])('stops reads crossing a logout at %s',async stage=>{
  hook=async op=>{if(op===stage)await logout();};
  const result=await call(api+(stage==='sms/publictemp'?'public_temp':'number'));
  expect(result.status).toBe(409);
  expect(result.data).toBeNull();
  if(stage==='v2/user/login')expect(provider).toHaveBeenCalledTimes(1);
});

it('rejects partial setup after a lost grant and after a failed durable receipt',async()=>{
  await logout();
  const plan=await preview();
  hook=async op=>{if(op==='sms/publictemp')await rules(without(connect));};
  expect((await configure(plan,'login')).status).not.toBe(200);
  expect(claims()).toHaveLength(0);
  hook=undefined;
  await rules(full);
  await f.db.execute(sql.raw("ALTER TABLE system_log ADD CONSTRAINT fail_connection CHECK(type!='sms_enrollment')"));
  try {expect((await configure(plan,'login')).status).not.toBe(200);}
  finally {await f.db.execute(sql.raw('ALTER TABLE system_log DROP CONSTRAINT fail_connection'));}
  expect(claims()).toHaveLength(0);
  expect((await call(api+'is_login')).data).toEqual({is_login:false});
});

it.each(['legacy','modern'])('can disconnect and reconnect a single configured %s account without the other driver',async driver=>{
  for(const key of Object.keys(driver==='legacy'?modern:legacy))Reflect.deleteProperty(f.env,key);
  rows=[];
  await logout();
  const plan=await preview();
  expect((await configure(plan,'login')).data).toEqual({request_id:loginId,is_login:true,remaining:0});
  expect((await call(api+'is_login')).data).toEqual({is_login:true});
  expect(provider.mock.calls.every(([url])=>String(url).startsWith(base+(driver==='legacy'?'sms/':'v2/')))).toBe(true);
});
