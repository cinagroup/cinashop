import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { expect, it, vi } from 'vitest';

it('requires explicit preview, binds retries and invalidates stale SMS administration approvals',async()=>{
  const admin = resolve(import.meta.dirname,'../../view/admin-ts');
  const require = createRequire(resolve(admin,'package.json'));
  const { parse,compileScript,compileTemplate } = require('@vue/compiler-sfc');
  const page = readFileSync(resolve(admin,'src/pages/setting/NotificationList.vue'),'utf8');
  expect(page).toContain('<SmsConnectionPanel @changed="smsRevision++" />');
  const filename = resolve(admin,'src/components/SmsConnectionPanel.vue');
  const {descriptor,errors} = parse(readFileSync(filename,'utf8'),{filename});
  expect(errors).toEqual([]);
  const script = compileScript(descriptor,{id:'sms-connection'});
  expect(compileTemplate({source:descriptor.template.content,filename,id:'sms-connection',
    compilerOptions:{bindingMetadata:script.bindings}}).errors).toEqual([]);
  const bundle = await build({absWorkingDir:admin,bundle:true,platform:'node',format:'cjs',
    alias:{'@':resolve(admin,'src')},write:false,external:['axios','vue','pinia','vue-router'],
    define:{'import.meta.env.DEV':'false'},
    stdin:{loader:'ts',resolveDir:admin,contents:script.content+
      "\nexport {default as http} from '@/utils/request'; export {useAuthStore} from '@/stores/auth';"}});
  const module = {exports:{}};
  let token = 'synthetic-session';
  vi.stubGlobal('localStorage',{getItem:(name:string)=>name==='admin_token'?token:null});
  try {
    new Function('require','module','exports',bundle.outputFiles[0].text)(require,module,module.exports);
    const {default:component,http,useAuthStore} = module.exports as {
      default:{setup(props:object,context:object):{choose(mode:string):void;submit():Promise<void>;reset():void;
        message:{value:string};account:{value:string};confirmed:{value:boolean};mode:{value:string|undefined};
        ready:{value:boolean};busy:{value:boolean};retry:{value:boolean};canLogin:{value:boolean};canLogout:{value:boolean}}};
      http:{getUri(config:unknown):string;defaults:{adapter?:(config:any)=>Promise<unknown>}};
      useAuthStore:()=>{token:string;uniqueAuth:string[];userInfo:{id:number;level:number}};
    };
    const {createRenderer} = require('vue');
    const renderer = createRenderer({
      createComment:()=>({}),insert(){},remove(){},parentNode:()=>null,nextSibling:()=>null,
    });
    const pinia = require('pinia').createPinia();
    let panel!:ReturnType<typeof component.setup>;
    const events:string[]=[];
    const app = renderer.createApp({setup(){
      panel=component.setup({},{expose(){},emit(name:string){events.push(name)}});
      return ()=>null;
    }});
    const route = require('vue').reactive({fullPath:'/notifications'});
    app.provide(require('vue-router').routeLocationKey,route);
    app.use(pinia);
    const auth = useAuthStore();
    auth.userInfo={id:4,level:1};
    auth.uniqueAuth=['notification.manage','sms_account.view','sms_login.view'];
    const calls:{url:string;method:string;body:unknown;id:string;action:string;signal:AbortSignal}[]=[];
    const template={id:8,templateid:'000013',type:'验证码',title:'注册',content:'验证码为 {code}',status:1,is_have:0};
    const plan='1811111111.'+'a'.repeat(64);
    let state='normal', release:(()=>void)|undefined;
    const remaining=[1,1,0];
    http.defaults.adapter=async config=>{
      const id=config.headers['Idempotency-Key'], action=config.headers['X-Admin-Confirmed'];
      calls.push({url:http.getUri(config),method:config.method,body:config.data && JSON.parse(config.data),id,action,signal:config.signal});
      if(state==='hold') await new Promise<void>(done=>{release=done;});
      const count=action==='sms-login'?remaining.shift():undefined;
      const data=action==='sms-preview'?{plan,templates:[{...template,status:state==='locked'?0:1}]}:
        {remaining:count,is_login:count===0};
      return {config,status:200,data:{status:200,msg:'ok',data:{...data,request_id:state==='wrong'?'other':id}}};
    };
    app.mount({});
    panel.choose('preview');
    expect(panel.mode.value).toBeUndefined();
    auth.uniqueAuth.push('sms_connect.manage','sms_public_templates.view');
    expect(panel.canLogin.value).toBe(true);
    expect(panel.canLogout.value).toBe(false);
    panel.choose('preview');
    panel.account.value='bad';
    await panel.submit();
    expect(calls).toHaveLength(0);
    panel.account.value='synthetic-account';
    await Promise.all([panel.submit(),panel.submit()]);
    expect(panel.mode.value).toBe('login');
    await panel.submit();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({method:'post',url:'/adminapi/notify/sms/config',body:{sms_account:'synthetic-account'},action:'sms-preview'});
    panel.confirmed.value=true;
    await panel.submit();
    expect(calls).toHaveLength(3);
    expect(panel.message.value).toContain('未确认');
    expect(panel.retry.value).toBe(true);
    await panel.submit();
    expect(panel.message.value).toContain('已登录');
    expect(panel.mode.value).toBeUndefined();
    expect(calls).toHaveLength(4);
    for(const call of calls.slice(1)) {
      expect(call.id).toBe(calls[0].id);
      expect(call.action).toBe('sms-login');
      expect(call.body).toEqual({sms_account:'synthetic-account',plan,targets:[8]});
    }
    expect(events).toEqual(['changed','changed']);
    state='locked';
    panel.choose('preview');
    panel.account.value='synthetic-account';
    await panel.submit();
    panel.confirmed.value=true;
    expect(panel.ready.value).toBe(false);
    route.fullPath='/notifications?refresh=1';
    expect(panel.account.value).toBe('');
    expect(panel.mode.value).toBeUndefined();
    auth.uniqueAuth.push('sms_logout.manage');
    panel.choose('logout');
    await panel.submit();
    expect(calls).toHaveLength(5);
    state='wrong';
    panel.confirmed.value=true;
    await panel.submit();
    expect(panel.message.value).toContain('未确认');
    expect(calls[5]).toMatchObject({method:'get',url:'/adminapi/notify/sms/logout',action:'sms-logout'});
    expect(calls[5].body).toBeUndefined();
    state='normal';
    await panel.submit();
    expect(calls[6].id).toBe(calls[5].id);
    expect(panel.message.value).toContain('已退出');
    state='hold';
    panel.choose('preview');
    panel.account.value='synthetic-account';
    const pending=panel.submit();
    await vi.waitFor(()=>expect(release).toBeTypeOf('function'));
    auth.token=token='replacement-session';
    expect(calls[7].signal.aborted).toBe(true);
    release!();
    await pending;
    expect(panel.mode.value).toBeUndefined();
    expect(panel.busy.value).toBe(false);
    expect(panel.message.value).toBe('');
    app.unmount();
  } finally { vi.unstubAllGlobals(); }
});
