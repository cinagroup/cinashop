import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { expect, it, vi } from 'vitest';

it('confirms once, preserves ambiguous request IDs and cancels on authority changes',async()=>{
  const admin = resolve(import.meta.dirname,'../../view/admin-ts');
  const require = createRequire(resolve(admin,'package.json'));
  const { parse,compileScript,compileTemplate } = require('@vue/compiler-sfc');
  const page = readFileSync(resolve(admin,'src/pages/setting/NotificationList.vue'),'utf8');
  expect(page).toContain('<OnePassSmsApplication />');
  const filename = resolve(admin,'src/components/OnePassSmsApplication.vue');
  const {descriptor,errors} = parse(readFileSync(filename,'utf8'),{filename});
  expect(errors).toEqual([]);
  const script = compileScript(descriptor,{id:'sms-apply'});
  expect(compileTemplate({source:descriptor.template.content,filename,id:'sms-apply',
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
      default:{setup(props:object,context:object):{submit():Promise<void>;review(page?:number):Promise<void>;history:{value?:{count:number}};message:{value:string};
        draft:{value:{title:string;content:string;type:number}};confirmed:{value:boolean};requestId:{value:string};
        route:{value?:string};busy:{value:boolean}}};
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

const common=['notification.manage','sms_application_form.view','sms_applications.view'];
    auth.uniqueAuth=common.slice();
    const calls:{url:string;id:string;data:unknown;signal:AbortSignal}[]=[];
    let mode='wrong';
    let release:(()=>void)|undefined;
    http.defaults.adapter=async config=>{
      if(config.method==='get'){
        expect(http.getUri(config)).toBe('/adminapi/serve/sms/apply_record?page=1&limit=10&type=0');
        return {config,status:200,data:{status:200,msg:'ok',data:{count:0,data:[],page:1,limit:10}}};
      }
      const id=config.headers['Idempotency-Key'];
      calls.push({url:http.getUri(config),id,data:JSON.parse(config.data),signal:config.signal});
      if(mode==='hold') await new Promise<void>(done=>{release=done;});
      return {config,status:200,data:{status:200,msg:'ok',data:{request_id:mode==='wrong'?'other':id,submitted:true}}};
    };
    app.mount({});
    expect(panel.route.value).toBeUndefined();
    auth.uniqueAuth.push('serve_sms_apply.manage');
    expect(panel.route.value).toBe('service');
    const draft={title:'通知',content:'订单{$order_id}',type:2};
    panel.draft.value={...draft};
    await panel.submit();
    expect(calls).toEqual([]);
    panel.confirmed.value=true;
    await Promise.all([panel.submit(),panel.submit()]);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({url:'/adminapi/serve/sms/apply',data:draft,id:expect.stringMatching(/^[a-f0-9-]{36}$/u)});
    expect(panel.requestId.value).toBe(calls[0].id);
    expect(panel.message.value).toContain('未确认');
    await panel.review();
    expect(panel.history.value).toMatchObject({count:0});
    expect(panel.requestId.value).toBe(calls[0].id);
    mode='ok';
    await panel.submit();
    expect(panel.history.value).toBeUndefined();
    expect(calls[1].id).toBe(calls[0].id);
    expect(panel.message.value).toContain('已提交审核');
    expect(panel.requestId.value).toBe('');
    expect(panel.draft.value.title).toBe('');
    expect(panel.confirmed.value).toBe(false);
    mode='hold';
    for(const event of ['role','token','unmount']){
      auth.uniqueAuth=[...common,'sms_template_apply.manage'];
      expect(panel.route.value).toBe('notification');
      panel.draft.value={...draft};
      panel.confirmed.value=true;
      const task=panel.submit();
      await vi.waitFor(()=>expect(release).toBeTypeOf('function'));
      const call=calls.at(-1)!;
      expect(call.url).toBe('/adminapi/notify/sms/temp');
      expect(call.id).not.toBe(calls[0].id);
      if(event==='role') auth.uniqueAuth=[];
      if(event==='token') auth.token=token='replacement';
      if(event==='unmount') app.unmount();
      expect(call.signal.aborted).toBe(true);
      release!();
      release=undefined;
      await task;
      expect(panel.message.value).toBe('');
      expect(panel.draft.value.content).toBe('');
      expect(panel.busy.value).toBe(false);
    }
    expect(calls).toHaveLength(5);
  } finally {vi.unstubAllGlobals();}
});
