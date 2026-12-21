import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { databaseBackupFiles } from '@/services/admin/AdminDatabaseBackups';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { systemMenus, systemLog } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission, assertDelegablePermissions } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(()=>({session:vi.fn()}));
vi.mock('@/lib/di',async original=>({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession:session,
}));

const path = '/adminapi/system/backup/del_file', key = 'database_backup_erase.manage';
const grants = ['system.view','database_catalog.view','database_backups.view',key];
const role = grants.join(','), partial = grants.map(drop=>grants.filter(k=>k!==drop).join(','));
const file = {name:'20260202-145500-1.sql.gz',size:1024,uploaded_at:1770100000};
const headers = {'X-Admin-Confirmed':'erase-backup:'+file.name+':1024:1770100000'};
const fixture = new Uint8Array(1024);
fixture.set(new TextEncoder().encode('age-encryption.org/v1\n-> PRIVATE-synthetic-volume\n'));
const digest = (bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
const etag = "a".repeat(32), version = "original-volume";
const put = vi.fn();
const object = (bytes=fixture)=>({version,etag,key:'database-backups/'+file.name,size:file.size,uploaded:new Date(file.uploaded_at*1000),
  body:new ReadableStream({start(c){c.enqueue(bytes.slice(0,210));c.enqueue(bytes.slice(210));c.close();}})});
const read = vi.fn();
const approval = (overrides:Record<string,unknown>={})=>{
  const now = Math.floor(Date.now()/1000);
  return JSON.stringify({...file,version,action:'erase-volume',id:crypto.randomUUID(),admin_id:8100,sha256:digest(fixture),
    issued_at:now-1,expires_at:now+300,...overrides});
};
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const grant = (value:string|undefined)=>Object.assign(f.env,{DATABASE_BACKUP_ERASE:value});
const call = (who:string|null=role,data=JSON.stringify(file),extra:Record<string,string>=headers)=>f.request(path,who,'DELETE',data,extra);
const logs = ()=>f.db.select().from(systemLog);

beforeAll(async()=>{
  vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('Unexpected external request'));
  f=await adminLegacyHttp([systemLog],[role,...partial,'system.manage',key,partial[3]+',database_backup_download.manage',partial[3]+',1900041022']);
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values({id:1900041022,apiUrl:path.slice('/adminapi/'.length),methods:'DELETE',authType:2,access:1,uniqueAuth:key});
},30000);
beforeEach(async()=>{
  await f.exec('DELETE FROM system_log');
  put.mockReset().mockImplementation(async(key:string,_body:unknown,options:R2PutOptions)=>
    ({key,size:0,customMetadata:options.customMetadata,uploaded:new Date()}));
  read.mockReset().mockImplementation(async()=>object());
  Object.assign(f.env,{DATABASE_BACKUPS:{get:read,put},ASSETS_BUCKET:undefined,ROUTINE_SOURCE_PACKAGES:undefined});
  grant(approval());
});
afterAll(async()=>{
  try {
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
  } finally {await f?.close();vi.restoreAllMocks();}
});

async function refused(p:Response | Promise<Response>,status?:number) {
  const res = await p;
  expect(res.headers.get('cache-control')).toContain('no-store');
  expect(res.headers.has('Content-Disposition')).toBe(false);
  expect(res.headers.has('X-Backup-SHA256')).toBe(false);
  const raw = await res.text();
  expect(raw).not.toMatch(/PRIVATE|SELECT |age-encryption|database-backups|system_log|sha256|expires_at/iu);
  const payload = JSON.parse(raw);
  expect(payload.data).toBeNull();
  expect(payload.status).toEqual(status ?? expect.any(Number));
  expect(payload.status).not.toBe(200);
}

it('requires explicit platform grants and a confirmed, unambiguous same-origin DELETE',async()=>{
  expect(requiredAdminPermission('DELETE',path)).toBe(key);
  for (const method of ['GET','HEAD','POST','PUT']) expect(requiredAdminPermission(method,path)).toBeNull();
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys('1900041022')).not.toContain(key);
  expect(()=>assertDelegablePermissions(new Set(['system.manage']),[key])).toThrow();
  for (const who of [null,'customer',...partial,key,'system.manage',partial[3]+',1900041022',
    partial[3]+',database_backup_download.manage']) await refused(call(who));
  await f.exec('UPDATE system_admin SET division_id=2 WHERE id=8100');
  try {await refused(call(),400011);} finally {await f.exec('UPDATE system_admin SET division_id=0 WHERE id=8100');}
  const raw = JSON.stringify(file);
  for (const body of ['{}',raw.replace('{','{"name":"a",'),raw.replace('1024','"1024"'),raw.replace('20260202','20260230'),
    raw.replace(file.name,'../private.sql'),raw.replace('{','{"prefix":"a",')]) await refused(call(role,body),400);
  for (const header of ['x-admin-id','x-store-id','x-tenant-id','x-http-method-override','range','purpose','sec-fetch-dest','origin'])
    await refused(call(role,raw,{...headers,[header]:'bad'}),400);
  await refused(call(role,raw,{}),400);
  await refused(call(role,raw,{'X-Admin-Confirmed':'download-backup:'+file.name+':1024:1770100000'}),400);
  await refused(f.request(path+'?foo=1',role,'DELETE',raw,headers),400);
  expect(read).not.toHaveBeenCalled();
  expect(put).not.toHaveBeenCalled();
});

it('rejects foreign, stale and export-only approvals, changed generations, corrupt bytes and shared bindings',async()=>{
  for (const value of [undefined,approval({version:undefined,action:undefined}),approval({action:'download'}),
    approval({admin_id:8101}),approval({expires_at:1}),approval({name:'other'}),approval().replace('{','{"size":1024,')]) {
    grant(value);
    await refused(call());
  }
  grant(approval());
  Object.assign(f.env,{ASSETS_BUCKET:(f.env as any).DATABASE_BACKUPS});
  await refused(call(),503);
  expect(read).not.toHaveBeenCalled();
  Object.assign(f.env,{ASSETS_BUCKET:undefined});
  for (const row of [{...object(),version:'changed'},{...object(),etag:'*'},object(new Uint8Array(1024))]) {
    read.mockResolvedValueOnce(row);
    await refused(call());
  }
  expect(await logs()).toEqual([]);
  expect(put).not.toHaveBeenCalled();
});

it('does not write when authorization changes or the pre-write audit fails',async()=>{
  read.mockImplementationOnce(async()=>{grant(approval());return object();});
  await refused(call(),503);
  read.mockImplementationOnce(async()=>{await f.exec("UPDATE system_role SET rules='system.view' WHERE id=8100");return object();});
  try {await refused(call(),400011);} finally {await f.exec("UPDATE system_role SET rules='"+role+"' WHERE id=8100");}
  await f.exec(`CREATE FUNCTION drop_receipt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END $$;
    CREATE TRIGGER drop_receipt BEFORE INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION drop_receipt();`);
  try {await refused(call());} finally {await f.exec('DROP TRIGGER drop_receipt ON system_log; DROP FUNCTION drop_receipt()');}
  expect(put).not.toHaveBeenCalled();
  expect(await logs()).toEqual([]);
});

it('replaces only the approved ETag, hides valid empty markers and blocks replay',async()=>{
  const raw=approval(), id=JSON.parse(raw).id;
  grant(raw);
  const response=await call();
  expect(response.headers.get('cache-control')).toContain('no-store');
  expect(await response.json()).toMatchObject({status:200,data:{...file,erased:true}});
  expect(put.mock.calls).toStrictEqual([['database-backups/'+file.name,new Uint8Array(0),
    {onlyIf:{etagMatches:etag},customMetadata:{erased:id}}]]);
  expect((await logs()).map(row=>JSON.parse(row.action).state)).toEqual(['intent','erased']);
  expect(JSON.stringify(await logs())).not.toContain(file.name);
  const marker=await put.mock.results[0].value;
  const list=vi.fn().mockResolvedValue({objects:[marker],truncated:false});
  Object.assign(f.env,{DATABASE_BACKUPS:{get:read,put,list}});
  expect(await databaseBackupFiles(f.env)).toStrictEqual({count:0,list:[]});
  for (const objects of [[marker,marker],[{...marker,size:1}],[{...marker,customMetadata:{erased:'unknown'}}]]) {
    list.mockResolvedValueOnce({objects,truncated:false});
    await expect(databaseBackupFiles(f.env)).rejects.toThrow('数据库备份目录不可用');
  }
  await refused(call(),409);
  expect(put).toHaveBeenCalledTimes(1);
});

it('leaves a consumed intent on a racing replacement or uncertain acknowledgement',async()=>{
  for (const status of [409,503,503]) {
    grant(approval());
    if (status===409) put.mockResolvedValueOnce(null);
    else if (put.mock.calls.length===1) put.mockRejectedValueOnce(Error('PRIVATE'));
    else put.mockResolvedValueOnce({key:'wrong',size:0});
    await refused(call(),status);
    await refused(call(),409);
  }
  expect(put).toHaveBeenCalledTimes(3);
  expect((await logs()).map(row=>JSON.parse(row.action).state)).toEqual(['intent','intent','intent']);
});

it('consumes a grant only once when the original read loses a race',async()=>{
  let release!:()=>void, started!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  const ready=new Promise<void>(resolve=>{started=resolve;});
  read.mockImplementationOnce(async()=>{started();await gate;return object();});
  const delayed=call();
  await ready;
  try {expect(await (await call()).json()).toMatchObject({status:200});} finally {release();}
  await refused(delayed,409);
  expect(put).toHaveBeenCalledTimes(1);
});

it('requires typing the selected file name and checks the returned selection in the mounted catalog',async()=>{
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
  const token = 'fixture-session';
  let tamper = false;

  const prompt = vi.fn().mockReturnValueOnce('wrong').mockReturnValue(file.name);
  vi.stubGlobal('window',{prompt});
  vi.stubGlobal('localStorage',{getItem:(k:string)=>k==='admin_token'?token:
    JSON.stringify({userInfo:{id:8100,level:1,division_id:0},uniqueAuth:grants,menus:[]})});
  Object.assign(f.env,{DATABASE_BACKUPS:{get:read,put,list:async()=>({objects:[object()],truncated:false})}});
  http.defaults.adapter = async config=>{
    const uri = http.getUri(config);
    const res = await f.request(uri,role,config.method.toUpperCase(),config.data,uri===path?
      {'X-Admin-Confirmed':config.headers['X-Admin-Confirmed']}:{});
    const data = await res.json() as {data:typeof file};
    if (tamper && uri===path) data.data.size++;
    return {config,data,status:res.status,headers:{}};
  };
  try {
    app.mount({});
    await vi.waitFor(()=>expect(view.tables.value.length).toBeGreaterThan(0));
    await view.openBackups();
    const selected = view.backups.value[0];
    await view.eraseVolume(selected);
    expect(prompt).toHaveBeenCalledWith(expect.stringContaining(file.name));
    expect(put).not.toHaveBeenCalled();
    tamper=true;
    await view.eraseVolume(selected);
    expect(view.eraseError.value).toContain('无法确认');
    expect(view.backups.value).toEqual([file]);
    tamper=false;
    grant(approval());
    await view.eraseVolume(selected);
    expect(view.backups.value).toEqual([]);
    expect(put).toHaveBeenCalledTimes(2);
  } finally {app.unmount();vi.unstubAllGlobals();}
});

it('reports an uncertain result and prevents replay if SQL completion fails after storage succeeds',async()=>{
  await f.exec(`CREATE FUNCTION lose_completion() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
    IF NEW.action LIKE '%"erased"%' THEN RETURN NULL; END IF;
    RETURN NEW; END $$;
    CREATE TRIGGER lose_completion BEFORE INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION lose_completion();`);
  try {await refused(call(),503);} finally {await f.exec('DROP TRIGGER lose_completion ON system_log; DROP FUNCTION lose_completion()');}
  expect((await logs()).map(row=>JSON.parse(row.action).state)).toEqual(['intent']);
  await refused(call(),409);
  expect(put).toHaveBeenCalledTimes(1);
});
