import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { liveGoods, systemConfig, systemAdmin, systemRole, systemMenus, systemLog } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission, assertDelegablePermissions } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { open } = vi.hoisted(()=>({open:vi.fn()}));
vi.mock('@/lib/di',async original=>({
  ...await original<typeof import('@/lib/di')>(),createAdminDatabaseSession:open,
}));
const grant = 'live_goods_review.manage', manage = 'live_broadcast.manage', role = manage+','+grant;
const division = role+',user.view', denied = [grant,manage,'live_broadcast.view,'+grant,manage+',1900041101',division,'customer',null];
const item = {id:11,goodsId:807,auditId:92,auditStatus:1,name:'合成商品',url:'pages/item?id=807',price:'9.88'};
const appId = 'wxreview-fixture', token = 'PRIVATE-token';
const provider = vi.fn<typeof fetch>();
const actions = ['audit','resestAudit'] as const;
type Action = typeof actions[number];
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
let remote:Record<string,unknown>;
let dispatch:()=>Promise<Response>, onRead:()=>Promise<void>;
const logs = ()=>f.db.select().from(systemLog).orderBy(systemLog.id);
const goods = ()=>f.db.select().from(liveGoods).orderBy(liveGoods.id);
const path = (action:Action)=>'/adminapi/live/goods/'+action+'/11';
function headers(action:Action, key:string) {
  return {'Idempotency-Key':key,'X-Admin-Confirmed':['live-review',action,11,807,92,action==='audit'?0:1,key].join(':')};
}
async function call(action:Action='resestAudit', key:string=crypto.randomUUID(), who:string|null=role,
    other:Record<string,string>={},suffix='') {
  const res = await f.request(path(action)+suffix,who,'GET',undefined,{...headers(action,key),...other});
  expect(res.headers.get('cache-control')).toContain('private, no-store');
  const raw = await res.text();
  expect(raw).not.toMatch(/PRIVATE-|api.weixin|system_log|system_role|SELECT |wxreview-fixture/i);
  return JSON.parse(raw);
}
const writes = ()=>provider.mock.calls.filter(([url])=>String(url).includes('/broadcast/goods/'));
beforeAll(async()=>{
  vi.stubGlobal('fetch',provider);
  f = await adminLegacyHttp([liveGoods,systemConfig,systemLog],[role,division,...denied.slice(0,4) as string[]]);
  open.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({divisionId:1}).where(eq(systemAdmin.id,8101));
  await f.db.insert(systemMenus).values({id:1900041101,type:1,access:1,authType:2,
    methods:'GET',apiUrl:'live/goods/audit/:id',uniqueAuth:grant});
},30000);
afterAll(async()=>{vi.unstubAllGlobals();await f?.close();});
beforeEach(async()=>{
  Object.assign(f.env,{LIVE_GOODS_REVIEW_APP_ID:appId});
  await f.exec('TRUNCATE live_goods, system_config, system_log RESTART IDENTITY');
  await f.db.update(systemRole).set({rules:role}).where(eq(systemRole.id,8100));
  await f.db.insert(systemConfig).values([{menuName:'routine_appId',value:JSON.stringify(appId)},
    {menuName:'routine_appsecret',value:JSON.stringify('PRIVATE-secret')}]);
  await f.db.insert(liveGoods).values(item);
  remote = {goods_id:807,name:item.name,url:item.url,audit_status:1,thirdPartyAppid:''};
  dispatch = async()=>Response.json({errcode:0});
  onRead = async()=>{};
  provider.mockReset().mockImplementation(async input=>{
    const url = new URL(String(input));
    if (url.hostname !== 'api.weixin.qq.com') throw Error('unexpected host');
    if (url.pathname === '/cgi-bin/token') return Response.json({access_token:token,expires_in:7200});
    if (url.searchParams.get('access_token') !== token) throw Error('unexpected token');
    if (url.pathname === '/wxa/business/getgoodswarehouse') {
      await onRead();
      return Response.json({errcode:0,goods:[remote]});
    }
    return dispatch();
  });
});

it('requires the direct grant, platform scope, a canonical confirmed GET and one exact target',async()=>{
  const permissions = new AdminPermissionService(f.session.container);
  expect(await permissions.resolveRulePermissionKeys('1900041101')).not.toContain(grant);
  expect(()=>assertDelegablePermissions(new Set([manage]),[grant])).toThrow();
  for (const action of actions) {
    expect(requiredAdminPermission('GET',path(action))).toBe(grant);
    for (const verb of ['HEAD','PUT','POST','DELETE','PATCH']) expect(requiredAdminPermission(verb,path(action))).toBeNull();
    const key = crypto.randomUUID();
    for (const who of denied) expect((await call(action,key,who)).status).not.toBe(200);
    const bad:Record<string,string>[] = [{'X-Admin-Confirmed':'yes'},{Purpose:'prefetch'},{Origin:'https://bad.example'},
      {'X-Store-Id':'2'},{'X-Method-Override':'GET'},{'Idempotency-Key':crypto.randomUUID()},headers(action==='audit'?'resestAudit':'audit',key)];
    for (const extra of bad) expect((await call(action,key,role,extra)).status).toBe(400);
    expect((await call(action,key,role,{},'?id=11')).status).toBe(400);
    expect((await f.request(path(action),role,'HEAD',undefined,headers(action,key))).status).toBe(405);
  }
  expect(provider).not.toHaveBeenCalled();
  expect(await logs()).toEqual([]);
});

it('withdraws and resubmits using distinct identifiers, commits admission before POST and replays exact acknowledgements',async()=>{
  const start = await goods(), first = crypto.randomUUID(), second = crypto.randomUUID();
  let observed: string[] = [];
  dispatch = async()=>{
    observed = (await logs()).map(row=>row.type);
    return Response.json({errcode:0});
  };
  const withdrawn = await call('resestAudit',first);
  expect(withdrawn).toMatchObject({status:200,data:{id:11,goods_id:807,audit_id:92,audit_status:0,request_id:first}});
  expect(observed).toEqual(['live_review_intent']);
  expect(await goods()).toEqual([{...start[0],auditStatus:0}]);
  expect((await call('resestAudit',first)).data).toEqual(withdrawn.data);
  expect((await call('audit',first)).status).toBe(409);
  remote.audit_status = 0;
  dispatch = async()=>Response.json({errcode:0,auditId:511});
  const submitted = await call('audit',second);
  expect(submitted).toMatchObject({status:200,data:{id:11,goods_id:807,audit_id:511,audit_status:1,request_id:second}});
  expect((await call('audit',second)).data).toEqual(submitted.data);
  expect(await goods()).toEqual([{...start[0],auditStatus:1,auditId:511}]);
  const calls = provider.mock.calls.filter(([url])=>!String(url).includes('/cgi-bin/token'));
  expect(calls.map(([url,init])=>[new URL(String(url)).pathname,init?.method,init?.redirect,JSON.parse(String(init?.body))]))
    .toEqual([['/wxa/business/getgoodswarehouse','POST','error',{goods_ids:[807]}],
      ['/wxaapi/broadcast/goods/resetaudit','POST','error',{goodsId:807,auditId:92}],
      ['/wxa/business/getgoodswarehouse','POST','error',{goods_ids:[807]}],
      ['/wxaapi/broadcast/goods/audit','POST','error',{goodsId:807}]]);
  expect(await logs()).toHaveLength(4);
  expect(JSON.stringify(await logs())).not.toMatch(/PRIVATE-|wxreview|合成商品/);
});

it('rejects unbound, stale, ambiguous, deleted and already approved local goods before token lookup',async()=>{
  Object.assign(f.env,{LIVE_GOODS_REVIEW_APP_ID:'wrong'});
  expect((await call()).status).not.toBe(200);
  Object.assign(f.env,{LIVE_GOODS_REVIEW_APP_ID:appId});
  expect((await call('audit')).status).toBe(409);
  for(const change of [{auditId:91},{isDel:1},{auditStatus:2},{auditStatus:3},{goodsId:809}]) {
    await f.db.update(liveGoods).set({...item,isDel:0,...change});
    expect((await call()).status).toBe(409);
  }
  await f.db.update(liveGoods).set(item);
  await f.db.insert(liveGoods).values({...item,id:18});
  expect((await call()).status).toBe(409);
  expect(provider).not.toHaveBeenCalled();
});

it.each([{goods_id:808},{audit_status:3},{name:'other'},{url:'other'},{thirdPartyAppid:'other'},{audit_id:93}])
('rejects mismatched provider identity or state %j',async change=>{
  Object.assign(remote,change);
  expect((await call()).status).not.toBe(200);
  expect(writes()).toHaveLength(0);
  expect(await logs()).toHaveLength(0);
});
it.each(['role','config','row'])('rechecks %s after the provider read before recording an intent',async kind=>{
  onRead = async()=>{ await f.exec(kind==='role'?"UPDATE system_role SET rules='live_broadcast.manage' WHERE id=8100":
    kind==='config'?'UPDATE system_config SET value=value':'UPDATE live_goods SET audit_id=audit_id'); };
  expect((await call()).status).not.toBe(200);
  expect(writes()).toHaveLength(0);
  expect(await logs()).toHaveLength(0);
});
it.each(['timeout','token','missing','duplicate','oversized','rotated','revoked','changed','rollback'])
('keeps a durable unresolved intent on %s and never retries with either key',async kind=>{
  const key = crypto.randomUUID();
  if(kind==='rollback') await f.exec("ALTER TABLE system_log ADD CONSTRAINT no_review_ack CHECK(type <> 'live_review_ack')");
  dispatch = async()=>{
    if(kind==='timeout') throw Error('PRIVATE-token');
    if(kind==='token') return Response.json({errcode:42001,errmsg:'PRIVATE-token'});
    if(kind==='missing') return Response.json({});
    if(kind==='duplicate') return new Response('{"errcode":1,"errcode":0}');
    if(kind==='oversized') return Response.json({errcode:0,msg:'x'.repeat(32768)});
    if(kind==='rotated') await f.exec('UPDATE system_config SET value=value');
    if(kind==='revoked') await f.exec("UPDATE system_role SET rules='live_broadcast.manage' WHERE id=8100");
    if(kind==='changed') await f.exec('UPDATE live_goods SET audit_id=audit_id');
    return Response.json({errcode:0});
  };
  try {
    expect((await call('resestAudit',key)).status).toBe(409);
    await f.db.update(systemRole).set({rules:role}).where(eq(systemRole.id,8100));
    expect((await call('resestAudit',key)).status).toBe(409);
    expect((await call()).status).toBe(409);
    expect((await call('audit')).status).toBe(409);
    expect(writes()).toHaveLength(1);
    expect((await logs()).map(r=>r.type)).toEqual(['live_review_intent']);
    expect((await goods())[0]).toMatchObject(item);
  } finally {if(kind==='rollback') await f.exec('ALTER TABLE system_log DROP CONSTRAINT no_review_ack');}
});
it('prevents a second submission while the first provider write is unresolved',async()=>{
  let other = 0;
  dispatch = async()=>{ other = (await call()).status; return Response.json({errcode:0}); };
  expect((await call()).status).toBe(200);
  expect(other).toBe(409);
  expect(writes()).toHaveLength(1);
});

it.each([undefined,0,92,1.5,2147483648,'481'])('rejects missing, repeated and invalid replacement audit IDs %j',async auditId=>{
  await f.db.update(liveGoods).set({auditStatus:0});
  remote.audit_status = 0;
  dispatch = async()=>Response.json({errcode:0,auditId});
  expect((await call('audit')).status).toBe(409);
  expect((await call('audit')).status).toBe(409);
  expect(writes()).toHaveLength(1);
  expect((await goods())[0]).toMatchObject({auditStatus:0,auditId:92});
});

it('does not dispatch when the admission record cannot be durably stored',async()=>{
  await f.exec("ALTER TABLE system_log ADD CONSTRAINT no_review CHECK(type <> 'live_review_intent')");
  try {
    expect((await call()).status).not.toBe(200);
    expect(await logs()).toHaveLength(0);
    expect(writes()).toHaveLength(0);
  } finally {await f.exec('ALTER TABLE system_log DROP CONSTRAINT no_review');}
});

it('runs both confirmed Vue actions against the mounted handlers and refuses cancellation and session changes',async()=>{
  const admin = resolve(import.meta.dirname,'../../view/admin-ts');
  const require = createRequire(resolve(admin,'package.json'));
  const {parse,compileScript,compileTemplate} = require('@vue/compiler-sfc');
  const filename = resolve(admin,'src/pages/marketing/WechatLiveCatalog.vue');
  const {descriptor,errors}=parse(readFileSync(filename,'utf8'),{filename});
  expect(errors).toEqual([]);
  const script=compileScript(descriptor,{id:'live-review'});
  expect(compileTemplate({source:descriptor.template.content,filename,id:'live-review',
    compilerOptions:{bindingMetadata:script.bindings}}).errors).toEqual([]);
  const bundle=await build({absWorkingDir:admin,bundle:true,platform:'node',format:'cjs',external:['vue','pinia','axios','element-plus'],
    alias:{'@':resolve(admin,'src')},write:false,define:{'import.meta.env.DEV':'false'},
    stdin:{loader:'ts',resolveDir:admin,contents:script.content+
      "\nexport {default as http} from '@/utils/request'; export {useAuthStore} from '@/stores/auth';"}});
  const win=new EventTarget(), confirm=vi.fn(async()=>'confirm'), success=vi.fn(), error=vi.fn();
  const module={exports:{}};
  let login='local-test-session';
  const session=JSON.stringify({userInfo:{id:8100,level:1},menus:[],uniqueAuth:role.split(',')});
  vi.stubGlobal('localStorage',{getItem:(key:string)=>key==='admin_token'?login:key==='admin_session'?session:null});
  vi.stubGlobal('window',win);
  try {
    new Function('require','module','exports',bundle.outputFiles[0].text)(
      (key:string)=>key==='element-plus'?{ElMessageBox:{confirm},ElMessage:{success,error}}:require(key),module,module.exports);
    const {default:component,http,useAuthStore}=module.exports as {
      default:{setup(props:object,ctx:object):{confirmReview():Promise<void>;goodsDialog:{value:boolean};
        goodsDetail:{value:{id:number;goods_id:number;audit_id:number;audit_status:number;name:string}}}};
      http:{getUri(config:unknown):string;defaults:{adapter?:(config:any)=>Promise<unknown>}};
      useAuthStore:()=>{uniqueAuth:string[]};
    };
    const renderer=require('vue').createRenderer({createComment:()=>({}),insert(){},remove(){},parentNode:()=>null,nextSibling:()=>null});
    let panel!:ReturnType<typeof component.setup>;
    const app=renderer.createApp({setup(){ panel=component.setup({},{expose(){}});return ()=>null; }});
    app.use(require('pinia').createPinia());
    const urls:string[]=[];
    http.defaults.adapter=async config=>{
      const url=http.getUri(config);
      if (!url.includes('Audit/') && !url.includes('/audit/'))
        return {config,data:{status:200,data:{list:[],count:0}},status:200,headers:{}};
      urls.push(url);
      expect(config.headers['Authori-zation']).toBe('Bearer '+login);
      const res=await f.request(url,role,'GET',undefined,{
        'X-Admin-Confirmed':config.headers['X-Admin-Confirmed'],'Idempotency-Key':config.headers['Idempotency-Key'],
      });
      return {config,data:await res.json(),status:res.status,headers:{}};
    };
    const auth=useAuthStore();
    app.mount({});
    try {
      panel.goodsDialog.value = true;
      panel.goodsDetail.value = {id:11,goods_id:807,audit_id:92,audit_status:1,name:item.name};
      auth.uniqueAuth=[manage];
      await panel.confirmReview();
      expect(confirm).not.toHaveBeenCalled();
      auth.uniqueAuth=role.split(',');
      confirm.mockRejectedValueOnce('cancel');
      await panel.confirmReview();
      confirm.mockImplementationOnce(async()=>{login='changed';return 'confirm';});
      await panel.confirmReview();
      expect(urls).toEqual([]);
      login='local-test-session';
      await panel.confirmReview();
      expect(panel.goodsDetail.value.audit_status).toBe(0);
      remote.audit_status=0;
      dispatch = async()=>Response.json({errcode:0,auditId:185});
      await panel.confirmReview();
      expect(panel.goodsDetail.value).toMatchObject({audit_status:1,audit_id:185});
      expect(urls).toEqual([path('resestAudit'),path('audit')]);
      expect(success).toHaveBeenCalledTimes(2);
      expect(error).not.toHaveBeenCalled();
    } finally {app.unmount();}
  } finally {vi.unstubAllGlobals();}
});
