import { eq } from 'drizzle-orm';
import { afterAll,beforeAll,beforeEach,expect,it,vi } from 'vitest';
import { systemAdmin,systemLog,systemMenus,systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const {session} = vi.hoisted(()=>({session:vi.fn()}));
vi.mock('@/lib/di',async original=>({...await original<typeof import('@/lib/di')>(),createAdminDatabaseSession:session}));
const templates='/adminapi/notify/sms/public_temp', prices='/adminapi/notify/sms/price';
const view='notification.view', templateGrant='sms_public_templates.view', priceGrant='sms_price.view';
const full='notification.manage,'+templateGrant+','+priceGrant, division=full+',order.view', numeric=view+',7309,7313';
const account='13800000009', token='ab56'.repeat(8), root='https://sms.crmeb.net/api/sms/';
const template={id:7,templateid:'00013',title:'订单通知',content:'您的订单 {$code} 已发货',type:2,status:1,is_have:0};
const quote={id:11,num:500,price:'10.40'};
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
const success=(data:unknown)=>Response.json({status:200,msg:'private',data});
const provider=vi.fn<typeof fetch>();
beforeAll(async()=>{
  vi.stubGlobal('fetch',provider);
  f=await adminLegacyHttp([systemLog],[full,division,numeric,view,priceGrant,templateGrant,view+','+priceGrant,view+','+templateGrant]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({divisionId:2}).where(eq(systemAdmin.id,8101));
  for(const [id,path,key] of [[7309,templates,templateGrant],[7313,prices,priceGrant]] as const)
    await f.db.insert(systemMenus).values({id,type:1,authType:2,access:1,methods:'GET',apiUrl:path.slice(10),uniqueAuth:key});
},30000);
beforeEach(async()=>{
  provider.mockReset().mockImplementation(async url=>success({count:1,data:[String(url).includes('publictemp')?template:quote]}));
  await f.db.update(systemRole).set({rules:full}).where(eq(systemRole.id,8100));
  Object.assign(f.env,{CRMEB_LEGACY_SMS_ACCOUNT:account,CRMEB_LEGACY_SMS_WIRE_TOKEN:token,
    CRMEB_ONEPASS_SMS_ACCESS_KEY:'private-key',CRMEB_ONEPASS_SMS_SECRET_KEY:'private-secret',CRMEB_ONEPASS_SMS_ACCOUNT:account});
});
afterAll(async()=>{vi.unstubAllGlobals();await f?.close();});

async function get(path:string,role:string|null=full,headers:Record<string,string>={}) {
  expect(fetch).toBe(provider);
  const response=await f.request(path,role,'GET',undefined,headers);
  expect(response.headers.get('cache-control')).toContain('no-store');
  const result=await response.json<{status:number;data:unknown}>();
  expect(JSON.stringify(result)).not.toMatch(/private|13800000009|ab56/iu);
  return result;
}

it.each([[templates,templateGrant,priceGrant],[prices,priceGrant,templateGrant]])('protects %s with independent direct grants',async(path,grant,other)=>{
  expect(requiredAdminPermission('GET',path)).toBe(grant);
  for(const verb of ['POST','PUT','DELETE']) expect(requiredAdminPermission(verb,path)).toBeNull();
  for(const role of [null,'customer',division,numeric,view,grant,view+','+other]) expect((await get(path,role)).status).not.toBe(200);
  for(const header of ['purpose','sec-purpose','origin','x-admin-id','x-division-id','x-store-id','x-supplier-id','x-http-method-override'])
    expect((await get(path,full,{[header]:'other'})).status,header).toBe(400);
  const head=await f.request(path,full,'HEAD');
  expect(head.status).toBe(405);
  expect(head.headers.get('allow')).toBe('GET');
  expect(provider).not.toHaveBeenCalled();
  expect((await get(path,view+','+grant)).status).toBe(200);
});

it('keeps the two services isolated from application credentials and payment operations',async()=>{
  for(const name of ['CRMEB_LEGACY_SMS_ACCOUNT','CRMEB_LEGACY_SMS_WIRE_TOKEN']){
    const value=Reflect.get(f.env,name);
    Reflect.deleteProperty(f.env,name);
    for(const path of [prices,templates])expect((await get(path)).status).toBe(503);
    Reflect.set(f.env,name,value);
  }
  Object.assign(f.env,{CRMEB_LEGACY_SMS_WIRE_TOKEN:'plain-password'});
  expect((await get(templates)).status).toBe(503);
  expect(provider).not.toHaveBeenCalled();
});

it('sends account and token only to the public template endpoint and projects the old type labels',async()=>{
  const items=[1,2,3,9].map((type,i)=>({...template,type,id:i+1,templateid:'00'+i,account,token,hidden:'private'}));
  provider.mockImplementationOnce(async()=>success({data:items,count:4,current_page:1,per_page:20}));
  expect((await get(templates+'?is_have=0')).data).toEqual({page:1,limit:20,count:4,
    data:['验证码','通知','推广',''].map((type,i)=>({...template,type,id:i+1,templateid:'00'+i}))});
  const [url,init]=provider.mock.calls[0];
  expect(String(url)).toBe(root+'publictemp');
  expect(init).toMatchObject({method:'POST',cache:'no-store',redirect:'manual',signal:expect.any(AbortSignal)});
  expect(init?.headers).toBeUndefined();
  expect(init?.body).toBeInstanceOf(FormData);
  expect(Object.fromEntries(init?.body as FormData)).toEqual({account,token,page:'1',limit:'20',is_have:'0'});
  provider.mockImplementationOnce(async()=>success({data:[{...template,is_have:'1',templateid:99}],total:2}));
  expect((await get(templates+'?page=2&limit=1&is_have=1')).data).toEqual({page:2,limit:1,count:2,
    data:[{...template,type:'通知',is_have:1,templateid:'99'}]});
});

it('uses paged GET without credentials for prices, preserving quantity, decimal price and total',async()=>{
  provider.mockImplementationOnce(async()=>success({count:'3',data:[{...quote,token,private:'private'}]}));
  expect((await get(prices+'?page=2&limit=2')).data).toEqual({count:3,page:2,limit:2,data:[quote]});
  const [url,init]=provider.mock.calls[0];
  expect(String(url)).toBe(root+'meal?page=2&limit=2');
  expect(init).toMatchObject({method:'GET',cache:'no-store',redirect:'manual'});
  expect(init?.headers).toBeUndefined();
  expect(init?.body).toBeUndefined();
  provider.mockImplementationOnce(async()=>success({total:0,data:[]}));
  expect((await get(prices)).data).toEqual({page:1,limit:20,count:0,data:[]});
});

it('rejects paging ambiguity, unsupported filters and credential injection before any request',async()=>{
  for(const path of [prices,templates])for(const query of ['?page=0','?limit=01','?limit=101','?page=99999&limit=100',
    '?page=1&page=1','?account=x','?token=x','?type=sms','?is_have=2','?is_have=0&is_have=1','?page=%ff'])
    expect((await get(path+query)).status,query).toBe(400);
  expect((await get(prices+'?is_have=1')).status).toBe(400);
  expect(provider).not.toHaveBeenCalled();
});

it.each([prices,templates])('rejects malformed, truncated or foreign provider pages and revocation on %s',async path=>{
  const item=path===prices?quote:template;
  for(const response of [()=>success({count:2,data:[item,item]}),()=>success({count:1,total:2,data:[item]}),
    ()=>success({count:1,data:[]}),()=>success({count:1,data:[item],page:2}),()=>success({count:1,data:[item],account:'other'}),
    ()=>success({count:1,data:[{...item,account:'other'}]}),()=>success({count:1,data:[{...item,id:0}]}),
    ()=>Response.json({status:400,msg:'private'}),()=>new Response('{"status":400,"status":200}'),
    ()=>new Response('x'.repeat(1048577)),()=>new Response(null,{status:302}),()=>{throw Error(token);}]){
    provider.mockImplementationOnce(async()=>response());
    expect((await get(path)).status).toBe(502);
  }
  provider.mockImplementationOnce(async()=>{
    await f.db.update(systemRole).set({rules:view}).where(eq(systemRole.id,8100));
    return success({count:1,data:[item]});
  });
  expect((await get(path)).status).not.toBe(200);
});

it('refuses conflicting ownership, unsafe template bodies and invalid prices',async()=>{
  for(const field of [{content:token},{title:account},{content:'<html>'},{is_have:2},{status:-1},{templateid:''}]){
    provider.mockImplementationOnce(async()=>success({count:1,data:[{...template,...field}]}));
    expect((await get(templates)).status).toBe(502);
  }
  expect((await get(templates+'?is_have=1')).status).toBe(502);
  for(const field of [{price:'3.111'},{price:-1},{price:'1e2'},{num:0},{num:'01'}]){
    provider.mockImplementationOnce(async()=>success({count:1,data:[{...quote,...field}]}));
    expect((await get(prices)).status).toBe(502);
  }
});
