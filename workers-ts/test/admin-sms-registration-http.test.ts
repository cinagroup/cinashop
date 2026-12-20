import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemLog, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({session:vi.fn()}));
vi.mock('@/lib/di',async orig=>({...await orig<typeof import('@/lib/di')>(),createAdminDatabaseSession:session}));
const path='/adminapi/notify/sms/register', grant='sms_register.manage', api='https://sms.crmeb.net/api/sms/';
const all=[grant,'sms_captcha.manage','notification.manage','sms_account.view'];
const full=all.join(','), division=full+',order.view', other=full+',user.view';
const without=(key:string)=>all.filter(k=>k!==key).join(',');
const numeric=without(grant)+',1301';
const account='reg-example',password='20fb'.repeat(8),phone='13800000006',url='https://shop.example.com';
const input={account,phone,url,sign:'测试平台',code:'007821'};
let f:Awaited<ReturnType<typeof adminLegacyHttp>>, challenge:string, id:string;
const ok=(data:unknown=[])=>Response.json({status:200,data,msg:'private'});
const provider=vi.fn<typeof fetch>();
const logs=()=>f.db.select().from(systemLog).orderBy(systemLog.id);
const rules=(value:string)=>f.db.update(systemRole).set({rules:value}).where(eq(systemRole.id,8100));
beforeAll(async()=>{
  vi.stubGlobal('fetch',provider);
  f=await adminLegacyHttp([systemLog],[full,division,other,numeric,...all.map(without)]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({divisionId:4}).where(eq(systemAdmin.id,8101));
  await f.db.insert(systemMenus).values({id:1301,type:1,authType:2,access:1,methods:'POST',apiUrl:'notify/sms/register',uniqueAuth:grant});
},30000);
beforeEach(async()=>{
  provider.mockReset().mockImplementation(async()=>ok());
  await rules(full);
  await f.db.delete(systemLog);
  id=crypto.randomUUID();
  challenge=crypto.randomUUID();
  Object.assign(f.env,{CRMEB_LEGACY_SMS_ACCOUNT:account,CRMEB_LEGACY_SMS_REGISTRATION_PASSWORD_DIGEST:password,
    CRMEB_LEGACY_SMS_WIRE_TOKEN:'faea'.repeat(8),CRMEB_LEGACY_SMS_REGISTRATION_PHONE:phone,
    CRMEB_LEGACY_SMS_REGISTRATION_ORIGIN:url,CRMEB_ONEPASS_VERIFICATION_PHONES:phone});
});
afterAll(async()=>{vi.unstubAllGlobals();await f?.close();});

async function send() {
  const response=await f.request('/adminapi/notify/sms/captcha',full,'POST',JSON.stringify({phone}),
    {'X-Admin-Confirmed':'onepass-code-sms','Idempotency-Key':challenge});
  expect(await response.json()).toMatchObject({status:200,data:{sent:true,request_id:challenge}});
  expect(provider.mock.calls.at(-1)?.[0]?.toString()).toBe(api+'captcha?phone='+phone);
  provider.mockClear();
}
async function submit(options:{data?:unknown;role?:string|null;headers?:Record<string,string>;check?:boolean}={}) {
  const {role=full,check=false,data=check?{}:input,headers={}}=options;
  expect(fetch).toBe(provider);
  const response=await f.request(path,role,'POST',typeof data==='string'?data:JSON.stringify(data),{
    'Idempotency-Key':id,'X-Admin-Confirmed':check?'sms-register-check':'sms-register',
    ...(!check?{'X-Admin-Challenge':challenge}:{}),...headers,
  });
  expect(response.headers.get('cache-control')).toContain('no-store');
  const result=await response.json<{status:number;data:unknown}>();
  expect(JSON.stringify(result)).not.toMatch(/reg-example|13800000006|shop\.example|测试平台|private|20fb20fb|\b007821\b/u);
  return result;
}
it('requires live dedicated authority even when a numeric menu or verification permissions exist',async()=>{
  expect(requiredAdminPermission('POST',path)).toBe(grant);
  expect(requiredAdminPermission('GET',path)).toBeNull();
  await send();
  for (const role of [null,'customer',division,numeric,...all.map(without)])
    expect((await submit({role})).status,role??'anonymous').not.toBe(200);
  expect(provider).not.toHaveBeenCalled();
  expect(await logs()).toHaveLength(2);
});
it('restricts account, phone and domain, disallows secrets, site overrides, duplicates and missing confirmations',async()=>{
  await send();
  for (const key of ['idempotency-key','x-admin-challenge','x-admin-confirmed','origin','sec-fetch-site','purpose',
    'x-admin-id','x-store-id','x-supplier-id','x-division-id','x-method-override','content-encoding'])
    expect((await submit({headers:{[key]:'other'}})).status).toBe(400);
  for(const patch of [{account:'other'},{password},{phone:'13800000007'},{url:url+'.example'},{url:url+'/'},
    {code:123456},{code:'007821 '},{sign:'九个字以上不能注册'},{sign:'<a>'},{sign:'1234'},{sms_token:'test'}])
    expect((await submit({data:{...input,...patch}})).status).toBe(400);
  expect((await submit({data:'{"account":"abc","account":"abc"}'})).status).toBe(400);
  expect((await submit({check:true,data:input})).status).toBe(400);
  Reflect.deleteProperty(f.env,'CRMEB_LEGACY_SMS_REGISTRATION_PASSWORD_DIGEST');
  expect((await submit()).status).not.toBe(200);
  expect(provider).not.toHaveBeenCalled();
});
it('binds registration to the latest acknowledged SMS code of this actor for five minutes',async()=>{
  expect((await submit()).status).toBe(409);
  await send();
  expect((await submit({role:other})).status).toBe(409);
  expect((await submit({headers:{'X-Admin-Challenge':crypto.randomUUID()}})).status).toBe(409);
  await f.db.update(systemLog).set({addTime:sql`${systemLog.addTime} - 300`});
  expect((await submit()).status).toBe(409);
  expect(provider).not.toHaveBeenCalled();
});
it('claims first, sends only the six driver fields once and checks committed registration without an OTP',async()=>{
  await send();
  provider.mockImplementationOnce(async()=>{
    expect((await logs()).at(-1)?.action).toMatch(/:pending$/u);
    expect((await submit()).status).toBe(409);
    return ok({registered:true,account,phone,url,sign:input.sign});
  });
  const result=await submit();
  expect(result).toMatchObject({status:200,data:{registered:true,request_id:id}});
  expect(await submit({check:true})).toEqual(result);
  expect((await submit({check:true,role:other})).status).toBe(409);
  expect((await submit()).status).toBe(409);
  expect((await submit({headers:{'Idempotency-Key':crypto.randomUUID()}})).status).toBe(409);
  expect(provider).toHaveBeenCalledTimes(1);
  const [target,init]=provider.mock.calls[0];
  expect(target).toBe(api+'register');
  expect(init).toMatchObject({method:'POST',cache:'no-store',redirect:'manual'});
  expect(init?.headers).toBeUndefined();
  expect(Object.fromEntries((init?.body as FormData).entries())).toEqual({...input,password});
  const history=await logs();
  expect(history).toHaveLength(4);
  expect(JSON.stringify(history)).not.toMatch(/reg-example|13800000006|shop\.example|测试平台|20fb20fb|\b007821\b|faeafaea/u);
});
it.each(['timeout','redirect','wrong','rejected','duplicate','permission','receipt'])('preserves unresolved intent after %s',async failure=>{
  await send();
  provider.mockImplementationOnce(async()=>{
    if(failure==='timeout') throw Error(password);
    if(failure==='redirect') return new Response(null,{status:302});
    if(failure==='wrong') return ok({account:'other'});
    if(failure==='rejected') return ok({registered:false});
    if(failure==='duplicate') return new Response('{"status":400,"status":200}');
    if(failure==='permission') await rules(without(grant));
    if(failure==='receipt') await f.db.execute(sql.raw("ALTER TABLE system_log ADD CONSTRAINT fail_sms CHECK(action NOT LIKE '%:accepted')"));
    return ok();
  });
  try {expect((await submit()).status).not.toBe(200);}
  finally {
    await rules(full);
    if(failure==='receipt') await f.db.execute(sql.raw('ALTER TABLE system_log DROP CONSTRAINT fail_sms'));
  }
  expect((await submit({check:true})).status).toBe(409);
  expect((await submit()).status).toBe(409);
  expect((await logs()).at(-1)?.action).toMatch(/:pending$/u);
  expect(provider).toHaveBeenCalledTimes(1);
});
