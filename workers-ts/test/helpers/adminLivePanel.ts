import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { expect, vi } from 'vitest';

type Item = {id:number;goods_id:number;audit_id:number;audit_status:number;name:string};

export async function livePanel(permissions:string[]) {
  const admin = resolve(import.meta.dirname,'../../../view/admin-ts');
  const require = createRequire(resolve(admin,'package.json'));
  const {parse,compileScript,compileTemplate} = require('@vue/compiler-sfc');
  const filename = resolve(admin,'src/pages/marketing/WechatLiveCatalog.vue');
  const {descriptor,errors}=parse(readFileSync(filename,'utf8'),{filename});
  expect(errors).toEqual([]);
  const script=compileScript(descriptor,{id:'live-review'});
  expect(compileTemplate({source:descriptor.template.content,filename,id:'live-review',
    compilerOptions:{bindingMetadata:script.bindings}}).errors).toEqual([]);
  const bundle=await build({absWorkingDir:admin,bundle:true,platform:'node',format:'cjs',external:['vue','pinia','axios','element-plus'],
    alias:{'@':resolve(admin,'src')},write:false,define:{'import.meta.env.DEV':'false'},
    stdin:{loader:'ts',resolveDir:admin,contents:script.content+
      "\nexport {default as http} from '@/utils/request'; export {useAuthStore} from '@/stores/auth';"}});
  const win=new EventTarget(), confirm=vi.fn(async()=>'confirm'), success=vi.fn(), error=vi.fn();
  const module={exports:{}};
  const sessionToken={value:'local-test-session'};
  const session=JSON.stringify({userInfo:{id:8100,level:1},menus:[],uniqueAuth:permissions});
  vi.stubGlobal('localStorage',{getItem:(key:string)=>key==='admin_token'?sessionToken.value:key==='admin_session'?session:null});
  vi.stubGlobal('window',win);
  try {
    new Function('require','module','exports',bundle.outputFiles[0].text)(
      (key:string)=>key==='element-plus'?{ElMessageBox:{confirm},ElMessage:{success,error}}:require(key),module,module.exports);
    const {default:component,http,useAuthStore}=module.exports as {
      default:{setup(props:object,ctx:object):{confirmReview():Promise<void>;goodsDialog:{value:boolean};
        draftOpen:{value:boolean};draftInput:{value:string};draftError:{value:string};drafts:{value:{product_id:number}[]};
        confirmPublish(row:{product_id:number}):Promise<void>;
        resetDrafts(clear?:boolean):void;generateDrafts():Promise<void>;
        schedule(row:{name:string;id:number;wechat:string;is_show:number}):void;confirmRoom():Promise<void>;
        scheduleOpen:{value:boolean};plan:{name:string;times:Date[];images:string[]};scheduleError:{value:string};
        roomDialog:{value:boolean};confirmCatalog(adding:boolean):Promise<void>;
        roomDetail:{value:{id:number;room_id:number;live_status:number;closeGoods:number;name:string}};
        picked:{value:Item[]};choices:{value:Item[]};searchGoods(term:string):Promise<void>;
        goodsDetail:{value:Item}}};
      http:{getUri(config:unknown):string;defaults:{adapter?:(config:any)=>Promise<unknown>}};
      useAuthStore:()=>{uniqueAuth:string[]};
    };
    const renderer=require('vue').createRenderer({createComment:()=>({}),insert(){},remove(){},parentNode:()=>null,nextSibling:()=>null});
    let panel!:ReturnType<typeof component.setup>;
    const app=renderer.createApp({setup(){ panel=component.setup({},{expose(){}});return ()=>null; }});
    app.use(require('pinia').createPinia());
    const auth=useAuthStore();
    return {http,confirm,success,error,auth,sessionToken,mount(){app.mount({});return panel;},close(){app.unmount();}};
  } catch (cause) {vi.unstubAllGlobals();throw cause;}
}
