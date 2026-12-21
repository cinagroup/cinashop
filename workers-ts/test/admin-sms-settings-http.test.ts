import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemLog, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const root = 'https://sms.crmeb.net/api/v2/', api = '/adminapi/serve/sms/';
const phone = '13800000006', code = '001872', sign = '测试商城', token = 'synthetic-token';
const credentials = { CRMEB_ONEPASS_SMS_ACCOUNT:phone, CRMEB_ONEPASS_SMS_ACCESS_KEY:'synthetic-key',
  CRMEB_ONEPASS_SMS_SECRET_KEY:'synthetic-secret' };
const base = 'notification.manage,sms_account.view';
const open = 'serve_sms_open.manage', modify = 'serve_sms_sign.manage';
const full = [base,open,modify].join(','), division = full + ',order.view', other = full + ',user.view';
const denied = [base,open,modify,base + ',1705,1709',base + ',serve_open.manage',
  'notification.manage,' + open + ',' + modify,'sms_account.view,' + open + ',' + modify];
const ok = (data: unknown) => Response.json({status:200,data,msg:'private'});
const body = JSON.stringify({phone,code,sign}), query = '?sign=' + encodeURIComponent(sign);
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
let id: string, current: string, review: number, hook: ((path: string) => Promise<unknown>) | undefined;
let login:()=>Response, profile:()=>Response, application:()=>Response, ack:()=>Response;
const network = vi.fn<typeof fetch>(async url => {
  const path = String(url).slice(root.length);
  await hook?.(path);
  if (path === 'user/login') return login();
  if (path === 'user/info') return application();
  if (path === 'sms_v2/info') return profile();
  if (path === 'sms_v2/open' || path === 'sms_v2/modify') return ack();
  throw Error('unexpected');
});
const changes = () => network.mock.calls.filter(([url])=>/\/(?:open|modify)$/u.test(String(url)));
const logs = () => f.db.select().from(systemLog).orderBy(systemLog.id);
const rules = (value: string) => f.db.update(systemRole).set({rules:value}).where(eq(systemRole.id,8100));
beforeAll(async()=>{
  vi.stubGlobal('fetch',network);
  f=await adminLegacyHttp([systemLog],[full,division,other,...denied,base+','+open,base+','+modify],crypto.randomUUID(),
    {syntheticWaybill:true});
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({divisionId:1}).where(eq(systemAdmin.id,8101));
  await f.db.insert(systemMenus).values([open,modify].map((uniqueAuth,i)=>({id:i?1709:1705,methods:i?'PUT':'GET',
    type:1,authType:2,access:1,apiUrl:'serve/sms/'+(i?'sign':'open'),uniqueAuth})));
},30000);
beforeEach(async()=>{
  await f.db.delete(systemLog);
  await rules(full);
  Object.assign(f.env,credentials);
  network.mockReset();
  id=crypto.randomUUID();
  hook=undefined;
  current='旧签名';
  review=1;
  login=()=>ok({access_token:token});
  application=()=>ok({account:phone,sms:{open:0}});
  profile=()=>ok({account:phone,status:1,sign:current,sign_status:review});
  ack=()=>{ current='〖'+sign+'〗'; review=0; return ok([]); };
});
afterAll(async()=>{vi.unstubAllGlobals(); await f?.close();});

type Action = 'open' | 'sign';
async function request(kind: Action, role: string|null=full, options: {
  check?:boolean; headers?:Record<string,string>; raw?:string; search?:string;
}={}) {
  expect(fetch).toBe(network);
  const path=api+kind+(options.search??(kind==='open'?query:''));
  const response=await f.request(path,role,kind==='open'?'GET':'PUT',
    kind==='open'?undefined:options.raw??(options.check?JSON.stringify({sign}):body),{
      'Idempotency-Key':id,'X-Admin-Confirmed':'sms-'+kind+(options.check?'-check':''),...options.headers,
    });
  expect(response.headers.get('cache-control')).toContain('no-store');
  const result=await response.json<{status:number;msg:string;data:unknown}>();
  for(const secret of [phone,code,sign,token,'private','synthetic']) expect(JSON.stringify(result)).not.toContain(secret);
  return result;
}

for (const kind of ['open','sign'] as const) {
  const grant=kind==='open'?open:modify, path=api+kind, method=kind==='open'?'GET':'PUT';
  const outbound=kind==='open'?'sms_v2/open':'sms_v2/modify';
  it('requires exact roles, method and explicit confirmation for '+kind,async()=>{
    for(const verb of ['GET','HEAD','POST','PUT','DELETE'])
      expect(requiredAdminPermission(verb,path)).toBe(verb===method?grant:null);
    for(const role of [null,'customer',division,...denied,base+','+(grant===open?modify:open)])
      expect((await request(kind,role)).status,String(role)).not.toBe(200);
    for(const header of ['x-admin-confirmed','idempotency-key','x-supplier-id','x-store-id','x-admin-id','x-merchant-id',
      'x-tenant-id','sec-fetch-site','purpose','origin','x-method-override','content-encoding'])
      expect((await request(kind,full,{headers:{[header]:'other'}})).status,header).toBe(400);
    expect((await request(kind,full,{check:true})).status).toBe(412);
    expect(network).not.toHaveBeenCalled();
    expect(await logs()).toEqual([]);
  });

  it('confirms '+kind+' only after scoped readback and tracks review independently',async()=>{
    const role=base+','+grant;
    hook=async step=>{
      if(step===outbound) expect((await logs()).map(row=>row.action)).toEqual([expect.stringMatching(/^[a-f0-9]{64}:intent:[a-f0-9]{64}$/u)]);
    };
    const accepted=await request(kind,role);
    expect(accepted).toEqual({status:200,msg:'签名审核中',data:{request_id:id,status:1,sign_status:0}});
    expect(network.mock.calls.map(([url])=>url)).toEqual(['user/login',kind==='open'?'user/info':'sms_v2/info',
      outbound,'sms_v2/info'].map(p=>root+p));
    const calls=network.mock.calls;
    for(const [,init] of calls) expect(init).toMatchObject({method:'POST',redirect:'manual',signal:expect.any(AbortSignal)});
    expect(Object.fromEntries((calls[0][1]?.body as FormData).entries())).toStrictEqual({
      access_key:credentials.CRMEB_ONEPASS_SMS_ACCESS_KEY,secret_key:credentials.CRMEB_ONEPASS_SMS_SECRET_KEY});
    for(const [,init] of calls.slice(1)) expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer-'+token);
    expect(calls[2][1]?.body).toBeInstanceOf(URLSearchParams);
    expect(String(calls[2][1]?.body)).toBe(kind==='open'?new URLSearchParams({sign}).toString():
      new URLSearchParams({sign,verify_code:code,phone}).toString());
    expect(calls[3][1]?.body).toBe(JSON.stringify({account:phone}));
    review=1;
    expect(await request(kind,role,{check:true})).toStrictEqual({status:200,msg:'签名已审核通过',
      data:{request_id:id,status:1,sign_status:1}});
    expect((await request(kind,role)).status).toBe(200);
    expect((await request(kind,other)).status).toBe(409);
    expect(changes()).toHaveLength(1);
    const rows=await logs();
    expect(rows).toHaveLength(2);
    expect(rows[1].action).toBe(rows[0].action.replace(':intent:',':verified:'));
    for(const secret of [phone,sign,token,'private','synthetic']) expect(JSON.stringify(rows)).not.toContain(secret);
    expect(rows[0].path).toBe('/onepass/sms/'+id);
  });

  it('does not resend '+kind+' on a lost response, across different keys or via another action',async()=>{
    ack=()=>{throw Error(code);};
    expect((await request(kind)).status).toBe(502);
    expect((await request(kind,full,{check:true})).status).toBe(502);
    const original=id;
    id=crypto.randomUUID();
    expect((await request(kind)).status).toBe(409);
    expect((await request(kind==='open'?'sign':'open')).status).toBe(409);
    id=original;
    current=sign;
    expect((await request(kind,full,{check:true})).status).toBe(200);
    expect(changes()).toHaveLength(1);
    expect(await logs()).toHaveLength(2);
  });
}

it('rejects ambiguous or malformed inputs and missing SMS bindings before login',async()=>{
  expect((await f.request(api+'open'+query,full,'HEAD')).status).toBe(405);
  for (const search of ['','?sign=x','?sign=%FF',query+'&sign=x',query+'&account=other','?sign=%3Cb%3E','?sign='+phone])
    expect((await request('open',full,{search})).status).toBe(400);
  for(const raw of [body.replace('{','{"sign":"other",'),body.replace(phone,'13800000009'),body.replace(code,'123'),
    body.replace('"'+code+'"','123456'),body.replace(sign,'   '),body.replace(sign,'x'.repeat(33)),JSON.stringify({phone,sign,code,account:phone})])
    expect((await request('sign',full,{raw})).status).toBe(400);
  expect((await request('sign',full,{raw:'sign=a&sign=b&code=12345',headers:{'content-type':'application/x-www-form-urlencoded'}})).status).toBe(400);
  expect((await request('sign',full,{search:'?code='+code})).status).toBe(400);
  Object.assign(f.env,{CRMEB_ONEPASS_SMS_SECRET_KEY:''});
  expect((await request('sign')).status).toBe(503);
  expect(network).not.toHaveBeenCalled();
});

it('accepts an encoded form preserving a leading-zero code and refuses stale target changes',async()=>{
  const raw=new URLSearchParams({phone,sign,code}).toString();
  expect((await request('sign',full,{raw,headers:{'content-type':'application/x-www-form-urlencoded'}})).status).toBe(200);
  expect(String(changes()[0][1]?.body)).toContain('verify_code='+code);
  expect((await request('sign',full,{raw:body.replace(sign,'别的签名')})).status).toBe(409);
  expect((await request('sign',full,{raw:body.replace(phone,'13800000009')})).status).toBe(400);
  expect((await request('open')).status).toBe(409);
  expect(changes()).toHaveLength(1);
});

it('does not open for a conflicting identity, overwrite another pending sign, or resubmit an active sign',async()=>{
  for(const data of [{account:'other',sms:{open:0}},{account:phone,sms:{open:'0'}},
    {account:phone,phone:'other',sms:{open:0}},{account:phone,sms:{open:0,account:'other'}}]){
    application=()=>ok(data);
    expect((await request('open')).status).toBe(502);
  }
  application=()=>ok({account:phone,sms:{open:1}});
  expect((await request('open')).status).toBe(409);
  review=0;
  expect((await request('sign')).status).toBe(409);
  current='【'+sign+'】';
  expect((await request('open')).status).toBe(200);
  expect(changes()).toHaveLength(0);
});

it('holds malformed acknowledgements and unverifiable readbacks for review',async()=>{
  for(const failure of [()=>ok(false),()=>ok({success:false}),()=>ok({account:'other'}),()=>ok({sign:'other'}),
    ()=>Response.json({status:400,msg:code}),()=>new Response('{"status":200,"status":200}'),
    ()=>new Response('x'.repeat(16385)),()=>ok([]),()=>{current=sign;review=5;return ok([]);}]){
    current='旧签名';review=1;ack=failure;
    expect((await request('sign')).status).toBe(502);
    expect(await logs()).toHaveLength(1);
    await f.db.delete(systemLog);
  }
});

it.each(['user/login','user/info','sms_v2/open','sms_v2/info'])('checks for role loss during %s',async stage=>{
  hook=async path=>{if(path===stage) await rules(base);};
  expect((await request('open')).status).not.toBe(200);
  const sent=stage.startsWith('sms_v2');
  expect(changes()).toHaveLength(sent?1:0);
  expect(await logs()).toHaveLength(sent?1:0);
});

it.each(['intent','verified'])('rolls back a failed %s receipt and never repeats a submitted OTP',async phase=>{
  await f.db.execute(sql.raw("ALTER TABLE system_log ADD CONSTRAINT reject_sms CHECK(action NOT LIKE '%:"+phase+":%')"));
  try { expect((await request('sign')).status).not.toBe(200); }
  finally { await f.db.execute(sql.raw('ALTER TABLE system_log DROP CONSTRAINT reject_sms')); }
  expect(changes()).toHaveLength(phase==='intent'?0:1);
  expect(await logs()).toHaveLength(phase==='intent'?0:1);
  expect((await request('sign')).status).toBe(200);
  expect(changes()).toHaveLength(1);
});

it('serializes opening and signature modification on the same account',async()=>{
  let enter!:()=>void, resume!:()=>void;
  const sent=new Promise<void>(resolve=>{enter=resolve;});
  const pause=new Promise<void>(resolve=>{resume=resolve;});
  hook=async path=>{if(path==='sms_v2/modify'){enter();await pause;}};
  const first=request('sign');
  try {
    await Promise.race([sent,first.then(()=>{throw Error('did not submit');})]);
    const original=id;
    id=crypto.randomUUID();
    expect((await request('open')).status).toBe(409);
    id=original;
  } finally { resume(); }
  expect((await first).status).toBe(200);
  expect(changes()).toHaveLength(1);
});

it('requires active SMS ownership on every read and never exposes credentials or codes',async()=>{
  for (const bad of [()=>ok({access_token:token,account:'other'}),()=>ok({access_token:token,access_key:'other'}),
    ()=>ok({access_token:'bad token'}),()=>Response.redirect('https://example.invalid/',302)]){
    login=bad;
    network.mockClear();
    expect((await request('sign')).status).toBe(502);
    expect(network).toHaveBeenCalledTimes(1);
  }
  login=()=>ok({access_token:token});
  const active={status:1,account:phone,sign:'旧签名',sign_status:1};
  for (const bad of [{status:0},{sign_status:'1'},{account:'other'},{phone:'other'},{access_key:'other'}]){
    profile=()=>ok({...active,...bad});
    expect((await request('sign')).status).toBe(502);
  }
  expect(changes()).toHaveLength(0);
  expect(await logs()).toEqual([]);
  profile=()=>ok({...active,account:current===sign?'other':phone,sign:current});
  ack=()=>{current=sign;return ok(true);};
  expect((await request('sign')).status).toBe(502);
  expect(changes()).toHaveLength(1);
  expect(await logs()).toHaveLength(1);
});
