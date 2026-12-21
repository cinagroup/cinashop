import { transform } from 'esbuild';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it, vi } from 'vitest';

it('renders only the selected promoter, publication and channel and clears expired or obsolete previews',async()=>{
  const root=resolve(import.meta.dirname,'../../view/admin-ts'),require=createRequire(resolve(root,'package.json'));
  const vue=require('vue'),compiler=require('@vue/compiler-sfc');
  const filename=resolve(root,'src/components/PromotionModeColumn.vue');
  const {descriptor,errors}=compiler.parse(readFileSync(filename,'utf8'),{filename});
  expect(errors).toEqual([]);
  const script=compiler.compileScript(descriptor,{id:'promotion-mode'});
  const template=compiler.compileTemplate({source:descriptor.template.content,filename,id:'promotion-mode',
    compilerOptions:{bindingMetadata:script.bindings}});
  expect(template.errors).toEqual([]);
  const auth=vue.reactive({token:'first',userInfo:{id:1,level:1,division_id:0},
    uniqueAuth:['distribution.view','promoter_mode.view','promoter_code.view','promoter_directory.view','user.view','product.view']});
  const requests:Array<{url:string;params:Record<string,unknown>;signal:AbortSignal;answer:(value:unknown)=>void}>=[];
  const get=(url:string,options:{params:Record<string,unknown>;signal:AbortSignal}) =>
    new Promise(answer=>requests.push({url,...options,answer}));
  async function load(source:string,dependencies:Record<string,unknown>){
    const {code}=await transform(source,{format:'cjs',loader:'ts'});
    const module={exports:{}};
    new Function('require','module','exports',code)((name:string)=>dependencies[name],module,module.exports);
    return module.exports as any;
  }
  const api=await load(readFileSync(resolve(root,'src/api/promotionMode.ts'),'utf8'),{
    '@/utils/request':{__esModule:true,default:{get},getData:(promise:unknown)=>promise},
  });
  const component=(await load(script.content,{vue,'@/stores/auth':{useAuthStore:()=>auth},'@/api/promotionMode':api})).default;
  const renderer=vue.createRenderer({createComment:()=>({}),insert(){},remove(){},parentNode:()=>null,nextSibling:()=>null});
  let view:ReturnType<typeof component.setup>;
  const app=renderer.createApp({setup(){view=component.setup({},{expose(){}});return ()=>null;}});
  const code='data:image/png;base64,aA==';
  const personal={uid:1,type:3,channel:'h5',code,scene_expires_at:0};
  const product={uid:2,product_id:77,name:'茶',channel:'h5',scene_expires_at:0};
  const link='https://shop.example.test/#/pages/share/landing?q='+'a'.repeat(24);
  vi.useFakeTimers();
  app.mount({});
  try{
    view.select(1);
    expect(requests).toHaveLength(0);
    const old=view.load();
    expect(requests[0]).toMatchObject({url:'/agent/promoter/mode/3',params:{uid:1,channel:'h5'}});
    view.select(2);
    expect(requests[0].signal.aborted).toBe(true);
    view.mode.value=1;
    view.product.value='077';
    await view.load();
    expect(requests).toHaveLength(1);
    view.product.value='77';
    const current=view.load();
    expect(requests[1]).toMatchObject({url:'/agent/promoter/mode/1',params:{uid:2,channel:'h5',product_id:77}});
    requests[1].answer({...product,type:1,link,scene_expires_at:Math.floor(Date.now()/1000)+5});
    await current;
    requests[0].answer(personal);
    await old;
    expect(view.preview.value.link).toBe(link);
    vi.advanceTimersByTime(5000);
    expect(view.preview.value).toBeUndefined();
    view.mode.value=2;
    view.channel.value='routine';
    for(const patch of [{uid:1},{channel:'official'},{product_id:78},{code:'data:image/svg+xml;base64,aA=='},{cover:'//other.invalid'},{cover:'/adminapi/write'},
        {cover:'/api/assets/9?expires=1&signature='+'a'.repeat(43)}]){
      const bad=view.load();
      const request=requests.at(-1)!;
      expect(request).toMatchObject({url:'/agent/promoter/mode/2',params:{uid:2,channel:'routine',product_id:77}});
      request.answer({...product,type:2,channel:'routine',cover:'/tea.png',code,...patch});
      await bad;
      expect(view.preview.value).toBeUndefined();
      expect(view.failure.value).toBeTruthy();
    }
    const poster=view.load();
    requests.at(-1)!.answer({...product,type:2,channel:'routine',cover:'/tea.png',code});
    await poster;
    expect(view.preview.value.cover).toBe('/tea.png');
    auth.token='second';
    expect(view.preview.value).toBeUndefined();
    expect(view.uid.value).toBe(0);
    view.select(1);
    const response=view.load();
    requests.at(-1)!.answer(personal);
    await response;
    expect(view.preview.value).toEqual(personal);
    auth.uniqueAuth=['distribution.view'];
    expect(view.allowed.value).toBe(false);
    expect(view.preview.value).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  }finally{app.unmount();vi.useRealTimers();}
});
