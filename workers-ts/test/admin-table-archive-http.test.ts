import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { afterAll,beforeAll,beforeEach,expect,it,vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { systemLog,systemMenus } from '@/models/schema';
import { hash,type ArchiveEnv,type ArchiveFile } from '@/services/admin/AdminTableArchiveCodec';
import { requiredAdminPermission,AdminPermissionService } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const {open}=vi.hoisted(()=>({open:vi.fn()}));
vi.mock('@/lib/di',async original=>({...await original<typeof import('@/lib/di')>(),createAdminDatabaseSession:open}));
const root='/adminapi/system/backup/',table='article_category';
const catalog='system.view,database_catalog.view,database_backups.view';
const grants=['database_backup_create.manage','database_backup_import.manage'];
const all=catalog+','+grants.join(',')+',database_backup_download.manage,database_backup_erase.manage';
const partial=[catalog,catalog+',1900031101,1900031102','system.manage',grants.join(','),...grants.map(g=>catalog+','+g)];
const key=Buffer.alloc(32,5);key[3]=12;
const files=new Map<string,{key:string;size:number;uploaded:Date;bytes:Uint8Array;version:string;etag:string}>();
const list=vi.fn(async()=>({objects:[...files.values()],truncated:false}));
const readFile=async(path:string)=>{
  const file=files.get(path);
  return file?{...file,body:new Response(file.bytes.slice()).body}:null;
};
const get=vi.fn(readFile);
const put=vi.fn(async(path:string,bytes:Uint8Array,options:any)=>{
  const old=files.get(path);
  if (options.onlyIf.etagDoesNotMatch==='*'?old:!old || options.onlyIf.etagMatches!==old.etag) return null;
  const file={customMetadata:options.customMetadata,key:path,size:bytes.length,bytes:bytes.slice(),version:crypto.randomUUID(),etag:'a'.repeat(32),uploaded:new Date()};
  files.set(path,file);
  return file;
});
let f:Awaited<ReturnType<typeof adminLegacyHttp>>,env:ArchiveEnv;
let database:string,oid:number;
beforeAll(async()=>{
  vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('Unexpected I/O'));
  f=await adminLegacyHttp([systemLog],[all,...partial]);
  open.mockReturnValue(f.session);
  env=f.env;
  await f.db.insert(systemMenus).values(['backup','import'].map((op,i)=>({
    id:1900031101+i,apiUrl:'system/backup/'+op,methods:i?'POST':'PUT',authType:2,access:1,uniqueAuth:grants[i]})));
  await f.exec(`create table article_category(id serial primary key,name text,amount numeric(24,6),extra jsonb,stamp timestamptz,raw bytea)`);
  const [meta]=await f.db.execute(sql`select current_database() as db,'article_category'::regclass::oid::int as oid`);
  database=String(meta.db);oid=Number(meta.oid);
},30000);
beforeEach(async()=>{
  files.clear();list.mockClear();get.mockClear();put.mockClear();
  Object.assign(env,{DATABASE_TABLE_ARCHIVE_KEY:key.toString('base64url'),DATABASE_BACKUPS:{list,get,put},
    DATABASE_BACKUP_CREATE:undefined,DATABASE_BACKUP_IMPORT:undefined,DATABASE_BACKUP_EXPORT:undefined,DATABASE_BACKUP_ERASE:undefined});
  await f.exec(`truncate article_category,system_log restart identity;
    insert into article_category(name,amount,extra,stamp,raw) values
    ('private-甲, "乙" (一)'||chr(10)||chr(92),9007199254740995.000011,'{"k":"quoted","id":9007199254740993}','2025-12-12T00:00:00Z',decode('0001ff','hex')),
    ('',0,'null',null,null),(null,null,null,null,null)`);
});
afterAll(async()=>{expect(fetch).not.toHaveBeenCalled();vi.restoreAllMocks();await f?.close();});
const clock=()=>Math.floor(Date.now()/1000);
const path=(name:string)=>'database-backups/'+name;
function prepare(number=1,volumes?:{source:ArchiveFile;rollback:ArchiveFile},overrides:Record<string,unknown>={}) {
  const action=volumes?'import':'backup',approval_id=crypto.randomUUID();
  const name=volumes?.source.name??'20261220-010101-'+number+'.backup';
  const grant={action,id:approval_id,admin_id:8100,table,name,database,oid,key_sha256:hash(key),
    issued_at:clock(),expires_at:clock()+300,...volumes,...overrides};
  env[volumes?'DATABASE_BACKUP_IMPORT':'DATABASE_BACKUP_CREATE']=JSON.stringify(grant);
  const selection=volumes?{size:volumes.source.size,uploaded_at:volumes.source.uploaded_at}:undefined;
  return {action,approval_id,name,body:{approval_id,table,name,...selection},headers:{
    'X-Admin-Confirmed':['table',action,table,name,approval_id,...(selection?[selection.size,selection.uploaded_at]:[])].join(':')}};
}
async function send(cmd:ReturnType<typeof prepare>,who:string|null=all,body=JSON.stringify(cmd.body),extra:Record<string,string>={}) {
  const response=await f.request(root+cmd.action,who,cmd.action==='import'?'POST':'PUT',body,{...cmd.headers,...extra});
  expect(response.headers.get('cache-control')).toContain('no-store');
  const text=await response.text();
  expect(text).not.toMatch(/private-|900719925|database-backups|key_sha256|system_log|cinashop-table|SELECT /iu);
  expect(text).not.toContain(cmd.approval_id);
  return JSON.parse(text);
}
const live=async()=>[...await f.db.execute(sql`select c::text as row from article_category c order by id`)];
async function backup(number=1){
  const cmd=prepare(number);
  expect(await send(cmd)).toMatchObject({status:200,data:{completed:true,table,operation:'backup',name:cmd.name,replayed:false}});
  const item=files.get(path(cmd.name))!;
  expect(put.mock.calls.at(-1)?.[2].onlyIf).toEqual({etagDoesNotMatch:'*'});
  expect(new TextDecoder().decode(item.bytes)).not.toMatch(/private-|article_category|900719925/u);
  return {name:cmd.name,size:item.size,uploaded_at:Math.floor(item.uploaded.getTime()/1000),
    version:item.version,sha256:hash(item.bytes)};
}
async function pair(){
  const source=await backup(1);
  await f.exec("update article_category set name='changed',amount=88 where id=1;delete from article_category where id=2");
  const rollback=await backup(2);
  return {source,rollback};
}
it('round trips actual encrypted rows and never re-executes a consumed restore',async()=>{
  const before=await live(),versions=await pair(),cmd=prepare(0,versions);
  expect(await live()).not.toEqual(before);
  expect(await send(cmd)).toMatchObject({status:200,data:{completed:true,replayed:false,operation:'import'}});
  expect(await live()).toEqual(before);
  await f.exec("update article_category set name='newer' where id=2");
  const later=await live();
  expect(await send(cmd)).toMatchObject({status:200,data:{replayed:true}});
  expect(await live()).toEqual(later);
  expect(put).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(await f.db.select().from(systemLog))).not.toMatch(/private-|900719925|article_category/u);
});
it('keeps write permissions separate and refuses malformed or expired grants before publication',async()=>{
  const cmd=prepare();
  expect(requiredAdminPermission('PUT',root+'backup')).toBe(grants[0]);
  expect(requiredAdminPermission('POST',root+'import')).toBe(grants[1]);
  const keys=await new AdminPermissionService(f.session.container).resolveRulePermissionKeys(partial[1]);
  for(const grant of grants) expect(keys).not.toContain(grant);
  for(const who of [...partial.filter(p=>p!==catalog+','+grants[0]),null,'customer']) expect((await send(cmd,who)).status).not.toBe(200);
  for(const header of ['origin','purpose','x-store-id','x-admin-id','x-http-method-override','X-Admin-Confirmed'])
    expect((await send(cmd,all,undefined,{[header]:'bad'})).status).toBe(400);
  for(const bad of [{table:'system_admin'},{table:'pg_class'},{name:'../test.backup'},{force:true}])
    expect((await send(cmd,all,JSON.stringify({...cmd.body,...bad}))).status).toBe(400);
  for(const override of [{id:crypto.randomUUID()},{expires_at:clock()},{issued_at:clock()+60},{admin_id:1},{oid:oid+1},
    {database:'other'},{table:'system_config'},{key_sha256:'0'.repeat(64)},{action:'import'},{extra:1}])
    expect((await send(prepare(1,undefined,override))).status).not.toBe(200);
  expect(put).not.toHaveBeenCalled();
});
it('requires exact current data, both pinned ciphertexts and an unmodified schema',async()=>{
  const versions=await pair(),cmd=prepare(0,versions);
  const target=files.get(path(versions.source.name))!,before=await live();
  const original=target.bytes.slice();
  target.bytes[75]^=1;
  expect((await send(cmd)).status).not.toBe(200);
  expect(await live()).toEqual(before);
  target.bytes=original;
  await f.exec("update article_category set amount=30 where id=1");
  const changed=await live();
  expect((await send(cmd)).status).toBe(409);
  expect(await live()).toEqual(changed);
  await f.exec("update article_category set amount=88 where id=1;alter table article_category rename column amount to later");
  try {expect((await send(cmd)).status).toBe(409);}
  finally {await f.exec('alter table article_category rename column later to amount');}
});

it('rolls the entire replacement back on receipt failure or an unsafe sequence position',async()=>{
  const cmd=prepare(0,await pair()),before=await live(),logs=await f.db.select().from(systemLog);
  await f.exec("alter table system_log add constraint reject_restore check(type<>'table_import')");
  try {
    expect((await send(cmd)).status).not.toBe(200);
    expect(await live()).toEqual(before);
  } finally {await f.exec('alter table system_log drop constraint reject_restore');}
  await f.exec("alter sequence article_category_id_seq restart with 2");
  expect((await send(cmd)).status).toBe(409);
  expect(await live()).toEqual(before);
  expect(await f.db.select().from(systemLog)).toEqual(logs);
  await f.exec("alter sequence article_category_id_seq restart with 4");
  expect((await send(cmd)).status).toBe(200);
  const inserted=await f.db.execute(sql`insert into article_category default values returning id`);
  expect([...inserted]).toStrictEqual([{id:4}]);
});
it('rejects an untrusted version, a modified authentication tag even with a new digest, or changed authority',async()=>{
  const versions=await pair(),before=await live(),cmd=prepare(0,versions);
  for (const who of [...partial.filter(p=>p!==catalog+','+grants[1]),null,'customer'])
    expect((await send(cmd,who)).status).not.toBe(200);
  const item=files.get(path(versions.rollback.name))!;
  item.version=crypto.randomUUID();
  expect((await send(cmd)).status).toBe(409);
  item.version=versions.rollback.version;
  const offset=item.bytes.length-8;
  item.bytes[offset]=item.bytes[offset]===65?66:65;
  expect((await send(prepare(0,{...versions,rollback:{...versions.rollback,sha256:hash(item.bytes)}}))).status).not.toBe(200);
  expect(await live()).toEqual(before);
});
it('never republishes an ambiguous write, replaces an existing object, or repeats a completed save',async()=>{
  const cmd=prepare();
  put.mockRejectedValueOnce(Error('private-provider error'));
  expect((await send(cmd)).status).not.toBe(200);
  expect((await send(cmd)).status).toBe(409);
  const good=prepare(2);
  expect((await send(good)).status).toBe(200);
  expect((await send(good)).data.replayed).toBe(true);
  expect((await send(prepare(2))).status).not.toBe(200);
  expect(put).toHaveBeenCalledTimes(2);
});
it('exports and conditionally erases JWE only on separate explicit format approvals',async()=>{
  const {name,size,uploaded_at,sha256,version}=await backup();
  const file={name,size,uploaded_at};
  const grant={...file,id:crypto.randomUUID(),admin_id:8100,sha256,issued_at:clock(),expires_at:clock()+300};
  const download=()=>f.request('/adminapi/backup/download?name='+name+'&size='+size+'&uploaded_at='+uploaded_at,all,'GET',
    undefined,{'X-Admin-Confirmed':['download-backup',name,size,uploaded_at].join(':')});
  Object.assign(env,{DATABASE_BACKUP_EXPORT:JSON.stringify(grant)});
  expect((await download()).headers.has('content-disposition')).toBe(false);
  const format='cinashop-table-v1';
  Object.assign(env,{DATABASE_BACKUP_EXPORT:JSON.stringify({...grant,format,id:crypto.randomUUID()})});
  const res=await download();
  expect(res.headers.get('content-disposition')).toBe('attachment; filename="'+name+'.jwe"');
  expect(hash(new Uint8Array(await res.arrayBuffer()))).toBe(sha256);
  Object.assign(env,{DATABASE_BACKUP_ERASE:JSON.stringify({...grant,format,id:crypto.randomUUID(),version,action:'erase-volume'})});
  const erased=await f.request(root+'del_file',all,'DELETE',JSON.stringify(file),
    {'X-Admin-Confirmed':['erase-backup',name,size,uploaded_at].join(':')});
  expect(await erased.json()).toMatchObject({status:200,data:{erased:true}});
  expect(put.mock.calls.at(-1)?.[2].onlyIf).toEqual({etagMatches:'a'.repeat(32)});
  expect(files.get(path(name))?.size).toBe(0);
});

it('confirms, creates and restores a selected archive in the mounted catalog',async()=>{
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

const prompt=vi.fn(),writes:string[]=[];
  vi.stubGlobal('window',{prompt});
  vi.stubGlobal('localStorage',{getItem:(k:string)=>k==='admin_token'?'synthetic-token':
    JSON.stringify({userInfo:{id:8100,level:1,division_id:0},uniqueAuth:all.split(','),menus:[]})});
  let cmd=prepare(),tamper=false;
  http.defaults.adapter=async config=>{
    const url=http.getUri(config);
    if(config.method==='get'){
      const response=await f.request(url,all);
      return {config,data:await response.json(),status:response.status,headers:{}};
    }
    writes.push(config.method+' '+url);
    const response=await f.request(url,all,config.method.toUpperCase(),config.data,
      {'X-Admin-Confirmed':config.headers['X-Admin-Confirmed']});
    const data=await response.json() as {data:{name:string}};
    if(tamper) data.data.name='other';
    return {config,data,status:response.status,headers:{}};
  };
  try {
    app.mount({});
    await vi.waitFor(()=>expect(view.tables.value.length).toBeGreaterThan(0));
    await view.openTable(view.tables.value.find((row:{name:string})=>row.name===table));
    const before=await live();
    for(const input of ['wrong',table]){
      prompt.mockReturnValueOnce(cmd.name).mockReturnValueOnce(cmd.approval_id).mockReturnValueOnce(input);
      await view.runArchive();
      expect(writes.length).toBe(input===table?1:0);
    }
    expect(view.archiveOK.value).toBe(true);
    await f.exec("delete from article_category where id=3");
    const item=files.get(path(cmd.name))!;
    const source={name:cmd.name,size:item.size,uploaded_at:Math.floor(item.uploaded.getTime()/1000),
      version:item.version,sha256:hash(item.bytes)};
    cmd=prepare(0,{source,rollback:await backup(2)});
    view.back();
    await view.openBackups();
    const file=view.backups.value.find((row:{name:string})=>row.name===cmd.name);
    expect(file).toBeDefined();
    for(const flag of [true,false]){
      tamper=flag;
      prompt.mockReturnValueOnce(table).mockReturnValueOnce(cmd.approval_id).mockReturnValueOnce(table);
      await view.runArchive(file);
      expect(view.archiveOK.value).toBe(!flag);
      expect(view.archiveNote.value).toContain(flag?'无法确认':'已有回执');
    }
    expect(writes).toEqual(['put '+root+'backup','post '+root+'import','post '+root+'import']);
    expect(await live()).toEqual(before);
  } finally {app.unmount();vi.unstubAllGlobals();}
});

it('checks live roles after storage reads before taking the write lock',async()=>{
  const cmd=prepare(0,await pair()),before=await live();
  get.mockImplementationOnce(async key=>{
    await f.db.execute(sql`update system_role set rules=${catalog} where id=8100`);
    return readFile(key);
  });
  try {
    expect((await send(cmd)).status).not.toBe(200);
    expect(await live()).toEqual(before);
    expect((await f.db.select().from(systemLog)).map(log=>log.type)).not.toContain('table_import');
  } finally {await f.db.execute(sql`update system_role set rules=${all} where id=8100`);}
});
