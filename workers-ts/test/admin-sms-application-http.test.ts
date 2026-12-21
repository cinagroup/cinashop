import { eq, sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemLog, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session:vi.fn() }));
vi.mock('@/lib/di',async original=>({...await original<typeof import('@/lib/di')>(),createAdminDatabaseSession:session}));
const notify = '/adminapi/notify/sms/temp', serve = '/adminapi/serve/sms/apply';
const notification = 'sms_template_apply.manage', service = 'serve_sms_apply.manage';
const common = ['notification.manage','sms_application_form.view','sms_applications.view'];
const full = [...common,notification,service].join(','), second = full+',notification.view';
const scoped = full+',order.view', numeric = common.join(',')+',7301,7302';
const partial = common.map(key => full.split(',').filter(k=>k!==key).join(','));
const base = 'https://sms.crmeb.net/api/v2/';
const account = '13800000009', token = 'temporary-token';
const config = { CRMEB_ONEPASS_SMS_ACCOUNT:account, CRMEB_ONEPASS_SMS_ACCESS_KEY:'sms-access',
  CRMEB_ONEPASS_SMS_SECRET_KEY:'sms-secret' };
const draft = {title:'订单进度',content:'订单{$order_id}已发货',type:2};
const body = JSON.stringify(draft);
const ok = (data:unknown)=>Response.json({status:200,msg:'private',data});
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
let key:string;
let ack:()=>Response, profile:()=>Response, change:((stage:string)=>Promise<unknown>)|undefined;
const network = vi.fn<typeof fetch>(async url=>{
  const stage = String(url).slice(base.length);
  await change?.(stage);
  if (stage==='user/login') return ok({access_token:token});
  if (stage==='sms_v2/info') return profile();
  if (stage==='sms_v2/apply') return ack();
  throw Error('unexpected');
});
const logs = ()=>f.db.select().from(systemLog).orderBy(systemLog.id);
const rules = (value:string)=>f.db.update(systemRole).set({rules:value}).where(eq(systemRole.id,8100));

beforeAll(async()=>{
  f=await adminLegacyHttp([systemLog],[full,scoped,second,numeric,...partial,common.join(','),notification,service,
    ...[notification,service].map(k=>[...common,k].join(','))],crypto.randomUUID(),{syntheticWaybill:true});
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({divisionId:1}).where(eq(systemAdmin.id,8101));
  await f.db.insert(systemMenus).values([notify,serve].map((path,i)=>({id:7301+i,methods:'POST',type:1,access:1,
    authType:2,apiUrl:path.slice('/adminapi/'.length),uniqueAuth:i?service:notification})));
},30000);
beforeEach(async()=>{
  await f.db.delete(systemLog);
  await rules(full);
  Object.assign(f.env,config);
  network.mockReset();
  vi.stubGlobal('fetch',network);
  key=crypto.randomUUID();
  change=undefined;
  profile=()=>ok({account,status:1});
  ack=()=>ok([]);
});
afterEach(()=>vi.unstubAllGlobals());
afterAll(async()=>{await f?.close();});

async function send(path=notify, role:string|null=full, raw=body, headers:Record<string,string>={}) {
  expect(globalThis.fetch).toBe(network);
  const response=await f.request(path,role,'POST',raw,{'Idempotency-Key':key,...headers});
  expect(response.headers.get('cache-control')).toContain('no-store');
  const reply=await response.json<{status:number;data:unknown;msg:string}>();
  for (const hidden of [draft.title,draft.content,token,...Object.values(config),'private'])
    expect(JSON.stringify(reply)).not.toContain(hidden);
  return reply;
}

for (const [path,grant,other] of [[notify,notification,service],[serve,service,notification]]) {
  it('requires platform authority and the matching direct grant for '+path, async()=>{
    expect(requiredAdminPermission('POST',path)).toBe(grant);
    for (const role of [null,'customer',scoped,numeric,...partial,grant,common.join(','),[...common,other].join(',')]) {
      const result=await send(path,role);
      expect(result.status,String(role)).not.toBe(200);
      expect(result.data).toBeNull();
    }
    expect(network).not.toHaveBeenCalled();
    expect(await logs()).toEqual([]);
    expect((await send(path,[...common,grant].join(','))).status).toBe(200);
  });
}
it('binds one verified account, one form and one durable receipt across both routes', async()=>{
  change=async stage=>{
    if (stage==='sms_v2/apply') expect((await logs()).map(row=>row.action)).toEqual([expect.stringMatching(/^intent:[0-9a-f]{64}$/u)]);
  };
  const result=await send();
  expect(result).toEqual({status:200,msg:'申请成功',data:{request_id:key,submitted:true}});
  const calls=network.mock.calls;
  expect(calls.map(([url])=>url)).toEqual(['user/login','sms_v2/info','sms_v2/apply'].map(path=>base+path));
  for (const [,init] of calls) expect(init).toMatchObject({method:'POST',redirect:'manual',signal:expect.any(AbortSignal)});
  expect(Object.fromEntries((calls[0][1]?.body as FormData).entries())).toEqual({access_key:'sms-access',secret_key:'sms-secret'});
  expect(calls[1][1]?.body).toBe(JSON.stringify({account}));
  for (const [,init] of calls.slice(1)) expect(new Headers(init?.headers).get('authorization')).toBe('Bearer-'+token);
  const form=new URLSearchParams({...draft,type:'2'}).toString();
  expect(calls[2][1]?.body).toBeInstanceOf(URLSearchParams);
  expect(String(calls[2][1]?.body)).toBe(form);
  expect(await send(serve,full,form,{'content-type':'application/x-www-form-urlencoded'})).toEqual(result);
  const rows=await logs();
  expect(rows).toHaveLength(2);
  expect(rows[1].action).toBe(rows[0].action.replace(/^intent:/u,'accepted:'));
  for (const hidden of [draft.title,draft.content,token,...Object.values(config)]) expect(JSON.stringify(rows)).not.toContain(hidden);
  expect((await send(serve,second)).status).toBe(409);
  expect((await send(notify,full,JSON.stringify({...draft,type:3}))).status).toBe(409);
  key=crypto.randomUUID();
  expect((await send()).status).toBe(409);
  expect(network).toHaveBeenCalledTimes(3);
});
it('rejects ambiguous forms, identities, aliases and oversized bodies before login',async()=>{
  for (const raw of [body.replace('{','{"type":1,'),body.replace('订单进度',' '),body.replace('订单进度','a'.repeat(65)),
    body.replace(draft.content,'x'.repeat(501)),body.replace('订单进度','<b>'),body.replace('2','30'),body.replace('2','true'),
    JSON.stringify({...draft,account}),JSON.stringify({...draft,temp_type:2}),body+' '.repeat(8192)])
    expect((await send(notify,full,raw)).status).not.toBe(200);
  for (const raw of ['title=a&content=b&type=1&type=2','title=%FF&content=b&type=1','title=a&title=b&type=2'])
    expect((await send(serve,full,raw,{'content-type':'application/x-www-form-urlencoded'})).status).toBe(400);
  for (const h of ['Idempotency-Key','x-method-override','x-store-id','origin','sec-fetch-site','content-encoding'])
    expect((await send(notify,full,body,{[h]:'other'})).status).toBe(400);
  expect((await send(serve+'?type=1')).status).toBe(400);
  expect(network).not.toHaveBeenCalled();
  expect(await logs()).toEqual([]);
});
it('never substitutes waybill keys or submits for an inactive or different account',async()=>{
  Object.assign(f.env,{CRMEB_ONEPASS_SMS_ACCOUNT:''});
  expect((await send()).status).not.toBe(200);
  expect(network).not.toHaveBeenCalled();
  Object.assign(f.env,config);
  for(const data of [{status:1},{status:0,account},{status:1,account:'13800000001'}]) {
    profile=()=>ok(data);
    expect((await send()).status).toBe(502);
  }
  expect(network).toHaveBeenCalledTimes(6);
  expect(await logs()).toEqual([]);
});
for (const stage of ['user/login','sms_v2/info','sms_v2/apply']) {
  it('rechecks authority after '+stage,async()=>{
    change=async current=>{if (current===stage) await rules(common.join(','));};
    expect((await send()).status).not.toBe(200);
    expect(network.mock.calls.at(-1)?.[0]).toBe(base+stage);
    expect(await logs()).toHaveLength(stage==='sms_v2/apply'?1:0);
    if (stage==='sms_v2/apply') {
      await rules(full);
      expect((await send(serve)).status).toBe(409);
      expect(network).toHaveBeenCalledTimes(3);
    }
  });
}
for(const phase of ['intent','accepted']) {
  it('rolls back a failed '+phase+' receipt without replaying a remote application',async()=>{
    await f.db.execute(sql.raw("ALTER TABLE system_log ADD CONSTRAINT reject_stage CHECK(action NOT LIKE '"+phase+":%')"));
    try { expect((await send()).status).not.toBe(200); }
    finally { await f.db.execute(sql.raw('ALTER TABLE system_log DROP CONSTRAINT reject_stage')); }
    expect(await logs()).toHaveLength(phase==='intent'?0:1);
    expect(network).toHaveBeenCalledTimes(phase==='intent'?2:3);
    if (phase==='accepted') {
      expect((await send()).status).toBe(409);
      expect(network).toHaveBeenCalledTimes(3);
    }
  });
}
it('holds uncertain outcomes for review without replay or disclosure',async()=>{
  for (const failure of [()=>ok(false),()=>ok({success:false}),()=>ok({account:'other'}),()=>Response.json({status:400,msg:token}),
    ()=>new Response('{"status":400,"status":200}'),()=>new Response('x'.repeat(16385)),()=>{throw Error(token);}]){
    ack=failure;
    expect((await send()).status).toBe(502);
    expect((await send(serve)).status).toBe(409);
    expect(network).toHaveBeenCalledTimes(3);
    expect(await logs()).toHaveLength(1);
    network.mockClear();
    await f.db.delete(systemLog);
  }
});

it('blocks a simultaneous request through the other alias during provider processing',async()=>{
  let release!:()=>void;
  let entered!:()=>void;
  const hold=new Promise<void>(resolve=>{release=resolve;});
  const applying=new Promise<void>(resolve=>{entered=resolve;});
  change=async stage=>{if(stage==='sms_v2/apply'){ entered(); await hold; }};
  const first=send();
  try {
    await Promise.race([applying,first.then(()=>{throw Error('application did not reach the provider');})]);
    expect((await send(serve)).status).toBe(409);
    expect(network).toHaveBeenCalledTimes(3);
  } finally { release(); }
  expect((await first).status).toBe(200);
  expect(await logs()).toHaveLength(2);
});
