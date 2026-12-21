import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAttachment, systemLog, systemMenus, systemRole, systemStorage } from '@/models/schema';
import { AdminPermissionService, assertDelegablePermissions, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const {session} = vi.hoisted(()=>({session:vi.fn()}));
vi.mock('@/lib/di',async original=>({...await original<typeof import('@/lib/di')>(),createAdminDatabaseSession:session}));
const base='/adminapi/setting/config/storage', list=base+'?prepare_status=1', target=base+'/status/11';
const grant='storage_status.manage', manager='attachment.manage', role=manager+','+grant+',storage_domain.manage,storage_delete.manage';
const division=role+',config.manage', second=role+',user.view';
const denied=[manager,grant,'config.manage',manager+',storage_domain.manage,storage_delete.manage',
  manager+',1900041133','attachment.view,'+grant,division];
const original={id:11,name:'历史空间',type:2,domain:'old.example.com',accessKey:'PRIVATE-KEY',cname:'PRIVATE-CNAME',
  region:'PRIVATE-REGION',acl:'private',isSsl:1,updateTime:123};
const bucket={get:vi.fn(),put:vi.fn(),list:vi.fn(),delete:vi.fn()};
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async()=>{
  vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('No network'));
  f=await adminLegacyHttp([systemStorage,systemAttachment,systemLog],[role,division,second,...denied]);
  session.mockReturnValue(f.session);
  Object.assign(f.env,{ASSETS_BUCKET:bucket});
  await f.db.insert(systemMenus).values({id:1900041133,type:1,authType:2,access:1,methods:'PUT',
    apiUrl:'setting/config/storage/status/:id',uniqueAuth:grant});
  await f.exec('UPDATE system_admin SET division_id=2 WHERE id=8101');
},30000);
beforeEach(async()=>{
  await f.exec('TRUNCATE system_storage,system_attachment,system_log RESTART IDENTITY');
  await f.db.insert(systemStorage).values([original,{id:12,type:3,status:1,name:'旧空间',domain:'oss.example.com'},
    {id:13,type:1,name:'本地'},{id:14,type:8,status:1,name:'R2'},{id:15,type:4,isDelete:1,name:'删除'},
    {id:16,type:4,name:'尚无域名'}]);
  await f.db.insert(systemAttachment).values({imageType:8,name:'R2'});
});
afterEach(()=>{
  expect(fetch).not.toHaveBeenCalled();
  for(const spy of Object.values(bucket)) expect(spy).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
afterAll(async()=>{await f?.close();vi.restoreAllMocks();});

type Row={id:number;name:string;status:number;next:number;revision:string;request_id:string};
type HeadersMap=Record<string,string>;
async function call(url:string,method='GET',headers:HeadersMap={},who:string|null=role,body?:string) {
  const response=await f.request(url,who,method,body,headers);
  expect(response.headers.get('cache-control')).toContain('no-store');
  const raw=await response.text();
  expect(raw).not.toMatch(/PRIVATE|system_storage|system_attachment|SELECT |UPDATE |"access_key"|accessKey/);
  if (!url.includes('/domain/')) expect(raw).not.toContain('old.example');
  const result=JSON.parse(raw);
  if (result.status!==200) expect(result.data).toBeNull();
  return result;
}
const headers=(row:Row)=>({'If-Match':'"'+row.revision+'"','Idempotency-Key':row.request_id,
  'X-Admin-Confirmed':'storage-status:'+row.id+':'+row.next});
async function prepare(id=11) {
  const {data,status}=await call(list);
  expect(status).toBe(200);
  const row:Row=data.list.find((r:Row)=>r.id===id);
  expect(row).toBeDefined();
  return headers(row);
}
const put=(h:HeadersMap,id=11)=>call(base+'/status/'+id,'PUT',h);
async function state() {
  return {records:await f.db.select().from(systemStorage).orderBy(systemStorage.id),
    logs:await f.db.select().from(systemLog),attachments:await f.db.select().from(systemAttachment),
    roles:await f.db.select().from(systemRole).orderBy(systemRole.id)};
}

it('binds the archived bodyless PUT and denies menu, tenant and missing grants on both steps',async()=>{
  const proof=JSON.parse(readFileSync('audit/pc-base-author-source-binding-20261028.json','utf8'));
  const js=proof.PHP_sources.find((r:{file:string})=>r.file==='view/admin/src/api/setting.js').raw_utf8;
  expect(createHash('sha256').update(js).digest('hex')).toBe('e1f1fe9d8889821e5b9b3ae95dd843168d142620a3fd783868f980474cb011f3');
  expect(js.split('\n').slice(1063,1069).map((s:string)=>s.trim())).toEqual([
    'export function storageStatusApi(id) {','return request({','url: `/setting/config/storage/status/${id}`,','method: "put",','});','}']);
  expect(requiredAdminPermission('PUT',target)).toBe(grant);
  for(const method of ['GET','DELETE','HEAD','POST']) expect(requiredAdminPermission(method,target)).toBeNull();
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys('1900041133')).not.toContain(grant);
  expect(()=>assertDelegablePermissions(new Set([manager]),[grant])).toThrow();
  const before=await state(), h=await prepare();
  for(const who of [null,'customer',...denied]) {
    expect((await call(list,'GET',{},who)).status).not.toBe(200);
    expect((await call(target,'PUT',h,who)).status).not.toBe(200);
  }
  expect((await call(target,'PUT',h,second)).status).toBe(409);
  expect(await state()).toEqual(before);
});

it('pages only cloud history and rejects extra selectors, noncanonical targets and ambiguous changes',async()=>{
  const before=await state();
  const result=await call(list);
  expect(result.data).toMatchObject({page:1,limit:20,count:3,runtime_authority:false,list:[
    {id:16,blocked:'missing_domain'},{id:12,status:1,next:0,blocked:null},{id:11,status:0,next:1,blocked:null}]});
  expect((await call(list+'&page=2')).data.list).toEqual([]);
  for (const suffix of ['&page=502','&limit=1','&page=01','&prepare_status=1','&id=11'])
    expect((await call(list+suffix)).status).toBe(400);
  const h=await prepare();
  for (const k of ['Origin','X-Store-Id','X-Supplier-Id','X-Method-Override','Sec-Fetch-Site','Content-Encoding',
    'If-Match','Idempotency-Key','X-Admin-Confirmed']) expect((await put({...h,[k]:'bad'})).status,k).toBe(400);
  expect((await call(target,'PUT',h,role,'{}')).status).toBe(400);
  for (const uri of [target+'?q=1',base+'/status/011',base+'/status/2147483648']) expect((await call(uri,'PUT',h)).status).toBe(400);
  expect(await state()).toEqual(before);
});

it('applies both directions, fences domain changes, preserves R2 and replays only an identical current receipt',async()=>{
  const domain=base+'/domain/11';
  const {data}=await call(domain);
  const before=await state(), h=await prepare(), stale=await prepare();
  expect(await put(h)).toMatchObject({status:200,data:{id:11,status:1,replayed:false,runtime_authority:false,
    request_id:h['Idempotency-Key']}});
  const updated=await state();
  expect(updated.records).toEqual(before.records.map(row=>row.id===11?{...row,status:1,updateTime:expect.any(Number)}:row));
  expect(updated.attachments).toEqual(before.attachments);
  expect(updated.logs).toHaveLength(1);
  expect(JSON.parse(updated.logs[0].action)).toMatchObject({id:11,from:0,to:1,previousTime:123});
  expect(JSON.stringify(updated.logs)).not.toMatch(/PRIVATE|old\.example|历史空间/);
  expect((await put(h)).data.replayed).toBe(true);
  expect((await put(stale)).status).toBe(409);
  expect((await call(domain)).status).toBe(409);
  expect((await call(base+'/11','DELETE',{'If-Match':data.removal.etag,'Idempotency-Key':data.removal.request_id})).status).toBe(409);
  expect((await call(base+'/config')).data).toMatchObject({binding:'ASSETS_BUCKET',configured:true});
  expect(await state()).toEqual(updated);
  const fresh=await prepare();
  expect(await put(fresh)).toMatchObject({status:200,data:{id:11,status:0,replayed:false}});
  expect((await put(h)).status).toBe(409);
  expect((await call(domain)).status).toBe(200);
  expect((await state()).logs).toHaveLength(2);
});

it('never chooses another space implicitly or trusts a stale version or provider reference',async()=>{
  const h=await prepare();
  expect((await put(await prepare(16),16)).status).toBe(409);
  for (const id of [13,14,15,99]) expect((await put({...h,'X-Admin-Confirmed':'storage-status:'+id+':1'},id)).status).not.toBe(200);
  await f.db.insert(systemStorage).values({id:18,name:'同类空间',type:2,status:1,domain:'other.example.com'});
  expect((await call(list)).data.list.at(-1).blocked).toBe('active_peer');
  expect((await put(h)).status).toBe(409);
  expect((await put(await prepare(18),18)).data.status).toBe(0);
  await f.exec('INSERT INTO system_attachment(image_type) VALUES(2)');
  expect((await call(list)).data.list.at(-1).blocked).toBe('references');
  expect((await put(h)).status).toBe(409);
  await f.exec("DELETE FROM system_attachment WHERE image_type=2; UPDATE system_storage SET access_key='changed' WHERE id=11");
  expect((await put(h)).status).toBe(409);
  expect((await put(await prepare())).status).toBe(200);
});

it.each(["UPDATE system_storage SET access_key='altered' WHERE id=11","UPDATE system_storage SET status=0 WHERE id=11",
  "UPDATE system_role SET rules='attachment.manage' WHERE id=8100","INSERT INTO system_attachment(image_type) VALUES(2)",
  "RAISE EXCEPTION 'audit failed'"])('rolls back changes during audit %s',async sql=>{
  const before=await state(), h=await prepare();
  await f.exec(`CREATE FUNCTION disrupt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ${sql}; RETURN NEW; END $$;
    CREATE TRIGGER disrupt AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION disrupt()`);
  try {
    expect((await put(h)).status).not.toBe(200);
    expect(await state()).toEqual(before);
  } finally {await f.exec('DROP TRIGGER disrupt ON system_log; DROP FUNCTION disrupt()');}
});

it('fails closed without database privileges and writes only the status columns under an isolated role',async()=>{
  await f.exec(`CREATE ROLE status_writer NOINHERIT;
    GRANT SELECT ON system_admin,system_role,system_menus,system_log,system_storage,system_attachment TO status_writer;
    GRANT UPDATE ON system_admin,system_role,system_attachment TO status_writer;
    GRANT INSERT ON system_log TO status_writer;
    GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO status_writer`);
  const h=await prepare();
  async function attempt() {
    await f.exec('SET ROLE status_writer');
    try {return await put(h);}
    finally {await f.exec('RESET ROLE');}
  }
  expect((await attempt()).status).toBe(503);
  expect((await state()).logs).toEqual([]);
  await f.exec('GRANT UPDATE(status,update_time) ON system_storage TO status_writer');
  expect((await attempt()).status).toBe(200);
});

it('drives the mounted component through Axios, confirms the exact name and discards stale responses',async()=>{
  const admin = resolve(import.meta.dirname, '../../view/admin-ts');
  const require = createRequire(resolve(admin, 'package.json'));
  const { parse, compileScript, compileTemplate } = require('@vue/compiler-sfc');
  const filename = resolve(admin, 'src/components/StorageStatus.vue');
  const { descriptor, errors } = parse(readFileSync(filename, 'utf8'), { filename });
  expect(errors).toEqual([]);
  const script = compileScript(descriptor, { id: 'storage-status' });
  expect(compileTemplate({ source: descriptor.template.content, filename, id: 'storage-status',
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
  let token='fixture-session', drift=false;
  vi.stubGlobal('localStorage',{getItem:(key:string)=>key==='admin_token'?token:
    JSON.stringify({userInfo:{id:8100,level:1,division_id:0},uniqueAuth:role.split(','),menus:[]})});
  const prompt=vi.fn().mockReturnValueOnce(null).mockReturnValueOnce('incorrect').mockReturnValue(original.name);
  vi.stubGlobal('window',{prompt});
  const calls:string[]=[];
  http.defaults.adapter=async config=>{
    const uri=http.getUri(config),method=config.method.toUpperCase();
    calls.push(method+' '+uri);
    expect(config.headers['Authori-zation']).toBe('Bearer fixture-session');
    expect(config.data).toBeUndefined();
    const fields=method==='PUT'?Object.fromEntries(['If-Match','Idempotency-Key','X-Admin-Confirmed'].map(k=>[k,config.headers[k]])):{};
    const data=await call(uri,method,fields);
    if(drift) token='another-session';
    return {config,data,status:200,headers:{}};
  };
  try {
    app.mount({});
    await view.load(1);
    expect(view.rows.value.map((r:Row)=>r.id)).toEqual([16,12,11]);
    await view.toggle(view.rows.value[0]);
    expect(prompt).not.toHaveBeenCalled();
    const row=view.rows.value[2];
    await view.toggle(row);
    await view.toggle(row);
    expect(view.error.value).toContain('空间名不一致');
    expect(calls).toEqual(['GET '+list+'&page=1']);
    await view.toggle(row);
    expect(calls).toEqual(['GET '+list+'&page=1','PUT '+target,'GET '+list+'&page=1']);
    expect(view.rows.value[2].status).toBe(1);
    expect((await state()).logs).toHaveLength(1);
    await view.toggle(row);
    expect(calls).toHaveLength(3);
    drift=true;
    await view.load(1);
    expect(view.rows.value).toEqual([]);
    expect(view.open.value).toBe(false);
    expect(calls).toHaveLength(4);
  } finally {app.unmount();vi.unstubAllGlobals();}
});

it('rejects a duplicate domain added after preview and reports the cause on reload',async()=>{
  const h=await prepare();
  await f.exec("UPDATE system_storage SET domain='OLD.EXAMPLE.COM' WHERE id=12");
  expect((await call(list)).data.list.at(-1).blocked).toBe('duplicate_domain');
  expect((await put(h)).status).toBe(409);
  expect((await state()).logs).toEqual([]);
});
