import { after,before,beforeEach,test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import vuePlugin from '@vitejs/plugin-vue';
import { parse,compileScript,compileTemplate } from '@vue/compiler-sfc';
import { createRenderer,h,nextTick } from 'vue';
import { createRouter,createMemoryHistory,RouterView } from 'vue-router';
const F=createRequire(import.meta.url)('../../common/test/ordinaryCatalogueFixture.cjs');
const root=fileURLToPath(new URL('../',import.meta.url)).replace(/\/$/,'');
const virtual='/src/pages/goods/GoodsList.test.ts',source=root+'/src/pages/goods/GoodsList.vue';
const storage=()=>{const values=new Map();return{getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,String(value)),removeItem:key=>values.delete(key)};};
const descriptors=new Map();let server,api,auth;
before(async()=>{
  for(const [key,value] of Object.entries({sessionStorage:storage(),localStorage:storage(),window:{location:{pathname:'/goods',search:'',hash:'',replace(){}}}})){
    descriptors.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{configurable:true,value});
  }
  server=await createServer({configFile:false,root,envFile:false,logLevel:'error',resolve:{alias:{'@':root+'/src'}},
    server:{middlewareMode:true,hmr:false,watch:null},optimizeDeps:{noDiscovery:true,include:[]},
    plugins:[vuePlugin(),{name:'actual-ordinary-catalogue',resolveId(id){if(id===virtual)return root+id;},async load(id){
      if(id!==root+virtual)return;const descriptor=parse(await readFile(source,'utf8'),{filename:source}).descriptor;
      assert.deepEqual(compileTemplate({source:descriptor.template.content,filename:source,id:'ordinary-catalogue'}).errors,[]);
      return compileScript(descriptor,{id:'ordinary-catalogue'}).content;
    }}]});
  auth=await server.ssrLoadModule('/src/utils/auth.ts');api=(await server.ssrLoadModule('/src/utils/request.ts')).default;
});
after(async()=>{await server?.close();for(const [key,desc] of descriptors)if(desc)Object.defineProperty(globalThis,key,desc);else delete globalThis[key];});
beforeEach(()=>auth.setAuth('synthetic-catalogue-a',11));
const renderer=createRenderer({createElement:()=>({children:[]}),createText:text=>({text}),createComment:text=>({text}),
  insert(node,parent){node.parent=parent;(parent.children??=[]).push(node);},remove(node){if(node.parent)node.parent.children=node.parent.children.filter(c=>c!==node);},
  parentNode:node=>node.parent,nextSibling:()=>null,patchProp(){},setText(){},setElementText(){}});
const flush=async()=>{for(let i=0;i<30;i++){await Promise.resolve();await nextTick();}};
const gate=()=>{let resolve;return{promise:new Promise(r=>resolve=r),resolve};};
const envelope=data=>({status:200,data});
async function mount(query={},override=()=>undefined){
  const calls=[];api.defaults.adapter=async c=>{
    calls.push({url:c.url,params:{...c.params},token:c.headers.get('Authori-zation')??''});
    let data=await override(c);
    if(data===undefined)data=c.url==='/products'?envelope(F.result(c.params)):c.url==='/search/filter'?envelope(F.choices):c.url==='/category'?envelope(F.tree):(()=>{throw Error('Unexpected '+c.url);})();
    return{data,status:200,statusText:'fixture',headers:{},config:c};
  };
  let view;const component=(await server.ssrLoadModule(virtual)).default;
  const router=createRouter({history:createMemoryHistory(),routes:[{path:'/goods',component:{setup(props,ctx){view=component.setup(props,ctx);return()=>null;}}},{path:'/goods/:id',component:{render:()=>null}}]});
  const app=renderer.createApp({render:()=>h(RouterView)});app.use(router);await router.push({path:'/goods',query});app.mount({children:[]});await flush();
  let closed=false;return {get v(){return view;},router,calls,close(){if(!closed){app.unmount();closed=true;}}};
}
const lists=r=>r.calls.filter(c=>c.url==='/products'),facets=r=>r.calls.filter(c=>c.url==='/search/filter');
test('PC real route holds brand + explicit product scope in listing and unselected base in facet discovery',async()=>{
  const r=await mount({cid:'1',sid:'11',tid:'111',brandId:'3',productId:F.ids,keyword:'词'});try{
    assert.deepEqual(lists(r)[0].params,{cid:1,sid:11,tid:111,keyword:'词',ids:F.ids,brand_id:'3',page:1,limit:12});
    assert.equal(r.v.activeCategory.value,1);await r.v.catalogue.open();assert.deepEqual(facets(r)[0].params,{cid:1,sid:11,tid:111,keyword:'词',ids:F.ids});
    r.v.catalogue.toggle('brands',4);r.v.catalogue.toggle('labels',8);r.v.catalogue.toggle('labels',9);await r.v.catalogue.apply();
    assert.equal(lists(r).at(-1).params.brand_id,'3,4');assert.equal(lists(r).at(-1).params.store_label_id,'8,9');
    await r.v.changePage(2);assert.equal(lists(r).at(-1).params.page,2);assert.equal(r.v.state.list.length,12);
    await r.v.changePage(3);assert.equal(r.v.state.list.length,1);
    await r.v.catalogue.open();r.v.catalogue.resetDraft();await r.v.catalogue.apply();assert.equal(lists(r).at(-1).params.ids,F.ids);assert.equal(lists(r).at(-1).params.brand_id,undefined);
    await r.v.switchCategory(2);await r.v.setSort('price_desc');assert.deepEqual(lists(r).at(-1).params,{cid:2,keyword:'词',ids:F.ids,page:1,limit:12,priceOrder:'desc'});
    r.v.goDetail(94);await flush();assert.equal(r.router.currentRoute.value.fullPath,'/goods/94');
  }finally{r.close();}
});
test('PC modern and legacy aliases cannot broaden invalid scope or malformed filters',async()=>{
  const r=await mount({ids:'70',productId:'71'});try{
    assert.ok(r.v.state.routeError);assert.equal(lists(r).length,0);await r.v.catalogue.open();assert.equal(facets(r).length,0);
    await r.router.push({path:'/goods',query:{ids:'72,70',productId:'70,72',brand_id:'3'}});await flush();
    assert.equal(lists(r).at(-1).params.ids,'70,72');assert.deepEqual(r.v.state.list.map(x=>x.id),[70,72]);
    await r.router.push({path:'/goods',query:{ids:['70','72']}});await flush();assert.ok(r.v.state.routeError);assert.equal(lists(r).length,1);
  }finally{r.close();}
});
test('PC late page and facet responses cannot restore old route or account scope',async()=>{
  const first=gate(),second=gate();let slowList=true,slowFacet=true;const r=await mount({ids:'70'},c=>c.url==='/products'&&slowList?(slowList=false,first.promise):c.url==='/search/filter'&&slowFacet?(slowFacet=false,second.promise):undefined);
  try{
    const pending=r.v.catalogue.open();await flush();await r.router.push({path:'/goods',query:{ids:'80,81'}});await flush();
    first.resolve(envelope(F.result({ids:'70',page:1,limit:12})));second.resolve(envelope(F.choices));await pending;await flush();
    assert.deepEqual(r.v.state.list.map(x=>x.id),[80,81]);assert.equal(r.v.state.open,false);assert.equal(r.v.state.choices.brands.length,0);
    auth.setAuth('synthetic-catalogue-b',22);await flush();assert.equal(lists(r).at(-1).token,'Bearer synthetic-catalogue-b');assert.deepEqual(r.v.state.list.map(x=>x.id),[80,81]);
  }finally{first.resolve(envelope({list:[],count:0}));second.resolve(envelope(F.choices));r.close();}
});
test('PC response outside explicit scope never renders or drills down',async()=>{
  const r=await mount({ids:'70'},c=>c.url==='/products'?envelope({list:[F.products[1]],count:1}):undefined);
  try{assert.ok(r.v.state.error);assert.equal(r.v.state.list.length,0);r.v.goDetail(71);await flush();assert.equal(r.router.currentRoute.value.path,'/goods');}finally{r.close();}
});
test('PC failed facet returns no selections; retry and explicit clear preserve base restrictions',async()=>{
  let fail=true;const r=await mount({productId:'70,71',brandId:'3'},c=>c.url==='/search/filter'&&fail?{status:400,msg:'facets offline'}:undefined);
  try{await r.v.catalogue.open();assert.match(r.v.state.facetError,/offline/);await r.v.catalogue.apply();assert.equal(lists(r).length,1);fail=false;await r.v.catalogue.readFacets();assert.deepEqual(r.v.state.draft.brands,[3]);r.v.catalogue.resetDraft();await r.v.catalogue.apply();assert.equal(lists(r).at(-1).params.ids,'70,71');assert.equal(lists(r).at(-1).params.brand_id,undefined);}finally{r.close();}
});
