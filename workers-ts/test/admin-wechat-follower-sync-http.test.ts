import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { user, wechatUser, wechatCallbackEvent, communityUser, systemAdmin, systemConfig, systemLog, systemMenus, systemRole } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { open } = vi.hoisted(() => ({open:vi.fn()}));
vi.mock('@/lib/di',async original => ({
  ...await original<typeof import('@/lib/di')>(),createAdminDatabaseSession:open,
}));

const path = '/adminapi/user/user/syncUsers', grant = 'wechat_user_sync.manage';
const full = 'user.manage,user_registration.manage,' + grant, division = full+',user.view';
const denied = [grant, 'user.manage,user_registration.manage,759', grant+',user.manage', grant+',user_registration.manage'];
const provider = vi.fn<typeof fetch>();
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
let subjects: string[], next: string, total: number, onProfiles: () => Promise<void>;

beforeAll(async () => {
  vi.stubGlobal('fetch',provider);
  f = await adminLegacyHttp([user,wechatUser,wechatCallbackEvent,communityUser,systemConfig,systemLog],[full,division,...denied]);
  open.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({divisionId:1}).where(eq(systemAdmin.id,8101));
  await f.db.insert(systemMenus).values({id:759,apiUrl:'user/user/syncUsers',methods:'GET',authType:2,type:1,access:1,uniqueAuth:grant});
},30000);
beforeEach(async () => {
  await f.exec('TRUNCATE "user", wechat_user, wechat_callback_event, community_user, system_config, system_log RESTART IDENTITY');
  await f.db.update(systemRole).set({rules:full}).where(eq(systemRole.id,8100));
  await f.db.insert(systemConfig).values([
    {menuName:'wechat_appid',value:'"wx-official-fixture"'},
    {menuName:'wechat_appsecret',value:'"PRIVATE-secret"'},
  ]);
  subjects = ['PRIVATE-first'];
  next = '';
  total = 1;
  onProfiles = async () => {};
  provider.mockReset().mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname === '/cgi-bin/token') return Response.json({access_token:'PRIVATE-token',expires_in:7200});
    if (url.pathname === '/cgi-bin/user/get') return Response.json({total,count:subjects.length,data:{openid:subjects},next_openid:next});
    if (url.pathname !== '/cgi-bin/user/info/batchget') throw Error('unexpected request');
    await onProfiles();
    const list = JSON.parse(String(init?.body)).user_list as {openid:string}[];
    return Response.json({user_info_list:list.map(({openid}) => ({openid,unionid:'u-'+openid,subscribe:1,
      subscribe_time:openid === 'recent' ? Math.floor(Date.now()/1000) : 1600000000}))});
  });
});
afterAll(async () => {vi.unstubAllGlobals();await f?.close();});

function headers(id: string, previous = ''): Record<string,string> {
  return {'Idempotency-Key':id,'X-Admin-Confirmed':'sync-followers:'+id+':'+(previous || 'start'),
    ...(previous ? {'X-Sync-Previous':previous} : {})};
}
async function sync(id: string = crypto.randomUUID(), previous = '', role: string|null=full, extra:Record<string,string>={}, suffix='') {
  const response = await f.request(path+suffix,role,'GET',undefined,{...headers(id,previous),...extra});
  expect(response.headers.get('cache-control')).toContain('private, no-store');
  const raw = await response.text();
  expect(raw).not.toMatch(/PRIVATE-|wx-official|openid|unionid|system_config|wechat_user|SELECT |INSERT |api.weixin/i);
  return JSON.parse(raw);
}
const users = () => f.db.select().from(user).orderBy(user.uid);
const bindings = () => f.db.select().from(wechatUser).orderBy(wechatUser.id);
const logs = () => f.db.select().from(systemLog).orderBy(systemLog.id);

it('requires the specific confirmed GET and all live grants, without inheriting numeric menu 759',async () => {
  const archive = JSON.parse(readFileSync('audit/user-group-author-source-binding-20261026.json','utf8'));
  for (const [file,digest,line,needle] of [
    ['view/admin/src/api/user.js','0ba32261918da103345b14ac5e30f8bfb072a6e94db88b77cc7cc74dd4e607cf',471,'/user/user/syncUsers'],
    ['route/admin.php','8350eca9e328ed615cea117089589274d7e262324b979af588a714415f522652',2199,'v1.user.user/syncWechatUsers'],
    ['public/install/crmeb.sql','0096d86464b81935106311e4bb4092b647ab3acaf2bab0febe5695f8f66c593a',9214,"'user/user/syncUsers', 'GET'"],
  ] as const) {
    const raw = archive.PHP_sources.find((row:{file:string})=>row.file===file).raw_utf8;
    expect(createHash('sha256').update(raw).digest('hex')).toBe(digest);
    expect(raw.split('\n')[line-1]).toContain(needle);
  }
  expect(requiredAdminPermission('GET',path)).toBe(grant);
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys('759')).not.toContain(grant);
  for (const method of ['HEAD','POST','PUT','DELETE','PATCH']) {
    expect(requiredAdminPermission(method,path)).toBeNull();
    const res = await f.request(path,full,method,undefined,headers(crypto.randomUUID()));
    if (method !== 'HEAD') expect(res.status === 404 || (await res.json() as {status:number}).status !== 200).toBe(true);
  }
  for (const role of [null,'customer',division,...denied]) expect((await sync(undefined,'',role)).status).not.toBe(200);
  for (const header of ['Origin','X-Supplier-Id','X-Admin-Confirmed','Idempotency-Key','Purpose','Range','X-Sync-Previous'])
    expect((await sync(undefined,'',full,{[header]:'bad'})).status).toBe(400);
  expect((await sync(undefined,'',full,{},'?openid=mine')).status).toBe(400);
  expect(provider).not.toHaveBeenCalled();
  expect(await logs()).toEqual([]);
});

it('imports verified historical followers once, resumes on a sealed page and replays a lost response without network', async () => {
  const id = crypto.randomUUID();
  total = 2;
  next = 'PRIVATE-next';
  const first = await sync(id);
  expect(first).toMatchObject({status:200,data:{scanned:1,total:2,through:1,created:1,updated:0,skipped:0,replayed:false}});
  expect(await users()).toMatchObject([{userType:'wechat',phone:'',status:1,integral:0,spreadUid:0}]);
  expect(await bindings()).toMatchObject([{uid:1,openid:'PRIVATE-first',unionid:'u-PRIVATE-first',subscribeTime:1600000000,subscribe:1}]);
  expect(await f.db.select().from(communityUser)).toMatchObject([{type:2,relationId:1}]);
  expect(JSON.stringify(await logs())).not.toContain('PRIVATE-');
  expect(await sync(id)).toEqual({...first,data:{...first.data,replayed:true}});
  expect((await sync(crypto.randomUUID(),id)).status).toBe(409);
  expect(provider).toHaveBeenCalledTimes(3);
  subjects=['PRIVATE-second']; next='';
  const second = await sync(first.data.next_request_id,id);
  expect(second).toMatchObject({status:200,data:{through:2,created:1,next_request_id:null}});
  expect(new URL(String(provider.mock.calls[4][0])).searchParams.get('next_openid')).toBe('PRIVATE-next');
  expect((await sync(first.data.next_request_id)).status).toBe(409);
  expect(await users()).toHaveLength(2);
  expect(await logs()).toHaveLength(2);
});

it('keeps withdrawn, first-claim, disabled, conflicting and other-channel identities isolated',async () => {
  subjects=['returning','recent','oauth','disabled','routine','other','current','prior','pending'];
  total=subjects.length;
  await f.db.insert(user).values([1,2,3,4,5,6,7].map(uid=>({uid,status:uid===3?0:1,nickname:'保持不变'})));
  await f.db.insert(wechatUser).values(['returning','oauth','disabled','routine','linked','current','prior'].map((openid,i)=>({
    openid,uid:i+1,userType:i===3||i===4?'routine':'wechat',unionid:i===4?'u-other':'u-'+openid,
    subscribe:i===5?1:0,subscribeTime:[10,0,10,10,10,1600000000,1700000000][i],
  })));
  await f.db.insert(wechatCallbackEvent).values({source:'official',fromUser:'pending',appId:'wx-official-fixture',
    eventType:'subscribe',status:'RECEIVED',payload:{},replyPayload:{},eventKey:'one',payloadHash:'x',replayKey:'1',subjectKeyHash:'1'});
  const before = await bindings(), owners = await users();
  expect(await sync()).toMatchObject({status:200,data:{created:0,current:1,updated:1,skipped:7}});
  expect(await bindings()).toEqual([{...before[0],subscribe:1,subscribeTime:1600000000},...before.slice(1)]);
  expect(await users()).toEqual(owners);
  expect(await sync()).toMatchObject({status:200,data:{created:0,current:2,updated:0,skipped:7}});
});

it('aborts on registration gifts, credential rotation, role revocation or a binding change during provider access',async () => {
  await f.db.insert(systemConfig).values([{menuName:'newcomer_status',value:'1'},{menuName:'register_money_status',value:'1'}]);
  expect((await sync()).status).toBe(409);
  await f.db.update(systemConfig).set({value:'0'}).where(eq(systemConfig.menuName,'newcomer_status'));
  onProfiles = async () => { await f.db.update(systemConfig).set({value:'"changed"'}).where(eq(systemConfig.menuName,'wechat_appsecret')); };
  expect((await sync()).status).toBe(409);
  onProfiles = async () => { await f.db.insert(wechatUser).values({uid:10,openid:subjects[0],userType:'routine'}); };
  expect((await sync()).status).toBe(409);
  onProfiles = async () => { await f.db.update(systemRole).set({rules:grant}).where(eq(systemRole.id,8100)); };
  expect((await sync()).status).not.toBe(200);
  expect(await logs()).toEqual([]);
  expect(await users()).toEqual([]);
});

it('rolls new users and their profiles back if a deferred audit changes the binding',async () => {
  await f.exec("CREATE FUNCTION change_binding() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN UPDATE wechat_user SET uid=100; RETURN NEW; END$$; CREATE CONSTRAINT TRIGGER corrupt_after_sync AFTER INSERT ON system_log DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION change_binding()");
  try {
    expect((await sync()).status).toBe(409);
    expect(await users()).toEqual([]);
    expect(await bindings()).toEqual([]);
    expect(await f.db.select().from(communityUser)).toEqual([]);
    expect(await logs()).toEqual([]);
  } finally { await f.exec('DROP TRIGGER corrupt_after_sync ON system_log; DROP FUNCTION change_binding()'); }
});

it('resumes a partial page from the stored offset and rejects damaged receipts before network access',async () => {
  const id = crypto.randomUUID();
  subjects=['seed']; total=102; next='p'.repeat(100);
  const first = await sync(id);
  expect(first.status).toBe(200);
  const second = first.data.next_request_id;
  next=''; subjects = Array.from({length:101},(_,i) => 'follower'+i);
  const middle = await sync(second,id);
  expect(middle).toMatchObject({status:200,data:{created:100,scanned:100,through:101,total:102}});
  const entries = await logs();
  expect(entries[1].action).toHaveLength(254);
  const last = middle.data.next_request_id;
  await f.db.update(systemLog).set({action:entries[0].action}).where(eq(systemLog.id,entries[1].id));
  expect((await sync(last,second)).status).toBe(409);
  expect(provider).toHaveBeenCalledTimes(6);
  await f.db.update(systemLog).set({action:entries[1].action}).where(eq(systemLog.id,entries[1].id));
  expect(await sync(last,second)).toMatchObject({status:200,data:{created:1,scanned:1,through:102,total:102,next_request_id:null}});
  expect(await users()).toHaveLength(102);
  expect(await bindings()).toHaveLength(102);
  expect(await logs()).toHaveLength(3);
},30000);

it('reuses the exact receipt after losing a response and clears the mounted client on session change', async () => {
  const admin = resolve(import.meta.dirname,'../../view/admin-ts');
  const req = createRequire(resolve(admin,'package.json'));
  const {parse,compileScript,compileTemplate} = req('@vue/compiler-sfc');
  const filename = resolve(admin,'src/components/WechatFollowerSync.vue');
  const {descriptor,errors} = parse(readFileSync(filename,'utf8'),{filename});
  expect(errors).toEqual([]);
  const script = compileScript(descriptor,{id:'official-followers'});
  expect(compileTemplate({source:descriptor.template.content,filename,id:'official-followers',
    compilerOptions:{bindingMetadata:script.bindings}}).errors).toEqual([]);
  expect(readFileSync(resolve(admin,'src/pages/user/UserList.vue'),'utf8')).toContain('<WechatFollowerSync v-if="owner.canManage.value');
  const bundle = await build({absWorkingDir:admin,bundle:true,platform:'node',format:'cjs',write:false,
    alias:{'@':resolve(admin,'src')},external:['vue','pinia','axios','element-plus'],define:{'import.meta.env.DEV':'false'},
    stdin:{loader:'ts',resolveDir:admin,contents:script.content+"\nexport {default as http} from '@/utils/request';"}});
  const win = new EventTarget(), emit = vi.fn(), module = {exports:{}};
  const session = JSON.stringify({userInfo:{id:8100,level:1},menus:[],uniqueAuth:full.split(',')});
  vi.stubGlobal('localStorage',{getItem:(k:string)=>k==='admin_token'?'test-token':k==='admin_session'?session:null});
  vi.stubGlobal('window',win);
  new Function('require','module','exports',bundle.outputFiles[0].text)(
    (key:string)=>key==='element-plus'?{ElMessage:{error:vi.fn()}}:req(key),module,module.exports);
  const {default:component,http} = module.exports as {
    default:{setup(props:object,ctx:object):{begin():void;run():Promise<void>;id:{value:string};
      error:{value:string};visible:{value:boolean};created:{value:number};through:{value:number}}};
    http:{getUri(config:unknown):string;defaults:{adapter?:(config:any)=>Promise<unknown>}};
  };
  const renderer = req('vue').createRenderer({createComment:()=>({}),insert(){},remove(){},parentNode:()=>null,nextSibling:()=>null});
  let panel!:ReturnType<typeof component.setup>;
  const app=renderer.createApp({setup(){ panel=component.setup({},{expose(){},emit}); return ()=>null; }});
  app.use(req('pinia').createPinia());
  app.mount({});
  const keys:string[] = [], links:string[] = [];
  http.defaults.adapter = async config => {
    expect(http.getUri(config)).toBe(path);
    expect(config.headers['Authori-zation']).toBe('Bearer test-token');
    const extra = Object.fromEntries(['Idempotency-Key','X-Admin-Confirmed','X-Sync-Previous']
      .filter(name => config.headers[name]).map(name => [name,config.headers[name]]));
    keys.push(extra['Idempotency-Key']);
    links.push(extra['X-Sync-Previous'] ?? '');
    const res = await f.request(path,full,'GET',undefined,extra);
    if (keys.length===1) throw Error('lost success');
    return {config,data:await res.json(),status:res.status,headers:{}};
  };
  try {
    total=2; next='PRIVATE-continuation';
    panel.begin();
    const id=panel.id.value;
    await panel.run();
    expect(panel.error.value).toContain('重试');
    expect(panel.id.value).toBe(id);
    expect(await users()).toHaveLength(1);
    await panel.run();
    expect(panel.through.value).toBe(1);
    const second = panel.id.value;
    expect(second).not.toBe(id);
    panel.visible.value=false;
    panel.begin();
    expect(panel.id.value).toBe(second);
    next=''; subjects=['PRIVATE-second'];
    await panel.run();
    expect(panel.id.value).toBe('');
    expect(panel.created.value).toBe(2);
    expect(keys).toEqual([id,id,second]);
    expect(links).toEqual(['','',id]);
    expect(emit).toHaveBeenCalledTimes(2);
    expect(provider).toHaveBeenCalledTimes(6);
    win.dispatchEvent(new Event('admin-session-changed'));
    panel.begin();
    await panel.run();
    expect(panel.visible.value).toBe(false);
    expect(panel.through.value).toBe(0);
    expect(keys).toHaveLength(3);
  } finally { app.unmount(); }
});

it('rolls back changes if a receipt trigger disables the previously verified owner',async () => {
  await f.db.insert(user).values({uid:17,nickname:'原会员'});
  await f.db.insert(wechatUser).values({uid:17,openid:subjects[0],unionid:'u-'+subjects[0],subscribe:0,subscribeTime:100});
  const before = await bindings();
  await f.exec('CREATE FUNCTION disable_follower() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN UPDATE "user" SET status=0 WHERE uid=17; RETURN NEW; END$$; CREATE TRIGGER disable_after_sync AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION disable_follower()');
  try {
    expect((await sync()).status).toBe(409);
    expect(await users()).toMatchObject([{uid:17,status:1}]);
    expect(await bindings()).toEqual(before);
    expect(await logs()).toEqual([]);
  } finally { await f.exec('DROP TRIGGER disable_after_sync ON system_log; DROP FUNCTION disable_follower()'); }
});
