import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { cityArea, systemAdmin, systemCity, systemConfig, systemLog, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { open } = vi.hoisted(() => ({open: vi.fn()}));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: open,
}));

const path = '/adminapi/setting/city/clean_cache', grant = 'city_cache.manage';
const base = 'config.manage,city_definition.manage', full = base + ',' + grant, division = full + ',user.view';
const denied = [grant, base, base + ',490,system_cache.manage', grant + ',config.manage', grant + ',city_definition.manage', division];
const zone = 'a'.repeat(32), secret = 'fixture-secret-' + crypto.randomUUID();
const config = { CITY_CACHE_NAMESPACE:'synthetic', CITY_CACHE_ZONE_ID:zone, CITY_CACHE_PURGE_TOKEN:secret };
const tag = 'cinashop-city-area-v1-synthetic';
const ack = { success:true, errors:[], result:{id:'b'.repeat(32)} };
const send = vi.fn<typeof fetch>();
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const logs = () => f.db.select().from(systemLog).orderBy(systemLog.id);

beforeAll(async () => {
  vi.stubGlobal('fetch', send);
  f = await adminLegacyHttp([systemLog,systemConfig,cityArea,systemCity],[full,...denied,'config.manage']);
  open.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({divisionId:1}).where(eq(systemAdmin.id,8101+denied.indexOf(division)));
  await f.db.insert(systemMenus).values({id:490,apiUrl:'setting/city/clean_cache',methods:'GET',authType:2,type:1,access:1,uniqueAuth:grant});
  await f.db.insert(cityArea).values([{id:11,name:'甲省',level:1},{id:12,parentId:11,name:'甲市',level:2}]);
},30000);

beforeEach(async () => {
  await f.db.delete(systemLog);
  await f.db.update(systemRole).set({rules:full}).where(eq(systemRole.id,8100));
  send.mockReset().mockImplementation(async () => Response.json(ack));
  Object.assign(f.env,config);
});
afterAll(async () => { vi.unstubAllGlobals(); await f?.close(); });

function headers(id: string) {
  return {'Idempotency-Key':id,'X-Admin-Confirmed':'clear-city-cache:'+id};
}
async function call(id:string=crypto.randomUUID(), role:string|null=full, extra:Record<string,string>={}, suffix='') {
  const res = await f.request(path+suffix,role,'GET',undefined,{...headers(id),...extra});
  expect(res.headers.get('cache-control')).toContain('private, no-store');
  const raw = await res.text();
  expect(raw).not.toMatch(/fixture-secret|cloudflare|synthetic|system_log|SELECT |Bearer/i);
  expect(raw).not.toContain(zone);
  return JSON.parse(raw);
}

it('binds the original no-query call and isolates the cache operation from city lists and system cache', async () => {
  const archive = JSON.parse(readFileSync('audit/express-author-source-binding-20261026.json','utf8'));
  const js = archive.PHP_sources.find((row:{file:string})=>row.file==='view/admin/src/api/setting.js').raw_utf8;
  expect(createHash('sha256').update(js).digest('hex')).toBe('e1f1fe9d8889821e5b9b3ae95dd843168d142620a3fd783868f980474cb011f3');
  expect(js.split('\n').slice(706,712).join('\n')).toMatch(/cityCleanCacheApi\(\)[\s\S]*setting\/city\/clean_cache/);
  expect(requiredAdminPermission('GET',path)).toBe(grant);
  for (const [method,url] of [['GET','add/0'],['GET','11/edit'],['POST','save'],['DELETE','del/11']]) {
    const res = await f.request('/adminapi/setting/city/'+url,'config.manage',method);
    expect(await res.json()).toMatchObject({status:400011,data:null});
  }
  expect((await call(undefined,'config.manage')).status).toBe(400011);
  for (const verb of ['HEAD','PUT','POST','DELETE','PATCH']) expect(requiredAdminPermission(verb,path)).toBeNull();
  for (const role of [...denied,null,'customer']) expect((await call(undefined,role)).status).not.toBe(200);
  for (const key of ['X-Store-Id','X-Admin-Id','Purpose','X-Method-Override','X-Admin-Confirmed','Sec-Fetch-Site'])
    expect((await call(undefined,full,{[key]:'other'})).status).not.toBe(200);
  for (const suffix of ['?','?pid=0','?zone=1']) expect((await call(undefined,full,{},suffix)).status).not.toBe(200);
  expect((await call('not-a-uuid')).status).not.toBe(200);
  const missing = await f.request(path,full,'GET');
  expect(missing.headers.get('cache-control')).toContain('no-store');
  expect(await missing.json()).toMatchObject({status:400,data:null});
  expect((await f.request(path,full,'HEAD',undefined,headers(crypto.randomUUID()))).headers.get('cache-control')).toContain('no-store');
  expect(send).not.toHaveBeenCalled();
  expect(await logs()).toEqual([]);
});

it('tags only successful public city_area responses and submits exactly this tag after the durable claim', async () => {
  for (const [pid,label] of [[0,'甲省'],[11,'甲市']]) {
    const res = await f.request('/api/city?pid='+pid,null);
    expect(await res.json()).toMatchObject({status:200,data:[{label}]});
    expect(res.headers.get('cache-tag')).toBe(tag);
    expect(res.headers.get('cache-control')).toContain('s-maxage=1800');
  }
  for (const [query,status] of [['pid=-1',200],['pid=0&pid=11',200],['pid=2147483648',400]]) {
    const invalid = await f.request('/api/city?'+query,null);
    expect(await invalid.json()).toMatchObject({status});
    expect(invalid.headers.has('cache-tag')).toBe(false);
    expect(invalid.headers.get('cache-control')).toBe('private, no-store');
  }
  const tree = await f.request('/api/city_list',null);
  expect(await tree.json()).toMatchObject({status:200});
  expect(tree.headers.has('cache-tag')).toBe(false);

  let pending = '';
  send.mockImplementationOnce(async () => { pending = (await logs())[0]?.action; return Response.json(ack); });
  const id = crypto.randomUUID();
  expect(await call(id)).toMatchObject({status:200,data:{request_id:id,scope:'city_area',accepted:true}});
  expect(pending).toMatch(/^planned:[0-9a-f]{64}$/);
  expect(send).toHaveBeenCalledWith('https://api.cloudflare.com/client/v4/zones/'+zone+'/purge_cache',{
    method:'POST',redirect:'error',signal:expect.any(AbortSignal),
    headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},body:JSON.stringify({tags:[tag]}),
  });
  expect((await logs()).map(row=>row.action)).toEqual([pending,pending.replace('planned','accepted')]);
  expect((await call(id)).status).toBe(409);
  expect(send).toHaveBeenCalledOnce();
});

it('fails closed on missing configuration, invalid tags and unavailable journalling', async () => {
  for (const bad of [{CITY_CACHE_NAMESPACE:'x,y'},{CITY_CACHE_PURGE_TOKEN:''},{CITY_CACHE_ZONE_ID:'../zone'}]) {
    Object.assign(f.env,config,bad);
    expect((await call()).status).toBe(503);
  }
  Object.assign(f.env,config);
  await f.exec(`CREATE FUNCTION drop_claim() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END $$;
    CREATE TRIGGER drop_claim BEFORE INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION drop_claim();`);
  try { expect((await call()).status).not.toBe(200); }
  finally { await f.exec('DROP TRIGGER drop_claim ON system_log; DROP FUNCTION drop_claim()'); }
  expect(await logs()).toEqual([]);
  expect(send).not.toHaveBeenCalled();
});

it('records uncertain outcomes without replaying a failed, redirected, oversized or ambiguous response', async () => {
  const json = {headers:{'Content-Type':'application/json'}};
  const replies = [Response.json(ack,{status:503}), Response.json({...ack,success:false}),
    Response.json({...ack,errors:[{message:secret}]}), Response.json({...ack,result:null}),
    Response.redirect('https://elsewhere.invalid'),new Response(JSON.stringify(ack)),
    new Response(' '.repeat(8200)+JSON.stringify(ack),json),
    new Response('{"success":false,'+JSON.stringify(ack).slice(1),json),null];
  for (const reply of replies) {
    if (reply) send.mockResolvedValueOnce(reply);
    else send.mockRejectedValueOnce(Error(secret));
    const id = crypto.randomUUID();
    expect((await call(id)).status).toBe(503);
    expect((await logs()).at(-1)?.action).toMatch(/^unconfirmed:[a-f0-9]{64}$/);
    expect((await call(id)).status).toBe(409);
  }
  expect(send).toHaveBeenCalledTimes(replies.length);
  expect(JSON.stringify(await logs())).not.toContain(secret);
});

it('retains only the claim after mid-flight revocation and refuses another submission', async () => {
  send.mockImplementationOnce(async () => {
    await f.db.update(systemRole).set({rules:base}).where(eq(systemRole.id,8100));
    return Response.json(ack);
  });
  const id = crypto.randomUUID();
  expect((await call(id)).status).not.toBe(200);
  expect(await logs()).toHaveLength(1);
  await f.db.update(systemRole).set({rules:full}).where(eq(systemRole.id,8100));
  expect((await call(id)).status).toBe(409);
  expect(send).toHaveBeenCalledOnce();
});
it('issues a confirmed request from the real Admin module and drops mismatched or late receipts',async () => {
  const bundle = await build({entryPoints:['../view/admin-ts/src/api/cityCache.ts'],bundle:true,
    external:['@/utils/request','@/utils/auth'],write:false,platform:'node',format:'cjs'});
  const module = {exports:{} as {clearCityCache(id:string,confirmation:string):Promise<unknown>}};
  let session = 'one', swap = false, mismatch = false;
  const confirmation = '确认清除商城地区缓存';
  vi.stubGlobal('localStorage',{getItem:()=>session});
  try {
    new Function('module','require',bundle.outputFiles[0].text)(module,(name:string) => {
      if (name === '@/utils/auth') return {getToken:()=>session};
      expect(name).toBe('@/utils/request');
      return {get:(api:string,options:{headers:Record<string,string>})=>{
        expect('/adminapi'+api).toBe(path);
        expect(options.headers).toEqual(headers(options.headers['Idempotency-Key']));
        return call(options.headers['Idempotency-Key'],full,options.headers);
      },getData:async (pending:ReturnType<typeof call>)=>{
        const result = await pending;
        expect(result.status).toBe(200);
        if (swap) session = 'two';
        return mismatch ? {...result.data,request_id:'other'} : result.data;
      }};
    });
    const clear = module.exports.clearCityCache;
    await expect(clear(crypto.randomUUID(),'确认')).rejects.toThrow('请确认');
    expect(send).not.toHaveBeenCalled();
    const id = crypto.randomUUID();
    expect(await clear(id,confirmation)).toEqual({request_id:id,accepted:true,scope:"city_area"});
    mismatch = true;
    await expect(clear(crypto.randomUUID(),confirmation)).rejects.toThrow('清理回执无效');
    mismatch = false; swap = true;
    await expect(clear(crypto.randomUUID(),confirmation)).rejects.toThrow('登录状态已变化');
  } finally {
    vi.unstubAllGlobals();
    vi.stubGlobal('fetch',send);
  }
});
