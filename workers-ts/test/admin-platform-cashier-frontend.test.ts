import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { offlineH5ScanImage, offlineScanUrl } from '@/services/order/OfflineScanCode';

const root = resolve(import.meta.dirname,'../../view/admin-ts');
const {parse,compileScript} = createRequire(resolve(root,'package.json'))('@vue/compiler-sfc');
const filename = resolve(root,'src/components/PlatformCashier.vue');
const grants = ['order.view','supplier_order_statistics.view','platform_cashier_records.view','platform_cashier_code.view'];
const operator = {id:3,level:1,division_id:0};
let runtime:any, app:any, view:any, auth:any;
const values = new Map<string,string>();
const calls:any[] = [];
const saved = {scope:'platform',version:'admin-offline-read-v1',page:1,limit:20,count:1,list:[
  {id:2,uid:3,nickname:'平台顾客',order_id:'A-2',phone:'',account_available:true,money:'12.00',pay_price:'10.00',true_price:'2.00',
    add_time:1234,hidden:false,recorded_paid:1,channel:'h5',paid:null,pay_type:null,paid_at:null,state:'UNVERIFIED',reason:'MISSING_ADMISSION'},
]};
const url = offlineScanUrl('https://checkout.example.test');
const image = {scope:'platform',version:'admin-offline-scan-v1',wechat_url:url,type:1,wechat:offlineH5ScanImage(url,1),
  routine:'',routine_status:'not_configured'};

beforeAll(async () => {
  vi.stubGlobal('localStorage',{getItem:()=>null});
  const contents = compileScript(parse(readFileSync(filename,'utf8'),{filename}).descriptor,{id:'platform-cashier'}).content;
  const built = await build({absWorkingDir:root,stdin:{resolveDir:root,loader:'ts',contents:contents+`
    export {default as request} from '@/utils/request';
    export {useAuthStore as useAuth} from '@/stores/auth';
    export {createRenderer} from 'vue';
    export {createPinia} from 'pinia';`},
    alias:{'@':resolve(root,'src')},define:{'import.meta.env.DEV':'false'},bundle:true,write:false,platform:'browser',format:'esm'});
  runtime = await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
});
beforeEach(()=>{
  values.clear(); calls.length = 0;
  values.set('admin_token','session-A');
  values.set('admin_session',JSON.stringify({userInfo:operator,uniqueAuth:grants,menus:[]}));
  vi.stubGlobal('localStorage',{getItem:(key:string)=>values.get(key)??null});
  vi.stubGlobal('window',new EventTarget());
  runtime.request.defaults.adapter = async (config:any) => {
    calls.push(config);
    return {config,status:200,headers:{},data:{status:200,data:config.url.endsWith('scan_list')?saved:image}};
  };
  const renderer = runtime.createRenderer({createComment:()=>({}),insert(){},remove(){},parentNode:()=>null,nextSibling:()=>null});
  app = renderer.createApp({setup(props:unknown,context:unknown){
    auth = runtime.useAuth();
    auth.$patch({token:'session-A',userInfo:operator,uniqueAuth:[...grants]});
    view = runtime.default.setup(props,context);
    return ()=>null;
  }});
  app.use(runtime.createPinia());
  app.mount({});
});
afterEach(()=>{app?.unmount(); vi.unstubAllGlobals();});

it('only queries the explicitly selected platform operation and clears results on filters or revocation',async()=>{
  expect(calls).toEqual([]);
  view.filters.order_id = 'A-2';
  await view.search();
  expect(calls[0]).toMatchObject({method:'get',url:'/supplier/order/scan_list',params:{order_id:'A-2',name:'',page:1,limit:20,add_time:''}});
  expect(calls[0].headers['X-Admin-Cashier-Scope']).toBe('platform');
  expect(view.result.value).toEqual({list:saved.list,count:1,page:1});
  view.filters.name = '另一用户';
  expect(view.result.value).toBeUndefined();
  await view.show(1);
  expect(calls[1]).toMatchObject({method:'get',url:'/supplier/order/offline_scan',params:{type:1}});
  expect(view.image.value?.wechat).toBe(image.wechat);
  auth.$patch({uniqueAuth:grants.slice(0,3)});
  expect(view.image.value).toBeUndefined();
  await view.show(0);
  expect(calls).toHaveLength(2);
});
it('rejects foreign scope, mismatched totals and a queued request after session replacement',async()=>{
  for (const data of [{...saved,scope:'supplier'},{...saved,count:2},{...saved,list:[{...saved.list[0],recorded_paid:0}]}]) {
    runtime.request.defaults.adapter = async (config:any)=>({config,status:200,headers:{},data:{status:200,data}});
    await view.search();
    expect(view.error.value).toBe(true);
    expect(view.result.value).toBeUndefined();
  }
  const adapter = vi.fn();
  runtime.request.defaults.adapter = adapter;
  const queued = view.show(1);
  values.set('admin_token','session-B');
  await queued;
  expect(adapter).not.toHaveBeenCalled();
  expect(view.image.value).toBeUndefined();
});
