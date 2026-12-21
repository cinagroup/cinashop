import { build } from 'esbuild';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemConfig, systemConfigTab, systemLog, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { collectionConfirmation } from '../../view/common/productCollection';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { open } = vi.hoisted(() => ({ open:vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession:open,
}));
const path = '/adminapi/product/copy', grant = 'product_collect.manage';
const base = 'product.manage,config.view,product_copy_config.view', full = base + ',' + grant;
const division = full + ',order.view', linked = full + ',user.view';
const denied = [grant,base,base+',182','product.manage,config.view,'+grant,'product.manage,product_copy_config.view,'+grant,
  'config.view,product_copy_config.view,'+grant,division,linked];
const url = 'https://item.jd.com/1234567.html';
const request = () => ({url,request_id:crypto.randomUUID(),confirm:collectionConfirmation});
const key = 'private-app-key', secret = 'private-app-secret', token = 'private-copy-token';
const app = { CRMEB_ONEPASS_COPY_ACCESS_KEY:key, CRMEB_ONEPASS_COPY_SECRET_KEY:secret };
const login = 'https://api.crmeb.net/api/v2/user/login', lookup = 'https://api.crmeb.net/api/v2/copy/goods';
const image = 'https://img12.360buyimg.com/test/sku.jpg';
const item = { store_name:'合成商品', price:'12.3', stock:'0', image, slider_image:[image], description_images:[image],
  description:'<script>private-script</script>', soure_link:url, secret, items:[{value:'颜色',detail:['红','蓝']}],
  info:{value:[{value1:'蓝',detail:{颜色:'蓝'},pic:image,price:'12.30',stock:0,cost:'9',bar_code:'0123',internal:key}]} };
const success = (data:unknown) => Response.json({status:200,data,msg:secret});
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
let auth: () => Promise<Response>, provider: () => Promise<Response>;

beforeAll(async () => {
  vi.spyOn(globalThis,'fetch').mockImplementation(async (target,init) => {
    if (init?.method !== 'POST' || init.redirect !== 'manual' || !init.signal) throw Error('unexpected transport');
    if (target === login) {
      expect(Object.fromEntries((init.body as FormData).entries())).toEqual({access_key:key,secret_key:secret});
      return auth();
    }
    expect(target).toBe(lookup);
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer-' + token);
    expect(new Headers(init.headers).get('Content-Type')).toBe('application/json');
    return provider();
  });
  f = await adminLegacyHttp([systemConfig,systemConfigTab,systemLog],[full,...denied]);
  open.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({divisionId:1}).where(eq(systemAdmin.id,8100 + denied.indexOf(division) + 1));
  await f.db.update(systemAdmin).set({relationId:3}).where(eq(systemAdmin.id,8100 + denied.indexOf(linked) + 1));
  await f.db.insert(systemMenus).values({id:182,apiUrl:'product/copy',methods:'POST',authType:2,type:1,access:1,uniqueAuth:grant});
  await f.db.insert(systemConfigTab).values({ id:41,engTitle:'copy_product',title:'采集商品配置',status:1 });
  await f.db.insert(systemConfig).values({id:292,menuName:'system_product_copy_type',type:'radio',configTabId:41,value:'1',status:1});
},30000);
beforeEach(async () => {
  vi.mocked(fetch).mockClear();
  auth = async () => success({access_token:token});
  provider = async () => success(item);
  Object.assign(f.env,app);
  await f.db.delete(systemLog);
  await f.db.update(systemConfig).set({value:'1',status:1});
  await f.db.update(systemRole).set({rules:full}).where(eq(systemRole.id,8100));
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
async function call(body:unknown, role:string|null=full, headers?:Record<string,string>, suffix = '', route = path) {
  const response = await f.request(route + suffix,role,'POST',typeof body === 'string' ? body : JSON.stringify(body),headers);
  expect(response.headers.get('cache-control')).toContain('private, no-store');
  const raw = await response.text();
  expect(raw).not.toMatch(/private-|<script|system_config|system_log|SELECT |Bearer-/i);
  return JSON.parse(raw);
}
const logs = () => f.db.select().from(systemLog).orderBy(systemLog.id);

it('uses dedicated platform permissions and validates the full intent before contacting any provider', async () => {
  expect(requiredAdminPermission('POST',path)).toBe(grant);
  expect(requiredAdminPermission('GET',path)).toBeNull();
  for (const role of [null,'customer',...denied]) expect((await call(request(),role)).status).not.toBe(200);
  for (const name of ['x-tenant-id','x-admin-id','x-merchant-id','x-supplier-id','x-store-id','sec-fetch-site','x-method-override'])
    expect((await call(request(),full,{[name]:'other'})).status).toBe(400);
  for (const input of [{url},{...request(),request_id:'abc'},{...request(),confirm:'ok'},{...request(),price:1},
    '{"url":"a","url":"b"}','x'.repeat(2100)]) expect((await call(input)).status).toBe(400);
  for (const source of ['https://localhost/',url+'?to=evil','http://item.jd.com/123.html','https://item.jd.com.evil.test/1.html',
    'https://item.jd.com@other.test/1.html','https://item.taobao.com/item.htm?id=12&id=13','https://item.jd.com/../1.html'])
    expect((await call({...request(),url:source})).status).toBe(400);
  expect((await call(request(),full,{},'?type=2')).status).toBe(400);
  expect(fetch).not.toHaveBeenCalled();
  expect(await logs()).toEqual([]);
});

it('respects the configured source, never uses an unrelated secret or consumes quota on configuration failure', async () => {
  Object.assign(f.env,{CRMEB_ONEPASS_COPY_ACCESS_KEY:undefined,CRMEB_ONEPASS_SMS_ACCESS_KEY:key});
  expect((await call(request())).status).toBe(503);
  Object.assign(f.env,app);
  for (const change of [{value:'2'},{value:'2',status:0},{value:'not-an-option'}]) {
    await f.db.update(systemConfig).set(change);
    expect((await call(request())).status).toBe(503);
  }
  expect(fetch).not.toHaveBeenCalled();
  expect(await logs()).toEqual([]);
});

it('checks the active platform tab independently from field display and supports the four canonical sources',async () => {
  await f.db.update(systemConfigTab).set({status:0});
  try { expect((await call(request())).status).toBe(503); }
  finally { await f.db.update(systemConfigTab).set({status:1}); }
  expect(fetch).not.toHaveBeenCalled();
  await f.db.update(systemConfig).set({status:0});
  for (const source of [url,'https://item.taobao.com/item.htm?id=321','https://detail.1688.com/offer/456.html',
    'https://product.suning.com/0000000000/12345.html']) {
    provider = async () => success([{store_name:'单规格',sku:{price:'0.99'},soure_link:source}]);
    expect(await call({...request(),url:source})).toMatchObject({status:200,data:{url:source,product:{price:'0.99',variants:[]}}});
    expect(JSON.parse(String(vi.mocked(fetch).mock.calls.at(-1)![1]?.body))).toEqual({url:source});
  }
});

it('blocks an overlapping duplicate and never starts collection when application login fails', async () => {
  const body = request();
  auth = async () => Response.json({status:400,msg:secret});
  expect((await call(body)).status).toBe(502);
  expect(await logs()).toEqual([]);
  auth = async () => success({access_token:token});
  let replay = 0;
  provider = async () => {
    provider = async () => success(item);
    replay = (await call(body)).status;
    return success(item);
  };
  expect((await call(body)).status).toBe(200);
  expect(replay).toBe(409);
  expect(vi.mocked(fetch).mock.calls.map(([target])=>target)).toEqual([login,login,lookup]);
});

it('claims before dispatch, accepts one request only and exposes the validated product and SKU preview',async () => {
  const body = request();
  let claim = false;
  provider = async () => { claim = (await logs())[0]?.action.startsWith('claimed:'); return success(item); };
  const result = await call(body);
  expect(result).toMatchObject({status:200,data:{request_id:body.request_id,url,product:{store_name:item.store_name,
    price:'12.30',stock:0,image,slider_image:[image],description_images:[image],items:item.items,
    variants:[{options:['蓝'],price:'12.30',cost:'9.00',stock:0,bar_code:'0123'}]}}});
  expect(claim).toBe(true);
  expect(result.data.product).not.toHaveProperty('description');
  const calls = vi.mocked(fetch).mock.calls;
  expect(calls.map(([target]) => target)).toEqual([login,lookup]);
  expect(JSON.parse(String(calls[1][1]?.body))).toStrictEqual({url});
  for (const payload of [body,{...body,url:'https://item.jd.com/54321.html'}]) expect((await call(payload)).status).toBe(409);
  expect(fetch).toHaveBeenCalledTimes(2);
  const rows = await logs();
  expect(rows.map(row=>row.action.split(':')[0])).toEqual(['claimed','received']);
  expect(JSON.stringify(rows)).not.toMatch(/private-|item.jd|合成商品/);
});

it('stops before dispatch on intervening revocation, a selector rewrite or a failed claim',async () => {
  auth = async () => {
    await f.db.update(systemConfig).set({value:'1'});
    return success({access_token:token});
  };
  expect((await call(request())).status).toBe(409);
  auth = async () => {
    await f.db.update(systemRole).set({rules:base}).where(eq(systemRole.id,8100));
    return success({access_token:token});
  };
  expect((await call(request())).status).toBe(400011);
  await f.db.update(systemRole).set({rules:full}).where(eq(systemRole.id,8100));
  auth = async () => success({access_token:token});
  await f.exec("ALTER TABLE system_log ADD CONSTRAINT deny_collect CHECK (type <> 'product_collect')");
  try { expect((await call(request())).status).not.toBe(200); }
  finally { await f.exec('ALTER TABLE system_log DROP CONSTRAINT deny_collect'); }
  expect(vi.mocked(fetch).mock.calls.map(([target])=>target)).toEqual([login,login,login]);
  expect(await logs()).toEqual([]);
});

it('withholds data on late permission changes and leaves a durable claim',async () => {
  const body = request();
  provider = async () => {
    await f.db.update(systemRole).set({rules:base}).where(eq(systemRole.id,8100));
    return success(item);
  };
  expect(await call(body)).toMatchObject({status:400011,data:null});
  await f.db.update(systemRole).set({rules:full}).where(eq(systemRole.id,8100));
  expect((await call(body)).status).toBe(409);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(await logs()).toHaveLength(1);
});

it('does not retry, follow redirects, expose echoed credentials or accept invalid provider data',async () => {
  for (const bad of [()=>Response.redirect('https://example.invalid'),()=>new Response('x'.repeat(1048577)),
    ()=>Response.json({status:400,msg:key}),()=>success([]),()=>success({...item,store_name:token}),
    ()=>success({...item,image:'https://example.invalid/private'}),()=>success({...item,price:'-1'}),
    ()=>success({...item,soure_link:'https://item.jd.com/55555.html'}),()=>success({...item,info:{value:[]}}),
    ()=>success({...item,info:{value:[{value1:'黑',price:1}]}}),()=>{throw Error(secret);}]) {
    const body = request();
    vi.mocked(fetch).mockClear();
    provider = async () => bad();
    expect(await call(body)).toMatchObject({status:502,data:null});
    expect((await call(body)).status).toBe(409);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect((await logs()).at(-1)?.action).toMatch(/^unknown:/);
  }
});

it('drives the Admin client through the real route, rejects swapped receipts and drops late sessions',async () => {
  const bundle = await build({entryPoints:['../view/admin-ts/src/api/productCollection.ts'],bundle:true,
    external:['@/utils/request','@/utils/auth'],write:false,platform:'node',format:'cjs'});
  let session = 'session1', mismatch = false;
  const module = {exports:{} as {collectProduct(body:ReturnType<typeof request>): Promise<unknown>}};
  vi.stubGlobal('localStorage',{getItem:()=>session});
  try {
    new Function('module','require',bundle.outputFiles[0].text)(module,(name:string) => {
      if (name === '@/utils/auth') return { getToken:()=>session };
      expect(name).toBe('@/utils/request');
      return {post:(api:string,body:unknown)=>{expect(api).toBe('/product/copy'); return call(body);},
        getData:async (pending:ReturnType<typeof call>)=>{
          const response = await pending;
          expect(response.status).toBe(200);
          return mismatch ? {...response.data,request_id:'other'} : response.data;
        }};
    });
    const {collectProduct} = module.exports;
    expect(await collectProduct(request())).toMatchObject({product:{variants:[{options:['蓝']}] }});
    mismatch = true;
    await expect(collectProduct(request())).rejects.toThrow('采集结果与请求不符');
    mismatch = false;
    provider = async () => { session = 'session2'; return success(item); };
    await expect(collectProduct(request())).rejects.toThrow('采集会话已变化');
  } finally { vi.unstubAllGlobals(); }
});

const crawl = '/adminapi/product/crawl';
it('authorizes the legacy fetch separately from saving and rejects aliases, tenant changes and cross-site attempts',async()=>{
  expect(requiredAdminPermission('POST',crawl)).toBe(grant);
  expect(requiredAdminPermission('GET',crawl)).toBeNull();
  for(const role of [null,'customer',...denied]) expect((await call(request(),role,{},'',crawl)).status).not.toBe(200);
  for(const name of ['x-admin-id','x-supplier-id','x-store-id','x-tenant-id','x-http-method-override','sec-fetch-site','origin','purpose'])
    expect((await call(request(),full,{[name]:'other'},'',crawl)).status).toBe(400);
  for(const input of [{url}, {...request(),confirm:false}, {...request(),type:2}, {...request(),url:'https://example.test/item/23'},
    {...request(),url:url+'?tracking=2'},'{"url":"bad","url":"other"}'])
    expect((await call(input,full,{},'',crawl)).status).toBe(400);
  expect((await call(request(),full,{},'?debug=1',crawl)).status).toBe(400);
  await f.db.update(systemConfig).set({value:'2'});
  expect((await call(request(),full,{},'',crawl)).status).toBe(503);
  expect(fetch).not.toHaveBeenCalled();
  expect(await logs()).toEqual([]);
});

it('computes SKU price and inventory ranges from the returned combinations and shares claims across both routes',async()=>{
  const intent=request();
  provider=async()=>success({...item,price:'111',stock:45,info:{value:[
    {value1:'红',price:'100.05',stock:2},{value1:'蓝',price:'9.90',stock:4}]}});
  const result=await call(intent,full,{},'',crawl);
  expect(result).toMatchObject({status:200,data:{url,request_id:intent.request_id,product:{store_name:item.store_name},
    summary:{platform:'jd',sku_count:2,lowest_price:'9.90',highest_price:'100.05',stock_total:6}}});
  expect((await call(intent)).status).toBe(409);
  expect((await call(intent,full,{},'',crawl)).status).toBe(409);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect((await logs()).map(x=>x.page)).toEqual(['获取采集商品数据','获取采集商品数据']);
  const other=request();
  expect((await call(other)).status).toBe(200);
  expect((await call(other,full,{},'',crawl)).status).toBe(409);
  expect(fetch).toHaveBeenCalledTimes(4);
});

it('keeps unknown stock distinct from zero and rejects ambiguous provider replies after consumption',async()=>{
  provider=async()=>success({store_name:'单规格',price:0});
  expect((await call(request(),full,{},'',crawl)).data.summary).toEqual({
    platform:'jd',sku_count:1,lowest_price:'0.00',highest_price:'0.00',stock_total:null});
  const body=request();
  provider=async()=>new Response('{"status":400,"status":200,"data":{"store_name":"ambiguous","price":3}}');
  expect((await call(body,full,{},'',crawl)).status).toBe(502);
  expect((await call(body)).status).toBe(409);
  expect((await logs()).at(-1)?.action).toMatch(/^unknown:/u);
  expect(fetch).toHaveBeenCalledTimes(4);
});
