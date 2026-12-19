import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { systemFile, systemMenus } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const root = '/adminapi/system/file', grant = 'file_history.view', role = 'system.view,' + grant;
const numeric = 'system.view,64,494', division = role+',user.view';
const denied = [grant,numeric,division,'system.view','system.manage','attachment.manage','system.view,database_catalog.view'];
const checksum = 'ae'.repeat(16);
const hidden = ['/home/PRIVATE-ROOT/.env','/var/www/public/../config/app.php','app/config/PRIVATE-secrets.php',
  'public/uploads/PRIVATE-avatar.php','//PRIVATE/server/share.php','C:/WINDOWS/PRIVATE-info.php',
  'https://example.com/app/PRIVATE-unsafe.php','app/PRIVATE-unsafe.php?token=1','app/.secret.php','private.key'];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('Unexpected external request'));
  f = await adminLegacyHttp([systemFile], [role,...denied]);
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values([
    { id:64,apiUrl:root,methods:'GET',authType:2,access:1 },
    { id:494,apiUrl:'system/file',methods:'GET',authType:2,access:1,uniqueAuth:grant },
  ]);
  await f.exec(`UPDATE system_admin SET division_id=8 WHERE id=8103;
    CREATE ROLE history_reader NOINHERIT;
    GRANT SELECT ON system_admin,system_role,system_menus,system_file TO history_reader`);
  await f.db.insert(systemFile).values([
    {id:11,filename:'/home/PRIVATE-ROOT/app/admin/Index.php',cthash:checksum,atime:'1730000000',mtime:'1720000000',ctime:'1722222222'},
    {id:7,filename:'C:\\PRIVATE-PATH\\route\\admin.php',mtime:'0'},
    ...hidden.map((filename,i)=>({id:i+21,filename,cthash:'b'.repeat(32),atime:'1111111111'})),
  ]);
},30000);
afterAll(async () => {
  try {
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
  } finally { await f?.close(); vi.restoreAllMocks(); }
});

async function get(url:string, rules:string|null=role, extra?:Record<string,string>) {
  const response = await f.request(url,rules,'GET',undefined,extra);
  expect(response.headers.get('Cache-Control')).toContain('no-store');
  const raw = await response.text();
  expect(raw).not.toMatch(/PRIVATE|bbbbbbbb|1111111111|\.env|server\/share|system_file|SELECT |synthetic-/i);
  return JSON.parse(raw);
}

it('binds the no-query request to the archived fileListApi',()=>{
  const proof = JSON.parse(readFileSync('audit/config-class-author-source-binding-20261025.json','utf8'));
  const source = proof.PHP_sources.find((row:{file:string})=>row.file==='view/admin/src/api/system.js').raw_utf8;
  expect(createHash('sha256').update(source).digest('hex')).toBe('4e46fe5beffb82ac8d44923e4d9b545b03834fed13fe438ba67b922bc2b4ff5a');
  expect(source.split('\n').slice(226,231).map((line:string)=>line.trim())).toEqual([
    'export function fileListApi() {','return request({','url: `system/file`,',"method: 'GET'",'});',
  ]);
});

it('reports imported project metadata without disclosing host locations, private paths or live scan claims',async()=>{
  const before = await f.db.select().from(systemFile).orderBy(systemFile.id);
  await f.exec('SET ROLE history_reader');
  try {
    const {status,data} = await get(root);
    expect(status).toBe(200);
    expect(data).toEqual({source:'php_snapshot',live_scan:false,count:hidden.length+2,hidden:hidden.length,list:[
      { id:7,filename:'route/admin.php',redacted:false,cthash:null,atime:null,mtime:'0',ctime:null },
      { id:11,filename:'app/admin/Index.php',redacted:false,cthash:checksum,atime:'1730000000',mtime:'1720000000',ctime:'1722222222' },
      ...hidden.map((_,i)=>({id:i+21,filename:null,redacted:true,cthash:null,atime:null,mtime:null,ctime:null})),
    ]});
  } finally { await f.exec('RESET ROLE'); }
  expect(await f.db.select().from(systemFile).orderBy(systemFile.id)).toEqual(before);
});

it('requires platform and direct read rights, rejects filesystem controls and respects revocation',async()=>{
  for (const verb of ['GET','HEAD']) expect(requiredAdminPermission(verb,root)).toBe(grant);
  for (const verb of ['POST','DELETE','PUT','PATCH']) expect(requiredAdminPermission(verb,root)).toBeNull();
  for (const rules of denied) expect(await get(root,rules),rules).toMatchObject({status:400011,data:null});
  for (const rules of [null,'customer']) expect((await get(root,rules)).status).not.toBe(200);
  for (const query of ['?path=app','?page=1','?filepath=../private','?clear=1','?hash=a&hash=b'])
    expect(await get(root+query)).toMatchObject({status:400,data:null});
  for (const name of ['x-store-id','x-tenant-id','x-supplier-id','content-length'])
    expect(await get(root,role,{[name]:'1'})).toMatchObject({status:400,data:null});
  const head = await f.request(root,role,'HEAD');
  expect(head.status).toBe(200);
  expect(await head.text()).toBe('');
  expect(head.headers.get('cache-control')).toContain('no-store');
  await f.exec("UPDATE system_role SET rules='system.view' WHERE id=8100");
  try { expect(await get(root)).toMatchObject({status:400011,data:null}); }
  finally { await f.exec("UPDATE system_role SET rules='system.view,file_history.view' WHERE id=8100"); }
});

it('fails closed for corrupted or unreadable snapshots, and distinguishes an empty import', async()=>{
  for (const field of ['cthash','ctime']) {
    await f.exec(`UPDATE system_file SET ${field}='invalid' WHERE id=7`);
    try { expect(await get(root)).toMatchObject({status:503,data:null}); }
    finally { await f.exec(`UPDATE system_file SET ${field}='' WHERE id=7`); }
  }
  await f.exec('ALTER TABLE system_file RENAME TO private_table');
  try {
    expect(await get(root)).toMatchObject({status:500,data:null});
    await f.exec('CREATE TABLE system_file (LIKE private_table)');
    try { expect(await get(root)).toMatchObject({status:200,data:{count:0,list:[],live_scan:false}}); }
    finally { await f.exec('DROP TABLE system_file'); }
  } finally { await f.exec('ALTER TABLE private_table RENAME TO system_file'); }
});

it('drives the mounted file snapshot through the real Axios client and drops stale and mismatched snapshot data', async () => {
  const admin = resolve(import.meta.dirname, '../../view/admin-ts');
  const require = createRequire(resolve(admin, 'package.json'));
  const { parse, compileScript, compileTemplate } = require('@vue/compiler-sfc');
  const filename = resolve(admin, 'src/components/FileSnapshot.vue');
  const { descriptor, errors } = parse(readFileSync(filename, 'utf8'), { filename });
  expect(errors).toEqual([]);
  const script = compileScript(descriptor, { id: 'file-snapshot' });
  expect(compileTemplate({ source: descriptor.template.content, filename, id: 'file-snapshot',
    compilerOptions: { bindingMetadata: script.bindings } }).errors).toEqual([]);
  const bundle = await build({ absWorkingDir: admin, bundle: true, platform: 'node', format: 'cjs',
    alias: { '@': resolve(admin, 'src') }, write: false, external: ['axios', 'vue'],
    define: { 'import.meta.env.DEV': 'false' },
    stdin: { loader: 'ts', resolveDir: admin, contents: script.content + "\nexport { default as http } from '@/utils/request';" } });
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
  let token = 'fixture-session', mismatch = false;
  const urls: string[] = [];
  const deferred: { release?: () => void } = {};
  let hold = false;
  vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'admin_token' ? token : 'session' });
  http.defaults.adapter = async config => {
    const url = http.getUri(config);
    urls.push(url);
    expect(config.method).toBe('get');
    expect(config.headers['Authori-zation']).toBe('Bearer fixture-session');
    const data = await get(url);
    if (mismatch) data.data.live_scan = true;
    if (hold) await new Promise<void>(done => { deferred.release = done; });
    return { config, data, status: 200, headers: {} };
  };
  try {
    app.mount({});
    await vi.waitFor(() => expect(view.rows.value).toHaveLength(hidden.length+2));
    expect(urls).toEqual([root]);
    expect(view.hidden.value).toBe(hidden.length);
    view.keyword.value = 'INDEX.PHP';
    expect(view.pageRows.value).toHaveLength(1);
    expect(view.pageRows.value[0].id).toBe(11);
    view.keyword.value = checksum;
    expect(view.pageRows.value).toHaveLength(1);
    mismatch = true;
    await view.refresh();
    expect(view.error.value).toContain('读取历史文件');
    expect(view.rows.value).toEqual([]);
    mismatch = false;
    hold = true;
    const pending = view.refresh();
    const release = await vi.waitFor(() => {
      if (!deferred.release) throw Error('Waiting for snapshot');
      return deferred.release;
    });
    token = 'another-session';
    release();
    await pending;
    expect(view.rows.value).toEqual([]);
    expect(view.hidden.value).toBe(0);
    expect(view.loading.value).toBe(false);
  } finally { app.unmount(); vi.unstubAllGlobals(); }
});
