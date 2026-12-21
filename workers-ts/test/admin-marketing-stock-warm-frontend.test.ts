import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { expect, it, vi } from 'vitest';

it('prewarms stock only on confirmation, aborts stale requests and checks the server counters',async()=>{
  const admin = resolve(import.meta.dirname,'../../view/admin-ts');
  const require = createRequire(resolve(admin,'package.json'));
  const { parse,compileScript,compileTemplate } = require('@vue/compiler-sfc');
  const page = readFileSync(resolve(admin,'src/pages/operations/LegacyRuntimeHistory.vue'),'utf8');
  expect(page).toContain('<MarketingStockWarm />');
  const filename = resolve(admin,'src/components/MarketingStockWarm.vue');
  const {descriptor,errors} = parse(readFileSync(filename,'utf8'),{filename});
  expect(errors).toEqual([]);
  const script = compileScript(descriptor,{id:'stock-warm'});
  expect(compileTemplate({source:descriptor.template.content,filename,id:'stock-warm',
    compilerOptions:{bindingMetadata:script.bindings}}).errors).toEqual([]);
  const bundle = await build({absWorkingDir:admin,bundle:true,platform:'node',format:'cjs',
    alias:{'@':resolve(admin,'src')},write:false,external:['axios','vue','pinia','vue-router'],
    define:{'import.meta.env.DEV':'false'},
    stdin:{loader:'ts',resolveDir:admin,contents:script.content+
      "\nexport {default as http} from '@/utils/request'; export {useAuthStore} from '@/stores/auth';"}});
  const module = {exports:{}};

const token='synthetic-session';
  const session={userInfo:{id:7,level:1,division_id:0},menus:[],uniqueAuth:['system.manage','product.manage','marketing_stock_warm.manage']};
  const route={fullPath:'/operations/legacy-runtime'};
  const browser=new EventTarget();
  vi.stubGlobal('window',browser);
  vi.stubGlobal('localStorage',{getItem:(name:string)=>name==='admin_token'?token:JSON.stringify(session)});
  try{
    const load=(name:string)=>name==='vue-router'?{useRoute:()=>route}:require(name);
    new Function('require','module','exports',bundle.outputFiles[0].text)(load,module,module.exports);
    const {default:component,http,useAuthStore}=module.exports as {
      default:{setup(props:object,ctx:object):{prepare():void;submit():Promise<void>;allowed:{value:boolean};
        message:{value:string};busy:{value:boolean}}};
      http:{getUri(c:unknown):string;defaults:{adapter?:(c:any)=>Promise<unknown>}};
      useAuthStore:()=>{token:string;uniqueAuth:string[];userInfo:typeof session.userInfo};
    };
    const renderer=require('vue').createRenderer({
      createComment:()=>({}),insert(){},remove(){},parentNode:()=>null,nextSibling:()=>null,
    });
    const pinia=require('pinia').createPinia();
    let panel!:ReturnType<typeof component.setup>;
    const app=renderer.createApp({setup(){
      panel=component.setup({},{expose(){}});
      return ()=>null;
    }});
    app.use(pinia);
    const auth=useAuthStore();
    auth.userInfo=session.userInfo;
    auth.uniqueAuth=session.uniqueAuth.slice(0,2);
    let rows=10,hold=false;
    const pending:{release?:()=>void;signal?:AbortSignal}={};
    const calls:unknown[]=[];
    http.defaults.adapter=async config=>{
      calls.push([config.method,http.getUri(config),config.data,config.headers['X-Admin-Confirmed'],config.headers['Authori-zation']]);
      if(hold)await new Promise<void>(resolve=>{pending.release=resolve;pending.signal=config.signal;});
      return {config,status:200,data:{status:200,msg:'ok',data:{rows,shared_hits:5,shared_reads:2}}};
    };
    app.mount({});
    expect(panel.allowed.value).toBe(false);
    panel.prepare();
    auth.uniqueAuth=[...session.uniqueAuth];
    expect(panel.allowed.value).toBe(true);
    await panel.submit();
    panel.prepare();
    expect(calls).toEqual([]);
    await panel.submit();
    expect(calls).toEqual([['post','/adminapi/system/hot_product_stock','{}','warm-marketing-stock','Bearer '+token]]);
    expect(panel.message.value).toContain('已预读 10 条');
    rows=0;panel.prepare();await panel.submit();
    expect(panel.message.value).toContain('没有符合条件');
    rows=50001;panel.prepare();await panel.submit();
    expect(panel.message.value).toContain('未确认完成');
    hold=true;rows=5;
    for(const event of ['role','storage','unmount']){
      panel.prepare();
      const task=panel.submit();
      await vi.waitFor(()=>expect(pending.release).toBeTypeOf('function'));
      expect(panel.busy.value).toBe(true);
      await panel.submit();
      if(event==='role')auth.uniqueAuth=[];
      if(event==='storage')browser.dispatchEvent(new Event('storage'));
      if(event==='unmount')app.unmount();
      expect(pending.signal?.aborted).toBe(true);
      pending.release!();
      pending.release=undefined;
      await task;
      expect(panel.message.value).toBe('');
      expect(panel.busy.value).toBe(false);
      if(event==='role')auth.uniqueAuth=[...session.uniqueAuth];
    }
    expect(calls).toHaveLength(6);
  }finally{vi.unstubAllGlobals();}
});
