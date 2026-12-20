import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemLog, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({session:vi.fn()}));
vi.mock('@/lib/di',async orig=>({...await orig<typeof import('@/lib/di')>(),createAdminDatabaseSession:session}));
const path='/adminapi/serve/login', grant='serve_login.manage', api='https://sms.crmeb.net/api/user/';
const all=[grant,'express.manage','waybill.manage','notification.manage','sms_account.view','serve_account.view'];
const full=all.join(','), division=full+',order.view';
const without=(key:string)=>all.filter(k=>k!==key).join(',');
const numeric=without(grant)+',1689';
const account='13800000006', secret='20fb'.repeat(8), token='synthetic-token', phone='13800000007';
const quota={num:4,surp:2,open:1};
const profile={account,phone,consume:'9.99',sms:{...quota,sign:'测试商城'},query:quota,copy:quota,dump:quota,secret,token};
let f:Awaited<ReturnType<typeof adminLegacyHttp>>, id:string;
const ok=(data:unknown)=>Response.json({status:200,data,msg:'private'});
let hook:((stage:string)=>Promise<unknown>)|undefined;
const provider=vi.fn<typeof fetch>();
const logs=()=>f.db.select().from(systemLog).orderBy(systemLog.id);
const rules=(value:string)=>f.db.update(systemRole).set({rules:value}).where(eq(systemRole.id,8100));
beforeAll(async()=>{
  vi.stubGlobal('fetch',provider);
  f=await adminLegacyHttp([systemLog],[full,division,numeric,...all.map(without)]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({divisionId:4}).where(eq(systemAdmin.id,8101));
  await f.db.insert(systemMenus).values({id:1689,type:1,authType:2,access:1,methods:'POST',apiUrl:'serve/login',uniqueAuth:grant});
},30000);
beforeEach(async()=>{
  hook=undefined;
  provider.mockReset().mockImplementation(async target=>{
    await hook?.(String(target).slice(api.length));
    if(target===api+'login') return ok({access_token:token});
    if(target===api+'info') return ok(profile);
    throw Error('unexpected outbound action');
  });
  await rules(full);
  await f.db.delete(systemLog);
  id=crypto.randomUUID();
  Object.assign(f.env,{CRMEB_ONEPASS_ACCOUNT:account,CRMEB_ONEPASS_LEGACY_LOGIN_SECRET:secret,
    CRMEB_ONEPASS_SMS_ACCESS_KEY:'sms-key',CRMEB_ONEPASS_SMS_SECRET_KEY:'sms-secret'});
  Reflect.deleteProperty(f.env,'CRMEB_ONEPASS_ACCESS_KEY');
  Reflect.deleteProperty(f.env,'CRMEB_ONEPASS_SECRET_KEY');
});
afterAll(async()=>{vi.unstubAllGlobals();await f?.close();});

async function call(options:{data?:unknown;role?:string|null;headers?:Record<string,string>;info?:boolean}={}) {
  const {role=full,info=false,data={account},headers={}}=options;
  expect(fetch).toBe(provider);
  const response=info ? await f.request('/adminapi/serve/info',role) :
    await f.request(path,role,'POST',typeof data==='string'?data:JSON.stringify(data),{
      'Idempotency-Key':id,'X-Admin-Confirmed':'serve-login',...headers,
    });
  expect(response.headers.get('cache-control')).toContain('no-store');
  const result=await response.json<{status:number;data:unknown}>();
  expect(JSON.stringify(result)).not.toMatch(/synthetic|1380000000|private|20fb20fb/u);
  return result;
}

it('requires independent platform grants and rejects caller credentials, overrides and v2 downgrades',async()=>{
  expect(requiredAdminPermission('POST',path)).toBe(grant);
  expect(requiredAdminPermission('GET',path)).toBeNull();
  for (const role of [null,'customer',division,numeric,...all.map(without)])
    expect((await call({role})).status,role??'anonymous').not.toBe(200);
  for (const key of ['idempotency-key','x-admin-challenge','x-admin-confirmed','origin','sec-fetch-site','purpose',
    'x-admin-id','x-store-id','x-supplier-id','x-division-id','x-method-override','content-encoding'])
    expect((await call({headers:{[key]:'other'}})).status).toBe(400);
  for(const data of [{account:'other'},{account,password:'secret'},{account,secret},{account,phone},
    '{"account":"abc","account":"abc"}'])expect((await call({data})).status).toBe(400);
  Object.assign(f.env,{CRMEB_ONEPASS_ACCESS_KEY:'configured-v2'});
  expect((await call()).status).not.toBe(200);
  expect((await call({info:true})).status).not.toBe(200);
  expect(provider).not.toHaveBeenCalled();
  expect(await logs()).toEqual([]);
});

it('checks owner, persists login for the platform directory, and invalidates bindings after a secret change',async()=>{
  expect((await call({info:true})).status).toBe(412);
  expect(provider).not.toHaveBeenCalled();
  expect(await call()).toMatchObject({status:200,data:{request_id:id,is_login:true}});
  expect((await call()).status).toBe(409);
  expect(provider).toHaveBeenCalledTimes(2);
  const [[first,login],[second,info]]=provider.mock.calls;
  expect([first,second]).toEqual([api+'login',api+'info']);
  expect(login).toMatchObject({method:'POST',cache:'no-store',redirect:'manual',headers:{}});
  expect(Object.fromEntries(login?.body as URLSearchParams)).toEqual({account,secret});
  expect(info?.headers).toEqual({Authorization:'Bearer-'+token});
  const result=await call({info:true,role:without(grant)});
  expect(result.data).toMatchObject({account:'138****0006',phone:'138****0007',consume:'9.99',sms:profile.sms});
  expect(provider).toHaveBeenCalledTimes(4);
  const history=await logs();
  expect(history).toHaveLength(1);
  expect(JSON.stringify(history)).not.toMatch(/synthetic|1380000000|20fb20fb/u);
  Object.assign(f.env,{CRMEB_ONEPASS_LEGACY_LOGIN_SECRET:'dbce'.repeat(8)});
  expect((await call({info:true})).status).toBe(412);
  expect(provider).toHaveBeenCalledTimes(4);
});
it.each(['login','info'])('checks authority after %s before proceeding',async stage=>{
  hook=async name=>{if(name===stage) await rules(without(grant));};
  expect((await call()).status).not.toBe(200);
  expect(provider).toHaveBeenCalledTimes(stage==='login'?1:2);
  expect(await logs()).toEqual([]);
});
it.each(['wrong','missing','redirect','duplicate','echo','audit'])('does not establish a connection after %s',async failure=>{
  if(failure==='wrong') provider.mockResolvedValueOnce(ok({account:'other',access_token:token}));
  if(failure==='missing') provider.mockResolvedValueOnce(ok({account}));
  if(failure==='redirect') provider.mockResolvedValueOnce(new Response(null,{status:302}));
  if(failure==='duplicate') provider.mockResolvedValueOnce(new Response('{"status":400,"status":200}'));
  if(failure==='echo') provider.mockResolvedValueOnce(ok({access_token:token})).mockResolvedValueOnce(ok({...profile,sms:{...quota,sign:token}}));
  if(failure==='audit') await f.db.execute(sql.raw("ALTER TABLE system_log ADD CONSTRAINT fail_login CHECK(type!='onepass_login')"));
  try {expect((await call()).status).not.toBe(200);}
  finally {if(failure==='audit')await f.db.execute(sql.raw('ALTER TABLE system_log DROP CONSTRAINT fail_login'));}
  expect(await logs()).toEqual([]);
  expect((await call({info:true})).status).toBe(412);
});

it('discards an in-flight old profile if another login commits before it returns',async()=>{
  expect((await call()).status).toBe(200);
  hook=async stage=>{
    if(stage!=='info') return;
    hook=undefined;
    id=crypto.randomUUID();
    expect((await call()).status).toBe(200);
  };
  const result=await call({info:true});
  expect(result.status).toBe(409);
  expect(result.data).toBeNull();
  expect(await logs()).toHaveLength(2);
});
