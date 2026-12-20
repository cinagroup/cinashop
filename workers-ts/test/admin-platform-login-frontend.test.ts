import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { expect, it, vi } from 'vitest';

it('confirms a legacy account without accepting a secret and drops stale login results',async()=>{
  const admin = resolve(import.meta.dirname,'../../view/admin-ts');
  const require = createRequire(resolve(admin,'package.json'));
  const { parse,compileScript,compileTemplate } = require('@vue/compiler-sfc');
  const page = readFileSync(resolve(admin,'src/pages/express/ExpressList.vue'),'utf8');
  expect(page).toContain('<LegacyPlatformLogin v-if="canManage" />');
  const filename = resolve(admin,'src/components/LegacyPlatformLogin.vue');
  const {descriptor,errors} = parse(readFileSync(filename,'utf8'),{filename});
  expect(errors).toEqual([]);
  const script = compileScript(descriptor,{id:'legacy-platform-login'});
  expect(compileTemplate({source:descriptor.template.content,filename,id:'legacy-platform-login',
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
      default:{setup(props:object,context:object):{login():Promise<void>;message:{value:string};account:{value:string};confirmed:{value:boolean};
        ready:{value:boolean};busy:{value:boolean};allowed:{value:boolean}}};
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
    const route = require('vue').reactive({fullPath:'/notifications'});
    app.provide(require('vue-router').routeLocationKey,route);
    app.use(pinia);
    const auth = useAuthStore();
    auth.userInfo={id:4,level:1};
    auth.uniqueAuth=['express.manage','waybill.manage','notification.manage','sms_account.view','serve_account.view'];
    const calls:{url:string;body:unknown;method:string;action:string;signal:AbortSignal}[]=[];
    let state='normal',release:(()=>void)|undefined;
    http.defaults.adapter=async config=>{
      calls.push({url:http.getUri(config),body:JSON.parse(config.data),method:config.method,
        signal:config.signal,action:config.headers['X-Admin-Confirmed']});
      if(state==='hold') await new Promise<void>(done=>{release=done;});
      return {config,status:200,data:{status:200,msg:'ok',data:{is_login:true,
        request_id:state==='wrong'?'other':config.headers['Idempotency-Key']}}};
    };
    app.mount({});
    try {
      expect(panel.allowed.value).toBe(false);
      auth.uniqueAuth.push('serve_login.manage');
      expect(panel.allowed.value).toBe(true);
      panel.account.value='synthetic-account';
      await panel.login();
      expect(calls).toHaveLength(0);
      panel.confirmed.value=true;
      await Promise.all([panel.login(),panel.login()]);
      expect(calls).toHaveLength(1);
      expect(calls[0]).toMatchObject({action:'serve-login',method:'post',url:'/adminapi/serve/login'});
      expect(calls[0].body).toEqual({account:'synthetic-account'});
      expect(panel.message.value).toContain('已登录');
      expect(panel.account.value).toBe('');
      state='wrong';
      panel.account.value='synthetic-account';
      panel.confirmed.value=true;
      await panel.login();
      expect(panel.message.value).toContain('未确认登录');
      expect(panel.confirmed.value).toBe(false);
      panel.confirmed.value=true;
      panel.account.value='updated-account';
      expect(panel.ready.value).toBe(false);
      panel.confirmed.value=true;
      state='hold';
      const pending=panel.login();
      await vi.waitFor(()=>expect(release).toBeTypeOf('function'));
      auth.token=token='new-session';
      expect(calls[2].signal.aborted).toBe(true);
      release!();
      await pending;
      expect(panel.message.value).toBe('');
      expect(panel.account.value).toBe('');
      expect(panel.busy.value).toBe(false);
    } finally {app.unmount();}
  } finally {vi.unstubAllGlobals();}
});
