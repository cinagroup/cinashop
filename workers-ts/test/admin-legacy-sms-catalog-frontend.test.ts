import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { expect, it, vi } from 'vitest';

it('queries template ownership separately from prices and drops stale results on navigation or session change',async()=>{
  const admin = resolve(import.meta.dirname,'../../view/admin-ts');
  const require = createRequire(resolve(admin,'package.json'));
  const { parse,compileScript,compileTemplate } = require('@vue/compiler-sfc');
  const page = readFileSync(resolve(admin,'src/pages/setting/NotificationList.vue'),'utf8');
  expect(page).toContain('<LegacySmsCatalog />');
  const filename = resolve(admin,'src/components/LegacySmsCatalog.vue');
  const {descriptor,errors} = parse(readFileSync(filename,'utf8'),{filename});
  expect(errors).toEqual([]);
  const script = compileScript(descriptor,{id:'legacy-sms-catalog'});
  expect(compileTemplate({source:descriptor.template.content,filename,id:'legacy-sms-catalog',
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
      default:{setup(props:object,context:object):{load(kind:string,page?:number):Promise<void>;message:{value:string};
        result:{value:{data:unknown[]}|undefined};selected:{value:string|undefined};owned:{value:string};
        busy:{value:boolean};canPrices:{value:boolean};canTemplates:{value:boolean}}};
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
    auth.uniqueAuth=['notification.view'];
    const calls:{url:string;signal:AbortSignal;method:string}[]=[];
    const template={id:8,templateid:'000013',type:'验证码',title:'注册',content:'验证码为 {code}',status:1,is_have:0};
    const price={id:3,num:500,price:'10.00'};
    let mode='ok', release:(()=>void)|undefined;
    http.defaults.adapter=async config=>{
      calls.push({url:http.getUri(config),signal:config.signal,method:config.method});
      if(mode==='hold') await new Promise<void>(done=>{release=done;});
      const {page,limit}=config.params;
      const item=config.url.endsWith('price') ? price : template;
      return {config,status:200,data:{status:200,msg:'ok',data:{page:mode==='wrong'?page+1:page,limit,
        count:(page-1)*limit+1,data:[item]}}};
    };
    app.mount({});
    expect(panel.canPrices.value).toBe(false);
    expect(panel.canTemplates.value).toBe(false);
    await panel.load('prices');
    await panel.load('templates');
    auth.uniqueAuth.push('sms_public_templates.view');
    panel.owned.value='0';
    expect(calls).toHaveLength(0);
    await Promise.all([panel.load('templates'),panel.load('templates')]);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({url:'/adminapi/notify/sms/public_temp?page=1&limit=20&is_have=0',method:'get'});
    expect(panel.result.value?.data).toEqual([template]);
    panel.owned.value='1';
    expect(panel.result.value).toBeUndefined();
    await panel.load('templates');
    expect(panel.result.value).toBeUndefined();
    expect(panel.message.value).toContain('查询失败');
    auth.uniqueAuth=['notification.manage','sms_price.view'];
    expect(panel.canTemplates.value).toBe(false);
    expect(panel.canPrices.value).toBe(true);
    await panel.load('prices',2);
    expect(calls[2]).toMatchObject({url:'/adminapi/notify/sms/price?page=2&limit=20',method:'get'});
    expect(panel.result.value?.data).toEqual([price]);
    expect(panel.selected.value).toBe('prices');
    route.fullPath='/other';
    expect(panel.result.value).toBeUndefined();
    mode='wrong';
    await panel.load('prices');
    expect(panel.result.value).toBeUndefined();
    expect(panel.message.value).toContain('查询失败');
    mode='hold';
    const pending=panel.load('prices');
    await vi.waitFor(()=>expect(release).toBeTypeOf('function'));
    auth.token=token='replaced';
    expect(calls[4].signal.aborted).toBe(true);
    release!();
    await pending;
    expect(panel.message.value).toBe('');
    expect(panel.result.value).toBeUndefined();
    expect(panel.busy.value).toBe(false);
    app.unmount();
  } finally {vi.unstubAllGlobals();}
});
