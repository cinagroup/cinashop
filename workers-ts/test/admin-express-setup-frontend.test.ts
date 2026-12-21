import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { expect, it, vi } from 'vitest';

it('keeps express setup explicit, reuses the original receipt and clears sender data on navigation or logout',async()=>{
  const admin = resolve(import.meta.dirname,'../../view/admin-ts');
  const require = createRequire(resolve(admin,'package.json'));
  const { parse,compileScript,compileTemplate } = require('@vue/compiler-sfc');
  const page = readFileSync(resolve(admin,'src/components/OnePassAccount.vue'),'utf8');
  expect(page).toContain('<OnePassExpressSetup />');
  const filename = resolve(admin,'src/components/OnePassExpressSetup.vue');
  const {descriptor,errors} = parse(readFileSync(filename,'utf8'),{filename});
  expect(errors).toEqual([]);
  const script = compileScript(descriptor,{id:'express-setup'});
  expect(compileTemplate({source:descriptor.template.content,filename,id:'express-setup',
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
      default:{setup(props:object,context:object):{submit():Promise<void>;message:{value:string};
        toggle(event:unknown):void;draft:Record<string,string>;confirmed:{value:boolean};requestId:{value:string};recovery:{value:string};
        busy:{value:boolean};allowed:{value:boolean};valid:{value:boolean}}};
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
    auth.uniqueAuth=['serve_open.manage','serve_dump.view','serve_templates.view','express.manage','waybill.manage','config.manage'];
    const calls:{url:string;id:string;data:unknown;signal:AbortSignal;confirmed:string}[]=[];
    let mode='wrong', release:(()=>void)|undefined;
    http.defaults.adapter=async config=>{
      const id=config.headers['Idempotency-Key'];
      calls.push({url:http.getUri(config),id,data:JSON.parse(config.data),
        signal:config.signal,confirmed:config.headers['X-Admin-Confirmed']});
      if(mode==='hold') await new Promise<void>(done=>{release=done;});
      return {config,status:200,data:{status:200,msg:'ok',data:{request_id:mode==='wrong'?'other':id,
        committed:mode!=='rejected',cache_status:mode==='pending'?'pending':'cleared'}}};
    };
    app.mount({});
    expect(panel.allowed.value).toBe(false);
    auth.uniqueAuth.push('serve_express_open.manage');
    expect(panel.allowed.value).toBe(true);
    const sender={com:'SF',temp_id:'T1',siid:'TEST123456',to_name:'测试人',to_tel:'13800000002',to_address:'模拟地址'};
    Object.assign(panel.draft,sender);
    await panel.submit();
    expect(calls).toHaveLength(0);
    panel.toggle({currentTarget:{open:true}});
    panel.confirmed.value=true;
    panel.draft.siid='short';
    expect(panel.confirmed.value).toBe(false);
    expect(panel.valid.value).toBe(false);
    panel.draft.siid=sender.siid;
    panel.confirmed.value=true;
    await Promise.all([panel.submit(),panel.submit()]);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({url:'/adminapi/serve/opn_express',confirmed:'onepass-open-express',data:sender});
    expect(panel.message.value).toContain('未确认');
    mode='rejected';
    await panel.submit();
    expect(panel.message.value).toContain('未确认');
    mode='pending';
    await panel.submit();
    expect(panel.message.value).toContain('缓存刷新失败');
    expect(panel.requestId.value).toBe(calls[0].id);
    route.fullPath='/other';
    expect(panel.draft.to_tel).toBe('');
    expect(panel.requestId.value).toBe('');
    mode='ok';
    Object.assign(panel.draft,sender);
    panel.recovery.value=calls[0].id;
    panel.confirmed.value=true;
    await panel.submit();
    expect(calls.map(c=>c.id)).toEqual(Array(4).fill(calls[0].id));
    expect(panel.message.value).toContain('已开通并保存');
    expect(panel.draft.to_address).toBe('');
    expect(panel.confirmed.value).toBe(false);
    mode='hold';
    Object.assign(panel.draft,sender);
    panel.confirmed.value=true;
    const pending=panel.submit();
    await vi.waitFor(()=>expect(release).toBeTypeOf('function'));
    expect(calls[4].id).not.toBe(calls[0].id);
    auth.token=token='another-session';
    expect(calls[4].signal.aborted).toBe(true);
    release!();
    await pending;
    expect(panel.draft.to_tel).toBe('');
    expect(panel.message.value).toBe('');
    expect(panel.requestId.value).toBe('');
    expect(panel.busy.value).toBe(false);
    app.unmount();
  } finally {vi.unstubAllGlobals();}
});
