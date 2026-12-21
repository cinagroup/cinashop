import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { databaseBackupFiles } from '@/services/admin/AdminDatabaseBackups';
import { systemMenus } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const root = '/adminapi/system/backup', detail = root + '/read';
const grant = 'database_catalog.view', role = 'system.view,' + grant;
const numeric = 'system.view,496,498';
const archive = root + '/file_list', archiveKey = 'database_backups.view';
const archiveRole = role + ',' + archiveKey, numericArchive = role + ',497';
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('Unexpected external request'));
  f = await adminLegacyHttp([], [role, grant, numeric, 'system.view', 'system.manage', 'config.manage',
    archiveRole, archiveKey, 'system.view,' + archiveKey, grant + ',' + archiveKey, numericArchive]);
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values([
    { id: 496, apiUrl: 'system/backup', methods: 'GET', authType: 2, access: 1 },
    { id: 497, apiUrl: 'system/backup/file_list', methods:'GET', authType:2, access:1, uniqueAuth:archiveKey },
    { id: 498, apiUrl: detail, methods: 'GET', authType: 2, access: 1, uniqueAuth: grant },
  ]);
  await f.exec(`
    CREATE TABLE system_config (
      id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, removed int,
      label varchar(24) DEFAULT 'PRIVATE-DEFAULT', cost numeric(10,2) NOT NULL,
      doubled numeric GENERATED ALWAYS AS (cost * 2) STORED
    );
    ALTER TABLE system_config DROP COLUMN removed;
    COMMENT ON COLUMN system_config.label IS 'PRIVATE-COMMENT';
    INSERT INTO system_config(label,cost) VALUES ('PRIVATE-ROW',3);
    CREATE TABLE unrelated_internal(secret text);
    CREATE VIEW system_storage AS SELECT 1 AS secret;
    CREATE SCHEMA other;
    CREATE TABLE other.system_config(secret text);
    CREATE TEMP TABLE system_config(secret text);
  `);
}, 30000);
afterAll(async () => {
  try {
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
  } finally { await f?.close(); vi.restoreAllMocks(); }
});

async function get(url: string, rules: string | null = role, extra?: Record<string, string>) {
  const response = await f.request(url, rules, 'GET', undefined, extra);
  expect(response.headers.get('Cache-Control')).toContain('no-store');
  const raw = await response.text();
  expect(raw).not.toMatch(/PRIVATE-|unrelated_internal|secret|pg_catalog|SELECT |synthetic-/i);
  return JSON.parse(raw);
}

it('binds the no-argument list and parameterized structure reader to the signed legacy browser calls', () => {
  const proof = JSON.parse(readFileSync(resolve(import.meta.dirname,
    '../audit/config-class-author-source-binding-20261025.json'), 'utf8'));
  const rows = proof.PHP_sources.filter((item: { file: string }) => item.file === 'view/admin/src/api/system.js');
  expect(rows).toHaveLength(1);
  const source = rows[0].raw_utf8;
  expect(createHash('sha256').update(source).digest('hex')).toBe('4e46fe5beffb82ac8d44923e4d9b545b03834fed13fe438ba67b922bc2b4ff5a');
  expect(source.split('\n').slice(290, 296).map((s: string) => s.trim())).toEqual([
    'export function filesListApi(data) {', 'return request({', 'url: `system/backup/file_list`,', "method: 'GET'", '});', '}',
  ]);
  expect(source.split('\n').slice(236, 241).map((s: string) => s.trim())).toEqual([
    'export function backupListApi() {', 'return request({', 'url: `system/backup`,', "method: 'GET'", '});',
  ]);
  expect(source.split('\n').slice(246, 251).map((s: string) => s.trim())).toEqual([
    'export function backupReadListApi(params) {', 'return request({', 'url: `system/backup/read`,', "method: 'GET',", 'params',
  ]);
});

it('lists only installed public model tables and reads actual structure without defaults or row values', async () => {
  const { status, data } = await get(root);
  expect(status).toBe(200);
  expect(data.list.map((r: {name: string}) => r.name)).toEqual(['system_admin', 'system_config', 'system_menus', 'system_role']);
  expect(data.count).toBe(4);
  expect(data.list[1]).toEqual({ name: 'system_config', columns: 4, rows_estimate: null });
  const result = await get(detail + '?table=system_config');
  expect(result).toMatchObject({ status: 200, data: { table: 'system_config', count: 4, list: [
    { position: 1, field: 'id', type: 'integer', identity: true, primary_key: true, nullable: false },
    { position: 3, field: 'label', type: 'character varying(24)', has_default: true, nullable: true },
    { position: 4, field: 'cost', type: 'numeric(10,2)', primary_key: false, has_default: false },
    { position: 5, field: 'doubled', type: 'numeric', generated: true, has_default: false },
  ] } });
  for (const name of ['system_storage','unrelated_internal','system_log','pg_class'])
    expect(await get(detail + '?table=' + name)).toMatchObject({ status: 404, data: null });
  expect(await get(root)).toEqual({ status, data, msg: expect.any(String) });
});

it('requires both direct grants, disallows menu escalation and rechecks the platform scope', async () => {
  for (const path of [root, detail + '?table=system_config']) {
    for (const denied of [grant, numeric, 'system.view', 'system.manage', 'config.manage'])
      expect(await get(path, denied)).toMatchObject({ status: 400011, data: null });
    for (const denied of [null, 'customer']) expect((await get(path, denied)).status).not.toBe(200);
    const head = await f.request(path, role, 'HEAD');
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
    expect(head.headers.get('Cache-Control')).toContain('no-store');
  }
  await f.exec("UPDATE system_role SET rules='system.view' WHERE id=8100");
  try { expect(await get(detail + '?table=system_config')).toMatchObject({ status: 400011, data: null }); }
  finally { await f.exec("UPDATE system_role SET rules='system.view,database_catalog.view' WHERE id=8100"); }
  await f.exec('UPDATE system_admin SET division_id=1 WHERE id=8100');
  try { expect(await get(root)).toMatchObject({ status: 400011, data: null }); }
  finally { await f.exec('UPDATE system_admin SET division_id=0 WHERE id=8100'); }
});

it('rejects extra input, ambiguous table names, method changes and tenant overrides', async () => {
  for (const path of [root + '?table=user', detail, ...['', '%ff', 'public.system_config', 'user%00',
    'user&table=user', 'user&limit=1', 'user%20', 'USER', 'a'.repeat(64)].map(v => detail + '?table=' + v)])
    expect(await get(path), path).toMatchObject({ status: 400, data: null });
  for (const header of ['content-length','x-tenant-id','x-store-id','x-admin-id','x-supplier-id'])
    expect(await get(root, role, { [header]: '1' })).toMatchObject({ status: 400, data: null });
  for (const path of [root, detail]) {
    expect(requiredAdminPermission('GET', path)).toBe(grant);
    expect(requiredAdminPermission('POST', path)).toBeNull();
    expect(await (await f.request(path, role, 'POST')).json()).toMatchObject({ status: 501 });
  }
});

const object = (name: string, uploaded = 1770000000) => ({
  key: 'database-backups/' + name, uploaded: new Date(uploaded * 1000), size: 1024,
  customMetadata: { account: 'PRIVATE-DB' }, etag: 'PRIVATE-ETAG',
});
const first = '20260202-010203-1.sql.gz', second = '20260202-010203-2.sql.gz', newest = '20260203-110012.dump';

it('requires the dedicated archive grants before reading any private metadata', async () => {
  const list = vi.fn().mockResolvedValue({ objects: [], truncated: false });
  Object.assign(f.env, { DATABASE_BACKUPS: { list } });
  expect(requiredAdminPermission('GET', archive)).toBe(archiveKey);
  expect(requiredAdminPermission('POST', archive)).toBeNull();
  for (const denied of [role, archiveKey, 'system.view,' + archiveKey, grant + ',' + archiveKey, numericArchive,
    'system.manage', 'customer', null]) expect((await get(archive, denied)).status).not.toBe(200);
  for (const suffix of ['?page=1', '?cursor=x', '?file=x', '?prefix=private', '?table=system_admin', '?a=%ZZ'])
    expect(await get(archive + suffix, archiveRole)).toMatchObject({ status:400, data:null });
  for (const header of ['x-store-id','x-tenant-id','x-admin-id','x-merchant-id','x-supplier-id','content-length','x-method-override'])
    expect(await get(archive, archiveRole, { [header]: '1' })).toMatchObject({ status:400, data:null });
  await f.exec('UPDATE system_admin SET division_id=1 WHERE id=8106');
  try { expect(await get(archive, archiveRole)).toMatchObject({ status:400011, data:null }); }
  finally { await f.exec('UPDATE system_admin SET division_id=0 WHERE id=8106'); }
  expect(list).not.toHaveBeenCalled();
  expect(await get(archive, archiveRole)).toMatchObject({ status:200, data:{ count:0, list:[] } });
  const head = await f.request(archive, archiveRole, 'HEAD');
  expect(head.status).toBe(200);
  expect(await head.text()).toBe('');
  expect(head.headers.get('cache-control')).toContain('no-store');
});

it('reads all archive pages, sorts equal timestamps, and never fetches a backup or attachment body', async () => {
  const list = vi.fn().mockResolvedValueOnce({objects:[object(second)], truncated:true, cursor:'PRIVATE-CURSOR'})
    .mockResolvedValueOnce({objects:[object(first),object(newest,1770000001)], truncated:false});
  const body = vi.fn();
  Object.assign(f.env, { DATABASE_BACKUPS:{list,get:body,head:body,put:body,delete:body}, ASSETS_BUCKET:{list:body} });
  expect(await get(archive, archiveRole)).toStrictEqual({status:200,msg:'ok',data:{count:3,list:[
    {name:newest,size:1024,uploaded_at:1770000001}, {name:first,size:1024,uploaded_at:1770000000},
    {name:second,size:1024,uploaded_at:1770000000},
  ]}});
  expect(list.mock.calls).toStrictEqual([[{prefix:'database-backups/',limit:500,include:['customMetadata']}],
    [{prefix:'database-backups/',limit:500,include:['customMetadata'],cursor:'PRIVATE-CURSOR'}]]);
  expect(body).not.toHaveBeenCalled();
});

it('fails closed for absent, aliased, inconsistent, oversized or incomplete archive results', async () => {
  const list = vi.fn();
  const denied = async () => expect(await get(archive, archiveRole)).toMatchObject({status:503,data:null});
  const bucket = {list};
  Object.assign(f.env, { DATABASE_BACKUPS: undefined, ASSETS_BUCKET: bucket });
  await denied();
  Object.assign(f.env, { DATABASE_BACKUPS: bucket });
  await denied();
  expect(list).not.toHaveBeenCalled();
  Object.assign(f.env, { ASSETS_BUCKET: undefined });
  for (const row of [object('../private.sql'),object('20260230-120010.sql'),object('20261231-256000.sql'),
    object('20260101-000000.sql.exe'),{...object(first),key:'uploads/' + first},
    {...object(first),uploaded:new Date(500)}, {...object(first),size:-2},{...object(first),uploaded:new Date(NaN)}]) {
    list.mockResolvedValueOnce({objects:[object(newest),row],truncated:false});
    await denied();
  }
  for (const next of [{objects:[object(first)],truncated:false},{objects:[],truncated:true,cursor:'PRIVATE-CURSOR'},
    {objects:[],truncated:true},{objects:[],truncated:null},{objects:Array(501).fill(object(second)),truncated:false}]) {
    list.mockResolvedValueOnce({objects:[object(first)],truncated:true,cursor:'PRIVATE-CURSOR'}).mockResolvedValueOnce(next);
    await denied();
  }
  list.mockResolvedValueOnce({objects:[object(first)],truncated:true,cursor:'PRIVATE-CURSOR'})
    .mockRejectedValueOnce(Error('PRIVATE-ARCHIVE'));
  await denied();
});

it('bounds cursor chains and shares one deadline across archive pages', async () => {
  let calls = 0;
  const list = vi.fn(async () => ({objects:[],truncated:true,cursor:'PRIVATE-' + ++calls}));
  Object.assign(f.env, { DATABASE_BACKUPS:{list} });
  expect(await get(archive, archiveRole)).toMatchObject({status:503,data:null});
  expect(list).toHaveBeenCalledTimes(32);
  const delayed = vi.fn().mockImplementationOnce(() => new Promise(resolve => {
    setTimeout(() => resolve({objects:[object(first)],truncated:true,cursor:'PRIVATE-NEXT'}), 7000);
  })).mockImplementationOnce(() => new Promise(() => {}));
  Object.assign(f.env, { DATABASE_BACKUPS:{list:delayed} });
  vi.useFakeTimers();
  try {
    const pending = expect(databaseBackupFiles(f.env)).rejects.toThrow('数据库备份目录不可用');
    await vi.advanceTimersByTimeAsync(10001);
    await pending;
    expect(delayed).toHaveBeenCalledTimes(2);
  } finally { vi.useRealTimers(); }
});

it('discards the private list if authorization changes during storage access', async () => {
  Object.assign(f.env, { DATABASE_BACKUPS: { list: async () => {
    await f.exec("UPDATE system_role SET rules='system.view,database_catalog.view' WHERE id=8106");
    return {objects:[object(newest)],truncated:false};
  } } });
  try { expect(await get(archive, archiveRole)).toMatchObject({status:400011,data:null}); }
  finally { await f.exec("UPDATE system_role SET rules='system.view,database_catalog.view,database_backups.view' WHERE id=8106"); }
});

it('drives the mounted catalog through the real Axios client and drops stale and mismatched details', async () => {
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
  let token = 'fixture-session', mismatch = false;
  const urls: string[] = [];
  const deferred: { release?: () => void } = {};
  let hold = false;
  let permissions = role;
  Object.assign(f.env, { DATABASE_BACKUPS: {list: async () => ({objects:[object(first)],truncated:false})} });
  vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'admin_token' ? token :
    JSON.stringify({userInfo:{id:8106,level:1,division_id:0},uniqueAuth:permissions.split(','),menus:[]}) });
  http.defaults.adapter = async config => {
    const url = http.getUri(config);
    urls.push(url);
    expect(config.method).toBe('get');
    expect(config.headers['Authori-zation']).toBe('Bearer fixture-session');
    const data = await get(url, url === archive ? archiveRole : role);
    if (mismatch && url === archive) data.data.list[0].name = '../private.sql';
    else if (mismatch) data.data.table = 'other';
    if (hold) await new Promise<void>(done => { deferred.release = done; });
    return { config, data, status: 200, headers: {} };
  };
  try {
    app.mount({});
    await vi.waitFor(() => expect(view.tables.value).toHaveLength(4));
    view.keyword.value = 'CONFIG';
    expect(view.filtered.value).toHaveLength(1);
    const table = view.filtered.value[0];
    await view.openTable(table);
    expect(urls).toEqual([root, detail + '?table=system_config']);
    expect(view.fields.value.map((row: { field: string }) => row.field)).toEqual(['id','label','cost','doubled']);
    view.back();
    expect(view.selected.value).toBeUndefined();
    mismatch = true;
    await view.openTable(table);
    expect(view.error.value).toContain('无法读取');
    expect(view.fields.value).toEqual([]);
    mismatch = false;
    await view.openBackups();
    expect(urls).not.toContain(archive);
    permissions = archiveRole;
    await view.openBackups();
    expect(urls.at(-1)).toBe(archive);
    expect(view.backups.value).toStrictEqual([{name:first,size:1024,uploaded_at:1770000000}]);
    mismatch = true;
    await view.refresh();
    expect(view.backups.value).toEqual([]);
    expect(view.error.value).toContain('无法读取备份文件');
    mismatch = false;
    hold = true;
    const late = view.openBackups();
    await vi.waitFor(() => expect(deferred.release).toBeTypeOf('function'));
    permissions = role;
    deferred.release!();
    await late;
    expect(view.backups.value).toEqual([]);
    expect(view.showingBackups.value).toBe(false);
    hold = false;
    await view.refresh();
    const currentTable = view.filtered.value[0];
    hold = true;
    for (const action of ['back', 'replace']) {
      delete deferred.release;
      const pending = view.openTable(currentTable);
      const resume = await vi.waitFor(() => {
        if (!deferred.release) throw Error('Waiting for detail request');
        return deferred.release;
      });
      if (action === 'back') view.back();
      else token = 'another-session';
      resume();
      await pending;
      expect(view.fields.value).toEqual([]);
      expect(view.error.value).toBe('');
      expect(view.selected.value).toBeUndefined();
    }
    expect(view.tables.value).toEqual([]);
  } finally { app.unmount(); vi.unstubAllGlobals(); }
});
