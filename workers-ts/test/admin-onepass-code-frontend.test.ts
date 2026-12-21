import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { expect, it, vi } from 'vitest';

it('requires explicit OnePass code actions, binds checks to the current send and forgets secrets on navigation',async()=>{
  const admin = resolve(import.meta.dirname,'../../view/admin-ts');
  const require = createRequire(resolve(admin,'package.json'));
  const { parse,compileScript,compileTemplate } = require('@vue/compiler-sfc');
  const page = readFileSync(resolve(admin,'src/pages/setting/NotificationList.vue'),'utf8');
  expect(page).toContain('<OnePassVerification />');
  const filename = resolve(admin,'src/components/OnePassVerification.vue');
  const {descriptor,errors} = parse(readFileSync(filename,'utf8'),{filename});
  expect(errors).toEqual([]);
  const script = compileScript(descriptor,{id:'onepass-verification'});
  expect(compileTemplate({source:descriptor.template.content,filename,id:'onepass-verification',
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
      default:{setup(props:object,context:object):{submit(check:boolean):Promise<void>;message:{value:string};
        phone:{value:string};code:{value:string};challenge:{value:string};channels:{value:string[]};channel:{value:string};
        busy:{value:boolean};canCheck:{value:boolean};cooldown:{value:number}}};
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
      panel=component.setup({},{expose(){}});
      return ()=>null;
    }});
    const route = require('vue').reactive({fullPath:'/express'});
    app.provide(require('vue-router').routeLocationKey,route);
    app.use(pinia);
    const auth = useAuthStore();
    auth.userInfo={id:4,level:1};
    const common=['notification.manage','sms_account.view'];
    auth.uniqueAuth=[...common];
    const calls:{url:string;id:string;data:unknown;signal:AbortSignal;confirmed:string;challenge?:string}[]=[];
    let mode='ok', release:(()=>void)|undefined;
    http.defaults.adapter=async config=>{
      const id=config.headers['Idempotency-Key'];
      calls.push({url:http.getUri(config),id,data:JSON.parse(config.data),signal:config.signal,
        confirmed:config.headers['X-Admin-Confirmed'],challenge:config.headers['X-Admin-Challenge']});
      if(mode==='hold') await new Promise<void>(done=>{release=done;});
      return {config,status:200,data:{status:200,msg:'ok',data:{request_id:mode==='wrong'?'other':id,
        ...(config.url==='/serve/checkCode'?{verified:mode!=='reject'}:{sent:true})}}};
    };
    app.mount({});
    const phone='13800000002',code='001873';
    expect(panel.channels.value).toEqual([]);
    auth.uniqueAuth=[...common,'serve_captcha.manage','serve_code_check.manage','sms_captcha.manage'];
    expect(panel.channels.value).toEqual(['serve','sms']);
    await panel.submit(false);
    panel.phone.value=phone;
    panel.code.value=code;
    await panel.submit(true);
    expect(calls).toHaveLength(0);
    await Promise.all([panel.submit(false),panel.submit(false)]);
    await panel.submit(false);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({url:'/adminapi/serve/captcha',confirmed:'onepass-code-serve',data:{phone}});
    expect(panel.challenge.value).toBe(calls[0].id);
    expect(panel.cooldown.value).toBeGreaterThan(0);
    panel.code.value=code;
    mode='reject';
    const pending=panel.submit(true);
    expect(panel.code.value).toBe('');
    await pending;
    expect(calls[1]).toMatchObject({url:'/adminapi/serve/checkCode',confirmed:'onepass-code-check',
      data:{phone,verify_code:code},challenge:calls[0].id});
    expect(calls[1].id).not.toBe(calls[0].id);
    expect(panel.message.value).toContain('未通过');
    mode='ok';
    panel.code.value=code;
    await panel.submit(true);
    expect(panel.message.value).toContain('校验成功');
    expect(panel.challenge.value).toBe('');
    expect(panel.phone.value).toBe('');
    route.fullPath='/again';
    mode='wrong';
    panel.phone.value=phone;
    await panel.submit(false);
    expect(panel.challenge.value).toBe('');
    expect(panel.message.value).toContain('未确认');
    auth.uniqueAuth=[...common,'sms_captcha.manage'];
    expect(panel.channel.value).toBe('sms');
    expect(panel.canCheck.value).toBe(false);
    mode='hold';
    panel.phone.value=phone;
    const sending=panel.submit(false);
    await vi.waitFor(()=>expect(release).toBeTypeOf('function'));
    expect(calls[4]).toMatchObject({url:'/adminapi/notify/sms/captcha',confirmed:'onepass-code-sms',data:{phone}});
    auth.token=token='changed-session';
    expect(calls[4].signal.aborted).toBe(true);
    release!();
    await sending;
    expect(panel.phone.value).toBe('');
    expect(panel.challenge.value).toBe('');
    expect(panel.message.value).toBe('');
    expect(panel.busy.value).toBe(false);
    app.unmount();
  } finally {vi.unstubAllGlobals();}
});
