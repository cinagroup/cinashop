import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { afterAll,beforeAll,beforeEach,expect,it,vi } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import { systemConfig,systemConfigTab,systemAttachment,systemLog,systemMenus,systemStorage } from '@/models/schema';
import { requiredAdminPermission,AdminPermissionService,assertDelegablePermissions } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const {open}=vi.hoisted(()=>({open:vi.fn()}));
vi.mock('@/lib/di',async original=>({...await original<typeof import('@/lib/di')>(),createAdminDatabaseSession:open}));
const root='/adminapi/setting/config/storage/',save=root+'config',form=root+'form/';
const grant='storage_profile.manage',manager='attachment.manage',all=manager+','+grant;
const numeric=manager+',910001,910002';
const denied=[manager,grant,numeric,manager+',storage_create.manage,config.manage,storage_status.manage'];
const other=all+',user.view';
const clear=vi.fn(async(_name:string)=>{});
const ids=[33,32,34],prefixes=['qiniu_','','tengxun_'],fields=['uploadUrl','storage_name','storage_region'];
const names=(type:number)=>fields.map(field=>prefixes[type-2]+field);
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async()=>{
  vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('Unexpected external access'));
  f=await adminLegacyHttp([systemConfig,systemConfigTab,systemLog,systemStorage,systemAttachment],
    [all,...denied,other],undefined,{configDelete:clear});
  open.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values([form+'2',save].map((url,i)=>({id:910001+i,methods:i?'POST':'GET',
    apiUrl:url.slice(10),authType:2,access:1,uniqueAuth:grant})));
},30000);
beforeEach(async()=>{
  clear.mockClear();
  await f.exec('truncate system_config,system_config_tab,system_storage,system_attachment,system_log restart identity');
  await f.db.insert(systemConfigTab).values(['base_config','aliyun_uploads','qiniu_uplaods','tengxun_uploads']
    .map((engTitle,i)=>({id:i+31,pid:17,engTitle,status:1})));
  await f.db.insert(systemConfig).values({menuName:'upload_type',value:'1',status:1,configTabId:31,type:'radio'});
  for(const type of [2,3,4]){
    const configTabId=ids[type-2];
    await f.db.insert(systemConfig).values(names(type).map(menuName=>({menuName,value:'""',configTabId,status:1,type:'text'})));
    await f.db.insert(systemConfig).values({menuName:prefixes[type-2]+'secretKey',configTabId,value:'synthetic-private',status:1});
    await f.db.insert(systemStorage).values({id:type,type,name:'bucket-'+type,domain:'media'+type+'.example.com',
      accessKey:'synthetic-private',region:'cn-east-1',isSsl:1,acl:'private',status:0});
  }
});
afterAll(async()=>{try {expect(fetch).not.toHaveBeenCalled();}finally{vi.restoreAllMocks();await f?.close();}});
async function call(path:string,body?:unknown,actor:string|null=all,headers:Record<string,string>={}) {
  if (body && typeof body==='object' && 'type' in body && 'id' in body && 'request_id' in body)
    headers={'X-Admin-Confirmed':['storage-profile',body.type,body.id,body.request_id].join(':'),...headers};
  const res=await f.request(path,actor,body===undefined?'GET':'POST',
    typeof body==='string'?body:JSON.stringify(body),headers);
  const raw=await res.text();
  expect(res.headers.get('cache-control')).toContain('no-store');
  expect(raw).not.toMatch(/synthetic-private|secretKey|accessKey|system_config|system_storage|INSERT INTO/iu);
  return JSON.parse(raw);
}
const state=async()=>await f.db.select().from(systemConfig).orderBy(systemConfig.id);
async function prepare(type=2) {
  const result=await call(form+type);
  expect(result).toMatchObject({status:200,data:{method:'POST',action:save.slice(10),type,runtime_authority:false}});
  const {fields,choices,request_id,revision,expires_at}=result.data;
  expect(fields.map((r:{field:string})=>r.field)).toEqual(names(type));
  expect(choices.map((r:{id:number})=>r.id)).toEqual([type]);
  return {type,id:type,request_id,expires_at,revision};
}

it('binds the provider-specific public fields to the committed installation and legacy call',()=>{
  const proof=JSON.parse(readFileSync('audit/pc-base-author-source-binding-20261028.json','utf8'));
  const source=(name:string,digest:string)=>{
    const text=proof.PHP_sources.find((r:{file:string})=>r.file===name).raw_utf8 as string;
    expect(createHash('sha256').update(text).digest('hex')).toBe(digest);
    return text.split('\n');
  };
  const install=source('public/install/crmeb.sql','0096d86464b81935106311e4bb4092b647ab3acaf2bab0febe5695f8f66c593a');
  for(const [i,lines] of [[8088,8091,8092],[8058,8061,8067],[8093,8096,8097]].entries())
    lines.forEach((line,j)=>expect(install[line-1]).toContain(`, 0, '${names(i+2)[j]}', 'text', 'input', ${ids[i]},`));
  const client=source('view/admin/src/api/setting.js','e1f1fe9d8889821e5b9b3ae95dd843168d142620a3fd783868f980474cb011f3');
  expect(client[1089].trim()).toBe('url: `/setting/config/storage/form/${type}`,');
  expect(client[1090].trim()).toBe('method: "get",');
});
it('sets only the three selected fields for each provider and can retry a committed cache failure',async()=>{
  for (const type of [2,3,4]) {
    const body=await prepare(type),before=await state();
    clear.mockRejectedValueOnce(Error('cache unavailable'));
    expect(await call(save,body)).toMatchObject({status:200,data:{type,id:type,runtime_authority:false,
      request_id:body.request_id,cache_status:'pending',replayed:false}});
    const keys=names(type),values=['https://media'+type+'.example.com','bucket-'+type,'cn-east-1'];
    expect(await state()).toEqual(before.map(row=>keys.includes(row.menuName)?
      {...row,value:JSON.stringify(values[keys.indexOf(row.menuName)])}:row));
    expect((await call(save,body)).data).toMatchObject({replayed:true,cache_status:'cleared'});
    expect(clear.mock.calls.splice(0).map(([k])=>k)).toEqual([...keys,...keys].map(k=>'cfg_'+k));
    expect((await call(save,await prepare(type))).status).toBe(409);
  }
  const logs=await f.db.select().from(systemLog);
  expect(logs).toHaveLength(3);
  expect(JSON.stringify(logs)).not.toMatch(/synthetic-private|media[234]|bucket-|cn-east/);
});
it('keeps literal config apart from creation, numeric menus, other sessions and tenant overrides',async()=>{
  expect(requiredAdminPermission('GET',save)).toBe('attachment.view');
  expect(requiredAdminPermission('POST',save)).toBe(grant);
  expect(requiredAdminPermission('GET',form+'2')).toBe(grant);
  expect(()=>assertDelegablePermissions(new Set([manager]),[grant])).toThrow();
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys(numeric)).not.toContain(grant);
  const body=await prepare(),before=await state();
  for(const actor of [null,'customer',...denied]){
    expect((await call(form+'2',undefined,actor)).status).not.toBe(200);
    expect((await call(save,body,actor)).status).not.toBe(200);
  }
  for (const extra of [{id:3},{type:3},{type:'2'},{secretKey:'hidden'},{domain:'abc'},{expires_at:1}])
    expect((await call(save,{...body,...extra})).status).not.toBe(200);
  for (const header of ['origin','x-admin-id','x-store-id','x-method-override','purpose','X-Admin-Confirmed'])
    expect((await call(save,body,all,{[header]:'bad'})).status).toBe(400);
  expect((await call(save,body,other)).status).toBe(409);
  expect((await call(save+'?type=2',body)).status).toBe(400);
  expect((await call(save,JSON.stringify(body).replace('{','{"type":2,'))).status).toBe(400);
  expect(await state()).toEqual(before);
  expect(clear).not.toHaveBeenCalled();
});
it('rejects stale data, ambiguous keys, active providers and references before writes',async()=>{
  for(const change of [
    "update system_config set value='2' where menu_name='upload_type'",
    "update system_config set value=value where menu_name='qiniu_storage_name'",
    "update system_config_tab set status=0 where id=33",
    "insert into system_config(menu_name) values('qiniu_uploadUrl')",
    "update system_storage set status=1 where type=2",
    "update system_storage set domain='changed.example.com' where type=2",
    "insert into system_attachment(image_type) values(2)",
  ]) {
    const cmd=await prepare();
    await f.exec(change);
    const before=await state();
    expect((await call(save,cmd)).status).toBe(409);
    expect(await state()).toEqual(before);
    await f.exec("delete from system_attachment;update system_storage set status=0,domain='media2.example.com' where type=2;"+
      "delete from system_config where menu_name='qiniu_uploadUrl' and status=0;update system_config_tab set status=1;"+
      "update system_config set value='1' where menu_name='upload_type'");
  }
  expect(clear).not.toHaveBeenCalled();
});
it('rolls the whole change back if the audit insert fails',async()=>{
  const body=await prepare(),before=await state();
  await f.exec("alter table system_log add constraint reject_profile check(type<>'storage_profile')");
  try {
    expect((await call(save,body)).status).not.toBe(200);
    expect(await state()).toEqual(before);
    expect(clear).not.toHaveBeenCalled();
    expect(await f.db.execute(sql`select count(*)::int n from system_log`)).toMatchObject({0:{n:0}});
  } finally {await f.exec('alter table system_log drop constraint reject_profile');}
});

it('confirms the selected space, checks the receipt and retries invalidation in the mounted component',async()=>{
  const admin = resolve(import.meta.dirname, '../../view/admin-ts');
  const require = createRequire(resolve(admin, 'package.json'));
  const { parse, compileScript, compileTemplate } = require('@vue/compiler-sfc');
  const filename = resolve(admin, 'src/components/StorageProfile.vue');
  const { descriptor, errors } = parse(readFileSync(filename, 'utf8'), { filename });
  expect(errors).toEqual([]);
  const script = compileScript(descriptor, { id: 'storage-profile' });
  expect(compileTemplate({ source: descriptor.template.content, filename, id: 'storage-profile',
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
    userInfo:{ id:8100, level:1, division_id:0 }, uniqueAuth:all.split(','), menus:[],
  }) });

const prompt=vi.fn().mockReturnValueOnce('other').mockReturnValue('bucket-2');
  vi.stubGlobal('window',{prompt});
  const calls:string[]=[],bodies:string[]=[];
  http.defaults.adapter=async config=>{
    const uri=http.getUri(config);
    calls.push(config.method+' '+uri);
    if (config.data) bodies.push(config.data);
    const data=await call(uri,config.data,all,config.data?{'X-Admin-Confirmed':config.headers['X-Admin-Confirmed']}:{});
    return {config,data,status:200,headers:{}};
  };
  try {
    app.mount({});
    await view.load(2);
    expect(view.form.value.choices[0].id).toBe(2);
    view.selected.value=2;
    await view.save();
    expect(bodies).toEqual([]);
    clear.mockRejectedValueOnce(Error('cache timeout'));
    await view.save();
    expect(view.retry.value).toBe(true);
    expect(view.notice.value).toContain('缓存清理未完成');
    await view.save();
    expect(view.ok.value).toBe(true);
    expect(calls).toEqual(['get '+form+'2','post '+save,'post '+save]);
    expect(bodies[1]).toBe(bodies[0]);
    expect(await f.db.select().from(systemLog)).toHaveLength(1);
    token='different';
    await view.load(2);
    expect(calls).toHaveLength(3);
  } finally {app.unmount();vi.unstubAllGlobals();}
});
