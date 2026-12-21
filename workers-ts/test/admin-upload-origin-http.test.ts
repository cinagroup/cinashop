import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { beforeAll,beforeEach,afterAll,it,expect,vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { systemAdmin, systemAttachment, systemLog, systemRole, systemMenus, systemConfig } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission, assertDelegablePermissions } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const {open}=vi.hoisted(()=>({open:vi.fn()}));
vi.mock('@/lib/di',async original=>({...await original<typeof import('@/lib/di')>(),createAdminDatabaseSession:open}));
const path='/adminapi/system/replace_site_url', grant='upload_origin.manage', base='attachment.manage,system.manage';
const all=base+','+grant, another=all+',user.view', divided=all+',order.view', numeric=base+',909491';
const denied=[base,grant,numeric,base+',config.manage,storage_domain.manage','attachment.manage,'+grant,'system.manage,'+grant,divided];
const from='http://old.example.test',to='https://cdn.example.test';
const original=from+'/public/uploads/2025/picture.jpg',thumb=from+'/public/uploads/2025/small.jpg';
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async()=>{
  vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('Unexpected network'));
  f=await adminLegacyHttp([systemAttachment,systemLog,systemConfig],[all,another,...denied]);
  open.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({divisionId:2}).where(eq(systemAdmin.id,8102+denied.indexOf(divided)));
  await f.db.insert(systemMenus).values({id:909491,apiUrl:'system/replace_site_url',access:1,authType:2,methods:'POST',uniqueAuth:grant});
  await f.db.insert(systemConfig).values({menuName:'site_url',value:'https://station.example.test'});
},30000);
afterAll(async()=>{try{expect(fetch).not.toHaveBeenCalled();}finally{vi.restoreAllMocks();await f?.close();}});
beforeEach(async()=>{
  Object.assign(f.env,{ADMIN_UPLOAD_ORIGIN_FROM:from,ADMIN_UPLOAD_ORIGIN_TO:to});
  await f.exec("truncate system_attachment,system_log restart identity");
  await f.db.update(systemRole).set({rules:all}).where(eq(systemRole.id,8100));
  await f.db.insert(systemAttachment).values([
    {attDir:original,sattDir:thumb,name:'private-marker',pid:15},
    {attDir:from+'/uploads/videos/movie.mp4',sattDir:'',fileType:2},
    {attDir:'/relative/path.png',sattDir:from+'/uploads/商品/主图.png'},
    {attDir:original,imageType:8},{attDir:original,imageType:3},{attDir:original,type:2,relationId:1},
    {attDir:original,type:3,relationId:1,moduleType:3},{attDir:original,type:4,relationId:2},
    {attDir:original,moduleType:2},{attDir:original,scanToken:'private-marker'},
    {attDir:from+'.other.test/uploads/a.png'},{attDir:to+'/uploads/unchanged.png'},
  ]);
});
const rows=()=>f.db.select().from(systemAttachment).orderBy(systemAttachment.attId);
const logs=()=>f.db.select().from(systemLog);
async function call(id:string,revision?:string,role:string|null=all,extra:Record<string,string>={},body=JSON.stringify({url:to}),suffix='') {
  const headers:Record<string,string>={'Idempotency-Key':id,'X-Admin-Confirmed':['upload-origin',revision??'preview',id].join(':'),...extra};
  if (revision) headers['If-Match']='"'+revision+'"';
  const response=await f.request(path+suffix,role,'POST',body,headers);
  expect(response.headers.get('cache-control')).toContain('no-store');
  const raw=await response.text();
  expect(raw).not.toMatch(/private-marker|picture\.jpg|small\.jpg|movie\.mp4|system_attachment|system_log|UPDATE |SELECT /iu);
  return JSON.parse(raw);
}
it('previews without writes, updates both legacy upload paths and preserves platform settings and ownership',async()=>{
  const source=JSON.parse(readFileSync('audit/product-unit-author-source-binding-20261026.json','utf8'))
    .PHP_sources.find((row:{file:string})=>row.file==='public/install/crmeb.sql').raw_utf8;
  expect(createHash('sha256').update(source).digest('hex')).toBe('0096d86464b81935106311e4bb4092b647ab3acaf2bab0febe5695f8f66c593a');
  expect(source.split('\n')[3895]).toContain('eb_system_attachment');
  expect(source.split('\n')[3907]).toContain('1本地');
  const id=crypto.randomUUID(),before=await rows(),config=await f.db.select().from(systemConfig);
  const preview=await call(id,undefined,all,{'Content-Type':'application/x-www-form-urlencoded'},new URLSearchParams({url:to}).toString());
  expect(preview).toMatchObject({status:200,data:{preview:true,request_id:id,count:3,from,to,revision:expect.stringMatching(/^[a-f0-9]{64}$/)}});
  expect(await rows()).toEqual(before);
  expect(await logs()).toEqual([]);
  const {revision}=preview.data;
  expect(await call(id,revision)).toMatchObject({status:200,data:{request_id:id,count:3,preview:false,replayed:false}});
  const expected=before.map((r,i)=>i>2?r:{...r,attDir:r.attDir.replace(from,to),sattDir:r.sattDir.replace(from,to)});
  expect(await rows()).toEqual(expected);
  expect(await f.db.select().from(systemConfig)).toEqual(config);
  expect((await call(id,revision)).data.replayed).toBe(true);
  expect(await logs()).toHaveLength(1);
  expect(JSON.stringify(await logs())).not.toMatch(/example\.test|private-marker|uploads\/|商品|picture/);
  expect((await call(crypto.randomUUID())).data.count).toBe(0);
  expect((await call(id,revision,another)).status).toBe(409);
  await f.db.update(systemAttachment).set({pid:33}).where(eq(systemAttachment.attId,1));
  expect((await call(id,revision)).status).toBe(409);
});
it('requires explicit grants, exact request shape, approved origins and a same-session revision',async()=>{
  const before=await rows(),id=crypto.randomUUID();
  expect(requiredAdminPermission('POST',path)).toBe(grant);
  for (const method of ['PUT','GET','HEAD','DELETE']) expect(requiredAdminPermission(method,path)).toBeNull();
  expect(()=>assertDelegablePermissions(new Set(base.split(',')),[grant])).toThrow();
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys(numeric)).not.toContain(grant);
  for (const r of [null,'customer',...denied]) expect((await call(id,undefined,r)).status,r??'anon').not.toBe(200);
  for (const h of ['origin','referer','purpose','x-admin-id','x-method-override','x-tenant-id','x-store-id','Idempotency-Key','If-Match','X-Admin-Confirmed'])
    expect((await call(id,undefined,all,{[h]:'bad'})).status,h).toBe(400);
  for (const url of ['https://other.example.test',to+'/',to+'?x=1','https://cdn.example.test@evil.test',from,'http://localhost','https://127.0.0.1'])
    expect((await call(id,undefined,all,{},JSON.stringify({url}))).status).toBe(400);
  for(const raw of ['{"url":"bad","url":"'+to+'"}',JSON.stringify({url:to,from}),JSON.stringify({url:to,site_url:to})])
    expect((await call(id,undefined,all,{},raw)).status).toBe(400);
  expect((await call(id,undefined,all,{'Content-Type':'application/x-www-form-urlencoded'},'url=x&url='+to)).status).toBe(400);
  expect((await call(id,undefined,all,{},undefined,'?all=1')).status).toBe(400);
  const {revision}=(await call(id)).data;
  expect((await call(id,revision,another)).status).toBe(409);
  expect((await call(crypto.randomUUID(),revision)).status).toBe(409);
  Object.assign(f.env,{ADMIN_UPLOAD_ORIGIN_TO:undefined});
  expect((await call(id,revision)).status).toBe(503);
  expect(await rows()).toEqual(before);
  expect(await logs()).toEqual([]);
});
it('rejects unsafe references, stale candidate sets and changes reverted to the original text',async()=>{
  const id=crypto.randomUUID(),{revision}=(await call(id)).data;
  for (const path of ['/uploads/../bad.jpg','/uploads/%2e%2e/a.jpg','/uploads/s.jpg?token=secret','/api/assets/7','/uploads/a.svg','/uploads/'+ 'x'.repeat(200-from.length-13)+'.jpg']) {
    await f.db.update(systemAttachment).set({attDir:from+path}).where(eq(systemAttachment.attId,1));
    expect((await call(id)).status,path).toBe(409);
  }
  await f.db.update(systemAttachment).set({attDir:original}).where(eq(systemAttachment.attId,1));
  expect((await call(id,revision)).status).toBe(409);
  const next=(await call(id)).data.revision;
  await f.db.insert(systemAttachment).values({attDir:original});
  expect((await call(id,next)).status).toBe(409);
  expect(await logs()).toEqual([]);
});
it('rechecks revocation and rolls back every path on log failure',async()=>{
  const before=await rows(), id=crypto.randomUUID(),{revision}=(await call(id)).data;
  await f.exec("alter table system_log add constraint no_origin check(type<>'upload_origin')");
  try {
    expect((await call(id,revision)).status).toBe(503);
    expect(await rows()).toEqual(before);
    expect(await logs()).toEqual([]);
  } finally {await f.exec('alter table system_log drop constraint no_origin');}
  await f.db.update(systemRole).set({rules:base}).where(eq(systemRole.id,8100));
  expect((await call(id,revision)).status).not.toBe(200);
  expect(await rows()).toEqual(before);
});

it('checks a typed confirmation and retries the same request after a mismatched receipt',async()=>{
  const admin = resolve(import.meta.dirname, '../../view/admin-ts');
  const require = createRequire(resolve(admin, 'package.json'));
  const { parse, compileScript, compileTemplate } = require('@vue/compiler-sfc');
  const filename = resolve(admin, 'src/components/UploadOrigin.vue');
  const { descriptor, errors } = parse(readFileSync(filename, 'utf8'), { filename });
  expect(errors).toEqual([]);
  const script = compileScript(descriptor, { id: 'upload-origin' });
  expect(compileTemplate({ source: descriptor.template.content, filename, id: 'upload-origin',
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
    userInfo:{ id:8100, level:1, division_id:0 }, uniqueAuth:(all+',attachment.view').split(','), menus:[],
  }) });

const sent: {id:string; revision?:string; confirm:string; body:string;uri:string;method:string}[]=[];
  http.defaults.adapter=async config=>{
    const uri=http.getUri(config), h=config.headers;
    const id=h['Idempotency-Key'],revision=h['If-Match'],confirm=h['X-Admin-Confirmed'];
    sent.push({id,revision,confirm,body:config.data,uri,method:config.method});
    const response=await f.request(uri,all,'POST',config.data,{
      'Idempotency-Key':id,'X-Admin-Confirmed':confirm,...(revision?{'If-Match':revision}:{}),
    });
    const data=await response.json() as {data:{count:number}};
    if (sent.length===2) data.data.count++;
    return {config,data,status:200,headers:{}};
  };
  try {
    app.mount({});
    view.url.value=to;
    await view.run(true);
    expect(sent).toHaveLength(0);
    await view.run(false);
    expect(view.review.value).toMatchObject({from,to,count:3});
    const {revision,request_id:id}=view.review.value;
    view.confirmation.value=from;
    await view.run(true);
    expect(sent).toHaveLength(1);
    view.confirmation.value=to;
    await Promise.all([view.run(true),view.run(true)]);
    expect(view.retry.value).toBe(true);
    expect(emit).not.toHaveBeenCalled();
    expect(sent).toHaveLength(2);
    await view.run(true);
    expect(emit).toHaveBeenCalledWith('changed');
    expect(view.review.value).toBeUndefined();
    const baseCall={uri:path,method:'post',body:JSON.stringify({url:to}),id};
    const commit={...baseCall,revision:'"'+revision+'"',confirm:'upload-origin:'+revision+':'+id};
    expect(sent).toEqual([{...baseCall,confirm:'upload-origin:preview:'+id},commit,commit]);
    expect(await logs()).toHaveLength(1);
    token='new-session';
    await view.run(false);
    expect(sent).toHaveLength(3);
  } finally {app.unmount();vi.unstubAllGlobals();}
});

it('refuses changed destinations, invalidated receipts and an over-limit scope without partial writes',async()=>{
  const id=crypto.randomUUID(),{revision}=(await call(id)).data;
  await f.db.update(systemAttachment).set({pid:44}).where(eq(systemAttachment.attId,12));
  expect((await call(id,revision)).status).toBe(409);
  expect(await logs()).toEqual([]);
  const current=(await call(id)).data;
  expect((await call(id,current.revision)).status).toBe(200);
  await f.db.update(systemLog).set({action:'changed'});
  expect((await call(id,current.revision)).status).toBe(409);
  expect(await logs()).toHaveLength(1);
  await f.exec("insert into system_attachment(att_dir) select 'http://old.example.test/uploads/'||i||'.jpg' from generate_series(1,4996) i");
  const fresh=crypto.randomUUID(),preview=await call(fresh);
  expect(preview.data.count).toBe(4996);
  await f.db.insert(systemAttachment).values({attDir:original});
  expect((await call(fresh)).status).toBe(503);
  expect((await call(fresh,preview.data.revision)).status).toBe(503);
  expect((await rows()).filter(row=>row.attDir.startsWith(from+'/'))).toHaveLength(5004);
  expect(await logs()).toHaveLength(1);
});
