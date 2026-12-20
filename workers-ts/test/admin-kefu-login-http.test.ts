import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Hono } from 'hono';
import bcrypt from 'bcryptjs';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { storeService, systemLog, systemMenus, user } from '@/models/schema';
import type { AppVariables, Env } from '@/env';
import { kefuapiRoutes } from '@/routes/kefuapi';
import { errorHandler } from '@/middleware/error';
import { ApiErrorCode } from '@/utils/errors';
import { verifyToken } from '@/utils/jwt';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session, save } = vi.hoisted(()=>({session:vi.fn(),save:vi.fn(async()=>true)}));
vi.mock('@/lib/di', async orig=>({...await orig<typeof import('@/lib/di')>(),createAdminDatabaseSession:session}));
vi.mock('@/utils/cache',async orig=>({...await orig<typeof import('@/utils/cache')>(),setTokenBucket:save}));
const base='/adminapi/app/wechat/kefu/login/', origin='https://service.example.test';
const grant='service_login.view', directory='service_directory.view', view='service.view';
const full=[grant,directory,view].join(','), denied=[grant,directory+','+view,grant+','+directory,grant+','+view,directory+','+view+',91777',full+',user.view'];
const agent={account:'fixture-agent',password:'fixture-password'};
const limit=vi.fn(async()=>({allowed:true,limit:10,remaining:8,resetAt:Date.now()+60000}));
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
const app=new Hono<{Bindings:Env;Variables:AppVariables}>();
let password:string;
beforeAll(async()=>{
  vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('No external login'));
  f=await adminLegacyHttp([storeService,user,systemLog],[full,...denied]);
  session.mockReturnValue(f.session);
  password=await bcrypt.hash(agent.password,4);
  await f.db.insert(systemMenus).values({id:91777,apiUrl:'app/wechat/kefu/login/:id',methods:'GET',access:1,authType:2,uniqueAuth:grant});
  await f.exec('update system_admin set division_id=5 where id=8106');
  app.use('*',async(c,next)=>{c.set('container',f.session.container);await next();});
  app.route('/kefuapi',kefuapiRoutes);
  app.onError(errorHandler);
},30000);
beforeEach(async()=>{
  Object.assign(f.env,{PUBLIC_KEFU_ORIGIN:origin,KEFU_AUTH_ALLOWED_ORIGINS:origin,ALLOWED_ORIGINS:origin,
    TOKEN_BUCKET:{getByName:()=>({consumeRateLimit:limit})}});
  await f.exec('truncate store_service,"user",system_log');
  await f.db.insert(user).values([{uid:11},{uid:12}]);
  await f.db.insert(storeService).values([{id:1,uid:11,account:agent.account,password},{id:2,uid:12,account:'second',password}]);
  save.mockClear();limit.mockClear();
});
afterAll(async()=>{try {expect(fetch).not.toHaveBeenCalled();}finally {await f?.close();vi.restoreAllMocks();}});
async function entry(role:string|null=full,id='1',headers?:Record<string,string>){
  const response=await f.request(base+id,role,'GET',undefined,headers);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const text=await response.text();
  expect(text).not.toMatch(/store_service|fixture-agent|fixture-password|token|password|phone|account|uid|cookie/i);
  return JSON.parse(text);
}
async function login(body:Record<string,unknown>){
  const res=await app.request('/kefuapi/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)},f.env);
  return res.json<any>();
}
it('requires explicit platform grants and one canonical interactive target',async()=>{
  expect(requiredAdminPermission('GET',base+'1')).toBe(grant);
  expect(requiredAdminPermission('GET',base+':id')).toBe(grant);
  for (const role of denied) expect((await entry(role)).status,role).toBe(ApiErrorCode.ERR_AUTH);
  for (const role of [null,'customer']) expect((await entry(role)).status).not.toBe(200);
  for (const path of ['0','01','%31','2147483648','1?uid=11']) expect((await entry(full,path)).status).toBe(400);
  for (const [name,value] of [['Sec-Fetch-Site','cross-site'],['Purpose','prefetch'],['x-merchant-id','1']])
    expect((await entry(full,'1',{[name]:value})).status).toBe(400);
  expect((await f.request(base+'1',full,'HEAD')).status).toBe(405);
  for (const field of ['KEFU_AUTH_ALLOWED_ORIGINS','ALLOWED_ORIGINS','PUBLIC_KEFU_ORIGIN'] as const){
    f.env[field]='https://unapproved.example.test';
    expect((await entry()).status).toBe(503);
    f.env[field]=origin;
  }
  expect(save).not.toHaveBeenCalled();
});
it('binds the selection to one password login while retaining ordinary login and its rate limit',async()=>{
  const original=await f.db.select().from(storeService);
  const result=await entry();
  expect(result.status).toBe(200);
  const {target,expires_at}=result.data;
  expect(result.data).toEqual({origin,service_id:1,expires_at,target});
  expect(target).toMatch(/^1\.\d{10}\.[a-f0-9]{64}$/);
  expect(expires_at).toBeGreaterThan(Date.now()/1000);
  expect(expires_at).toBeLessThanOrEqual(Date.now()/1000+120);
  expect(save).not.toHaveBeenCalled();
  const input={...agent,service_target:target};
  for (const body of [{service_target:target},{...input,password:'wrong'},{...input,account:'second'},{...input,uid:12},
    {...input,service_target:target+'a'},{...input,service_target:target.replace(String(expires_at),String(expires_at+1))}])
    expect((await login(body)).status).not.toBe(200);
  expect(save).not.toHaveBeenCalled();
  const logged=await login(input);
  expect(logged.status).toBe(200);
  expect(logged.data.kefuInfo.id).toBe(1);
  expect(await verifyToken(logged.data.token,f.env.APP_KEY)).toMatchObject({type:'kefu',id:1});
  expect((await login({...agent,account:'second'})).data.kefuInfo.id).toBe(2);
  expect(limit).toHaveBeenCalledTimes(8);
  expect(save).toHaveBeenCalledTimes(2);
  expect(await f.db.select().from(storeService)).toEqual(original);
  expect(await f.db.select().from(systemLog)).toEqual([]);
});
it.each(["update store_service set account_status=0 where id=1","update store_service set mer_id=42 where id=1",
  "update store_service set account='fixture-agent' where id=2","update store_service set uid=11 where id=2",
  'update "user" set is_del=1 where uid=11','update "user" set status=0 where uid=11'])(
  'refuses changed directory membership after preview %s',async statement=>{
    const {data}=await entry();
    await f.exec(statement);
    expect((await entry()).status).toBe(404);
    expect((await login({...agent,service_target:data.target})).status).not.toBe(200);
    expect(save).not.toHaveBeenCalled();
  });
it('expires the selection, including after a no-op row rewrite',async()=>{
  const {data}=await entry();
  const clock=vi.spyOn(Date,'now').mockReturnValue(data.expires_at*1000);
  try {expect((await login({...agent,service_target:data.target})).status).not.toBe(200);}
  finally {clock.mockRestore();}
  await f.exec('update store_service set account=account where id=1');
  expect((await login({...agent,service_target:data.target})).status).not.toBe(200);
  expect(save).not.toHaveBeenCalled();
});

it('opens the selected account in a separate login page without transferring the Admin session',async()=>{
  const admin=resolve(import.meta.dirname,'../../view/admin-ts'), root=resolve(admin,'../kefu-ts');
  const require=createRequire(resolve(root,'package.json'));
  const {parse,compileScript,compileTemplate}=require('@vue/compiler-sfc');
  const filename=resolve(root,'src/pages/ServiceLoginPage.vue');
  const {descriptor,errors}=parse(readFileSync(filename,'utf8'),{filename});
  expect(errors).toEqual([]);
  const code=compileScript(descriptor,{id:'service-login'});
  expect(compileTemplate({source:descriptor.template.content,filename,id:'service-login',
    compilerOptions:{bindingMetadata:code.bindings}}).errors).toEqual([]);
  const storage=new Map<string,string>();
  let adminToken='fixture-admin';
  vi.stubGlobal('localStorage',{getItem:(key:string)=>key==='admin_token'?adminToken:JSON.stringify({
    userInfo:{id:8100,level:1,division_id:0},uniqueAuth:full.split(','),menus:[],
  })});
  vi.stubGlobal('window',new EventTarget());
  vi.stubGlobal('sessionStorage',{getItem:(key:string)=>storage.get(key)??null,
    setItem:(key:string,value:string)=>storage.set(key,value),removeItem:(key:string)=>storage.delete(key)});
  const route={hash:'',query:{}},replace=vi.fn();
  async function runtime(dir:string,contents:string) {
    const bundle=await build({stdin:{contents,resolveDir:dir,loader:'ts'},alias:{'@':resolve(dir,'src')},
      bundle:true,write:false,platform:'node',format:'cjs',define:{'import.meta.env.VITE_API_BASE':'""'},
      external:['vue','vue-router','pinia','axios']});
    const module={exports:{} as any};
    new Function('require','module','exports',bundle.outputFiles[0].text)((id:string)=>id==='vue-router'
      ? {useRoute:()=>route,useRouter:()=>({replace})}:createRequire(resolve(dir,'package.json'))(id),module,module.exports);
    return module.exports;
  }
  let mounted:{unmount:()=>void}|undefined;
  try {
    const {serviceLoginLink,http}=await runtime(admin,"export * from '@/api/serviceLogin';export {default as http} from '@/utils/request';");
    http.defaults.adapter=async(config:any)=>{
      expect(http.getUri(config)).toBe(base+'1');
      expect(config.method).toBe('get');
      expect(config.headers.get('Authori-zation')).toBe('Bearer fixture-admin');
      return {config,data:await entry(),status:200,headers:{}};
    };
    const link=await serviceLoginLink(1,new AbortController().signal);
    expect(link.url).toMatch(/^https:\/\/service\.example\.test\/service-login#1\.\d{10}\.[a-f0-9]{64}$/);
    expect(link.valid()).toBe(true);
    adminToken='changed';
    expect(link.valid()).toBe(false);
    route.hash=new URL(link.url).hash;
    vi.stubGlobal('localStorage',{getItem:()=>null,removeItem:vi.fn()});
    const {default:Page}=await runtime(root,code.content);
    const {createRenderer}=require('vue');
    const {createPinia}=require('pinia');
    const renderer=createRenderer({createComment:()=>({}),insert(){},remove(){},parentNode:()=>null,nextSibling:()=>null});
    let form:any;
    const page=renderer.createApp({setup(){form=Page.setup({},{expose(){}});return ()=>null;}});
    page.use(createPinia());
    page.mount({});
    mounted=page;
    const requests:{path:string;init:RequestInit}[]=[];
    vi.stubGlobal('fetch',async(path:string,init:RequestInit)=>{
      requests.push({path,init});
      return Response.json(await login(JSON.parse(String(init.body))));
    });
    form.account.value='second';
    form.password.value=agent.password;
    await form.submit();
    expect(form.password.value).toBe('');
    expect(storage.size).toBe(0);
    expect(replace).not.toHaveBeenCalled();
    form.account.value=agent.account;
    form.password.value=agent.password;
    await form.submit();
    expect(replace).toHaveBeenCalledExactlyOnceWith('/workbench');
    expect(requests).toHaveLength(2);
    for(const {path,init} of requests) {
      expect(path).toBe('/kefuapi/login');
      expect(init.method).toBe('POST');
      expect(new Headers(init.headers).has('Authori-zation')).toBe(false);
      expect(JSON.parse(String(init.body)).service_target).toBe(route.hash.slice(1));
    }
    expect(JSON.parse(storage.get('cinashop_kefu_info')!).id).toBe(1);
    expect(await verifyToken(storage.get('cinashop_kefu_token')!,f.env.APP_KEY)).toMatchObject({type:'kefu',id:1});
    expect(save).toHaveBeenCalledTimes(1);
  } finally {mounted?.unmount();vi.unstubAllGlobals();}
});
