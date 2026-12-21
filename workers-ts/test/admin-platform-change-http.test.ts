import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemLog, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({session:vi.fn()}));
vi.mock('@/lib/di',async orig=>({...await orig<typeof import('@/lib/di')>(),createAdminDatabaseSession:session}));
const path='/adminapi/serve/login', grant='serve_login.manage', api='https://sms.crmeb.net/api/user/';
const changes=['phone','password'] as const;
type Change=typeof changes[number];
const all=[grant,'serve_captcha.manage','serve_phone.manage','serve_password.manage','express.manage','waybill.manage','notification.manage','sms_account.view','serve_account.view'];
const full=all.join(','), division=full+',order.view';
const without=(key:string)=>all.filter(k=>k!==key).join(',');
const numeric=without('serve_password.manage')+',1725', numericPhone=without('serve_phone.manage')+',1727';
const account='13800000006', secret='20fb'.repeat(8), token='synthetic-token', phone='13800000007';
const quota={num:4,surp:2,open:1};
const profile={account,phone,consume:'9.99',sms:{...quota,sign:'测试商城'},query:quota,copy:quota,dump:quota,secret,token};
const next='13800000008',password='d4ba'.repeat(8),otp='007821';
let challenge:string,request:string;
let f:Awaited<ReturnType<typeof adminLegacyHttp>>, id:string;
const ok=(data:unknown)=>Response.json({status:200,data,msg:'private'});
let hook:((stage:string)=>Promise<unknown>)|undefined;
const provider=vi.fn<typeof fetch>();
const logs=()=>f.db.select().from(systemLog).orderBy(systemLog.id);
const rules=(value:string)=>f.db.update(systemRole).set({rules:value}).where(eq(systemRole.id,8100));
beforeAll(async()=>{
  vi.stubGlobal('fetch',provider);
  f=await adminLegacyHttp([systemLog],[full,division,numeric,numericPhone,...all.map(without)]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({divisionId:4}).where(eq(systemAdmin.id,8101));
  for(const kind of changes) await f.db.insert(systemMenus).values({id:kind==='password'?1725:1727,type:1,authType:2,access:1,methods:'POST',apiUrl:'serve/'+(kind==='phone'?'update_phone':'modify'),uniqueAuth:'serve_'+kind+'.manage'});
},30000);
beforeEach(async()=>{
  hook=undefined;
  challenge=crypto.randomUUID();
  request=crypto.randomUUID();
  provider.mockReset().mockImplementation(async target=>{
    await hook?.(String(target).slice(api.length));
    if(target===api+'login') return ok({access_token:token});
    if(target===api+'info') return ok(profile);
    if(target===api+'code')return ok([]);
    if(target===api+'modify/phone' || target===api+'modify')return ok({account,updated:true});
    throw Error('unexpected outbound action');
  });
  await rules(full);
  await f.db.delete(systemLog);
  id=crypto.randomUUID();
  Object.assign(f.env,{CRMEB_ONEPASS_ACCOUNT:account,CRMEB_ONEPASS_LEGACY_LOGIN_SECRET:secret,
    CRMEB_ONEPASS_NEXT_PHONE:next,CRMEB_ONEPASS_BOUND_PHONE:phone,
    CRMEB_ONEPASS_VERIFICATION_PHONES:phone+','+next,CRMEB_ONEPASS_NEXT_PASSWORD_DIGEST:password,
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


const url=(kind:Change)=>'/adminapi/serve/'+(kind==='phone'?'update_phone':'modify');
const recipient=(kind:Change)=>kind==='phone'?next:phone;
const writes=()=>provider.mock.calls.filter(([url])=>String(url).startsWith(api+'modify'));
async function prepare(kind:Change) {
  expect((await call()).status).toBe(200);
  const response=await f.request('/adminapi/serve/captcha',full,'POST',JSON.stringify({phone:recipient(kind)}),
    {'X-Admin-Confirmed':'onepass-code-serve','Idempotency-Key':challenge});
  expect(await response.json()).toMatchObject({status:200,data:{sent:true,request_id:challenge}});
  provider.mockClear();
}
async function change(kind:Change,options:{data?:unknown;role?:string|null;headers?:Record<string,string>;check?:boolean}={}) {
  const {role=full,check=false,data=check?{}:{account,phone:recipient(kind),verify_code:otp},headers={}}=options;
  expect(fetch).toBe(provider);
  const response=await f.request(url(kind),role,'POST',typeof data==='string'?data:JSON.stringify(data),{
    'Idempotency-Key':request,'X-Admin-Confirmed':'serve-'+kind+(check?'-check':''),
    ...(!check?{'X-Admin-Challenge':challenge}:{}),...headers,
  });
  expect(response.headers.get('cache-control')).toContain('no-store');
  const result=await response.json<{status:number;data:unknown}>();
  expect(JSON.stringify(result)).not.toMatch(/1380000000|d4bad4ba|20fb20fb|synthetic|\b007821\b/u);
  return result;
}
it.each(changes)('requires independent live %s authority and same-origin confirmation before provider access',async kind=>{
  const key='serve_'+kind+'.manage';
  expect(requiredAdminPermission('POST',url(kind))).toBe(key);
  expect(requiredAdminPermission('GET',url(kind))).toBeNull();
  await prepare(kind);
  for(const role of [null,'customer',division,kind==='phone'?numericPhone:numeric,
    ...all.filter(k=>!k.startsWith('serve_phone.')&&!k.startsWith('serve_password.')||k===key).map(without)])
    expect((await change(kind,{role})).status,role??'anonymous').not.toBe(200);
  for(const h of ['idempotency-key','x-admin-challenge','x-admin-confirmed','origin','sec-fetch-site','purpose',
    'x-admin-id','x-store-id','x-supplier-id','x-division-id','x-method-override','content-encoding'])
    expect((await change(kind,{headers:{[h]:'other'}})).status).toBe(400);
  for(const patch of [{account:'other'},{password},{phone:account},{verify_code:123456},{verify_code:' 1234'},{secret}])
    expect((await change(kind,{data:{account,phone:recipient(kind),verify_code:otp,...patch}})).status).toBe(400);
  expect((await change(kind,{headers:{'X-Admin-Challenge':crypto.randomUUID()}})).status).toBe(409);
  expect(provider).not.toHaveBeenCalled();
});
it.each(changes)('submits only the %s protocol fields, logs out, and checks receipt without another write',async kind=>{
  await prepare(kind);
  const other=kind==='phone'?'password':'phone';
  expect((await change(other)).status).toBe(409);
  const result=await change(kind);
  expect(result).toMatchObject({status:200,data:{operation:kind,accepted:true,request_id:request}});
  expect(writes()).toHaveLength(1);
  const [[target,init]]=writes();
  expect(target).toBe(api+(kind==='phone'?'modify/phone':'modify'));
  expect(init).toMatchObject({cache:'no-store',method:'POST',redirect:'manual'});
  expect(init?.headers).toEqual(kind==='phone'?{Authorization:'Bearer-'+token}:{});
  expect(Object.fromEntries(init?.body as URLSearchParams)).toEqual({account,phone:recipient(kind),verify_code:otp,
    ...(kind==='password'?{password}:{})});
  expect(await change(kind,{check:true})).toEqual(result);
  expect((await change(other,{check:true})).status).toBe(409);
  expect((await call({info:true})).status).toBe(412);
  const history=await logs();
  expect(history.at(-1)?.action).toMatch(/^accepted:/u);
  expect(JSON.stringify(history)).not.toMatch(/1380000000|d4bad4ba|20fb20fb|synthetic|\b007821\b/u);
  id=crypto.randomUUID();
  expect((await call()).status).toBe(200);
  request=crypto.randomUUID();
  expect((await change(kind)).status).toBe(409);
  expect(writes()).toHaveLength(1);
});
it.each(['timeout','wrong','failed','revoke','commit'])('retains a pending change and refuses login on %s',async failure=>{
  await prepare('phone');
  hook=async stage=>{
    if(stage!=='modify/phone')return;
    if(failure==='timeout')throw Error(token);
    if(failure==='revoke')await rules(without('serve_phone.manage'));
    if(failure==='commit')await f.db.execute(sql.raw("ALTER TABLE system_log ADD CONSTRAINT fail_receipt CHECK(action NOT LIKE 'accepted:%')"));
  };
  if(failure==='wrong'||failure==='failed') provider.mockResolvedValueOnce(ok({access_token:token})).mockResolvedValueOnce(ok(profile))
    .mockResolvedValueOnce(ok(failure==='wrong'?{account:'other'}:{updated:false}));
  try {expect((await change('phone')).status).not.toBe(200);}
  finally {
    await rules(full);
    if(failure==='commit')await f.db.execute(sql.raw('ALTER TABLE system_log DROP CONSTRAINT fail_receipt'));
  }
  expect((await logs()).at(-1)?.action).toMatch(/^pending:phone:/u);
  id=crypto.randomUUID();
  expect((await call()).status).toBe(409);
  expect((await change('phone',{check:true})).status).toBe(409);
  expect((await change('phone')).status).toBe(409);
  expect(writes()).toHaveLength(1);
});
it.each(['mismatch','expired','claim','lostRole'])('rejects before any external credential change on %s',async failure=>{
  await prepare('password');
  if(failure==='mismatch')provider.mockResolvedValueOnce(ok({access_token:token})).mockResolvedValueOnce(ok({...profile,phone:next}));
  if(failure==='expired')await f.db.update(systemLog).set({addTime:sql`${systemLog.addTime} - 300`});
  if(failure==='lostRole')hook=async stage=>{if(stage==='info')await rules(without('serve_password.manage'));};
  if(failure==='claim')await f.db.execute(sql.raw("ALTER TABLE system_log ADD CONSTRAINT fail_claim CHECK(action NOT LIKE 'pending:%')"));
  try {expect((await change('password')).status).not.toBe(200);}
  finally {if(failure==='claim')await f.db.execute(sql.raw('ALTER TABLE system_log DROP CONSTRAINT fail_claim'));}
  expect(writes()).toHaveLength(0);
  expect(await logs()).toHaveLength(3);
});
