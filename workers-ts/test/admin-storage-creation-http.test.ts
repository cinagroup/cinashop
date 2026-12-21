import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { systemAdmin, systemAttachment, systemLog, systemMenus, systemRole, systemStorage } from '@/models/schema';
import { AdminPermissionService, assertDelegablePermissions, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { open } = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: open }));
const base = '/adminapi/setting/config/storage', form = base + '/create/2', target = base + '/2';
const grant = 'storage_create.manage', manager = 'attachment.manage', full = manager + ',' + grant, other = full + ',user.view';
const denied = [full + ',config.manage', manager, grant, manager + ',9191,9192', manager + ',storage_domain.manage,storage_status.manage'];
const bucket = { get: vi.fn(), put: vi.fn(), delete: vi.fn(), list: vi.fn() };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No network'));
  f = await adminLegacyHttp([systemStorage, systemAttachment, systemLog], [full,other,...denied]);
  open.mockReturnValue(f.session);
  f.env.ASSETS_BUCKET = bucket as unknown as typeof f.env.ASSETS_BUCKET;
  await f.db.update(systemAdmin).set({ divisionId: 1 }).where(eq(systemAdmin.id, 8102));
  await f.db.insert(systemMenus).values([form, target].map((apiUrl, i) => ({ id: 9191+i, type: 1, authType: 2, access: 1,
    apiUrl: apiUrl.slice(10), methods: i ? 'POST' : 'GET', uniqueAuth: grant })));
}, 30000);
beforeEach(async () => {
  await f.exec('TRUNCATE system_storage,system_attachment,system_log RESTART IDENTITY');
  await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id,8100));
  await f.db.insert(systemStorage).values({ name:'old-space', type: 2, domain:'old.example.com', accessKey:'SYNTHETIC',
    cname:'private.example.com', status:1, updateTime:123 });
  await f.db.insert(systemAttachment).values({ name:'unchanged', imageType:8 });
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  for (const fn of Object.values(bucket)) expect(fn).not.toHaveBeenCalled();
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });

async function call(url: string, role: string|null = full, input?: unknown, headers: Record<string,string> = {}) {
  const response = await f.request(url, role, input === undefined ? 'GET' : 'POST',
    typeof input === 'string' ? input : JSON.stringify(input), headers);
  expect(response.headers.get('cache-control')).toContain('no-store');
  const text = await response.text();
  expect(text).not.toMatch(/SYNTHETIC|private\.example\.com|system_storage|system_attachment|INSERT INTO|access_key|accessKey/iu);
  const result = JSON.parse(text);
  if (result.status !== 200) expect(result.data).toBeNull();
  return result;
}
const fields = { name: 'test-bucket', region: 'cn-east-1', domain: 'assets.example.com', acl: 'private', cname: 'source.example.com', is_ssl: 1 };
async function prepare(provider = 2): Promise<Record<string, unknown>> {
  const result = await call(base + '/create/' + provider);
  expect(result).toMatchObject({ status:200, data:{ status:true, type:provider, runtime_authority:false, method:'POST',
    action:'setting/config/storage/' + provider } });
  const rules = result.data.rules as {field:string; value:unknown}[];
  expect(rules.map(row => row.field)).toEqual(['name','region','acl','domain','cname','is_ssl','request_id','expires_at','revision']);
  return { ...Object.fromEntries(rules.map(row => [row.field,row.value])), ...fields };
}
async function state() {
  return { storage: await f.db.select().from(systemStorage).orderBy(systemStorage.id),
    attachments: await f.db.select().from(systemAttachment), logs: await f.db.select().from(systemLog) };
}

it.each([2,3,4])('persists a disabled credential-free space for %i and replays only its signed result', async provider => {
  const before = await state(), body = await prepare(provider);
  expect(await state()).toEqual(before);
  const path = base + '/' + provider;
  const result = await call(path, full, body);
  expect(result).toMatchObject({ status:200, data:{ id:2, status:0, type:provider, request_id:body.request_id,
    replayed:false, runtime_authority:false } });
  const after = await state();
  expect(after.storage).toHaveLength(2);
  expect(after.storage[0]).toEqual(before.storage[0]);
  expect(after.storage[1]).toMatchObject({ type:provider, name:fields.name, region:fields.region, acl:'private',
    isSsl:1, domain:fields.domain, cname:fields.cname, accessKey:'', isDelete:0, status:0 });
  expect(after.attachments).toEqual(before.attachments);
  expect(after.logs).toHaveLength(1);
  expect(JSON.stringify(after.logs)).not.toContain(fields.domain);
  expect(await call(path, full, body)).toEqual({ ...result, data:{ ...result.data, replayed:true } });
  expect((await call(path, full, { ...body, name:'another-name' })).status).toBe(409);
  expect(await state()).toEqual(after);
  const listing = await f.request(base, full);
  expect(await listing.json()).toMatchObject({ status:200, data:{ count:2, list:[
    { id:2, name:fields.name, domain:fields.domain, runtime_authority:false, access_key_configured:false }, { id:1 },
  ] } });
  await f.db.update(systemStorage).set({ status:1 }).where(eq(systemStorage.id,2));
  expect((await call(path, full, body)).status).toBe(409);
});

it('requires explicit platform grants and keeps the independent literal configuration action separate', async () => {
  const proof = JSON.parse(readFileSync('audit/pc-base-author-source-binding-20261028.json','utf8'));
  const js = proof.PHP_sources.find((r:{file:string})=>r.file==='view/admin/src/api/setting.js').raw_utf8;
  expect(createHash('sha256').update(js).digest('hex')).toBe('e1f1fe9d8889821e5b9b3ae95dd843168d142620a3fd783868f980474cb011f3');
  expect(js.split('\n').slice(1051,1057).map((s:string)=>s.trim())).toEqual([
    'export function addStorageApi(type) {','return request({','url: `/setting/config/storage/create/${type}`,','method: "get",','});','}']);
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys('9191,9192')).not.toContain(grant);
  expect(()=>assertDelegablePermissions(new Set([manager]),[grant])).toThrow();
  expect(requiredAdminPermission('GET',form)).toBe(grant);
  expect(requiredAdminPermission('HEAD',form)).toBe(grant);
  expect(requiredAdminPermission('POST',target)).toBe(grant);
  expect(requiredAdminPermission('DELETE',target)).toBe('storage_delete.manage');
  expect(requiredAdminPermission('POST',base+'/config')).toBe('storage_profile.manage');
  const before = await state(), body = await prepare();
  for (const role of [null,'customer',...denied]) {
    expect((await call(form,role)).status).not.toBe(200);
    expect((await call(target,role,body)).status).not.toBe(200);
  }
  const head = await f.request(form,full,'HEAD');
  expect(head.headers.get('cache-control')).toContain('no-store');
  expect(await head.text()).toBe('');
  expect((await call(base+'/config',full,body)).status).toBe(400011);
  for (const path of ['/1','/8','/02','/%32','/2?force=1'])
    expect((await call(base+path,full,body)).status, path).not.toBe(200);
  expect((await call(target,other,body)).status).toBe(409);
  expect((await call(base+'/3',full,body)).status).toBe(409);
  expect(await state()).toEqual(before);
});

it('rejects aliases, keys, takeover, duplicates, invalid hosts, stale forms and role revocation', async () => {
  const body = await prepare(), before = await state();
  for (const patch of [{ status:1 }, { access_key:'ignored' }, { type:3 }, { cname:fields.domain }, { acl:'public-write' },
    { name:'bad/name' }, { name:'old-space' }, { region:'any?key=1' }, { domain:'old.example.com' }, { domain:'private.example.com' },
    { domain:'https://assets.example.com/' }, { domain:'a.local' }, { is_ssl:true }, { revision:'a'.repeat(64) }, { expires_at:1 }])
    expect((await call(target,full,{ ...body, ...patch })).status).not.toBe(200);
  expect((await call(target,full,'{"name":"again",'+JSON.stringify(body).slice(1))).status).not.toBe(200);
  for (const header of ['x-supplier-id','origin','if-match','idempotency-key'])
    expect((await call(target,full,body,{[header]:'1'})).status).not.toBe(200);
  expect(await state()).toEqual(before);
  await f.db.update(systemStorage).set({ region:'other' });
  expect((await call(target,full,body)).status).toBe(409);
  const next = await prepare();
  await f.db.update(systemRole).set({ rules:manager }).where(eq(systemRole.id,8100));
  expect((await call(target,full,next)).status).not.toBe(200);
  expect((await state()).logs).toEqual([]);
});

it('refuses a same-provider attachment after preview and filtered evidence', async () => {
  const body = await prepare();
  await f.db.insert(systemAttachment).values({ name:'old', imageType:2 });
  expect((await call(form)).status).toBe(409);
  expect((await call(target,full,body)).status).toBe(409);
  await f.exec('ALTER TABLE system_storage ENABLE ROW LEVEL SECURITY');
  try { expect((await call(base+'/create/4')).status).toBe(503); }
  finally { await f.exec('ALTER TABLE system_storage DISABLE ROW LEVEL SECURITY'); }
});

it.each(['RETURN NULL', "UPDATE system_storage SET access_key='changed' WHERE id=2",
  "UPDATE system_storage SET name='overwrite' WHERE id=1", 'INSERT INTO system_attachment(image_type) VALUES(2)',
  "UPDATE system_role SET rules='attachment.manage' WHERE id=8100"])('rolls back on log failure or drift: %s', async change => {
  const before = await state(), body = await prepare();
  await f.exec(`CREATE FUNCTION alter_creation() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN ${change}; RETURN NEW; END$$;
    CREATE TRIGGER alter_creation BEFORE INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION alter_creation()`);
  try { expect((await call(target,full,body)).status).not.toBe(200); }
  finally { await f.exec('DROP TRIGGER alter_creation ON system_log; DROP FUNCTION alter_creation()'); }
  expect(await state()).toEqual(before);
});

it('reserves room for the new space and still replays its receipt at the catalog limit', async () => {
  await f.exec("INSERT INTO system_storage(name) SELECT 'archive-' || i FROM generate_series(1,9998) AS t(i)");
  const body = await prepare();
  const result = await call(target, full, body);
  expect(result).toMatchObject({ status: 200, data: { id: 10000, replayed: false } });
  expect((await call(form)).status).toBe(503);
  expect(await call(target, full, body)).toEqual({ ...result, data: { ...result.data, replayed: true } });
  expect(await f.db.select().from(systemLog)).toHaveLength(1);
});

it('runs the registration component through Axios and retries a lost receipt once with the same form', async () => {
  const admin = resolve(import.meta.dirname, '../../view/admin-ts');
  const require = createRequire(resolve(admin, 'package.json'));
  const { parse, compileScript, compileTemplate } = require('@vue/compiler-sfc');
  const filename = resolve(admin, 'src/components/StorageCreation.vue');
  const { descriptor, errors } = parse(readFileSync(filename, 'utf8'), { filename });
  expect(errors).toEqual([]);
  const script = compileScript(descriptor, { id: 'storage-creation' });
  expect(compileTemplate({ source: descriptor.template.content, filename, id: 'storage-creation',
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
  const emit = vi.fn();
  const app = renderer.createApp({ setup() { view = component.setup({}, { expose() {}, emit }); return () => null; } });
  let token = 'fixture-session';
  vi.stubGlobal('localStorage',{ getItem:(key:string) => key==='admin_token' ? token : JSON.stringify({
    userInfo:{ id:8100, level:1, division_id:0 }, uniqueAuth:full.split(','), menus:[],
  }) });
  vi.stubGlobal('window',new EventTarget());
  const calls:string[] = [], writes:string[] = [];
  http.defaults.adapter = async config => {
    const uri = http.getUri(config);
    calls.push(config.method + ' ' + uri);
    expect(config.headers['Authori-zation']).toBe('Bearer fixture-session');
    const data = await call(uri,full,config.data);
    if (config.method === 'post') {
      writes.push(config.data);
      if (writes.length === 1) throw Error('Synthetic lost receipt');
    }
    return { config, data, status:200, headers:{} };
  };
  try {
    app.mount({});
    view.begin();
    await view.load();
    expect(view.form.value?.type).toBe(2);
    Object.assign(view.fields.value,fields);
    await view.save();
    expect(view.pending.value).toBe(true);
    expect((await state()).storage).toHaveLength(2);
    await view.save();
    expect(view.message.value).toContain('#2');
    expect(writes).toHaveLength(2);
    expect(writes[1]).toEqual(writes[0]);
    expect((await state()).logs).toHaveLength(1);
    expect(emit).toHaveBeenCalledExactlyOnceWith('registered');
    view.begin();
    await view.load();
    token = 'replacement';
    await view.save();
    expect(calls).toEqual(['get '+form,'post '+target,'post '+target,'get '+form]);
    expect(view.opened.value).toBe(false);
  } finally { app.unmount(); vi.unstubAllGlobals(); }
});

it('refuses a read-only runtime and requires an explicit storage insert grant in an isolated role',async()=>{
  const body = await prepare();
  await f.exec(`CREATE ROLE storage_creator NOINHERIT;
    GRANT SELECT ON system_admin,system_role,system_menus,system_log,system_storage,system_attachment TO storage_creator;
    GRANT UPDATE ON system_admin,system_role,system_attachment TO storage_creator;
    GRANT UPDATE(status) ON system_storage TO storage_creator;
    GRANT INSERT ON system_log TO storage_creator;
    GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO storage_creator`);
  async function attempt() {
    await f.exec('SET ROLE storage_creator');
    try { return await call(target,full,body); }
    finally { await f.exec('RESET ROLE'); }
  }
  expect((await attempt()).status).toBe(503);
  expect((await state()).logs).toHaveLength(0);
  await f.exec('GRANT INSERT ON system_storage TO storage_creator');
  // Column-only UPDATE permits a row lock but does not commission the table barrier.
  expect((await attempt()).status).toBe(503);
  expect((await state()).logs).toHaveLength(0);
  await f.exec('GRANT UPDATE ON system_storage TO storage_creator');
  expect((await attempt()).status).toBe(200);
});
