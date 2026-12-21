import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemConfig, systemLog, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { SystemConfigService } from '@/services/system/SystemConfigService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { open } = vi.hoisted(() => ({open:vi.fn()}));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession:open,
}));

const path = '/adminapi/system/refresh_cache/cache', grant = 'system_cache.manage';
const base = 'system.manage,config.manage', full = base+','+grant, division = full+',user.view';
const denied = [grant,base,base+',57,490',grant+',system.manage',grant+',config.manage',division];
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
const values = new Map<string,string>();
type List = {prefix:string;limit:number;cursor?:string};
const list = vi.fn(async ({prefix}:List) => ({
  list_complete:true,keys:[...values.keys()].filter(name => name.startsWith(prefix)).map(name => ({name})),cursor:'',
}));
const remove = vi.fn(async (key:string) => {values.delete(key);});
const kv = {list,delete:remove,get:vi.fn(async (key:string)=>values.get(key) ?? null),
  put:vi.fn(async (key:string,value:string)=>{values.set(key,value);})};
const logs = () => f.db.select().from(systemLog).orderBy(systemLog.id);
const revoke = () => f.db.update(systemRole).set({rules:base}).where(eq(systemRole.id,8100));
beforeAll(async () => {
  vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('Unexpected network'));
  f = await adminLegacyHttp([systemLog,systemConfig],[full,...denied]);
  open.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({divisionId:1}).where(eq(systemAdmin.id,8101+denied.indexOf(division)));
  await f.db.insert(systemMenus).values({id:490,apiUrl:'system/refresh_cache/cache',methods:'GET',authType:2,type:1,access:1,uniqueAuth:grant});
  await f.db.insert(systemConfig).values({menuName:'store_stock',value:'17',isStore:0});
},30000);
beforeEach(async () => {
  await f.db.delete(systemLog);
  await f.db.update(systemRole).set({rules:full}).where(eq(systemRole.id,8100));
  values.clear();
  list.mockReset(); remove.mockReset(); kv.get.mockClear(); kv.put.mockClear();
  Object.assign(f.env,{CONFIG_KV:kv});
});
afterAll(async () => {
  try {expect(fetch).not.toHaveBeenCalled();} finally {vi.restoreAllMocks(); await f?.close();}
});

function headers(id:string) {
  return {'Idempotency-Key':id,'X-Admin-Confirmed':'clear-system-cache:'+id};
}
async function call(id:string=crypto.randomUUID(), role:string|null=full, extra:Record<string,string>={}, suffix='') {
  const response = await f.request(path+suffix,role,'GET',undefined,{...headers(id),...extra});
  expect(response.headers.get('cache-control')).toContain('private, no-store');
  const raw = await response.text();
  expect(raw).not.toMatch(/private-|cfg_|level_|system_log|SELECT |Bearer/i);
  return JSON.parse(raw);
}

it('binds the menu evidence and keeps the log operation and numeric grants separate',async () => {
  const archive = JSON.parse(readFileSync('audit/product-unit-author-source-binding-20261026.json','utf8'));
  const sql = archive.PHP_sources.find((row:{file:string}) => row.file === 'public/install/crmeb.sql').raw_utf8;
  expect(createHash('sha256').update(sql).digest('hex')).toBe('0096d86464b81935106311e4bb4092b647ab3acaf2bab0febe5695f8f66c593a');
  expect(sql.split('\n')[9021]).toContain("(490, 57, 1, '', '清除缓存', 'admin', '', '', 'system/refresh_cache/cache', 'GET'");
  expect(sql.split('\n')[9022]).toContain("'system/refresh_cache/log', 'GET'");
  expect(requiredAdminPermission('GET',path)).toBe(grant);
  for (const method of ['POST','HEAD','DELETE']) expect(requiredAdminPermission(method,path)).toBeNull();
  for (const role of [null,'customer',...denied]) expect((await call(undefined,role)).status).not.toBe(200);
  const id = crypto.randomUUID();
  for (const name of ['x-supplier-id','x-admin-id','x-store-id','x-tenant-id','x-http-method-override','Sec-Purpose',
    'Sec-Fetch-Site','Sec-Fetch-Dest','Origin','X-Admin-Confirmed','Idempotency-Key','content-encoding'])
    expect((await call(id,full,{[name]:'other'})).status,name).toBe(400);
  expect((await call(id,full,{},'?prefix=cfg_')).status).toBe(400);
  await f.request(path,full,'HEAD',undefined,headers(id));
  await f.request(path,full,'GET');
  expect(list).not.toHaveBeenCalled();
  expect(remove).not.toHaveBeenCalled();
  expect(await logs()).toEqual([]);
});

it('drops only derived keys, commits the claim first and permits SQL refill without replaying',async () => {
  const keep = ['checkout:session','pay:alipay:private-payment','tracking_v1_private-tracking','provider:private-token','level:1'];
  for (const key of [...keep,'cfg_store_stock','cfg_private-deleted','level_12']) values.set(key,'8');
  const reader = new SystemConfigService(f.session.container,{CONFIG_KV:kv});
  expect(await reader.get('store_stock')).toBe('8');
  kv.get.mockClear();
  let claim = '';
  remove.mockImplementationOnce(async key => { claim = (await logs())[0]?.action; values.delete(key); });
  const id = crypto.randomUUID();
  expect(await call(id)).toMatchObject({status:200,data:{request_id:id,cleared:3,more:false}});
  expect(claim).toMatch(/^planned:3:/);
  expect([...values.keys()]).toStrictEqual(keep);
  expect(list.mock.calls.map(([options])=>options)).toEqual([{prefix:'cfg_',limit:256},{prefix:'level_',limit:256}]);
  expect(kv.get).not.toHaveBeenCalled();
  expect(kv.put).not.toHaveBeenCalled();
  const rows = await logs();
  expect(rows.map(r => r.action)).toEqual([claim,claim.replace('planned','completed')]);
  expect(JSON.stringify(rows)).not.toMatch(/cfg_|private-|level_/);
  expect(await reader.get('store_stock')).toBe('17');
  expect(values.get('cfg_store_stock')).toBe('17');
  expect((await call(id)).status).toBe(409);
  expect(remove).toHaveBeenCalledTimes(3);
  expect(list).toHaveBeenCalledTimes(2);
});

it('follows empty pages and rejects cursor loops, duplicate keys, cross-prefix pages and missing bindings before deletion',async () => {
  const page = (names:string[],cursor='') => ({list_complete:!cursor,keys:names.map(name=>({name})),cursor});
  list.mockResolvedValueOnce(page([],'private-page')).mockResolvedValueOnce(page(['cfg_test']));
  expect(await call()).toMatchObject({status:200,data:{cleared:1,more:false}});
  expect(list.mock.calls[1][0].cursor).toBe('private-page');
  remove.mockClear();
  for (const bad of [page(['cfg_first'],'cursor'),page(['cfg_ok','cfg_ok']),page(['pay:alipay:1']),page(['cfg_'])]) {
    list.mockResolvedValueOnce(page(['cfg_ok'],'cursor')).mockResolvedValueOnce(bad);
    expect((await call()).status).toBe(503);
  }
  list.mockResolvedValueOnce(page(['cfg_valid'])).mockResolvedValueOnce(page(['level_secret']));
  expect((await call()).status).toBe(503);
  list.mockRejectedValueOnce(Error('private-error'));
  expect((await call()).status).toBe(503);
  Object.assign(f.env,{CONFIG_KV:undefined});
  expect((await call()).status).toBe(503);
  expect(remove).not.toHaveBeenCalled();
  expect(await logs()).toHaveLength(2);
});

it('refuses deletion after revocation or failed claim and never accepts an interrupted run as a success',async () => {
  values.set('cfg_a','private-data');
  list.mockImplementationOnce(async () => {
    await revoke(); return {keys:[{name:'cfg_a'}],list_complete:true,cursor:''};
  });
  expect((await call()).status).not.toBe(200);
  await f.db.update(systemRole).set({rules:full}).where(eq(systemRole.id,8100));
  await f.exec(`CREATE FUNCTION lose_claim() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END $$;
    CREATE TRIGGER lose_claim BEFORE INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION lose_claim();`);
  try { expect((await call()).status).not.toBe(200); }
  finally { await f.exec('DROP TRIGGER lose_claim ON system_log; DROP FUNCTION lose_claim()'); }
  expect(remove).not.toHaveBeenCalled();
  expect(await logs()).toEqual([]);
  for (let i=0;i<18;i++) values.set('cfg_'+i,'v');
  remove.mockRejectedValueOnce(Error('private-error'));
  const id = crypto.randomUUID();
  expect((await call(id)).status).toBe(503);
  expect((await logs()).map(r=>r.action.split(':').slice(0,2))).toEqual([['planned','19'],['interrupted','15']]);
  expect((await call(id)).status).toBe(409);
  expect(remove).toHaveBeenCalledTimes(16);
});

it('stops dispatch at the next authorization barrier and preserves the outstanding claim',async () => {
  for (let i=0;i<40;i++) values.set('cfg_'+i,'v');
  remove.mockImplementationOnce(async key => {values.delete(key);await revoke();});
  const id = crypto.randomUUID();
  expect((await call(id)).status).not.toBe(200);
  expect(remove).toHaveBeenCalledTimes(16);
  expect(await logs()).toHaveLength(1);
  await f.db.update(systemRole).set({rules:full}).where(eq(systemRole.id,8100));
  expect((await call(id)).status).toBe(409);
});

it('reports more work at the bounded batch limit without silently dropping or auto-clearing the remainder',async () => {
  for (let i=0;i<769;i++) values.set('cfg_test_'+i,'0');
  list.mockImplementation(async ({prefix,limit,cursor}) => {
    const names = [...values.keys()].filter(key => key.startsWith(prefix));
    const start = Number(cursor ?? 0), end = start + limit;
    return {keys:names.slice(start,end).map(name=>({name})),list_complete:end>=names.length,cursor:String(end)};
  });
  expect(await call()).toMatchObject({status:200,data:{cleared:768,more:true}});
  expect([...values.keys()]).toEqual(['cfg_test_768']);
  expect((await logs())[1].action).toMatch(/^more:768:/);
  expect(await call()).toMatchObject({status:200,data:{cleared:1,more:false}});
  expect(values.size).toBe(0);
});

it('issues a confirmed request from the real Admin module and drops mismatched or late receipts',async () => {
  const bundle = await build({entryPoints:['../view/admin-ts/src/api/systemCache.ts'],bundle:true,
    external:['@/utils/request','@/utils/auth'],write:false,platform:'node',format:'cjs'});
  const module = {exports:{} as {clearSystemCache(id:string,confirmation:string):Promise<unknown>}};
  let session = 'one', swap = false, mismatch = false;
  const confirmation = '确认清除平台系统缓存';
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
    const clear = module.exports.clearSystemCache;
    await expect(clear(crypto.randomUUID(),'确认')).rejects.toThrow('请确认');
    expect(list).not.toHaveBeenCalled();
    const id = crypto.randomUUID();
    expect(await clear(id,confirmation)).toEqual({request_id:id,cleared:0,more:false});
    mismatch = true;
    await expect(clear(crypto.randomUUID(),confirmation)).rejects.toThrow('清理回执无效');
    mismatch = false; swap = true;
    await expect(clear(crypto.randomUUID(),confirmation)).rejects.toThrow('登录状态已变化');
  } finally {vi.unstubAllGlobals();}
});
