import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { afterAll,beforeAll,beforeEach,expect,it,vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { systemConfig,systemConfigTab,systemAttachment,systemLog,systemMenus,systemStorage } from '@/models/schema';
import { ApiErrorCode } from '@/utils/errors';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const open=vi.hoisted(()=>vi.fn());
vi.mock('@/lib/di',async original=>({...await original<typeof import('@/lib/di')>(),createAdminDatabaseSession:open}));
const base='/adminapi/setting/config/storage/save_type/',path=base+'1';
const grant='storage_type.manage',profile='storage_profile.manage',manager='attachment.manage';
const full=[grant,profile,manager].join(','), denied=[grant,grant+','+profile,grant+','+manager,profile+','+manager+',91774',full+',user.view'];
const clear=vi.fn(async(_name:string)=>{}),object=vi.fn(()=>{throw Error('No object calls');});
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async()=>{
  vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('No external requests'));
  f=await adminLegacyHttp([systemConfig,systemConfigTab,systemLog,systemStorage,systemAttachment],[full,...denied],undefined,{configDelete:clear});
  open.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values({id:91774,apiUrl:'setting/config/storage/save_type/:type',methods:'GET',authType:2,access:1,uniqueAuth:grant});
  await f.exec('update system_admin set division_id=3 where id=8105');
},30000);
beforeEach(async()=>{
  clear.mockClear();
  Object.assign(f.env,{ASSETS_BUCKET:{get:object,put:object}});
  await f.exec('truncate system_config,system_config_tab,system_log,system_storage,system_attachment restart identity');
  await f.db.insert(systemConfigTab).values({id:31,pid:17,engTitle:'base_config',status:1});
  await f.db.insert(systemConfig).values([{menuName:'upload_type',configTabId:31,type:'radio',value:'"3"',status:1},
    {menuName:'upload_type',configTabId:31,type:'radio',value:'5',status:1,isStore:1},
    {menuName:'secretKey',configTabId:32,type:'text',value:'private-fixture'}]);
  await f.db.insert(systemStorage).values({type:3,accessKey:'private-fixture',status:0});
  await f.db.insert(systemAttachment).values({imageType:8});
});
afterAll(async()=>{try {expect(fetch).not.toHaveBeenCalled();expect(object).not.toHaveBeenCalled();}finally{vi.restoreAllMocks();await f?.close();}});
function headers(key:string,form?:{previous:number;expires_at:number;revision:string}) {
  const review=form?[form.previous,form.expires_at].join(':'):'preview';
  return {'Idempotency-Key':key,'X-Admin-Confirmed':'storage-type:1:'+review+':'+key,
    ...(form?{'If-Match':'"'+form.revision+'"','X-Storage-Review':review}:{})};
}
async function call(h:Record<string,string>=headers(crypto.randomUUID()),role:string|null=full,url=path) {
  const res=await f.request(url,role,'GET',undefined,h);
  expect(res.headers.get('cache-control')).toContain('no-store');
  const raw=await res.text();
  expect(raw).not.toMatch(/private-fixture|secretKey|system_config|system_storage|INSERT INTO/iu);
  return JSON.parse(raw);
}
async function prepare(){
  const key=crypto.randomUUID();
  const result=await call(headers(key));
  expect(result).toMatchObject({status:200,data:{type:1,request_id:key,preview:true,binding:'ASSETS_BUCKET'}});
  return {key,form:result.data,commit:headers(key,result.data)};
}
const state=()=>f.db.select().from(systemConfig).orderBy(systemConfig.id);
it('binds the saved radio selection and legacy caller to their signed sources',()=>{
  const proof=JSON.parse(readFileSync('audit/pc-base-author-source-binding-20261028.json','utf8'));
  for(const [file,line,digest,part] of [
    ['public/install/crmeb.sql',8057,'0096d86464b81935106311e4bb4092b647ab3acaf2bab0febe5695f8f66c593a',"'upload_type', 'radio', '', 31, '1=>本地存储"],
    ['view/admin/src/api/setting.js',1176,'e1f1fe9d8889821e5b9b3ae95dd843168d142620a3fd783868f980474cb011f3','setting/config/storage/save_type/${type}'],
  ] as const) {
    const source=proof.PHP_sources.find((row:{file:string})=>row.file===file).raw_utf8;
    expect(createHash('sha256').update(source).digest('hex')).toBe(digest);
    expect(source.split('\n')[line-1]).toContain(part);
  }
});
it('requires explicit grants and allows only a confirmed same-origin direct selection',async()=>{
  for (const route of [path,base+'2']) expect((await call({},null,route)).status).toBe(ApiErrorCode.ERR_LOGIN);
  expect(requiredAdminPermission('GET',base+':type')).toBe(grant);
  expect(requiredAdminPermission('GET',path)).toBe(grant);
  for(const actor of [...denied,null,'customer']) expect((await call(undefined,actor)).status).not.toBe(200);
  for(const type of ['01','2','7','8','1?store_id=1','%31'])
    expect((await call(undefined,full,base+type)).status).not.toBe(200);
  for(const [name,value] of [['Purpose','prefetch'],['Sec-Fetch-Site','cross-site'],['X-Store-ID','1'],['If-Match','*'],['X-Admin-Confirmed','']])
    expect((await call({...headers(crypto.randomUUID()),[name]:value})).status).toBe(400);
  expect((await f.request(path,full,'HEAD')).status).toBe(405);
  Object.assign(f.env,{ASSETS_BUCKET:undefined});
  expect((await call()).status).toBe(503);
  expect(clear).not.toHaveBeenCalled();
});
it('changes only the platform selection, preserves representation and replays after a cache failure',async()=>{
  const before=await state(),storage=await f.db.select().from(systemStorage);
  const {commit,form,key}=await prepare();
  expect(form.previous).toBe(3);
  expect(await state()).toEqual(before);
  expect(clear).not.toHaveBeenCalled();
  clear.mockRejectedValueOnce(Error('cache'));
  expect(await call(commit)).toMatchObject({status:200,data:{type:1,previous:3,replayed:false,request_id:key,cache_status:'pending'}});
  expect(await state()).toEqual([{...before[0],value:'"1"'},...before.slice(1)]);
  expect(await f.db.select().from(systemStorage)).toEqual(storage);
  expect(await call(commit)).toMatchObject({status:200,data:{replayed:true,cache_status:'cleared'}});
  expect(clear.mock.calls).toEqual([['cfg_upload_type'],['cfg_upload_type']]);
  expect(await f.db.select().from(systemLog)).toMatchObject([{adminId:8100,method:'GET',type:'storage_direct'}]);
  expect((await call()).status).toBe(409);
  await f.exec('update system_config set value=value where id=1');
  expect((await call(commit)).status).toBe(409);
});
it('rejects a changed version, expiry, forged review, duplicate setting, active bucket or unresolved attachment',async()=>{
  const {key,commit,form}=await prepare();
  for(const body of [{...form,previous:2},{...form,expires_at:form.expires_at-1},{...form,expires_at:1700000000}])
    expect((await call(headers(key,body))).status).toBe(409);
  expect((await call(headers(crypto.randomUUID(),form))).status).toBe(409);
  await f.exec('update system_config set value=value where id=1');
  expect((await call(commit)).status).toBe(409);
  for(const [change,restore] of [
    ['update system_storage set status=1','update system_storage set status=0'],
    ['update system_attachment set image_type=3','update system_attachment set image_type=8'],
    ['update system_config set is_store=0 where id=2','update system_config set is_store=1 where id=2'],
    ['update system_config_tab set status=0','update system_config_tab set status=1'],
  ]){
    const current=await prepare();
    await f.exec(change);
    expect((await call(current.commit)).status).toBe(409);
    await f.exec(restore);
  }
  expect(clear).not.toHaveBeenCalled();
  expect(await f.db.select().from(systemLog)).toEqual([]);
});
it('rolls a numeric change back with its failed audit',async()=>{
  await f.exec("update system_config set value='7' where id=1; alter table system_log add constraint reject_mode check(false)");
  const {commit}=await prepare();
  try {expect((await call(commit)).status).not.toBe(200);}finally{await f.exec('alter table system_log drop constraint reject_mode');}
  expect((await state())[0].value).toBe('7');
  expect(clear).not.toHaveBeenCalled();
  expect((await call(commit)).status).toBe(200);
  expect((await state())[0].value).toBe('1');
});

it('confirms the prior provider and reuses the review on cache retry',async()=>{
  const admin = resolve(import.meta.dirname, '../../view/admin-ts');
  const require = createRequire(resolve(admin, 'package.json'));
  const { parse, compileScript, compileTemplate } = require('@vue/compiler-sfc');
  const filename = resolve(admin, 'src/components/DirectStorage.vue');
  const { descriptor, errors } = parse(readFileSync(filename, 'utf8'), { filename });
  expect(errors).toEqual([]);
  const script = compileScript(descriptor, { id: 'direct-storage' });
  expect(compileTemplate({ source: descriptor.template.content, filename, id: 'direct-storage',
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

  const calls:Record<string,string>[]=[];
  http.defaults.adapter=async config=>{
    expect(http.getUri(config)).toBe(path);
    expect(config.method).toBe('get');
    const h:Record<string,string>={};
    for(const key of ['Idempotency-Key','If-Match','X-Storage-Review','X-Admin-Confirmed']){
      const value=config.headers.get(key);
      if(value) h[key]=value;
    }
    calls.push(h);
    return {config,status:200,headers:{},data:await call(h)};
  };
  try {
    app.mount({});
    await view.load();
    expect(view.provider.value).toBe('阿里云OSS');
    view.confirmation.value='七牛云';
    await view.save();
    expect(calls).toHaveLength(1);
    view.confirmation.value='阿里云OSS';
    clear.mockRejectedValueOnce(Error('cache'));
    await view.save();
    expect(view.retry.value).toBe(true);
    expect(emit).not.toHaveBeenCalled();
    await view.save();
    expect(calls[2]).toEqual(calls[1]);
    expect(emit).toHaveBeenCalledExactlyOnceWith('changed');
    expect(await f.db.select().from(systemLog)).toHaveLength(1);
    token='different';
    await view.load();
    expect(calls).toHaveLength(3);
  } finally {app.unmount();vi.unstubAllGlobals();}
});
