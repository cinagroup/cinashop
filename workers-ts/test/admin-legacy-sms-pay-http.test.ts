import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemLog, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(()=>({session:vi.fn()}));
vi.mock('@/lib/di',async original=>({...await original<typeof import('@/lib/di')>(),createAdminDatabaseSession:session}));
const path = '/adminapi/notify/sms/pay_code', grant = 'sms_pay_code.manage';
const required = [grant,'sms_price.view','sms_account.view','notification.manage'];
const full = required.join(','), division = full+',order.view', numeric = full.replace(grant,'1702'), other = full+',product.view';
const missing = required.map(k=>required.filter(x=>x!==k).join(','));
const account = '13800000001', token = 'a'.repeat(32), origin = 'https://worker.example.test';
const root = 'https://sms.crmeb.net/api/sms/', code_url = 'https://sms.crmeb.net/qr/opaque.png';
const body = {mealId:7,price:'10.50',payType:'weixin'}, quote = {id:7,num:300,price:'10.50'};
const now = ()=>Math.floor(Date.now()/1000);
let f:Awaited<ReturnType<typeof adminLegacyHttp>>, result:Record<string,unknown>, row:typeof quote;
let hook:()=>Promise<unknown>, id:string;
const remote = vi.fn<typeof fetch>();
const log = ()=>f.db.select().from(systemLog).orderBy(systemLog.id);
const calls = ()=>remote.mock.calls.filter(([url])=>url===root+'mealpay');
const form = {'Content-Type':'application/x-www-form-urlencoded; charset=utf-8'};
beforeAll(async ()=>{
  vi.stubGlobal('fetch',remote);
  f = await adminLegacyHttp([systemLog],[full,division,numeric,other,...missing]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({divisionId:2}).where(eq(systemAdmin.id,8101));
  await f.db.insert(systemMenus).values({id:1702,type:1,authType:2,access:1,methods:'POST',apiUrl:'notify/sms/pay_code',uniqueAuth:grant});
},30000);
beforeEach(async ()=>{
  await f.db.delete(systemLog);
  await f.db.update(systemRole).set({rules:full}).where(eq(systemRole.id,8100));
  Object.assign(f.env,{CRMEB_LEGACY_SMS_ACCOUNT:account,CRMEB_LEGACY_SMS_WIRE_TOKEN:token,CRMEB_LEGACY_SMS_NOTIFY_ORIGIN:origin});
  id = crypto.randomUUID();
  row = quote;
  result = {code_url,invalid:now()+300,order_id:'ord-1',internal:token};
  hook = async ()=>{};
  remote.mockReset().mockImplementation(async url=>{
    if (url===root+'meal?page=1&limit=20') return Response.json({status:200,data:{count:1,data:[row]}});
    if (url===root+'mealpay') {
      await hook();
      return Response.json({status:200,data:result});
    }
    throw Error('unexpected request');
  });
});
afterAll(async ()=>{vi.unstubAllGlobals();await f?.close();});

async function post(mode='issue',role:string|null=full,extra:Record<string,string>={},raw=JSON.stringify(body)) {
  const response = await f.request(path,role,'POST',raw,{
    'Idempotency-Key':id,'X-Sms-Receipt':mode,'X-Sms-Price-Number':'300',
    'X-Admin-Confirmed':['sms-meal',mode,1,7,300,'10.50','weixin',id].join(':'),...extra,
  });
  expect(response.headers.get('cache-control')).toContain('no-store');
  const parsed = await response.json<{status:number;data:unknown}>();
  expect(JSON.stringify(parsed)).not.toMatch(/13800000001|a{32}|notify\?|ord-1|internal/);
  return parsed;
}

it('requires an explicit platform grant and exact confirmation with no account or admin overrides',async ()=>{
  expect(requiredAdminPermission('POST',path)).toBe(grant);
  for (const role of [null,'customer',division,numeric,...missing]) expect((await post('issue',role)).status,String(role)).not.toBe(200);
  for (const name of ['X-Admin-Confirmed','X-Supplier-Id','X-Admin-Id','Origin','Purpose','X-HTTP-Method-Override','Idempotency-Key'])
    expect((await post('issue',full,{[name]:'wrong'})).status).not.toBe(200);
  for (const patch of [{price:10.5},{mealId:'07'},{payType:'other'},{attach:8100},{price:'0.00'},{notify:origin}])
    expect((await post('issue',full,{},JSON.stringify({...body,...patch}))).status).not.toBe(200);
  expect((await post('issue',full,form,'mealId=7&price=10.50&payType=weixin&mealId=7')).status).not.toBe(200);
  for (const value of ['',origin+'/','http://example.test',origin+'@evil.test']) {
    Object.assign(f.env,{CRMEB_LEGACY_SMS_NOTIFY_ORIGIN:value});
    expect((await post()).status).not.toBe(200);
  }
  expect(remote).not.toHaveBeenCalled();
});
it('rejects stale price, quantity and ID before any reservation or provider write',async ()=>{
  for (const patch of [{price:'10.51'},{num:301},{id:8}]) {
    row = {...quote,...patch};
    expect((await post()).status).toBe(409);
  }
  expect(calls()).toHaveLength(0);
  expect(await log()).toEqual([]);
});
const callback = ()=>String((calls()[0][1]!.body as FormData).get('notify'));
const notice = ()=>({status:'200',price:'10.5',num:'300',attach:'8100',pay_time:String(now()),order_id:'ord-1'});
async function send(data:Record<string,string>,url=callback()) {
  const response = await f.request(url,null,'POST',new URLSearchParams(data).toString(),form);
  return (await response.json<{status:number}>()).status;
}
it('issues once from the old form and only notifies the requesting admin, without crediting a balance',async ()=>{
  hook = async ()=>expect((await log()).map(x=>x.action)).toEqual([expect.stringContaining(':intent:')]);
  expect(await post('issue',full,form,'price=10.50&mealId=7&payType=weixin')).toMatchObject({
    status:200,data:{state:'issued',request_id:id,code_url,display_until:result.invalid}});
  expect(calls()[0][1]).toMatchObject({method:'POST',redirect:'manual',cache:'no-store'});
  const url = callback();
  expect(url.startsWith(origin+'/api/sms/pay/notify?id='+id+'&')).toBe(true);
  expect(Object.fromEntries(calls()[0][1]!.body as FormData)).toEqual({uid:account,token,payType:'weixin',
    mealId:'7',price:'10.50',attach:'8100',notify:url});
  expect((await post()).status).toBe(409);
  const saved = id;
  id = crypto.randomUUID();
  expect((await post()).status).toBe(409);
  id = saved;
  expect(calls()).toHaveLength(1);
  const data = notice();
  for (const [name,value] of Object.entries({status:'400',price:'10.51',num:'301',attach:'8103',order_id:'other',pay_time:'1'}))
    expect(await send({...data,[name]:value})).not.toBe(200);
  for (const altered of [url+'&id='+id,url.replace('sig=','sig=1'),url.replace(origin,'https://other.test'),url.split('?')[0]])
    expect(await send(data,altered)).not.toBe(200);
  expect(await post('read')).toMatchObject({data:{state:'issued'}});
  expect(await send(data)).toBe(200);
  expect(await send(data)).toBe(200);
  expect((await post('read',other)).status).not.toBe(200);
  expect(await post('read')).toMatchObject({status:200,data:{state:'notified',number:300,price:'10.50'}});
  const rows = await log();
  expect(rows.map(x=>x.adminId)).toEqual([8100,8100,0]);
  expect(JSON.stringify(rows)).not.toMatch(/13800000001|opaque|ord-1|a{32}|paid|sig=/);
  expect(JSON.stringify(rows)).not.toContain(new URL(url).searchParams.get('sig'));
  expect(remote).toHaveBeenCalledTimes(4);
});
it('keeps uncertain sends pending and rejects stale responses after revocation or logout',async ()=>{
  for (const patch of [{uid:'other'},{num:301},{price:'0.01'},{code_url:'https://evil.test/code'},{invalid:1},{success:false}]) {
    result = {code_url,...patch};
    await f.db.delete(systemLog);
    expect((await post()).status).not.toBe(200);
    expect(await post('read')).toMatchObject({data:{state:'pending'}});
    expect((await post()).status).toBe(409);
    expect(await log()).toHaveLength(1);
  }
  result = {code_url};
  await f.db.delete(systemLog);
  hook = async ()=>f.db.update(systemRole).set({rules:'notification.manage'}).where(eq(systemRole.id,8100));
  expect((await post()).status).not.toBe(200);
  expect(await log()).toHaveLength(1);
  await f.db.update(systemRole).set({rules:full}).where(eq(systemRole.id,8100));
  await f.db.delete(systemLog);
  hook = async ()=>f.db.insert(systemLog).values({type:'sms_connection',method:'GET',action:'logout',
    adminId:8100,path:'/sms/connection/'+crypto.randomUUID()});
  expect((await post()).status).not.toBe(200);
  expect((await post('read')).status).not.toBe(200);
  expect(await log()).toHaveLength(2);
});

it('does not treat the local display deadline as a remote expiry and rejects credentials rotated before notice',async ()=>{
  result = {code_url};
  const start = Date.now();
  const clock = vi.spyOn(Date,'now').mockReturnValue(start);
  try {
    expect(await post()).toMatchObject({status:200,data:{display_until:Math.floor(start/1000)+120}});
    const original = id, url = callback();
    clock.mockReturnValue(start+121000);
    id = crypto.randomUUID();
    expect((await post()).status).toBe(409);
    expect(calls()).toHaveLength(1);
    id = original;
    Object.assign(f.env,{CRMEB_LEGACY_SMS_WIRE_TOKEN:'b'.repeat(32)});
    expect(await send(notice(),url)).not.toBe(200);
    expect((await post('read')).status).not.toBe(200);
    Object.assign(f.env,{CRMEB_LEGACY_SMS_WIRE_TOKEN:token});
    expect(await send(notice(),url)).toBe(200);
    expect(await post('read')).toMatchObject({data:{state:'notified'}});
  } finally {clock.mockRestore();}
});
it('allows another request after confirmed expiry but rejects reuse of a notified provider order',async ()=>{
  const start = Date.now();
  const clock = vi.spyOn(Date,'now').mockReturnValue(start);
  try {
    result = {code_url,invalid:now()+60};
    expect((await post()).status).toBe(200);
    expect(await send(notice())).toBe(200);
    clock.mockReturnValue(start+61000);
    result = {code_url,invalid:now()+60};
    id = crypto.randomUUID();
    expect((await post()).status).toBe(200);
    const next = String((calls()[1][1]!.body as FormData).get('notify'));
    expect(await send(notice(),next)).toBe(409);
    expect(await send({...notice(),order_id:'another'},next)).toBe(200);
    expect(await log()).toHaveLength(6);
  } finally {clock.mockRestore();}
});
