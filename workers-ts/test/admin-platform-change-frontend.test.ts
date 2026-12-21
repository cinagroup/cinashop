import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { expect, it, vi } from 'vitest';

it.each(['phone','password'])('protects %s changes from replay and stale challenge use',async kind=>{
  const admin = resolve(import.meta.dirname,'../../view/admin-ts');
  const require = createRequire(resolve(admin,'package.json'));
  const { parse,compileScript,compileTemplate } = require('@vue/compiler-sfc');
  const page = readFileSync(resolve(admin,'src/pages/express/ExpressList.vue'),'utf8');
  expect(page).toContain('<LegacyPlatformChange v-if="canManage" @changed="loginRevision++" />');
  const filename = resolve(admin,'src/components/LegacyPlatformChange.vue');
  const {descriptor,errors} = parse(readFileSync(filename,'utf8'),{filename});
  expect(errors).toEqual([]);
  const script = compileScript(descriptor,{id:'platform-change'});
  expect(compileTemplate({source:descriptor.template.content,filename,id:'platform-change',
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
      default:{setup(props:object,context:object):{send():Promise<void>;submit():Promise<void>;select(check:boolean):void;
        message:{value:string};account:{value:string};phone:{value:string};kind:{value:string};
        challenge:{value:string};code:{value:string};id:{value:string};confirmed:{value:boolean};ready:{value:boolean};
        busy:{value:boolean};checking:{value:boolean};allowed:{value:string[]};cooldown:{value:number}}};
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
      panel=component.setup({},{expose(){},emit(e:string){events.push(e)}});
      return ()=>null;
    }});
    const route = require('vue').reactive({fullPath:'/notifications'});
    app.provide(require('vue-router').routeLocationKey,route);
    app.use(pinia);
    const auth = useAuthStore();
    auth.userInfo={id:4,level:1};
    auth.uniqueAuth=['express.manage','waybill.manage','serve_login.manage','serve_captcha.manage',
      'notification.manage','sms_account.view','serve_account.view'];
    const calls:{url:string;body:unknown;id:string;challenge?:string;action:string;signal:AbortSignal}[]=[];
    let state='wrong',release:(()=>void)|undefined;
    http.defaults.adapter=async config=>{
      const id=config.headers['Idempotency-Key'],action=config.headers['X-Admin-Confirmed'];
      calls.push({url:http.getUri(config),body:JSON.parse(config.data),id,action,signal:config.signal,
        challenge:config.headers['X-Admin-Challenge']});
      if(state==='hold') await new Promise<void>(done=>{release=done;});
      return {config,status:200,data:{status:200,msg:'ok',data:{request_id:id,...(action==='onepass-code-serve'?
        {sent:true}:{accepted:true,operation:state==='wrong'?'other':kind})}}};
    };
    app.mount({});
    try {
      expect(panel.allowed.value).toEqual([]);
      auth.uniqueAuth.push('serve_'+kind+'.manage');
      expect(panel.allowed.value).toEqual([kind]);
      expect(panel.kind.value).toBe(kind);
      panel.account.value='synthetic-platform';
      panel.phone.value='13800000007';
      await Promise.all([panel.send(),panel.send()]);
      expect(calls).toHaveLength(1);
      expect(calls[0]).toMatchObject({action:'onepass-code-serve',url:'/adminapi/serve/captcha',body:{phone:'13800000007'}});
      panel.code.value='009981';
      await panel.submit();
      expect(calls).toHaveLength(1);
      panel.confirmed.value=true;
      const pending=panel.submit();
      expect(panel.code.value).toBe('');
      await pending;
      expect(calls[1]).toMatchObject({action:'serve-'+kind,challenge:calls[0].id,
        url:'/adminapi/serve/'+(kind==='phone'?'update_phone':'modify')});
      expect(calls[1].body).toEqual({account:'synthetic-platform',phone:'13800000007',verify_code:'009981'});
      expect(panel.checking.value).toBe(true);
      expect(panel.message.value).toContain('未确认');
      expect(panel.phone.value).toBe('');
      state='ok';
      await panel.submit();
      expect(calls[2]).toMatchObject({action:'serve-'+kind+'-check',id:calls[1].id,body:{}});
      expect(calls[2].challenge).toBeUndefined();
      expect(panel.message.value).toContain('已确认');
      expect(events).toEqual(['changed','changed']);
      route.fullPath='/express?new=1';
      panel.account.value='synthetic-platform';
      panel.phone.value='13800000007';
      await panel.send();
      panel.code.value='000001';
      panel.confirmed.value=true;
      panel.phone.value='13800000009';
      expect(panel.ready.value).toBe(false);
      expect(panel.code.value).toBe('');
      expect(panel.challenge.value).toBe('');
      panel.select(true);
      panel.id.value=calls[1].id;
      state='hold';
      const check=panel.submit();
      await vi.waitFor(()=>expect(release).toBeTypeOf('function'));
      auth.token=token='changed-session';
      expect(calls[4].signal.aborted).toBe(true);
      release!();
      await check;
      expect(panel.id.value).toBe('');
      expect(panel.busy.value).toBe(false);
      expect(panel.message.value).toBe('');
    } finally {app.unmount();}
  } finally {vi.unstubAllGlobals();}
});
