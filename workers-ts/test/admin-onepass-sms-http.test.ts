import { build } from 'esbuild';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemLog, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import type { SmsDirectoryEnv } from '@/services/notification/OnePassSmsDirectory';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({session:vi.fn()}));
vi.mock('@/lib/di',async original=>({...await original<typeof import('@/lib/di')>(),createAdminDatabaseSession:session}));
const data='/adminapi/notify/sms/data', number='/adminapi/notify/sms/number';
const temps='/adminapi/serve/sms/temps', records='/adminapi/serve/sms/apply_record';
const notification='/adminapi/notify/sms/temp', login='/adminapi/notify/sms/is_login';
const endpoints = [
  [data,'sms_account.view','info'],[number,'sms_quota.view','info'],
  [notification,'sms_notification_templates.view','temps'],
  [temps,'sms_templates.view','temps'],[records,'sms_applications.view','applys'],
  [login,'sms_login.view','info'],
] as const;
const view='notification.view', full='notification.manage,'+endpoints.map(row=>row[1]).join(',');
const numeric=view+',7001,7002,7003,7004,7005,7006', division=full+',order.view';
const credentials = { CRMEB_ONEPASS_SMS_ACCESS_KEY:'test-sms-access', CRMEB_ONEPASS_SMS_SECRET_KEY:'test-sms-secret',
  CRMEB_ONEPASS_SMS_ACCOUNT:'13800000009' };
const account=credentials.CRMEB_ONEPASS_SMS_ACCOUNT, token='test-sms-provider-token';
const root='https://sms.crmeb.net/api/v2/';
const info={status:1,account,num:1000,surp:4,sign:'合成签名',sign_status:1};
const common={id:14,title:'订单提醒',content:'订单{$order_id}已确认',mark:'',status:1,temp_type:2};
const template={...common,plat:'合成通道',temp_id:'t_55',created_at:'2026-09-01 14:00:00'};
const application={...common,add_time:template.created_at,templ:{apply_id:14,temp_id:'t_55'},sign_type:0};
let fixture:Awaited<ReturnType<typeof adminLegacyHttp>>, env:SmsDirectoryEnv;
let change:(()=>Promise<unknown>)|undefined;
let failure:(()=>Response)|undefined;
let authFailure=false;
const success=(result:unknown)=>Response.json({status:200,msg:'private',data:result});
const page=(...rows:unknown[])=>success({count:rows.length,data:rows});

const network=vi.fn<typeof fetch>(async(input,init)=>{
  const url=String(input);
  expect(init?.method).toBe('POST');
  expect(init?.redirect).toBe('manual');
  expect(init?.signal).toBeInstanceOf(AbortSignal);
  if(url===root+'user/login'){
    const body=init?.body as FormData;
    expect(Object.fromEntries(body.entries())).toEqual({
      access_key:credentials.CRMEB_ONEPASS_SMS_ACCESS_KEY,secret_key:credentials.CRMEB_ONEPASS_SMS_SECRET_KEY,
    });
    return authFailure?Response.json({status:400,msg:token}):success({access_token:token});
  }
  expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer-'+token);
  expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json');
  await change?.();
  if(failure)return failure();
  if(url===root+'sms_v2/info')return success({...info,secret:'private'});
  if(url===root+'sms_v2/temps')return page({...template,account,hidden:'private'});
  if(url===root+'sms_v2/applys')return page({...application,templ:{...application.templ,token},account});
  throw Error('unexpected service');
});

beforeAll(async()=>{
  fixture=await adminLegacyHttp([systemLog], [full,division,numeric,view,'notification.manage',...endpoints.flatMap(([,grant])=>[grant,view+','+grant])],
    crypto.randomUUID(),{syntheticWaybill:true});
  session.mockReturnValue(fixture.session);
  env=fixture.env;
  await fixture.db.update(systemAdmin).set({divisionId:1}).where(eq(systemAdmin.id,8101));
  await fixture.db.insert(systemMenus).values(endpoints.map(([url,key],i)=>({
    id:7001+i,type:1,authType:2,access:1,methods:'GET',apiUrl:url.slice('/adminapi/'.length),uniqueAuth:key,
  })));
},30000);
beforeEach(async()=>{
  network.mockReset();
  vi.stubGlobal('fetch',network);
  expect(globalThis.fetch).toBe(network);
  change=undefined; failure=undefined; authFailure=false;
  Object.assign(env,credentials);
  await fixture.db.update(systemRole).set({rules:full}).where(eq(systemRole.id,8100));
});
afterEach(()=>{vi.unstubAllGlobals();});
afterAll(async()=>{await fixture?.close();});

async function read(path:string,role:string|null=full,headers?:Record<string,string>){
  expect(globalThis.fetch).toBe(network);
  const response=await fixture.request(path,role,'GET',undefined,headers);
  expect(response.headers.get('cache-control')).toContain('private, no-store');
  const result=await response.json<{status:number;msg:string;data:unknown}>();
  for(const value of [account,token,'private',credentials.CRMEB_ONEPASS_SMS_ACCESS_KEY,credentials.CRMEB_ONEPASS_SMS_SECRET_KEY])
    expect(JSON.stringify(result)).not.toContain(value);
  return result;
}

for(const [path,grant,op] of endpoints){
  it('checks the exact platform role and caller before provider access for '+path,async()=>{
    expect(requiredAdminPermission('GET',path)).toBe(grant);
    expect(requiredAdminPermission('POST',path)).toBe(path===notification?'sms_template_apply.manage':null);
    for(const role of [null,'customer',division,view,'notification.manage',grant,numeric,
      ...endpoints.filter(([url])=>url!==path).map(([,key])=>view+','+key)]){
      const result=await read(path,role);
      expect(result.status,role??'anonymous').not.toBe(200);
      expect(result.data).toBeNull();
    }
    for(const header of ['x-admin-id','x-tenant-id','x-store-id','x-supplier-id','x-merchant-id','x-method-override','purpose','sec-fetch-site'])
      expect(await read(path,full,{[header]:'other'})).toMatchObject({status:400,data:null});
    expect((await fixture.request(path,full,'HEAD')).status).toBe(405);
    for(const suffix of ['?account=1','?uid=1','?type=%ZZ','?page=1&page=1'])
      expect(await read(path+suffix)).toMatchObject({status:400,data:null});
    expect(fetch).not.toHaveBeenCalled();
  });

  it('calls only the fixed read on behalf of the platform for '+path,async()=>{
    const result=await read(path,view+','+grant);
    const expected=path===login?{is_login:true}:path===data?{...info,account:'138****0009'}:path===number?{number:4}:
      {count:1,page:1,limit:20,data:[path===notification?{...common,temp_id:'t_55',templateid:'t_55',type:'通知'}:
        path===temps?{...template,type:'通知',templateid:'t_55'}:application]};
    expect(result).toStrictEqual({status:200,msg:'ok',data:expected});
    const calls=vi.mocked(fetch).mock.calls;
    expect(calls.map(([url])=>String(url))).toEqual([root+'user/login',root+'sms_v2/'+op]);
    expect(JSON.parse(String(calls[1][1]?.body))).toEqual(op==='info'?{account}:op==='temps'?{page:1,limit:20}:{account,page:1,limit:20});
  });

  it('discards the response after concurrent revocation for '+path,async()=>{
    change=()=>fixture.db.update(systemRole).set({rules:view}).where(eq(systemRole.id,8100));
    expect(await read(path)).toMatchObject({status:ApiErrorCode.ERR_AUTH,data:null});
    expect(fetch).toHaveBeenCalledTimes(2);
  });
}

it('does not use waybill credentials, a caller override or malformed account data',async()=>{
  for(const key of Object.keys(credentials) as (keyof typeof credentials)[]){
    Object.assign(env,credentials);
    env[key]='';
    expect(await read(data)).toMatchObject({status:503,data:null});
  }
  env.CRMEB_ONEPASS_SMS_ACCOUNT='not-a-phone';
  expect(await read(temps)).toMatchObject({status:503,data:null});
  expect(fetch).not.toHaveBeenCalled();
});

it('bounds pages and filters, supports both marketing labels and validates returned types',async()=>{
  for(const suffix of ['?type=4','?page=01','?limit=101','?page=99999&limit=20','?type=1&temp_type=2','?temp_type=','?status=1'])
    expect(await read(temps+suffix)).toMatchObject({status:400,data:null});
  expect(await read(records+'?type=30')).toMatchObject({status:400,data:null});
  expect(await read(number+'?page=1')).toMatchObject({status:400,data:null});
  expect(fetch).not.toHaveBeenCalled();
  for(const type of [3,30]){
    failure=()=>success({count:3,data:[{...template,temp_type:type}]});
    expect(await read(temps+'?page=2&limit=2&type='+type)).toMatchObject({status:200,
      data:{count:3,page:2,limit:2,data:[{temp_type:type,type:'营销短信',templateid:'t_55'}]}});
    expect(JSON.parse(String(vi.mocked(fetch).mock.calls.at(-1)![1]?.body))).toEqual({page:2,limit:2,temp_type:3});
  }
  failure=()=>page({...application,templ:null,status:0});
  expect(await read(records+'?temp_type=2')).toMatchObject({status:200,data:{data:[{templ:null}]}});
  expect(await read(records+'?type=1')).toMatchObject({status:502,data:null});
  failure=()=>success({count:1,data:[]});
  expect(await read(temps+'?page=2')).toMatchObject({status:200,data:{count:1,data:[]}});
  expect(await read(temps)).toMatchObject({status:502,data:null});
});

it('rejects repeated IDs, crossed application links, malformed fields and echoed secrets',async()=>{
  for(const [path,items] of [[temps,[template,template]], [temps,[{...template,temp_id:''}]],
    [records,[{...application,templ:{apply_id:13,temp_id:'t_55'}}]], [records,[{...application,sign_type:1}]],
    [records,[{...application,content:token}]], [temps,[{...template,mark:account}]], [temps,[{...template,status:5}]]] as const){
    failure=()=>page(...items);
    expect(await read(path)).toMatchObject({status:502,data:null});
  }
  for(const bad of [{...info,account:'13800000010'},{...info,surp:-1},{...info,surp:'0'},{...info,sign:token}]){
    failure=()=>success(bad);
    expect(await read(data)).toMatchObject({status:502,data:null});
  }
  failure=()=>success({...info,surp:Number(account)});
  expect(await read(number)).toMatchObject({status:502,data:null});
  failure=()=>success({...info,surp:0});
  expect(await read(number)).toMatchObject({status:200,data:{number:0}});
});

it('binds optional account echoes to the requested SMS account and removes them before projection',async()=>{
  const bound={...application,account,templ:{...application.templ,account}};
  for(const response of [
    ()=>page(application),
    ()=>Response.json({status:200,account,data:{account,count:1,data:[bound]}}),
  ]){
    failure=response;
    expect(await read(records)).toStrictEqual({status:200,msg:'ok',data:{count:1,page:1,limit:20,data:[application]}});
  }
  const other='13800000010';
  const repeated='{"account":"'+other+'","acc\\u006funt":"'+account+'",';
  for(const response of [
    ()=>Response.json({status:200,account:other,data:{account,count:1,data:[bound]}}),
    ()=>success({account:other,count:0,data:[]}),
    ()=>page(bound,{...application,id:15,account:other,templ:null}),
    ()=>page({...bound,templ:{...application.templ,account:other}}),
    ()=>page({...bound,account:null}),
    ()=>page({...bound,account:Number(account)}),
    ()=>page({...bound,account:[account]}),
    ()=>page({...bound,account:' '+account}),
    ()=>new Response('{"status":200,"data":{"count":1,"data":['+repeated+JSON.stringify(application).slice(1)+']}}'),
    ()=>new Response(JSON.stringify({status:200,data:{count:1,data:[application]}}).replace('{"apply_id":',repeated+'"apply_id":')),
  ]){
    network.mockClear();
    failure=response;
    expect(await read(records)).toStrictEqual({status:502,msg:'一号通短信查询失败，请稍后重试',data:null});
    expect(network.mock.calls.map(([url])=>String(url))).toEqual([root+'user/login',root+'sms_v2/applys']);
  }
});

it('does not use a token bound to another application or accept conflicting account envelopes',async()=>{
  const key=credentials.CRMEB_ONEPASS_SMS_ACCESS_KEY;
  const denied={status:502,msg:'一号通短信查询失败，请稍后重试',data:null};
  for(const response of [
    success({access_token:token,access_key:'private-other-key'}),
    Response.json({status:200,access_key:null,data:{access_key:key,access_token:token}}),
    new Response('{"status":200,"data":{"access_key":"private","access_\\u006bey":"'+key+'","access_token":"'+token+'"}}'),
  ]){
    network.mockClear();
    network.mockResolvedValueOnce(response);
    expect(await read(records)).toStrictEqual(denied);
    expect(network).toHaveBeenCalledExactlyOnceWith(root+'user/login',expect.any(Object));
  }
  for(const path of [data,number,login]){
    failure=()=>Response.json({status:200,account:'13800000010',data:info});
    expect(await read(path)).toStrictEqual(denied);
  }
  failure=()=>success({...info,access_key:'private-other-key'});
  expect(await read(data)).toStrictEqual(denied);
  network.mockResolvedValueOnce(success({access_key:key,access_token:token}));
  failure=()=>success({...info,access_key:key});
  expect(await read(number)).toStrictEqual({status:200,msg:'ok',data:{number:4}});
});

it('does not retry, follow redirects or pass through failed SMS provider bodies',async()=>{
  authFailure=true;
  expect(await read(data)).toMatchObject({status:502,data:null});
  expect(fetch).toHaveBeenCalledTimes(1);
  authFailure=false;
  for(const response of [()=>new Response('private',{status:302,headers:{location:'https://example.invalid/'}}),
    ()=>new Response('x'.repeat(16385)),()=>new Response(Uint8Array.of(255)),()=>Response.json({status:400,msg:token}),
    ()=>{throw Error('private');}]){
    vi.mocked(fetch).mockClear(); failure=response;
    expect(await read(data)).toMatchObject({status:502,data:null});
    expect(fetch).toHaveBeenCalledTimes(2);
  }
});

it('lists account templates including pending reviews without switching to public or application records',async()=>{
  const publicPath='/adminapi/notify/sms/public_temp';
  expect(requiredAdminPermission('GET',publicPath)).toBe('sms_public_templates.view');
  expect(requiredAdminPermission('POST',publicPath)).toBeNull();
  for (const role of [full,view+',sms_notification_templates.view',view+',sms_templates.view',numeric]) {
    expect(await read(publicPath,role)).toMatchObject({status:ApiErrorCode.ERR_AUTH,data:null});
  }
  expect(fetch).not.toHaveBeenCalled();
  expect(requiredAdminPermission('POST',notification)).toBe('sms_template_apply.manage');
  for (const suffix of ['?public=1','?status=1','?apply_id=7','?type=1&temp_type=1','?type=4','?limit=101'])
    expect(await read(notification+suffix)).toMatchObject({status:400,data:null});
  expect(fetch).not.toHaveBeenCalled();
  failure=()=>success({count:3,data:[{...common,plat:'hidden',status:4,temp_type:30,templ:{apply_id:55},created_at:'hidden'}]});
  expect(await read(notification+'?page=2&limit=2&type=30')).toStrictEqual({status:200,msg:'ok',
    data:{count:3,page:2,limit:2,data:[{...common,status:4,temp_type:30,type:'营销短信',templateid:'',temp_id:''}]}});
  expect(JSON.parse(String(vi.mocked(fetch).mock.calls.at(-1)![1]?.body))).toEqual({page:2,limit:2,temp_type:3});
  expect(await read(notification+'?page=2&limit=2&type=1')).toMatchObject({status:502,data:null});
  for (const status of [0,1,2]) {
    failure=()=>page({...application,status,templ:null});
    expect(await read(notification)).toMatchObject({status:502,data:null});
  }
});

it('distinguishes absent SMS credentials from incomplete configuration without using the waybill account',async()=>{
  for (const key of Object.keys(credentials) as (keyof typeof credentials)[]) delete env[key];
  expect(await read(login)).toStrictEqual({status:200,msg:'ok',data:{is_login:false}});
  expect(await read(data)).toMatchObject({status:503,data:null});
  for (const key of Object.keys(credentials) as (keyof typeof credentials)[]) {
    Object.assign(env,credentials);
    delete env[key];
    expect(await read(login)).toMatchObject({status:503,data:null});
  }
  for (const suffix of ['?page=1','?limit=20','?type=0','?token=private','?account='+account])
    expect(await read(login+suffix)).toMatchObject({status:400,data:null});
  expect(fetch).not.toHaveBeenCalled();
});

it('requires live provider authentication and exact SMS ownership without exposing signature or balance',async()=>{
  authFailure=true;
  expect(await read(login)).toMatchObject({status:502,data:null});
  expect(fetch).toHaveBeenCalledTimes(1);
  authFailure=false;
  for (const bad of [()=>success({...info,account:'13800000008'}),()=>success({...info,status:2}),
    ()=>success({status:1}),()=>Response.json({status:401,msg:token}),
    ()=>new Response('{"status":200,"data":{"account":"other","account":"'+account+'","status":1}}'),
    ()=>new Response(null,{status:302,headers:{location:'https://example.invalid'}})]) {
    failure=bad;
    expect(await read(login)).toMatchObject({status:502,data:null});
  }
  failure=()=>success({...info,surp:0,sign:token,sign_status:0});
  expect(await read(login)).toStrictEqual({status:200,msg:'ok',data:{is_login:true}});
});

it('runs the six Admin calls through the real routes and drops late session responses',async()=>{
  const bundle=await build({entryPoints:['../view/admin-ts/src/api/onePassSms.ts'],bundle:true,
    external:['@/utils/request','@/utils/auth'],write:false,platform:'node',format:'cjs'});
  const module={exports:{} as {smsLoginStatus(signal?:AbortSignal):Promise<boolean>;smsAccount():Promise<unknown>;smsRemaining():Promise<number>;
    notificationTemplates(q?:{type:number}):Promise<unknown>;
    smsTemplates(q?:{type:number}):Promise<unknown>;smsApplications():Promise<unknown>}};
  let current='one',malformed=false;
  new Function('module','require',bundle.outputFiles[0].text)(module,(name:string)=>{
    if(name==='@/utils/auth')return {getToken:()=>current};
    expect(name).toBe('@/utils/request');
    return {get:(path:string,opts:{params?:Record<string,string>})=>read('/adminapi'+path+(opts.params?'?'+new URLSearchParams(opts.params):'')),
      getData:async(pending:ReturnType<typeof read>)=>{
        const result=await pending;
        expect(result.status).toBe(200);
        return malformed?{...info}:result.data;
      }};
  });
  const client=module.exports;
  expect(await client.smsLoginStatus()).toBe(true);
  await expect(client.smsLoginStatus(AbortSignal.abort())).rejects.toThrow('请重新登录');
  expect(await client.smsAccount()).toMatchObject({account:'138****0009'});
  expect(await client.smsRemaining()).toBe(4);
  expect(await client.smsTemplates({type:2})).toMatchObject({data:[{templateid:'t_55'}]});
  expect(await client.notificationTemplates({type:2})).toStrictEqual({count:1,page:1,limit:20,
    data:[{...common,temp_id:'t_55',templateid:'t_55',type:'通知'}]});
  expect(await client.smsApplications()).toMatchObject({data:[{id:14}]});
  await expect(client.smsTemplates({type:10})).rejects.toThrow('筛选无效');
  malformed=true;
  await expect(client.smsLoginStatus()).rejects.toThrow('响应无效');
  await expect(client.notificationTemplates()).rejects.toThrow('响应无效');
  await expect(client.smsAccount()).rejects.toThrow('响应无效');
  malformed=false;
  change=async()=>{current='two';};
  await expect(client.smsRemaining()).rejects.toThrow('查询已失效');
  current='one';
  await expect(client.smsLoginStatus()).rejects.toThrow('查询已失效');
});
