import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { expressCompany, systemAdmin, systemConfig, systemLog, systemMenus, systemRole } from '@/models/schema';
import { platformDumpDefaults, readSheetDefaults } from '@/services/waybill/LegacyWaybillRead';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const path = '/adminapi/serve/opn_express', grant = 'serve_express_open.manage';
const grants = [grant,'serve_open.manage','serve_dump.view','serve_templates.view','express.manage','waybill.manage','config.manage'];
const full = grants.join(','), division = full+',order.view', other = full+',notification.view';
const denied = grants.map(k=>grants.filter(s=>s!==k).join(',')).concat(grants.slice(1).join(',')+',1697');
const root = 'https://sms.crmeb.net/api/v2/', template = 'expr_dump/temp?com=SF';
const account = '13800000001', token = 'synthetic-token', ok = (data: unknown) => Response.json({ status: 200, data });
const sender = { com:'SF',temp_id:'TPL-2',siid:'TEST1234567',to_name:'测试人',to_tel:'13800000002',to_address:'合成地址' };
const carrier = {id:42,code:'SF',name:'测试公司'};
const item = {title:'模板',temp_id:'TPL-2',com:'SF'};
const definition = (key:string) => ({menuName:'config_export_'+key,configTabId:66,value:key==='open'?'0':'"old"'});
const keys = ['id','temp_id','siid','to_name','to_tel','to_address'];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
let id:string, queryOpen:boolean, opened:boolean, lost:boolean, cacheFails:boolean, catalog:unknown, owner:string;
let hook: ((stage:string)=>Promise<unknown>)|undefined;
const network = vi.fn<typeof fetch>(async url=>{
  const stage = String(url).slice(root.length);
  await hook?.(stage);
  if (stage==='user/login') return ok({access_token:token});
  if (stage==='user/info') return ok({account:owner,query:{open:Number(queryOpen)},dump:{open:Number(opened)}});
  if (stage===template) return ok(catalog);
  if (stage==='expr/open') {
    if (lost) throw Error(token);
    opened=true;
    return ok([]);
  }
  throw Error('unexpected provider endpoint');
});
const cleared = vi.fn(async (_key:string)=>{if(cacheFails) throw Error('cache unavailable');});
const writes = () => network.mock.calls.filter(([url])=>String(url).endsWith('/open'));
const logs = () => f.db.select().from(systemLog).orderBy(systemLog.id);
const configs = () => f.db.select().from(systemConfig).orderBy(systemConfig.id);
const rules = (value:string) => f.db.update(systemRole).set({rules:value}).where(eq(systemRole.id,8100));
beforeAll(async()=>{
  vi.stubGlobal('fetch',network);
  f=await adminLegacyHttp([systemConfig,systemLog,expressCompany],[full,division,other,...denied],crypto.randomUUID(),{configDelete:cleared});
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({divisionId:3}).where(eq(systemAdmin.id,8101));
  await f.db.insert(systemMenus).values({id:1697,type:1,authType:2,access:1,methods:'POST',apiUrl:'serve/opn_express',uniqueAuth:grant});
},30000);
beforeEach(async()=>{
  network.mockReset();
  cleared.mockClear();
  await rules(full);
  for(const table of [systemLog,systemConfig,expressCompany]) await f.db.delete(table);
  await f.db.insert(expressCompany).values(carrier);
  await f.db.insert(systemConfig).values([...keys.map(definition),definition('open'),{...definition('id'),isStore:1}]);
  Object.assign(f.env,{CRMEB_ONEPASS_ACCESS_KEY:'synthetic-key',CRMEB_ONEPASS_SECRET_KEY:'synthetic-secret',CRMEB_ONEPASS_ACCOUNT:account});
  id=crypto.randomUUID();
  owner=account;
  queryOpen=true;
  opened=lost=cacheFails=false;
  hook=undefined;
  catalog=[item];
});
afterAll(async()=>{vi.unstubAllGlobals();await f?.close();});

async function submit(data:unknown=sender,role:string|null=full,headers:Record<string,string>={}) {
  expect(fetch).toBe(network);
  const response=await f.request(path,role,'POST',typeof data==='string'?data:JSON.stringify(data),
    {'Idempotency-Key':id,'X-Admin-Confirmed':'onepass-open-express',...headers});
  expect(response.headers.get('cache-control')).toContain('no-store');
  const body=await response.json<{status:number;data:unknown}>();
  expect(JSON.stringify(body)).not.toMatch(/1380000000|synthetic|TEST123|合成地址|测试人/iu);
  return body;
}
const query=async()=> (await f.request('/adminapi/serve/open',full,'GET',undefined,
  {'Idempotency-Key':crypto.randomUUID(),'X-Admin-Confirmed':'onepass-open-query'})).json<{status:number}>();

it('checks each platform permission, forbids menu inheritance and rejects ambiguous input before login',async()=>{
  expect(requiredAdminPermission('POST',path)).toBe(grant);
  for(const method of ['GET','DELETE','PUT','HEAD']) expect(requiredAdminPermission(method,path)).toBeNull();
  for(const role of [null,'customer',division,...denied]) expect((await submit(sender,role)).status,role??'anonymous').not.toBe(200);
  for(const name of ['idempotency-key','x-admin-confirmed','origin','x-store-id','x-supplier-id','x-method-override','sec-purpose'])
    expect((await submit(sender,full,{[name]:'other'})).status,name).toBe(400);
  for(const bad of [{com:'SF?'},{temp_id:' '},{to_name:'<name>'},{to_tel:13800000002},{to_address:'a\nb'},{siid:'x'},{open:1}])
    expect((await submit({...sender,...bad})).status).toBe(400);
  expect((await submit('{"com":"SF",'+JSON.stringify(sender).slice(1))).status).toBe(400);
  expect((await submit(new URLSearchParams(sender)+'&com=SF',full,{'Content-Type':'application/x-www-form-urlencoded'})).status).toBe(400);
  expect(network).not.toHaveBeenCalled();
  expect(await logs()).toEqual([]);
});

it('binds template and readback to the authenticated account, records intent and writes only platform defaults',async()=>{
  hook=async stage=>{
    if(stage==='expr/open') expect((await logs()).map(r=>r.action)).toEqual([expect.stringMatching(/^intent:[a-f0-9]{64}:[a-f0-9]{64}$/u)]);
  };
  cacheFails=true;
  expect((await submit()).data).toEqual({request_id:id,committed:true,cache_status:'pending'});
  expect(network.mock.calls.map(([url])=>String(url))).toEqual(['user/login','user/info',template,'expr/open','user/info'].map(s=>root+s));
  const options=network.mock.calls[2][1];
  expect(options).toMatchObject({method:'GET',redirect:'manual'});
  expect(new Headers(options?.headers).get('authorization')).toBe('Bearer-'+token);
  expect(String(writes()[0][1]?.body)).toBe('');
  const rows=await configs();
  expect(rows.map(r=>r.value)).toEqual(['"42"',...Object.values(sender).slice(1).map(v=>JSON.stringify(v)),'0','"old"']);
  expect(cleared.mock.calls.map(([key])=>key)).toEqual(keys.map(k=>'cfg_config_export_'+k));
  cacheFails=false;
  network.mockClear();
  expect((await submit()).data).toEqual({request_id:id,committed:true,cache_status:'cleared'});
  expect((await submit(sender,other)).status).toBe(409);
  expect((await submit({...sender,to_name:'另一人'})).status).toBe(409);
  expect(network).not.toHaveBeenCalled();
  expect(await logs()).toHaveLength(2);
  expect(JSON.stringify(await logs())).not.toMatch(/1380000000|synthetic|TEST123|合成地址|测试人/iu);
});

it('accepts form fields and an existing carrier code setting without reopening an active account',async()=>{
  opened=true;
  catalog={data:[item]};
  await f.db.insert(systemConfig).values(definition('com'));
  expect((await submit(new URLSearchParams(sender).toString(),full,{'Content-Type':'application/x-www-form-urlencoded'})).status).toBe(200);
  expect((await configs()).at(-1)?.value).toBe('"SF"');
  expect(writes()).toHaveLength(0);
});

it('requires unique platform config and carrier records',async()=>{
  expect((await submit({...sender,com:'UNKNOWN'})).status).toBe(409);
  await f.db.insert(expressCompany).values({...carrier,id:43});
  expect((await submit()).status).toBe(409);
  await f.db.delete(expressCompany).where(eq(expressCompany.id,43));
  await f.db.insert(systemConfig).values(definition('id'));
  expect((await submit()).status).toBe(409);
  expect(network).not.toHaveBeenCalled();
});

it('rejects foreign, duplicated, mismatched or missing templates and account changes',async()=>{
  for(catalog of [[],[item,item],[{...item,com:'ZT'}],[{...item,tempId:'other'}],[{...item,account:'other'}]])
    expect((await submit()).status).not.toBe(200);
  catalog=[item];
  owner='13800000003';
  expect((await submit()).status).not.toBe(200);
  expect(writes()).toHaveLength(0);
  expect(await logs()).toEqual([]);
});

it('keeps intent across failed local writes, rolls back defaults and recovers without another activation',async()=>{
  const before=await configs();
  await f.db.execute(sql.raw("ALTER TABLE system_config ADD CONSTRAINT fail_save CHECK(menu_name!='config_export_to_address' OR value='\"old\"')"));
  try {expect((await submit()).status).not.toBe(200);}
  finally {await f.db.execute(sql.raw('ALTER TABLE system_config DROP CONSTRAINT fail_save'));}
  expect(await configs()).toEqual(before);
  expect(await logs()).toHaveLength(1);
  expect(cleared).not.toHaveBeenCalled();
  expect((await submit()).status).toBe(200);
  expect(writes()).toHaveLength(1);
});

it('blocks repeated external writes on both aliases after an uncertain express request',async()=>{
  queryOpen=false;
  lost=true;
  expect((await submit()).status).toBe(502);
  expect((await submit()).status).toBe(409);
  expect((await query()).status).toBe(409);
  opened=true;
  expect((await submit()).status).toBe(200);
  expect(writes()).toHaveLength(1);
});

it('blocks express activation when an earlier query activation is unresolved',async()=>{
  queryOpen=false;
  lost=true;
  expect((await query()).status).toBe(502);
  expect((await submit()).status).toBe(409);
  expect(writes()).toHaveLength(1);
  expect(await logs()).toHaveLength(1);
});

it.each(['user/login','user/info',template,'expr/open','readback'])('checks live grants during %s',async step=>{
  const before=await configs();
  hook=async stage=>{if((stage==='user/info'&&opened?'readback':stage)===step)await rules(denied[1]);};
  expect((await submit()).status).not.toBe(200);
  expect(await configs()).toEqual(before);
  expect(writes()).toHaveLength(['expr/open','readback'].includes(step)?1:0);
});

it('detects a concurrent edit even when the provider has opened the account',async()=>{
  hook=async stage=>{if(stage==='expr/open')await f.db.update(systemConfig).set({value:'"new"'}).where(eq(systemConfig.menuName,'config_export_id'));};
  expect((await submit()).status).toBe(409);
  expect((await configs())[0].value).toBe('"new"');
  expect((await submit()).status).toBe(409);
  expect(writes()).toHaveLength(1);
});

it('supplies the existing status and shipping readers without turning on the shipping switch',async()=>{
  expect((await submit()).status).toBe(200);
  expect(await platformDumpDefaults(f.db)).toMatchObject({configured:true});
  await expect(readSheetDefaults(f.db,{type:'platform'})).rejects.toThrow('电子面单配置不可用');
  await f.db.update(systemConfig).set({value:'1'}).where(eq(systemConfig.menuName,'config_export_open'));
  expect(await readSheetDefaults(f.db,{type:'platform'})).toEqual({id:'42',express_temp_id:sender.temp_id,
    to_name:sender.to_name,to_tel:sender.to_tel,to_add:sender.to_address});
  expect((await submit()).status).toBe(409);
  expect(writes()).toHaveLength(1);
});

it('rejects another request number and suppresses duplicate writes while provider confirmation is outstanding',async()=>{
  let resume!:()=>void, started!:()=>void;
  const wait=new Promise<void>(done=>{resume=done;});
  const entered=new Promise<void>(done=>{started=done;});
  hook=async stage=>{if(stage==='expr/open'){started();await wait;}};
  const first=submit();
  try {
    await Promise.race([entered,first.then(()=>{throw Error('provider was not reached');})]);
    expect((await submit(sender,full,{'Idempotency-Key':crypto.randomUUID()})).status).toBe(409);
    expect((await submit()).status).toBe(409);
    expect(writes()).toHaveLength(1);
  } finally {resume();}
  expect((await first).status).toBe(200);
  expect(await logs()).toHaveLength(2);
});
