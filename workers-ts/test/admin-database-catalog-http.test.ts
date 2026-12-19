import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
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
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('Unexpected external request'));
  f = await adminLegacyHttp([], [role, grant, numeric, 'system.view', 'system.manage', 'config.manage']);
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values([
    { id: 496, apiUrl: 'system/backup', methods: 'GET', authType: 2, access: 1 },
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
    if (mismatch) data.data.table = 'other';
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
    hold = true;
    for (const action of ['back', 'replace']) {
      delete deferred.release;
      const pending = view.openTable(table);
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
