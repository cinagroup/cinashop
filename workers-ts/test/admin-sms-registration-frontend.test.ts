import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { expect, it, vi } from 'vitest';

it.each([false,true])('binds registration to the last code request and limits retries to receipts (platform %s)',async platform=>{
  const admin = resolve(import.meta.dirname,'../../view/admin-ts');
  const require = createRequire(resolve(admin,'package.json'));
  const { parse,compileScript,compileTemplate } = require('@vue/compiler-sfc');
  const page = readFileSync(resolve(admin,'src/pages/setting/NotificationList.vue'),'utf8');
  expect(page).toContain('<SmsRegistrationPanel />');
  expect(readFileSync(resolve(admin,'src/pages/express/ExpressList.vue'),'utf8')).toContain('<SmsRegistrationPanel v-if="canManage" platform />');
  const filename = resolve(admin,'src/components/SmsRegistrationPanel.vue');
  const {descriptor,errors} = parse(readFileSync(filename,'utf8'),{filename});
  expect(errors).toEqual([]);
  const script = compileScript(descriptor,{id:'sms-registration'});
  expect(compileTemplate({source:descriptor.template.content,filename,id:'sms-registration',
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
      default:{setup(props:object,context:object):{send():Promise<void>;submit():Promise<void>;switchMode(check:boolean):void;
        message:{value:string};account:{value:string};phone:{value:string};url:{value:string};sign:{value:string};
        challenge:{value:string};code:{value:string};id:{value:string};confirmed:{value:boolean};ready:{value:boolean};
        busy:{value:boolean};checking:{value:boolean};allowed:{value:boolean};cooldown:{value:number}}};
      http:{getUri(config:unknown):string;defaults:{adapter?:(config:any)=>Promise<unknown>}};
      useAuthStore:()=>{token:string;uniqueAuth:string[];userInfo:{id:number;level:number}};
    };
    const {createRenderer} = require('vue');
    const renderer = createRenderer({
      createComment:()=>({}),insert(){},remove(){},parentNode:()=>null,nextSibling:()=>null,
    });
    const pinia = require('pinia').createPinia();
    let panel!:ReturnType<typeof component.setup>;
    const app = renderer.createApp({setup(){
      panel=component.setup({platform},{expose(){}});
      return ()=>null;
    }});
    const route = require('vue').reactive({fullPath:'/notifications'});
    app.provide(require('vue-router').routeLocationKey,route);
    app.use(pinia);
    const auth = useAuthStore();
    auth.userInfo={id:4,level:1};
    const kind=platform?'serve':'sms';
    auth.uniqueAuth=['notification.manage','sms_account.view',kind+'_captcha.manage',
      ...(platform?['express.manage','waybill.manage','serve_account.view']:[])];
    const calls:{url:string;method:string;body:unknown;id:string;challenge?:string;action:string;signal:AbortSignal}[]=[];
    let state='normal', release:(()=>void)|undefined;
    http.defaults.adapter=async config=>{
      const id=config.headers['Idempotency-Key'], action=config.headers['X-Admin-Confirmed'];
      calls.push({url:http.getUri(config),method:config.method,body:JSON.parse(config.data),id,action,
        challenge:config.headers['X-Admin-Challenge'],signal:config.signal});
      if(state==='hold') await new Promise<void>(done=>{release=done;});
      return {config,status:200,data:{status:200,msg:'ok',data:{request_id:state==='wrong'?'other':id,
        ...(action==='onepass-code-'+kind?{sent:true}:{registered:true})}}};
    };
    app.mount({});
    try {
      const input={account:'synthetic-account',phone:'13800000006',url:'https://shop.example.com',sign:'测试平台'};
      function fill() {
        if (!platform) panel.account.value=input.account;
        panel.phone.value=input.phone;
        if (!platform) panel.url.value=input.url;
        if (!platform) panel.sign.value=input.sign;
      }
      expect(panel.allowed.value).toBe(false);
      fill();
      await panel.send();
      expect(calls).toHaveLength(0);
      auth.uniqueAuth.push(kind+'_register.manage');
      expect(panel.allowed.value).toBe(true);
      fill();
      await Promise.all([panel.send(),panel.send()]);
      await panel.send();
      expect(calls).toHaveLength(1);
      expect(calls[0]).toMatchObject({method:'post',url:platform?'/adminapi/serve/captcha':'/adminapi/notify/sms/captcha',action:'onepass-code-'+kind,
        body:{phone:input.phone}});
      expect(panel.challenge.value).toBe(calls[0].id);
      panel.code.value='000912';
      await panel.submit();
      expect(calls).toHaveLength(1);
      panel.confirmed.value=true;
      state='wrong';
      const registration=panel.submit();
      expect(panel.code.value).toBe('');
      await registration;
      expect(calls[1].id).not.toBe(calls[0].id);
      expect(calls[1]).toMatchObject({url:platform?'/adminapi/serve/register':'/adminapi/notify/sms/register',action:kind+'-register',challenge:calls[0].id});
      expect(calls[1].body).toEqual(platform?{phone:input.phone,account:input.phone,verify_code:'000912'}:{...input,code:'000912'});
      expect(panel.checking.value).toBe(true);
      expect(panel.phone.value).toBe('');
      expect(panel.message.value).toContain('未确认');
      state='normal';
      await panel.submit();
      expect(calls[2]).toMatchObject({id:calls[1].id,action:kind+'-register-check',body:{}});
      expect(calls[2].challenge).toBeUndefined();
      expect(panel.message.value).toContain('已确认注册');
      expect(panel.checking.value).toBe(false);
      expect(panel.cooldown.value).toBeGreaterThan(0);
      route.fullPath='/notifications?back=1';
      fill();
      await panel.send();
      panel.code.value='001234';
      panel.confirmed.value=true;
      if(platform) panel.phone.value='13800000007';
      else panel.sign.value='新签名';
      expect(panel.challenge.value).toBe('');
      expect(panel.code.value).toBe('');
      expect(panel.ready.value).toBe(false);
      panel.switchMode(true);
      panel.id.value=calls[1].id;
      state='hold';
      const pending=panel.submit();
      await vi.waitFor(()=>expect(release).toBeTypeOf('function'));
      auth.token=token='renewed-session';
      expect(calls[4].signal.aborted).toBe(true);
      release!();
      await pending;
      expect(panel.message.value).toBe('');
      expect(panel.id.value).toBe('');
      expect(panel.busy.value).toBe(false);
    } finally { app.unmount(); }
  } finally {vi.unstubAllGlobals();}
});
