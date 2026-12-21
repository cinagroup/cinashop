import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { systemMenus, systemLog } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission, assertDelegablePermissions } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(()=>({session:vi.fn()}));
vi.mock('@/lib/di',async original=>({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession:session,
}));

const path = '/adminapi/backup/download', key = 'database_backup_download.manage';
const grants = ['system.view','database_catalog.view','database_backups.view',key];
const role = grants.join(','), partial = grants.map(drop=>grants.filter(k=>k!==drop).join(','));
const file = {name:'20260202-145500-1.sql.gz',size:1024,uploaded_at:1770100000};
const url = path+'?name='+file.name+'&size=1024&uploaded_at=1770100000';
const headers = {'X-Admin-Confirmed':'download-backup:'+file.name+':1024:1770100000'};
const fixture = new Uint8Array(1024);
fixture.set(new TextEncoder().encode('age-encryption.org/v1\n-> PRIVATE-synthetic-volume\n'));
const digest = (bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
const object = (bytes=fixture)=>({key:'database-backups/'+file.name,size:file.size,uploaded:new Date(file.uploaded_at*1000),
  body:new ReadableStream({start(c){c.enqueue(bytes.slice(0,210));c.enqueue(bytes.slice(210));c.close();}})});
const read = vi.fn();
const approval = (overrides:Record<string,unknown>={})=>{
  const now = Math.floor(Date.now()/1000);
  return JSON.stringify({...file,id:crypto.randomUUID(),admin_id:8100,sha256:digest(fixture),
    issued_at:now-1,expires_at:now+300,...overrides});
};
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const grant = (value:string|undefined)=>Object.assign(f.env,{DATABASE_BACKUP_EXPORT:value});
const call = (who:string|null=role,addr=url,extra:Record<string,string>=headers)=>f.request(addr,who,'GET',undefined,extra);
const logs = ()=>f.db.select().from(systemLog);

beforeAll(async()=>{
  vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('Unexpected external request'));
  f=await adminLegacyHttp([systemLog],[role,...partial,'system.manage',key,partial[3]+',1900041021']);
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values({id:1900041021,apiUrl:path.slice('/adminapi/'.length),methods:'GET',authType:2,access:1,uniqueAuth:key});
},30000);
beforeEach(async()=>{
  await f.exec('DELETE FROM system_log');
  read.mockReset().mockImplementation(async()=>object());
  Object.assign(f.env,{DATABASE_BACKUPS:{get:read},ASSETS_BUCKET:undefined,ROUTINE_SOURCE_PACKAGES:undefined});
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

it('binds the signed client, prevents menu delegation and rejects partial, foreign or division actors',async()=>{
  const archive = JSON.parse(readFileSync('audit/config-class-author-source-binding-20261025.json','utf8'));
  const js = archive.PHP_sources.find((r:{file:string})=>r.file==='view/admin/src/api/system.js').raw_utf8;
  expect(createHash('sha256').update(js).digest('hex')).toBe('4e46fe5beffb82ac8d44923e4d9b545b03834fed13fe438ba67b922bc2b4ff5a');
  expect(js).toContain("export function filesDownloadApi(params) {\n    return request({\n        url: `backup/download`,\n        method: 'get',\n        params");
  expect(requiredAdminPermission('GET',path)).toBe(key);
  for (const method of ['HEAD','POST','DELETE','PUT']) expect(requiredAdminPermission(method,path)).toBeNull();
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys('1900041021')).not.toContain(key);
  expect(()=>assertDelegablePermissions(new Set(['system.manage']),[key])).toThrow();
  for (const who of [null,'customer',...partial,'system.manage',key,partial[3]+',1900041021']) await refused(call(who));
  await f.exec('UPDATE system_admin SET division_id=3 WHERE id=8100');
  try {await refused(call(),400011);} finally {await f.exec('UPDATE system_admin SET division_id=0 WHERE id=8100');}
  expect(read).not.toHaveBeenCalled();
});

it('rejects ambiguous selection, method substitution, prefetch, range, cross-origin and navigation',async()=>{
  for (const uri of [path,url+'&name=x',url+'&key=x',url.replace(file.name,'../file'),url.replace('20260202','20260230'),
    url.replace('1024','01024'),url.replace('1024','16777217'),url.replace('gz','gz%00')]) await refused(call(role,uri),400);
  for (const header of ['x-admin-id','x-store-id','x-tenant-id','x-http-method-override','range','purpose','sec-fetch-dest','origin'])
    await refused(call(role,url,{...headers,[header]:'bad'}),400);
  await refused(call(role,url,{}),400);
  await refused(call(role,url,{'X-Admin-Confirmed':'download-backup:other'}),400);
  const head = await f.request(url,role,'HEAD',undefined,headers);
  expect(head.headers.has('content-disposition')).toBe(false);
  expect(read).not.toHaveBeenCalled();
});

it('requires a valid independent, short-lived, recipient-bound approval and dedicated binding',async()=>{
  const now = Math.floor(Date.now()/1000);
  for (const value of [undefined,'{}',approval().replace('{','{"size":1024,'),approval({admin_id:8101}),approval({name:'other'}),
    approval({size:2}),approval({uploaded_at:1}),approval({issued_at:now+100}),approval({expires_at:now}),
    approval({expires_at:now+901}),approval({sha256:'invalid'}),approval({extra:1})]) {
    grant(value);
    await refused(call());
  }
  grant(approval());
  const bucket = {get:read};
  Object.assign(f.env,{DATABASE_BACKUPS:bucket,ASSETS_BUCKET:bucket});
  await refused(call(),503);
  Object.assign(f.env,{ASSETS_BUCKET:undefined,ROUTINE_SOURCE_PACKAGES:bucket});
  await refused(call(),503);
  expect(read).not.toHaveBeenCalled();
});

it('returns only the pinned volume and consumes the approval once before emitting bytes',async()=>{
  const res = await call();
  expect(res.headers.get('content-type')).toBe('application/octet-stream');
  expect(res.headers.get('content-disposition')).toBe('attachment; filename="'+file.name+'.age"');
  expect(res.headers.get('cache-control')).toContain('private, no-store');
  expect(res.headers.get('x-backup-sha256')).toBe(digest(fixture));
  expect(new Uint8Array(await res.arrayBuffer())).toEqual(fixture);
  await refused(call(),409);
  expect(read.mock.calls).toStrictEqual([['database-backups/'+file.name]]);
  expect(await logs()).toMatchObject([{adminId:8100,method:'GET',type:'backup_download',
    action:JSON.stringify({bytes:file.size,sha256:digest(fixture)})}]);
  expect(JSON.stringify(await logs())).not.toContain(file.name);
});

it('rejects incomplete, replaced, corrupt and unencrypted data without consuming the approval',async()=>{
  const tampered = fixture.slice();tampered[600]=4;
  for (const result of [null,{...object(),key:'elsewhere'},{...object(),size:1},{...object(),uploaded:new Date(0)},
    {...object(),range:{offset:0}},object(fixture.slice(0,511)),object(new Uint8Array(1025)),object(tampered)]) {
    read.mockResolvedValueOnce(result);
    await refused(call(),503);
  }
  const plain = new Uint8Array(1024);
  grant(approval({sha256:digest(plain)}));
  read.mockResolvedValueOnce(object(plain));
  await refused(call(),503);
  read.mockRejectedValueOnce(Error('PRIVATE'));
  await refused(call(),503);
  expect(await logs()).toEqual([]);
});

it('rechecks authorization and approval after storage and refuses release if audit is lost',async()=>{
  read.mockImplementationOnce(async()=>{grant(approval());return object();});
  await refused(call(),400011);
  read.mockImplementationOnce(async()=>{await f.exec("UPDATE system_role SET rules='system.view' WHERE id=8100");return object();});
  try {await refused(call(),400011);} finally {await f.exec("UPDATE system_role SET rules='"+role+"' WHERE id=8100");}
  await f.exec(`CREATE FUNCTION drop_receipt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END $$;
    CREATE TRIGGER drop_receipt BEFORE INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION drop_receipt();`);
  try {await refused(call());} finally {await f.exec('DROP TRIGGER drop_receipt ON system_log; DROP FUNCTION drop_receipt()');}
  expect(await logs()).toEqual([]);
});

it('delivers through the mounted catalog only after confirmation, digest and session checks',async()=>{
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
  let token = 'fixture-session', change = false, tamper = false;
  const link = {download:'',href:'',click:vi.fn()};
  const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
  vi.stubGlobal('window',{confirm});
  vi.stubGlobal('document',{createElement:()=>link});
  vi.stubGlobal('localStorage',{getItem:(k:string)=>k==='admin_token'?token:
    JSON.stringify({userInfo:{id:8100,level:1,division_id:0},uniqueAuth:grants,menus:[]})});
  Object.assign(f.env,{DATABASE_BACKUPS:{get:read,list:async()=>({objects:[object()],truncated:false})}});
  const requests:string[]=[];
  http.defaults.adapter = async config=>{
    const uri = http.getUri(config);
    requests.push(uri);
    const res = await f.request(uri,role,'GET',undefined,uri===url?
      {'X-Admin-Confirmed':config.headers['X-Admin-Confirmed']}:{});
    const data = config.responseType==='arraybuffer'?await res.arrayBuffer():await res.json();
    if (uri===url && data instanceof ArrayBuffer) {
      if (change) token='replaced';
      if (tamper) new Uint8Array(data)[900]^=1;
    }
    const responseHeaders:Record<string,string>={};
    res.headers.forEach((value,k)=>{responseHeaders[k]=value;});
    return {config,data,status:res.status,headers:responseHeaders};
  };
  try {
    app.mount({});
    await vi.waitFor(()=>expect(view.tables.value.length).toBeGreaterThan(0));
    await view.openBackups();
    expect(view.backups.value).toStrictEqual([file]);
    const selected = view.backups.value[0];
    await view.saveVolume(selected);
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining(file.name));
    expect(read).not.toHaveBeenCalled();
    await view.saveVolume(selected);
    expect(requests).toStrictEqual(['/adminapi/system/backup','/adminapi/system/backup/file_list',url]);
    expect(link.click).toHaveBeenCalledTimes(1);
    expect(link.download).toBe(file.name+'.age');
    expect(link.href).toMatch(/^blob:/);
    tamper=true;
    grant(approval());
    await view.saveVolume(selected);
    expect(view.downloadError.value).toContain('无法下载');
    expect(link.click).toHaveBeenCalledTimes(1);
    tamper=false;
    change=true;
    grant(approval());
    await view.saveVolume(selected);
    expect(view.backups.value).toEqual([]);
    expect(link.click).toHaveBeenCalledTimes(1);
    expect(await logs()).toHaveLength(3);
  } finally {app.unmount();vi.unstubAllGlobals();}
});

it('does not release a second copy if a parallel request consumes the grant during R2 access',async()=>{
  let release!:()=>void;
  const gate = new Promise<void>(resolve=>{release=resolve;});
  read.mockImplementationOnce(async()=>{await gate;return object();});
  const slow = call();
  try {
    await vi.waitFor(()=>expect(read).toHaveBeenCalledTimes(1));
    const fast = await call();
    expect(new Uint8Array(await fast.arrayBuffer())).toEqual(fixture);
  } finally {release();}
  await refused(slow,409);
  expect(await logs()).toHaveLength(1);
});

it('cancels a stalled reader without releasing a partially read volume',async()=>{
  const cancel = vi.fn();
  const body = new ReadableStream({start(c){c.enqueue(fixture.slice(0,32));},cancel});
  read.mockResolvedValueOnce({...object(),body});
  vi.useFakeTimers({toFake:['setTimeout','clearTimeout']});
  try {
    const slow = call();
    await vi.waitFor(()=>expect(body.locked).toBe(true));
    await vi.advanceTimersByTimeAsync(15001);
    await refused(slow,503);
    expect(cancel).toHaveBeenCalledOnce();
    expect(await logs()).toEqual([]);
  } finally {vi.useRealTimers();}
});
