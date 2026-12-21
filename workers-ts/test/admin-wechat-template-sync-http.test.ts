import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { notificationTemplate as t, systemConfig, systemAdmin, systemRole, systemMenus, systemLog } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission, assertDelegablePermissions } from '@/services/admin/AdminPermissionService';
import { PublicBootstrapCompatibilityService } from '@/services/system/PublicBootstrapCompatibilityService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { open } = vi.hoisted(() => ({open:vi.fn()}));
vi.mock('@/lib/di',async original => ({
  ...await original<typeof import('@/lib/di')>(),createAdminDatabaseSession:open,
}));

const channels = ['routine','wechat'] as const;
type Channel = typeof channels[number];
const path = (c:Channel) => '/adminapi/app/'+c+'/syncSubscribe';
const key = (c:Channel) => c+'_template_sync.manage';
const role = (c:Channel) => 'notification.manage,'+c+'_template.view,'+key(c);
const denied = channels.flatMap(c=>[key(c),'notification.manage,'+key(c),c+'_template.view,'+key(c),
  'notification.manage,'+c+'_template.view,1900041011,1900041012']);
const division = role('routine')+',user.view';
const title = '发货通知', content = '快递单号{{character_string2.DATA}}\r\n快递公司{{thing1.DATA}}\r\n发货时间{{time3.DATA}}';
const local = {mark:'1458',title,content,kid:'K',notificationId:'21',example:'PRIVATE-sample',status:1};
const token = (c:Channel) => 'PRIVATE-access-'+c, tid = (c:Channel) => 'PRIVATE-id-'+c;
const credentials = (c:Channel) => ({appId:'wx'+c+'-fixture',secret:'PRIVATE-secret-'+c});
const remote = (c:Channel,id=tid(c)) => ({
  [c==='routine'?'priTmplId':'template_id']:id, title, content:content.replaceAll('{{',':{{').replaceAll('\r','')+'\n',
});
const endpoint = (c:Channel) => c==='routine'?'/wxaapi/newtmpl/gettemplate':'/cgi-bin/template/get_all_private_template';
const list = (c:Channel,rows:unknown[]=[remote(c)]) => Response.json(c==='routine'?{errcode:0,errmsg:'ok',data:rows}:{template_list:rows});
const provider = vi.fn<typeof fetch>();
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
const rows = () => f.db.select().from(t).orderBy(t.id);
const logs = () => f.db.select().from(systemLog).orderBy(systemLog.id);
const bootstrap = () => new PublicBootstrapCompatibilityService(f.session.container,f.env).subscriptionTemplateIds();

beforeAll(async()=>{
  vi.stubGlobal('fetch',provider);
  f = await adminLegacyHttp([t,systemConfig,systemLog],[...channels.map(role),division,...denied]);
  open.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({divisionId:1}).where(eq(systemAdmin.id,8102));
  await f.db.insert(systemMenus).values(channels.map((c,i)=>({id:1900041011+i,type:1,access:1,
    authType:2,methods:'GET',apiUrl:path(c).slice('/adminapi/'.length),uniqueAuth:key(c)})));
},30000);
beforeEach(async()=>{
  await f.exec('TRUNCATE notification_template, system_config, system_log RESTART IDENTITY');
  await f.db.update(systemRole).set({rules:role('routine')}).where(eq(systemRole.id,8100));
  await f.db.insert(systemConfig).values(channels.flatMap(c=>[
    {menuName:c==='routine'?'routine_appId':'wechat_appid',value:JSON.stringify(credentials(c).appId)},
    {menuName:c+'_appsecret',value:JSON.stringify(credentials(c).secret)},
  ]));
  await f.db.insert(t).values([
    {...local,id:1,legacyType:0},
    {...local,id:2,legacyType:1,type:'routine',tempid:'previous',status:0},
    {...local,id:3,legacyType:0,mark:'other',title:'无匹配'},
    {...local,id:4,legacyType:-1},
  ]);
  provider.mockReset().mockImplementation(async input=>{
    const url = new URL(String(input));
    const c = channels.find(c=>url.searchParams.get('appid')===credentials(c).appId || url.searchParams.get('access_token')===token(c));
    if (!c) throw Error('Unexpected request');
    return url.pathname==='/cgi-bin/token' ? Response.json({access_token:token(c),expires_in:7200}) : list(c);
  });
});
afterAll(async()=>{vi.unstubAllGlobals();await f?.close();});

function headers(c:Channel,id:string) {
  return {'Idempotency-Key':id,'X-Admin-Confirmed':'sync-templates:'+c+':'+id};
}
async function call(c:Channel,id:string=crypto.randomUUID(),who:string|null=role(c),extra:Record<string,string>={},suffix='') {
  const res = await f.request(path(c)+suffix,who,'GET',undefined,{...headers(c,id),...extra});
  expect(res.headers.get('cache-control')).toContain('private, no-store');
  const raw = await res.text();
  expect(raw).not.toMatch(/PRIVATE-|template_id|priTmplId|system_config|notification_template|api.weixin|快递单号|SELECT /i);
  return JSON.parse(raw);
}

it('pins the two original no-query calls and requires distinct explicit grants and confirmed GET',async()=>{
  const archive = JSON.parse(readFileSync('audit/wechat-menu-author-source-binding-20261027.json','utf8'));
  const js = archive.PHP_sources.find((row:{file:string})=>row.file==='view/admin/src/api/app.js').raw_utf8;
  expect(createHash('sha256').update(js).digest('hex')).toBe('4920b8753ee5d840462a9187a846fd48131064a8bec504c91ea9773c3e0bd4ba');
  const permissions = new AdminPermissionService(f.session.container);
  for(const c of channels) {
    const line = c==='routine'?29:39;
    expect(js.split('\n')[line-1]).toContain(path(c).slice('/adminapi/'.length));
    expect(js.split('\n')[line]).toContain("method: 'GET'");
    expect(requiredAdminPermission('GET',path(c))).toBe(key(c));
    for(const verb of ['HEAD','POST','PUT','DELETE','PATCH']) expect(requiredAdminPermission(verb,path(c))).toBeNull();
    expect(await permissions.resolveRulePermissionKeys('1900041011,1900041012')).not.toContain(key(c));
    expect(()=>assertDelegablePermissions(new Set(['notification.manage']),[key(c)])).toThrow();
    const other = c==='routine'?'wechat':'routine';
    for(const who of [role(other),null,'customer',division,...denied]) expect((await call(c,undefined,who)).status).not.toBe(200);
    const id = crypto.randomUUID();
    const badHeaders: Record<string,string>[] = [headers(other,id),{'X-Store-Id':'2'},{Purpose:'prefetch'},{'Sec-Fetch-Site':'cross-site'},
      {'X-Method-Override':'POST'},{'X-Admin-Confirmed':'yes'}];
    for (const extra of badHeaders) expect((await call(c,id,role(c),extra)).status).toBe(400);
    for(const suffix of ['?','?type=1','?id=1']) expect((await call(c,id,role(c),{},suffix)).status).toBe(400);
    expect((await call(c,'0')).status).toBe(400);
    expect((await f.request(path(c),role(c),'HEAD',undefined,headers(c,id))).headers.get('cache-control')).toContain('no-store');
  }
  expect(provider).not.toHaveBeenCalled();
  expect(await logs()).toEqual([]);
});

it.each(channels)('synchronizes %s with the correct application and updates only the provider ID',async c=>{
  const before = await rows(), id=crypto.randomUUID(), mini=c==='routine';
  expect((await bootstrap()).order_deliver_success).toBeNull();
  const result=await call(c,id);
  expect(result).toMatchObject({status:200,data:{request_id:id,channel:c,local:mini?2:1,remote:1,
    current:0,updated:1,unmatched:mini?1:0}});
  expect(await rows()).toEqual(before.map(row=>row.id===(mini?1:2)?{...row,tempid:tid(c)}:row));
  expect((await bootstrap()).order_deliver_success).toBe(mini?tid(c):null);
  const [{action,path:record}] = await logs();
  expect(JSON.parse(action)).toEqual({channel:c,local:mini?2:1,remote:1,current:0,updated:1,unmatched:mini?1:0});
  expect(record).toBe(path(c)+'/'+id);
  expect(JSON.stringify(await logs())).not.toContain('PRIVATE-');
  expect((await call(c,id)).status).toBe(409);
  expect(provider).toHaveBeenCalledTimes(2);
  const [[auth,opts],[url,options]]=provider.mock.calls;
  expect(String(auth)).toBe('https://api.weixin.qq.com/cgi-bin/token?grant_type=client_credential&appid='+credentials(c).appId+'&secret='+credentials(c).secret);
  expect(String(url)).toBe('https://api.weixin.qq.com'+endpoint(c)+'?access_token='+token(c));
  for(const init of [opts,options]) expect(init).toMatchObject({method:'GET',redirect:'error',signal:expect.any(AbortSignal)});
  expect(await call(c)).toMatchObject({status:200,data:{updated:0,current:1}});
});

function directory(reply:()=>Promise<Response>) {
  provider.mockResolvedValueOnce(Response.json({access_token:token('routine'),expires_in:7200})).mockImplementationOnce(reply);
}

it('leaves absent and merely similar templates alone, rejects ambiguous IDs and enabled aliases',async()=>{
  const before=await rows();
  directory(async()=>list('routine',[{...remote('routine'),content:content.replace('time3','time4')}]));
  expect(await call('routine')).toMatchObject({status:200,data:{unmatched:2,updated:0}});
  expect(await rows()).toEqual(before);
  directory(async()=>list('routine',[remote('routine'),remote('routine','conflicting')]));
  expect((await call('routine')).status).toBe(409);
  expect(await rows()).toEqual(before);
  await f.db.update(t).set({mark:'3098'}).where(eq(t.id,1));
  await f.db.update(t).set({mark:'order_user_groups_success'}).where(eq(t.id,3));
  expect((await call('routine')).status).toBe(409);
  expect((await rows())[0].tempid).toBe('');
  expect(await logs()).toHaveLength(1);
});

it('rejects malformed, mixed, oversized and credential-bearing lists with no partial writes',async()=>{
  const before=await rows();
  for(const response of [list('wechat'),list('routine',[remote('routine'),remote('routine')]),
    list('routine',[remote('routine',credentials('routine').secret)]),list('routine',[remote('routine'),{}]),
    Response.json({errcode:40001,data:[],errmsg:'PRIVATE-token'}),Response.redirect('https://example.invalid/'),
    new Response('{"data":[],"data":[]}'),new Response(' '.repeat(1024*1024)+'{"data":[]}')]) {
    directory(async()=>response);
    expect((await call('routine')).status).toBe(502);
  }
  expect(await rows()).toEqual(before);
  expect(await logs()).toEqual([]);
});

it('checks configuration, authority and exact catalogue across the external request',async()=>{
  const before=await rows();
  directory(async()=>{
    await f.db.update(systemConfig).set({value:'changed'}).where(eq(systemConfig.menuName,'routine_appId'));
    return list('routine');
  });
  expect((await call('routine')).status).toBe(409);
  expect(await rows()).toEqual(before);
  directory(async()=>{
    await f.db.update(t).set({title:'已编辑'}).where(eq(t.id,3));
    return list('routine');
  });
  expect((await call('routine')).status).toBe(409);
  directory(async()=>{
    await f.db.update(systemRole).set({rules:'notification.manage'}).where(eq(systemRole.id,8100));
    return list('routine');
  });
  expect((await call('routine')).status).toBe(400011);
  expect((await rows())[0].tempid).toBe('');
  expect(await logs()).toEqual([]);
});

it('stops before fetching the directory if the operator loses authority during token acquisition',async()=>{
  const initial=await rows();
  provider.mockImplementationOnce(async()=>{
    await f.db.update(systemRole).set({rules:'notification.manage'}).where(eq(systemRole.id,8100));
    return Response.json({access_token:token('routine'),expires_in:7200});
  });
  expect((await call('routine')).status).toBe(400011);
  expect(provider).toHaveBeenCalledOnce();
  expect(await rows()).toEqual(initial);
  expect(await logs()).toEqual([]);
});

it('does not transfer a currently owned provider ID or silently rebind a changed field layout',async()=>{
  await f.db.update(t).set({tempid:tid('routine')}).where(eq(t.id,3));
  const initial=await rows();
  expect((await call('routine')).status).toBe(409);
  expect(await rows()).toEqual(initial);
  await f.db.update(t).set({tempid:''}).where(eq(t.id,3));
  await f.db.update(t).set({tempid:tid('routine')}).where(eq(t.id,1));
  directory(async()=>list('routine',[{...remote('routine'),content:content.replace('time3','time5')}]));
  expect((await call('routine')).status).toBe(409);
  expect((await rows())[0].tempid).toBe(tid('routine'));
  expect(await logs()).toEqual([]);
});

it('applies all uniquely matched rows together while preserving every other field',async()=>{
  await f.db.update(t).set({title:'第二条'}).where(eq(t.id,3));
  const before=await rows();
  directory(async()=>list('routine',[{...remote('routine','second'),title:'第二条'},remote('routine')]));
  expect(await call('routine')).toMatchObject({status:200,data:{updated:2,current:0,unmatched:0}});
  expect(await rows()).toEqual(before.map(row=>row.id===1?{...row,tempid:tid('routine')}:row.id===3?{...row,tempid:'second'}:row));
  expect(await logs()).toHaveLength(1);
});

it('rolls back all matched records and the receipt when auditing mutates a protected column',async()=>{
  await f.db.update(t).set({title:'第二条'}).where(eq(t.id,3));
  const before=await rows();
  directory(async()=>list('routine',[remote('routine'),{...remote('routine','second'),title:'第二条'}]));
  await f.exec(`CREATE FUNCTION change_template() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
    UPDATE notification_template SET status=0 WHERE id=1; RETURN NEW; END $$;
    CREATE TRIGGER change_template AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION change_template();`);
  try { expect((await call('routine')).status).toBe(409); }
  finally {await f.exec('DROP TRIGGER change_template ON system_log; DROP FUNCTION change_template()');}
  expect(await rows()).toEqual(before);
  expect(await logs()).toEqual([]);
});

it('fails closed without usable credentials or with a redirected token request',async()=>{
  provider.mockResolvedValueOnce(Response.redirect('https://elsewhere.invalid'));
  expect((await call('wechat')).status).toBe(502);
  await f.db.delete(systemConfig);
  for (const c of channels) expect((await call(c)).status).toBe(503);
  expect(provider).toHaveBeenCalledOnce();
  expect(await logs()).toEqual([]);
});

it('uses both mounted channel actions, verifies the real server receipt and cancels across account changes',async()=>{
  const admin = resolve(import.meta.dirname,'../../view/admin-ts');
  const require = createRequire(resolve(admin,'package.json'));
  const {parse,compileScript,compileTemplate} = require('@vue/compiler-sfc');
  const filename = resolve(admin,'src/components/WechatTemplateSync.vue');
  expect(readFileSync(resolve(admin,'src/pages/setting/NotificationList.vue'),'utf8'))
    .toContain('<WechatTemplateSync :busy="loading || saving || templateDialog" @synced="loadAll" />');
  const {descriptor,errors}=parse(readFileSync(filename,'utf8'),{filename});
  expect(errors).toEqual([]);
  const script=compileScript(descriptor,{id:'template-sync'});
  expect(compileTemplate({source:descriptor.template.content,filename,id:'template-sync',
    compilerOptions:{bindingMetadata:script.bindings}}).errors).toEqual([]);
  const bundle=await build({absWorkingDir:admin,bundle:true,platform:'node',format:'cjs',external:['vue','pinia','axios','element-plus'],
    alias:{'@':resolve(admin,'src')},write:false,define:{'import.meta.env.DEV':'false'},
    stdin:{loader:'ts',resolveDir:admin,contents:script.content+
      "\nexport {default as http} from '@/utils/request'; export {useAuthStore} from '@/stores/auth';"}});
  const win=new EventTarget(), emit=vi.fn();
  const module={exports:{}};
  const confirm=vi.fn(async()=>'confirm');
  const token='local-test-session';
  const session = JSON.stringify({userInfo:{id:8100,level:1},menus:[],uniqueAuth:[]});
  vi.stubGlobal('localStorage',{getItem:(k:string)=>k==='admin_token'?token:k==='admin_session'?session:null});
  vi.stubGlobal('window',win);
  try {
    new Function('require','module','exports',bundle.outputFiles[0].text)(
      (key:string)=>key==='element-plus'?{ElMessageBox:{confirm}}:require(key),module,module.exports);
    const {default:component,http,useAuthStore}=module.exports as {
      default:{setup(props:object,ctx:object):{confirm(c:Channel,label:string):Promise<void>;message:{value:string};
        channels:{value:{key:Channel}[]};pending:{value:Channel|undefined}}};
      http:{getUri(config:unknown):string;defaults:{adapter?:(config:any)=>Promise<unknown>}};
      useAuthStore:()=>{token:string;userInfo:{id:number;level:number};uniqueAuth:string[]};
    };
    const renderer=require('vue').createRenderer({createComment:()=>({}),insert(){},remove(){},parentNode:()=>null,nextSibling:()=>null});
    let panel!:ReturnType<typeof component.setup>;
    const app=renderer.createApp({setup(){
      panel=component.setup({busy:false},{expose(){},emit});
      return ()=>null;
    }});
    app.use(require('pinia').createPinia());
    const auth=useAuthStore();
    auth.userInfo={id:8100,level:1};
    auth.uniqueAuth=['notification.manage','routine_template.view'];
    app.mount({});
    const urls:string[]=[];
    let mode='ok';
    http.defaults.adapter=async config=>{
      const url=http.getUri(config), c=url===path('routine')?'routine':'wechat';
      urls.push(url);
      expect(config.headers['Authori-zation']).toBe('Bearer '+token);
      const res=await f.request(url,role(c),'GET',undefined,{
        'X-Admin-Confirmed':config.headers['X-Admin-Confirmed'],'Idempotency-Key':config.headers['Idempotency-Key'],
      });
      const data=await res.json() as {data:{channel:string}};
      if(mode==='corrupt') data.data.channel='other';
      if(mode==='changed') win.dispatchEvent(new Event('admin-session-changed'));
      return {config,data,status:res.status,headers:{}};
    };
    expect(panel.channels.value).toEqual([]);
    await panel.confirm('routine','无权限');
    expect(confirm).not.toHaveBeenCalled();
    auth.uniqueAuth.push(key('routine'));
    expect(panel.channels.value.map(c=>c.key)).toEqual(['routine']);
    confirm.mockRejectedValueOnce('cancel');
    await panel.confirm('routine','取消');
    expect(urls).toEqual([]);
    for(const c of channels) {
      auth.uniqueAuth=role(c).split(',');
      await panel.confirm(c,'渠道');
      expect(panel.message.value).toContain('已更新 1 条');
    }
    expect(urls).toEqual(channels.map(path));
    expect(emit).toHaveBeenCalledTimes(2);
    mode='corrupt';
    await panel.confirm('wechat','渠道');
    expect(panel.message.value).toContain('未确认');
    mode='changed';
    await panel.confirm('wechat','渠道');
    expect(panel.message.value).toBe('');
    expect(panel.pending.value).toBeUndefined();
    expect(emit).toHaveBeenCalledTimes(2);
    app.unmount();
  } finally { vi.unstubAllGlobals(); vi.stubGlobal('fetch',provider); }
});
