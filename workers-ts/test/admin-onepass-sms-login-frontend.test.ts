import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { expect, it, vi } from 'vitest';

it('mounts a manual SMS connection check and cancels on permission, session and page changes',async()=>{
  const admin = resolve(import.meta.dirname,'../../view/admin-ts');
  const require = createRequire(resolve(admin,'package.json'));
  const { parse,compileScript,compileTemplate } = require('@vue/compiler-sfc');
  const page = readFileSync(resolve(admin,'src/pages/setting/NotificationList.vue'),'utf8');
  expect(page).toContain('<OnePassSmsLogin />');
  const filename = resolve(admin,'src/components/OnePassSmsLogin.vue');
  const {descriptor,errors} = parse(readFileSync(filename,'utf8'),{filename});
  expect(errors).toEqual([]);
  const script = compileScript(descriptor,{id:'sms-login'});
  expect(compileTemplate({source:descriptor.template.content,filename,id:'sms-login',
    compilerOptions:{bindingMetadata:script.bindings}}).errors).toEqual([]);
  const bundle = await build({absWorkingDir:admin,bundle:true,platform:'node',format:'cjs',
    alias:{'@':resolve(admin,'src')},write:false,external:['axios','vue','pinia'],
    define:{'import.meta.env.DEV':'false'},
    stdin:{loader:'ts',resolveDir:admin,contents:script.content+
      "\nexport {default as http} from '@/utils/request'; export {useAuthStore} from '@/stores/auth';"}});
  const module = {exports:{}};
  let token = 'synthetic-session';
  vi.stubGlobal('localStorage',{getItem:(name:string)=>name==='admin_token'?token:null});
  try {
    new Function('require','module','exports',bundle.outputFiles[0].text)(require,module,module.exports);
    const {default:component,http,useAuthStore} = module.exports as {
      default:{setup(props:object,context:object):{check():Promise<void>;message:{value:string};
        allowed:{value:boolean};loading:{value:boolean}}};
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
    app.use(pinia);
    const auth = useAuthStore();
    auth.userInfo={id:4,level:1};
    auth.uniqueAuth=['notification.manage','sms_account.view'];
    const urls:string[]=[];
    let reply:unknown={is_login:true},hold=false;
    const pending:{release?:()=>void;signal?:AbortSignal}={};
    http.defaults.adapter=async config=>{
      urls.push(http.getUri(config));
      expect(config.headers['Authori-zation']).toBe('Bearer '+token);
      if(hold) await new Promise<void>(resolve=>{pending.release=resolve;pending.signal=config.signal;});
      return {config,status:200,data:{status:200,msg:'ok',data:reply}};
    };
    app.mount({});
    expect(panel.allowed.value).toBe(false);
    await panel.check();
    auth.uniqueAuth.push('sms_login.view');
    expect(panel.allowed.value).toBe(true);
    expect(urls).toEqual([]);
    const initial=panel.message.value;
    await panel.check();
    expect(panel.message.value).toContain('验证成功');
    reply={is_login:false};
    await panel.check();
    expect(panel.message.value).toContain('未配置');
    reply={is_login:true,account:'private'};
    await panel.check();
    expect(panel.message.value).toContain('无法确认');
    expect(panel.message.value).not.toContain('private');
    hold=true;
    reply={is_login:true};
    for(const event of ['role','token','unmount']){
      const task=panel.check();
      await vi.waitFor(()=>expect(pending.release).toBeTypeOf('function'));
      expect(panel.loading.value).toBe(true);
      await panel.check();
      if(event==='role') auth.uniqueAuth=[];
      if(event==='token') auth.token=token='new-session';
      if(event==='unmount') app.unmount();
      expect(pending.signal?.aborted).toBe(true);
      pending.release!();
      pending.release=undefined;
      await task;
      expect(panel.message.value).toBe(initial);
      expect(panel.loading.value).toBe(false);
      if(event==='role') auth.uniqueAuth=['sms_login.view','notification.view'];
    }
    expect(urls).toEqual(Array(6).fill('/adminapi/notify/sms/is_login'));
  } finally {vi.unstubAllGlobals();}
});
