import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Hono } from 'hono';
import bcrypt from 'bcryptjs';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemSupplier, systemLog, systemMenus } from '@/models/schema';
import type { AppVariables, Env } from '@/env';
import { supplierapiRoutes } from '@/routes/supplierapi';
import { errorHandler } from '@/middleware/error';
import { ApiErrorCode } from '@/utils/errors';
import { verifyToken } from '@/utils/jwt';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session, save, clear } = vi.hoisted(()=>({session:vi.fn(),save:vi.fn(async(_key:string)=>true),clear:vi.fn(async()=>true)}));
vi.mock('@/lib/di', async orig=>({...await orig<typeof import('@/lib/di')>(),createAdminDatabaseSession:session}));
vi.mock('@/utils/cache',async orig=>({...await orig<typeof import('@/utils/cache')>(),setTokenBucket:save,clearToken:clear}));
const base='/adminapi/supplier/supplier/login/', origin='https://supplier.example.test';
const grant='supplier_login.manage', directory='supplier_directory.manage';
const full=[grant,directory].join(','), denied=[grant,directory,directory+',91777',full+',user.view'];
const primary={account:'fixture-master',pwd:'fixture-password'};
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
const app=new Hono<{Bindings:Env;Variables:AppVariables}>();
let pwd:string;
beforeAll(async()=>{
  vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('No external login'));
  f=await adminLegacyHttp([systemSupplier,systemLog],[full,...denied]);
  session.mockReturnValue(f.session);
  pwd=await bcrypt.hash(primary.pwd,4);
  await f.db.insert(systemMenus).values({id:91777,apiUrl:'supplier/supplier/login/:id',methods:'GET',access:1,authType:2,uniqueAuth:grant});
  await f.exec('update system_admin set division_id=5 where id=8104');
  app.use('*',async(c,next)=>{c.set('container',f.session.container);await next();});
  app.route('/supplierapi',supplierapiRoutes);
  app.onError(errorHandler);
},30000);
beforeEach(async()=>{
  Object.assign(f.env,{PUBLIC_SUPPLIER_ORIGIN:origin,ALLOWED_ORIGINS:origin,SUPPLIER_LOGIN_CAPTCHA:'off'});
  await f.exec('truncate system_supplier,system_log; delete from system_admin where admin_type=4');
  await f.db.insert(systemSupplier).values([{id:1,adminId:2000,supplierName:'First'},{id:2,adminId:2001,supplierName:'Second'}]);
  const defaults={adminType:4,pwd,level:0,status:1,isDel:0};
  await f.db.insert(systemAdmin).values([{...defaults,id:2000,relationId:1,account:primary.account},
    {...defaults,id:2001,relationId:2,account:'second'},{...defaults,id:2002,relationId:1,account:'child'}]);
  save.mockClear();clear.mockClear();
});
afterAll(async()=>{try {expect(fetch).not.toHaveBeenCalled();}finally {await f?.close();vi.restoreAllMocks();}});
async function entry(role:string|null=full,id='1',headers?:Record<string,string>){
  const response=await f.request(base+id,role,'GET',undefined,{'X-Admin-Confirmed':'supplier-login:'+id,...headers});
  expect(response.headers.get('cache-control')).toContain('no-store');
  const text=await response.text();
  expect(text).not.toMatch(/system_supplier|fixture-master|fixture-password|token|password|phone|account|cookie/i);
  return JSON.parse(text);
}
async function login(body:Record<string,unknown>,headers?:Record<string,string>){
  const res=await app.request('/supplierapi/login',{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)},f.env);
  return res.json<any>();
}
it('requires both explicit grants, live platform scope, a canonical id and interactive confirmation',async()=>{
  expect(requiredAdminPermission('GET',base+'1')).toBe(grant);
  expect(requiredAdminPermission('GET',base+':id')).toBe(grant);
  for (const role of denied) expect((await entry(role)).status,role).toBe(ApiErrorCode.ERR_AUTH);
  for (const role of [null,'customer']) expect((await entry(role)).status).not.toBe(200);
  for (const path of ['0','01','%31','2147483648','1?uid=11']) expect((await entry(full,path)).status,path).toBe(400);
  for (const [name,value] of [['Sec-Fetch-Site','cross-site'],['Purpose','prefetch'],['x-merchant-id','1'],['X-Admin-Confirmed','supplier-login:2']])
    expect((await entry(full,'1',{[name]:value})).status).toBe(400);
  expect((await f.request(base+'1',full,'HEAD')).status).toBe(405);
  Object.assign(f.env,{ALLOWED_ORIGINS:'https://unapproved.example.test'});
  expect((await entry()).status).toBe(503);
  expect(await f.db.select().from(systemLog)).toEqual([]);
  expect(save).not.toHaveBeenCalled();
});
it('audits selection and requires an independent, single-use primary password login',async()=>{
  const result=await entry();
  expect(result.status).toBe(200);
  const {target,expires_at}=result.data;
  expect(result.data).toEqual({origin,supplier_id:1,supplier_name:'First',expires_at,target});
  expect(expires_at).toBeGreaterThan(Date.now()/1000);
  expect(expires_at).toBeLessThanOrEqual(Date.now()/1000+120);
  const logs=await f.db.select().from(systemLog);
  expect(logs).toMatchObject([{adminId:8100,path:'supplier/supplier/login/1'}]);
  expect(JSON.stringify(logs)).not.toContain(target);
  const input={...primary,supplier_target:target};
  for (const body of [{supplier_target:target},{...input,pwd:'wrong'},{...input,account:'second'},{...input,account:'child'},
    {...input,uid:12},{...input,supplier_target:target+'a'},{...input,supplier_target:target.replace(String(expires_at),String(expires_at+1))}])
    expect((await login(body)).status).not.toBe(200);
  expect((await login(input,{Authorization:'Bearer conflict'})).status).toBe(400);
  Object.assign(f.env,{SUPPLIER_LOGIN_CAPTCHA:'blockPuzzle'});
  expect((await login(input)).status).not.toBe(200);
  Object.assign(f.env,{SUPPLIER_LOGIN_CAPTCHA:'off'});
  expect(save).not.toHaveBeenCalled();
  const logged=await login(input);
  expect(logged.status).toBe(200);
  expect(logged.data.user_info).toMatchObject({supplier_id:1,id:2000,is_primary:true});
  expect(await verifyToken(logged.data.token,f.env.APP_KEY)).toMatchObject({type:'supplier',id:2000});
  expect((await login(input)).status).toBe(409);
  expect(save).toHaveBeenCalledTimes(1);
  expect((await login({...primary,account:'second'})).data.user_info.supplier_id).toBe(2);
});
it('invalidates old selections across business and account changes, even after restoration',async()=>{
  for(const sql of ['update system_supplier set is_show=0 where id=1','update system_admin set status=0 where id=2000',
    'update system_supplier set admin_id=2001 where id=1']){
    const input={...primary,supplier_target:(await entry()).data.target};
    await f.exec(sql);
    expect((await entry()).status).toBe(409);
    await f.exec('update system_supplier set is_show=1,admin_id=2000 where id=1; update system_admin set status=1 where id=2000');
    expect((await login(input)).status).toBe(409);
  }
  const input={...primary,supplier_target:(await entry()).data.target};
  const now=Date.now();
  vi.spyOn(Date,'now').mockReturnValue(now+121000);
  try {expect((await login(input)).status).toBe(409);} finally {vi.mocked(Date.now).mockRestore();}
  expect(save).not.toHaveBeenCalled();
});
it('rolls back on audit failure and clears only the pending token on a concurrent disable',async()=>{
  await f.exec('alter table system_log add constraint reject_entry check (false)');
  try {expect((await entry()).status).not.toBe(200);} finally {await f.exec('alter table system_log drop constraint reject_entry');}
  const input={...primary,supplier_target:(await entry()).data.target};
  const prior=await f.db.select().from(systemAdmin);
  save.mockImplementationOnce(async()=>{await f.exec('update system_supplier set is_show=0 where id=1');return true;});
  expect((await login(input)).status).toBe(409);
  expect(await f.db.select().from(systemAdmin)).toEqual(prior);
  expect(clear).toHaveBeenCalledWith(save.mock.calls[0][0],f.env);
});

it('opens the selected account in a separate login page without transferring the Admin session',async()=>{
  const admin=resolve(import.meta.dirname,'../../view/admin-ts'), root=resolve(admin,'../supplier-ts');
  const require=createRequire(resolve(root,'package.json'));
  const {parse,compileScript,compileTemplate}=require('@vue/compiler-sfc');
  const filename=resolve(root,'src/pages/Login.vue');
  const {descriptor,errors}=parse(readFileSync(filename,'utf8'),{filename});
  expect(errors).toEqual([]);
  const code=compileScript(descriptor,{id:'supplier-login'});
  expect(compileTemplate({source:descriptor.template.content,filename,id:'supplier-login',
    compilerOptions:{bindingMetadata:code.bindings}}).errors).toEqual([]);
  const storage=new Map<string,string>();
  let adminToken='fixture-admin';
  vi.stubGlobal('localStorage',{getItem:(key:string)=>key==='admin_token'?adminToken:JSON.stringify({
    userInfo:{id:8100,level:1,division_id:0},uniqueAuth:full.split(','),menus:[],
  })});
  const browser=new EventTarget();
  vi.stubGlobal('window',browser);
  vi.stubGlobal('sessionStorage',{getItem:(key:string)=>storage.get(key)??null,
    setItem:(key:string,value:string)=>storage.set(key,value),removeItem:(key:string)=>storage.delete(key)});
  const route={hash:'',query:{},fullPath:''},replace=vi.fn();
  async function runtime(dir:string,contents:string) {
    const bundle=await build({stdin:{contents,resolveDir:dir,loader:'ts'},alias:{'@':resolve(dir,'src')},
      bundle:true,write:false,platform:'node',format:'cjs',define:{'import.meta.env':'{}'},
      external:['vue','vue-router','pinia','axios','element-plus','@element-plus/icons-vue']});
    const module={exports:{} as any};
    new Function('require','module','exports',bundle.outputFiles[0].text)((id:string)=>id==='vue-router'
      ? {useRoute:()=>route,useRouter:()=>({replace})}:id==='element-plus'?{ElMessage:{error:vi.fn()}}:id==='@element-plus/icons-vue'?{}:createRequire(resolve(dir,'package.json'))(id),module,module.exports);
    return module.exports;
  }
  let mounted:{unmount:()=>void}|undefined;
  try {
    const {supplierLoginLink,http}=await runtime(admin,"export * from '@/api/supplierLogin';export {default as http} from '@/utils/request';");
    http.defaults.adapter=async(config:any)=>{
      expect(http.getUri(config)).toBe(base+'1');
      expect(config.method).toBe('get');
      expect(config.headers.get('Authori-zation')).toBe('Bearer fixture-admin');
      expect(config.headers.get('X-Admin-Confirmed')).toBe('supplier-login:1');
      return {config,data:await entry(),status:200,headers:{}};
    };
    const link=await supplierLoginLink(1,'First',new AbortController().signal);

expect(link.url).toMatch(/^https:\/\/supplier\.example\.test\/login#supplier=1\.\d{10}\./);
    expect(link.valid()).toBe(true);
    adminToken='changed';
    expect(link.valid()).toBe(false);
    const hash=new URL(link.url).hash;
    vi.stubGlobal('localStorage',{getItem:(key:string)=>storage.get(key)??null,
      setItem:(key:string,value:string)=>storage.set(key,value),removeItem:(key:string)=>storage.delete(key)});
    const {default:Page,http:client}=await runtime(root,code.content+"\nexport {http} from '@/api/http';");
    const {createRenderer}=require('vue');
    const {createPinia}=require('pinia');
    const renderer=createRenderer({createComment:()=>({}),insert(){},remove(){},parentNode:()=>null,nextSibling:()=>null});
    const requests:any[]=[];
    client.defaults.adapter=async(config:any)=>{
      requests.push(config);
      return {config,data:config.url==='/is_captcha'?{status:200,data:{is_captcha:false}}:await login(JSON.parse(config.data)),status:200,headers:{}};
    };
    let form:any;
    async function mount(fragment:string) {
      mounted?.unmount();
      route.hash=fragment;
      route.fullPath='/login'+fragment;
      const page=renderer.createApp({setup(){form=Page.setup({},{expose(){}});return ()=>null;}});
      page.use(createPinia());
      page.mount({});
      mounted=page;
      await vi.waitFor(()=>expect(form.loading.value).toBe(false));
      form.formRef.value={validate:async()=>true};
      Object.assign(form.form,{account:primary.account,password:primary.pwd});
    }
    await mount('#supplier=broken');
    await form.submit();
    storage.set('supplier-token','other-session');
    await mount(hash);
    await form.submit();
    expect(requests).toHaveLength(0);
    storage.clear();
    await mount(hash);
    browser.dispatchEvent(new Event('supplier-session-changed'));
    await form.submit();
    expect(requests.map(c=>c.url)).toEqual(['/is_captcha']);
    await mount(hash);
    form.form.account='second';
    await form.submit();
    expect(storage.size).toBe(0);
    expect(replace).not.toHaveBeenCalled();
    form.form.account=primary.account;
    await form.submit();
    expect(replace).toHaveBeenCalledExactlyOnceWith('/dashboard');
    expect(requests.filter(c=>c.url==='/login')).toHaveLength(2);
    for(const config of requests) {
      expect(config.baseURL).toBe('/supplierapi');
      expect(config.method).toBe('post');
      expect(config.headers.get('Authori-zation')).toBeFalsy();
      expect(config.headers.get('Authorization')).toBeFalsy();
      if(config.url==='/login') expect(JSON.parse(config.data).supplier_target).toBe(hash.slice(10));
    }
    expect(JSON.parse(storage.get('supplier-user')!).supplier_id).toBe(1);
    expect(await verifyToken(storage.get('supplier-token')!,f.env.APP_KEY)).toMatchObject({type:'supplier',id:2000});
    expect(save).toHaveBeenCalledTimes(1);
  } finally {mounted?.unmount();vi.unstubAllGlobals();}
});
