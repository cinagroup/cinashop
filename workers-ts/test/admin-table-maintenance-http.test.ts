import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { afterAll,beforeAll,expect,it,vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { systemLog,systemMenus } from '@/models/schema';
import { ADMIN_TABLE_MAINTENANCE_SQL } from '@/migrations/adminTableMaintenance';
import { requiredAdminPermission, AdminPermissionService } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const {open}=vi.hoisted(()=>({open:vi.fn()}));
vi.mock('@/lib/di',async original=>({...await original<typeof import('@/lib/di')>(),createAdminDatabaseSession:open}));
const root='/adminapi/system/backup/',table='system_config';
const catalog='system.view,database_catalog.view';
const grants=['database_optimize.manage','database_repair.manage'];
const role=catalog+','+grants.join(','),other=role+',system.manage',numeric=catalog+',1900031010,1900031011';
const partial=[catalog,numeric,'system.manage',grants.join(','),...grants.map(k=>catalog+','+k)];
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async()=>{
  f=await adminLegacyHttp([systemLog],[role,other,...partial]);
  open.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values(['optimize','repair'].map((op,i)=>({
    id:1900031010+i,apiUrl:'system/backup/'+op,methods:'PUT',authType:2,access:1,uniqueAuth:grants[i]})));
  await f.exec(`CREATE ROLE table_operator NOLOGIN;
    CREATE ROLE table_owner NOLOGIN;
    GRANT CREATE ON DATABASE "${(await f.db.execute(sql`select current_database() as name`))[0].name}" TO table_owner;
    GRANT CREATE ON SCHEMA public TO table_owner;
    GRANT SELECT,UPDATE ON system_admin,system_role TO table_operator;
    GRANT SELECT ON system_menus TO table_operator;
    GRANT SELECT,INSERT ON system_log TO table_operator;
    GRANT USAGE ON SEQUENCE system_log_id_seq TO table_operator;
    SET ROLE table_owner;
    CREATE TABLE system_config(id int PRIMARY KEY, raw text NOT NULL);
    CREATE INDEX by_raw ON system_config(raw);
    INSERT INTO system_config VALUES(20,'private-2'),(10,'private-1');
    ${ADMIN_TABLE_MAINTENANCE_SQL}
    GRANT USAGE ON SCHEMA cinashop_maintenance TO table_operator;
    GRANT EXECUTE ON FUNCTION cinashop_maintenance.run_v1(uuid,integer,text,text) TO table_operator;
    RESET ROLE;`);
},30000);
afterAll(async()=>{await f?.close();});
async function approve(action:string,expired=false) {
  const id=crypto.randomUUID();
  await f.exec(`SET ROLE table_owner;
    INSERT INTO cinashop_maintenance.approval(id,actor,target,operation,original,issued,expires)
    VALUES('${id}',8100,'system_config','${action}',cinashop_maintenance.fingerprint('system_config'),
      clock_timestamp()-interval '1 minute',clock_timestamp()+interval '${expired?'-1 second':'5 minutes'}');
    RESET ROLE;`);
  return id;
}
async function send(action:string,id:string,who:string|null=role,body?:string,headers:Record<string,string>={}) {
  await f.exec('SET ROLE table_operator');
  try {
    const response=await f.request(root+action,who,'PUT',body??JSON.stringify({table,approval_id:id}),{
      'X-Admin-Confirmed':'table-'+action+':'+table+':'+id,...headers});
    expect(response.headers.get('cache-control')).toContain('no-store');
    const raw=await response.text();
    expect(raw).not.toContain(id);
    expect(raw).not.toMatch(/private-|cinashop_maintenance|table_owner|table_operator|relfilenode|by_raw/iu);
    return JSON.parse(raw);
  } finally {await f.exec('RESET ROLE');}
}
const files=async()=>[...await f.db.execute(sql`select relname,relfilenode::int from pg_class where relname in
  ('system_config','system_config_pkey','by_raw') order by relname`)].map(x=>x.relfilenode);
const values=async()=>[...await f.db.execute(sql`select * from system_config order by id`)];
const done=async(id:string)=>(await f.db.execute(sql`select finished is not null as used from cinashop_maintenance.approval where id=${id}::uuid`))[0].used;
it.each(['optimize','repair'])('executes %s under a limited role and verifies the physical files and replay',async action=>{
  const id=await approve(action),prior=await files(),data=await values();
  expect(await send(action,id)).toMatchObject({status:200,data:{completed:true,replayed:false,table,operation:action}});
  const after=await files();
  expect(after[0]).not.toBe(prior[0]);
  expect(after[2]).not.toBe(prior[2]);
  expect(after[1]===prior[1]).toBe(action==='repair');
  expect(await values()).toEqual(data);
  expect(await done(id)).toBe(true);
  expect(await send(action,id)).toMatchObject({status:200,data:{replayed:true}});
  expect(await files()).toEqual(after);
  const events=(await f.db.select().from(systemLog)).filter(row=>row.type==='table_'+action);
  expect(events).toHaveLength(1);
  expect(JSON.stringify(events)).not.toContain(id);
});
it.each(['optimize','repair'])('separates %s authorization and rejects menu or session inheritance',async action=>{
  const ix=action==='optimize'?0:1;
  expect(requiredAdminPermission('PUT',root+action)).toBe(grants[ix]);
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys(numeric)).not.toContain(grants[ix]);
  const id=await approve(action);
  for(const who of [null,'customer',...partial.filter(r=>r!==catalog+','+grants[ix])])
    expect((await send(action,id,who)).status).not.toBe(200);
  expect((await send(action,id,other)).status).toBe(409);
  expect((await send(ix?'optimize':'repair',id)).status).toBe(409);
  for(const header of ['X-Admin-Confirmed','origin','purpose','x-admin-id','x-store-id','x-method-override'])
    expect((await send(action,id,role,undefined,{[header]:'invalid'})).status).toBe(400);
  for(const target of ['other','pg_class','system_admin','system_role','system_log','public.system_config','system_config;drop table x'])
    expect((await send(action,id,role,JSON.stringify({table:target,approval_id:id}))).status).toBe(400);
  for(const bad of ['{}','{"table":"system_config","table":"other","approval_id":"'+id+'"}',JSON.stringify({table,approval_id:id,force:true})])
    expect((await send(action,id,role,bad)).status).toBe(400);
  expect(await done(id)).toBe(false);
});
it('rejects expired and superseded approvals',async()=>{
  const id=await approve('repair');
  expect((await send('repair',await approve('repair',true))).status).toBe(409);
  await f.exec('REINDEX INDEX by_raw');
  expect((await send('repair',id)).status).toBe(409);
  expect(await done(id)).toBe(false);
});
it('rolls the rewrite and approval back together if auditing fails',async()=>{
  const id=await approve('optimize'),before=await files();
  await f.exec('REVOKE INSERT ON system_log FROM table_operator');
  try {expect((await send('optimize',id)).status).toBe(503);}
  finally {await f.exec('GRANT INSERT ON system_log TO table_operator');}
  expect(await files()).toEqual(before);
  expect(await done(id)).toBe(false);
  expect((await send('optimize',id)).status).toBe(200);
});

it('keeps a replacement table untouched and rejects over-granted execution roles',async()=>{
  const id=await approve('repair');
  await f.exec('ALTER TABLE system_config RENAME TO previous_config; SET ROLE table_owner; CREATE TABLE system_config(id int PRIMARY KEY); RESET ROLE;');
  try {
    expect((await send('repair',id)).status).toBe(409);
    expect(await done(id)).toBe(false);
  } finally { await f.exec('DROP TABLE system_config; ALTER TABLE previous_config RENAME TO system_config'); }
  await f.exec('GRANT SELECT ON cinashop_maintenance.approval TO table_operator');
  try {expect((await send('repair',id)).status).toBe(503);}
  finally {await f.exec('REVOKE SELECT ON cinashop_maintenance.approval FROM table_operator');}
  expect(await done(id)).toBe(false);
});

it('requires an exact table confirmation and verifies the maintenance receipt in the mounted catalog',async()=>{
  const admin = resolve(import.meta.dirname, '../../view/admin-ts');
  const require = createRequire(resolve(admin, 'package.json'));
  const { parse, compileScript, compileTemplate } = require('@vue/compiler-sfc');
  const filename = resolve(admin, 'src/components/DatabaseCatalog.vue');
  const { descriptor, errors } = parse(readFileSync(filename, 'utf8'), { filename });
  expect(errors).toEqual([]);
  const script = compileScript(descriptor, { id: 'catalog' });
  expect(compileTemplate({ source: descriptor.template.content, filename, id: 'catalog',
    compilerOptions: { bindingMetadata: script.bindings } }).errors).toEqual([]);
  const bundle = await build({ absWorkingDir: admin, bundle: true, platform: 'node', format: 'cjs',
    alias: { '@': resolve(admin, 'src') }, write: false, external: ['axios', 'vue'],
    define: { 'import.meta.env.DEV': 'false' },
    stdin: { loader: 'ts', resolveDir: resolve(filename, '..'), contents: script.content + "\nexport { default as http } from '@/utils/request';" } });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', bundle.outputFiles[0].text)(require, module, module.exports);
  const { default: component, http } = module.exports as {
    default: { setup(props: object, context: object): any };
    http: { getUri(config: unknown): string; defaults: { adapter?: (config: any) => Promise<unknown> } };
  };
  const { createRenderer } = require('vue');
  const renderer = createRenderer({
    createComment: () => ({}), insert() {}, remove() {}, parentNode: () => null, nextSibling: () => null,
  });
  let view: ReturnType<typeof component.setup>;
  const app = renderer.createApp({ setup() { view = component.setup({}, { expose() {} }); return () => null; } });

const id=await approve('repair');
  const prompt=vi.fn().mockReturnValueOnce(id).mockReturnValueOnce('wrong');
  vi.stubGlobal('window',{prompt});
  vi.stubGlobal('localStorage',{getItem:(k:string)=>k==='admin_token'?'synthetic-token':
    JSON.stringify({userInfo:{id:8100,level:1,division_id:0},uniqueAuth:role.split(','),menus:[]})});
  let writes=0,tamper=true;
  http.defaults.adapter=async config=>{
    const url=http.getUri(config);
    if(config.method==='get'){
      const response=await f.request(url,role);
      return {config,data:await response.json(),status:response.status,headers:{}};
    }
    writes++;
    expect(url).toBe(root+'repair');
    expect(config.method).toBe('put');
    const result=await send('repair',id,role,config.data,{'X-Admin-Confirmed':config.headers['X-Admin-Confirmed']});
    if(tamper) result.data.table='different';
    return {config,data:result,status:200,headers:{}};
  };
  try {
    app.mount({});
    await vi.waitFor(()=>expect(view.tables.value.length).toBeGreaterThan(0));
    const selected=view.tables.value.find((row:{name:string})=>row.name===table);
    await view.openTable(selected);
    await view.runMaintenance('repair');
    expect(writes).toBe(0);
    for(const flag of [true,false]){
      tamper=flag;
      prompt.mockReturnValueOnce(id).mockReturnValueOnce(table);
      await view.runMaintenance('repair');
      expect(view.maintenanceOK.value).toBe(!flag);
      expect(view.maintenanceNote.value).toContain(flag?'无法确认':'已有回执');
    }
    expect(writes).toBe(2);
    expect(await done(id)).toBe(true);
  } finally {app.unmount();vi.unstubAllGlobals();}
});
