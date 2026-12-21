import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { expect, it, vi } from 'vitest';

it('confirms SMS changes, clears OTP fields, rechecks without a new code and aborts on session changes',async()=>{
  const admin = resolve(import.meta.dirname,'../../view/admin-ts');
  const require = createRequire(resolve(admin,'package.json'));
  const { parse,compileScript,compileTemplate } = require('@vue/compiler-sfc');
  const page = readFileSync(resolve(admin,'src/pages/setting/NotificationList.vue'),'utf8');
  expect(page).toContain('<OnePassSmsSettings />');
  const filename = resolve(admin,'src/components/OnePassSmsSettings.vue');
  const {descriptor,errors} = parse(readFileSync(filename,'utf8'),{filename});
  expect(errors).toEqual([]);
  const script = compileScript(descriptor,{id:'sms-settings'});
  expect(compileTemplate({source:descriptor.template.content,filename,id:'sms-settings',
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
      default:{setup(props:object,context:object):{submit():Promise<void>;message:{value:string};
        action:{value:'open'|'sign'};confirmed:{value:boolean};requestId:{value:string};code:{value:string};phone:{value:string};
        sign:{value:string};checking:{value:boolean};busy:{value:boolean};allowed:{value:boolean};valid:{value:boolean}}};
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

const common=['notification.manage','sms_account.view'];
    auth.uniqueAuth=common.slice();
    const calls:{url:string;id:string;data:unknown;signal:AbortSignal;confirmed:string}[]=[];
    let mode='pending', release:(()=>void)|undefined;
    http.defaults.adapter=async config=>{
      const id=config.headers['Idempotency-Key'];
      calls.push({url:http.getUri(config),id,data:config.data?JSON.parse(config.data):null,
        signal:config.signal,confirmed:config.headers['X-Admin-Confirmed']});
      if(mode==='hold') await new Promise<void>(done=>{release=done;});
      return {config,status:200,data:{status:200,msg:'ok',data:{request_id:mode==='wrong'?'other':id,
        status:1,sign_status:mode==='pending'?0:1}}};
    };
    app.mount({});
    expect(panel.allowed.value).toBe(false);
    auth.uniqueAuth.push('serve_sms_sign.manage');
    expect(panel.action.value).toBe('sign');
    const sign='测试品牌',phone='13800000006',code='001872';
    panel.sign.value=sign;
    panel.phone.value=phone;
    panel.code.value=code;
    await panel.submit();
    expect(calls).toHaveLength(0);
    panel.confirmed.value=true;
    panel.code.value='12345';
    expect(panel.confirmed.value).toBe(false);
    panel.code.value=code;
    panel.confirmed.value=true;
    const submit=panel.submit();
    expect(panel.phone.value).toBe('');
    expect(panel.code.value).toBe('');
    await Promise.all([submit,panel.submit()]);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({url:'/adminapi/serve/sms/sign',confirmed:'sms-sign',data:{phone,code,sign}});
    expect(panel.checking.value).toBe(true);
    expect(panel.message.value).toContain('审核中');
    expect(panel.requestId.value).toBe(calls[0].id);
    mode='approved';
    await panel.submit();
    expect(calls[1]).toMatchObject({url:'/adminapi/serve/sms/sign',confirmed:'sms-sign-check',id:calls[0].id,data:{sign}});
    expect(panel.message.value).toContain('审核通过');
    auth.uniqueAuth=['serve_sms_open.manage',...common];
    expect(panel.action.value).toBe('open');
    expect(panel.sign.value).toBe('');
    expect(panel.requestId.value).toBe('');
    panel.sign.value=sign;
    panel.confirmed.value=true;
    mode='wrong';
    await panel.submit();
    expect(calls[2]).toMatchObject({url:'/adminapi/serve/sms/open?sign='+encodeURIComponent(sign),confirmed:'sms-open',data:null});
    expect(panel.message.value).toContain('没有确认');
    expect(panel.requestId.value).toBe(calls[2].id);
    mode='hold';
    const check=panel.submit();
    await vi.waitFor(()=>expect(release).toBeTypeOf('function'));
    expect(calls[3]).toMatchObject({confirmed:'sms-open-check',id:calls[2].id,data:null});
    auth.token=token='another-session';
    expect(calls[3].signal.aborted).toBe(true);
    release!();
    await check;
    expect(panel.message.value).toBe('');
    expect(panel.sign.value).toBe('');
    expect(panel.requestId.value).toBe('');
    expect(panel.busy.value).toBe(false);
    auth.uniqueAuth=[];
    expect(panel.allowed.value).toBe(false);
    app.unmount();
  } finally {vi.unstubAllGlobals();}
});
