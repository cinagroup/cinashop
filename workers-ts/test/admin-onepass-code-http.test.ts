import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemLog, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const root='https://sms.crmeb.net/api/', phone='13800000006', second='13800000005', code='007821';
const paths={serve:'serve/captcha',check:'serve/checkCode',sms:'notify/sms/captcha'};
const grants={serve:'serve_captcha.manage',check:'serve_code_check.manage',sms:'sms_captcha.manage'};
const common=['notification.manage','sms_account.view'], all=[...common,...Object.values(grants)];
const full=all.join(','), division=full+',order.view', other=full+',notification.view';
const without=(key:string)=>all.filter(k=>k!==key).join(',');
const roles=Object.entries(grants).map(([,key],i)=>without(key)+','+(1700+i));
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
type Action=keyof typeof paths;
const actions=Object.keys(paths) as Action[];
const ok=(data:unknown=[])=>Response.json({status:200,data});
const provider=vi.fn<typeof fetch>();
let challenge: string;
const logs=()=>f.db.select().from(systemLog).orderBy(systemLog.id);
const age=(seconds:number)=>f.db.update(systemLog).set({addTime:sql`${systemLog.addTime} - ${seconds}`});
const rules=(value:string)=>f.db.update(systemRole).set({rules:value}).where(eq(systemRole.id,8100));

beforeAll(async()=>{
  vi.stubGlobal('fetch',provider);
  f=await adminLegacyHttp([systemLog],[full,division,other,...all.map(without),...roles]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({divisionId:4}).where(eq(systemAdmin.id,8101));
  for(const [i,key] of actions.entries()) await f.db.insert(systemMenus).values({id:1700+i,type:1,authType:2,access:1,
    methods:'POST',apiUrl:paths[key],uniqueAuth:grants[key]});
},30000);
beforeEach(async()=>{
  provider.mockReset().mockImplementation(async()=>ok());
  await rules(full);
  await f.db.delete(systemLog);
  challenge=crypto.randomUUID();
  Object.assign(f.env,{CRMEB_ONEPASS_ACCOUNT:phone,CRMEB_ONEPASS_SMS_ACCOUNT:phone,CRMEB_ONEPASS_VERIFICATION_PHONES:second});
});
afterAll(async()=>{vi.unstubAllGlobals();await f?.close();});

async function submit(action:Action,options:{role?:string|null;data?:unknown;headers?:Record<string,string>;id?:string}={}) {
  const {role=full,data=action==='check'?{phone,verify_code:code}:{phone},headers={},id=crypto.randomUUID()}=options;
  expect(fetch).toBe(provider);
  const response=await f.request('/adminapi/'+paths[action],role,'POST',typeof data==='string'?data:JSON.stringify(data),
    {'Idempotency-Key':id,'X-Admin-Confirmed':'onepass-code-'+action,...(action==='check'?{'X-Admin-Challenge':challenge}:{}),...headers});
  expect(response.headers.get('cache-control')).toContain('no-store');
  const result=await response.json<{status:number;msg:string;data:unknown}>();
  if(result.status===429) {
    expect(response.status).toBe(429);
    expect(Number(response.headers.get('Retry-After'))).toBeGreaterThan(0);
  }
  expect(JSON.stringify(result, (key,value)=>key==='request_id'?null:value)).not.toMatch(/1380000000|007821|secret/iu);
  return result;
}
const send=()=>submit('serve',{id:challenge});

it.each(actions)('requires separate explicit grants and platform scope for %s',async action=>{
  const path='/adminapi/'+paths[action];
  expect(requiredAdminPermission('POST',path)).toBe(grants[action]);
  for(const method of ['GET','HEAD','PUT','DELETE']) expect(requiredAdminPermission(method,path)).toBeNull();
  if(action==='check') expect((await send()).status).toBe(200);
  provider.mockClear();
  for(const role of [null,'customer',division,without(grants[action]),...common.map(without),roles[actions.indexOf(action)],
    ...(action==='check'?[without(grants.serve)]:[])])
    expect((await submit(action,{role})).status,role??'anonymous').not.toBe(200);
  expect(provider).not.toHaveBeenCalled();
});

it('rejects malformed requests, extra parameters, mismatched confirmations and unconfigured recipients before egress',async()=>{
  for(const key of ['idempotency-key','x-admin-confirmed','x-admin-challenge','x-store-id','x-supplier-id','x-tenant-id',
    'x-admin-id','origin','sec-fetch-site','sec-purpose','x-method-override','content-encoding'])
    expect((await submit('serve',{headers:{[key]:'other'}})).status,key).toBe(400);
  for(const data of [{phone:13800000006},{phone,types:1},{phone:'13800000007'},{phone:' '+phone},
    '{"phone":"13800000006","phone":"13800000006"}']) expect((await submit('serve',{data})).status).toBe(400);
  for(const verify_code of ['12','123456789','0000 ',123456,null])
    expect((await submit('check',{data:{phone,verify_code}})).status).toBe(400);
  expect((await submit('check',{headers:{'X-Admin-Challenge':''}})).status).toBe(400);
  for(const data of ['phone='+phone+'&phone='+phone,'phone=%XX','phone='+phone+'&'])
    expect((await submit('sms',{data,headers:{'Content-Type':'application/x-www-form-urlencoded'}})).status).toBe(400);
  Object.assign(f.env,{CRMEB_ONEPASS_VERIFICATION_PHONES:'*'});
  expect((await send()).status).not.toBe(200);
  expect(await logs()).toEqual([]);
  expect(provider).not.toHaveBeenCalled();
});

it('sends the two pre-login POSTs with the original code digits and never forwards credentials or persists the code',async()=>{
  const before:number[]=[];
  provider.mockImplementation(async()=>{before.push((await logs()).length);return ok();});
  expect(await send()).toEqual({status:200,msg:'发送成功',data:{request_id:challenge,sent:true}});
  expect((await send()).status).toBe(409);
  const id=crypto.randomUUID();
  expect(await submit('check',{id,data:'phone='+phone+'&verify_code='+code,headers:{'Content-Type':'application/x-www-form-urlencoded'}}))
    .toEqual({status:200,msg:'校验成功',data:{request_id:id,verified:true}});
  expect((await submit('check',{id})).status).toBe(409);
  expect((await submit('check')).status).toBe(409);
  expect(before).toEqual([1,3]);
  expect(provider.mock.calls.map(([url,init])=>[String(url),String(init?.body)])).toEqual([
    [root+'user/code','phone='+phone+'&types=0'],[root+'user/code/verify','phone='+phone+'&verify_code='+code]]);
  for(const [,init] of provider.mock.calls) {
    expect(init).toMatchObject({method:'POST',redirect:'manual',cache:'no-store',signal:expect.any(AbortSignal)});
    expect(init?.headers).toBeUndefined();
  }
  expect(await logs()).toHaveLength(4);
  for(const row of await logs()) {
    expect(row.action).toMatch(/^[a-f0-9]{64}:(?:(?:send|sent):serve|(?:check|verified):[a-f0-9-]{36})$/u);
    expect(row.path).toMatch(/^\/onepass\/verification\/[a-f0-9-]{36}$/u);
    expect(JSON.stringify({...row,path:'',action:''})).not.toMatch(/1380000000|007821|secret/iu);
  }
});

it('uses the separate SMS driver and shares cooldown without sharing verification authority',async()=>{
  provider.mockImplementationOnce(async()=>ok({message:'secret'}));
  expect((await submit('sms',{id:challenge})).data).toEqual({request_id:challenge,sent:true});
  const [url,init]=provider.mock.calls[0];
  expect(String(url)).toBe(root+'sms/captcha?phone='+phone);
  expect(init).toMatchObject({method:'GET',redirect:'manual',cache:'no-store'});
  expect(init?.headers).toBeUndefined();
  expect(init?.body).toBeUndefined();
  expect((await submit('check')).status).toBe(409);
  expect((await submit('serve',{role:other})).status).toBe(429);
  expect(provider).toHaveBeenCalledTimes(1);
});

it('binds a challenge to sender, recipient, current channel and expiry, including replacement',async()=>{
  expect((await submit('check')).status).toBe(409);
  expect((await send()).status).toBe(200);
  expect((await submit('check',{role:other})).status).toBe(409);
  expect((await submit('check',{data:{phone:second,verify_code:code}})).status).toBe(409);
  expect((await submit('check',{headers:{'X-Admin-Challenge':crypto.randomUUID()}})).status).toBe(409);
  await age(61);
  expect((await submit('sms')).status).toBe(200);
  expect((await submit('check')).status).toBe(409);
  await age(61);
  challenge=crypto.randomUUID();
  expect((await send()).status).toBe(200);
  await age(301);
  expect((await submit('check')).status).toBe(409);
  expect(provider).toHaveBeenCalledTimes(3);
});

it('never repeats an uncertain send or accepts contradictory provider results',async()=>{
  for(const fail of [()=>ok(false),()=>ok({success:false}),()=>ok({phone:second}),()=>ok({token:'secret'}),
    ()=>Response.json({status:400,msg:'secret'}),()=>new Response('{"status":400,"status":200}'),
    ()=>new Response('x'.repeat(8193)),()=>new Response(null,{status:302}),()=>{throw Error('secret');}]){
    provider.mockClear().mockImplementationOnce(async()=>fail());
    expect((await send()).status).toBe(502);
    expect((await send()).status).toBe(409);
    expect((await submit('sms')).status).toBe(429);
    expect((await submit('check')).status).toBe(409);
    expect(provider).toHaveBeenCalledTimes(1);
    expect(await logs()).toHaveLength(1);
    await f.db.delete(systemLog);
  }
});

it('caps verification attempts even after lost responses and rejects a false verification',async()=>{
  expect((await send()).status).toBe(200);
  provider.mockImplementation(async()=>ok({verified:false}));
  for(let i=0;i<3;i++) {
    expect((await submit('check')).status).toBe(502);
    expect((await submit('check')).status).toBe(429);
    await age(11);
  }
  expect((await submit('check')).status).toBe(429);
  expect(provider).toHaveBeenCalledTimes(4);
});

it('enforces rolling recipient and actor limits across channels',async()=>{
  for(const recipient of [phone,second]){
    for(let i=0;i<5;i++) {
      expect((await submit(i%2?'serve':'sms',{data:{phone:recipient}})).status).toBe(200);
      await age(61);
    }
    expect((await submit('sms',{role:other,data:{phone:recipient}})).status).toBe(429);
  }
  Object.assign(f.env,{CRMEB_ONEPASS_VERIFICATION_PHONES:'13800000007'});
  expect((await submit('serve',{data:{phone:'13800000007'}})).status).toBe(429);
  await age(86401);
  expect((await send()).status).toBe(200);
});

it.each(actions)('rechecks grant after %s and preserves the attempt after revocation',async action=>{
  if(action==='check') expect((await send()).status).toBe(200);
  provider.mockImplementationOnce(async()=>{await rules(without(grants[action]));return ok();});
  expect((await submit(action)).status).not.toBe(200);
  expect(await logs()).toHaveLength(action==='check'?3:1);
});

it('suppresses a racing SMS send while a platform request is in flight',async()=>{
  let enter!:()=>void, resume!:()=>void;
  const waiting=new Promise<void>(done=>{enter=done;}), hold=new Promise<void>(done=>{resume=done;});
  provider.mockImplementationOnce(async()=>{enter();await hold;return ok();});
  const first=send();
  try {
    await Promise.race([waiting,first.then(()=>{throw Error('provider not called');})]);
    expect((await submit('sms')).status).toBe(429);
    expect((await submit('check')).status).toBe(409);
  } finally {resume();}
  expect((await first).status).toBe(200);
  expect(provider).toHaveBeenCalledTimes(1);
});

it.each(['send','sent'])('requires durable %s evidence and denies verification after failed storage',async stage=>{
  await f.db.execute(sql.raw("ALTER TABLE system_log ADD CONSTRAINT fail_record CHECK(action NOT LIKE '%:"+stage+":%')"));
  try {expect((await send()).status).not.toBe(200);}
  finally {await f.db.execute(sql.raw('ALTER TABLE system_log DROP CONSTRAINT fail_record'));}
  expect(provider).toHaveBeenCalledTimes(stage==='send'?0:1);
  expect((await submit('check')).status).toBe(409);
});
