const {test}=require('node:test');
const assert=require('node:assert/strict');
const {runtime,tick,deferred}=require('./uni-store-runtime.cjs');
const F=require('../../common/test/ordinaryCatalogueFixture.cjs');
const vue=require('vue'),path=require('node:path'),fs=require('node:fs');
function setup(override){
  const traces=[];
  const r=runtime({component:'pages/goods/list.vue',platform:'H5',send:c=>{
    traces.push({url:c.url,data:structuredClone(c.data),token:c.header['Authori-zation']??''});
    const changed=override?.(c);if(changed!==undefined)return changed;
    if(c.url.endsWith('/products'))return{data:F.result(c.data)};
    if(c.url.endsWith('/search/filter'))return{data:F.choices};
    if(c.url.endsWith('/category'))return{data:F.tree};
    throw Error('Unexpected I/O '+c.url);
  }});
  return {...r,traces,get v(){return r.checkout;}};
}
const lists=r=>r.traces.filter(c=>c.url.endsWith('/products')),facets=r=>r.traces.filter(c=>c.url.endsWith('/search/filter'));
async function render(r){
  const sfc=require('@vue/compiler-sfc'),compiler=require('@vue/compiler-dom'),dir=path.resolve(__dirname,'../src');
  function compile(name){
    const file=path.join(dir,name),d=sfc.parse(fs.readFileSync(file,'utf8'),{filename:file}).descriptor;
    const bindings=sfc.compileScript(d,{id:'ordinary-catalogue-runtime'}).bindings;
    return new Function('Vue',compiler.compile(d.template.content,{mode:'function',prefixIdentifiers:true,bindingMetadata:bindings,isCustomElement:tag=>['view','text','image','scroll-view'].includes(tag)}).code)(vue);
  }
  r.load(path.join(dir,'components/ThemePage.vue')).default.render=compile('components/ThemePage.vue');
  const app=vue.createSSRApp({setup:()=>r.v,render:compile('pages/goods/list.vue')});
  app.component('DiySuspendedNavigation',{render:()=>null});app.use(require('pinia').getActivePinia());
  return require('@vue/server-renderer').renderToString(app);
}
test('actual H5 legacy brand and product-id scope is retained through category, sort, facets, clear and page changes',async()=>{
  const r=setup();try{
    await r.start({cid:'1',sid:'11',tid:'111',searchValue:'搜索词',brandId:'3',productId:F.ids});
    assert.deepEqual(lists(r)[0].data,{cid:1,sid:11,tid:111,keyword:'搜索词',ids:F.ids,brand_id:'3',page:1,limit:10});
    assert.equal(r.v.activeCateId.value,1);assert.equal(r.v.state.list.length,10);
    await r.v.catalogue.open();assert.deepEqual(facets(r)[0].data,{cid:1,sid:11,tid:111,keyword:'搜索词',ids:F.ids});
    let html=await render(r);for(const text of ['商品筛选','品牌甲','品牌乙','标签甲','标签乙','指定商品范围','清除已选','确定筛选'])assert.ok(html.includes(text),text);
    r.v.catalogue.toggle('brands',4);r.v.catalogue.toggle('labels',8);r.v.catalogue.toggle('labels',9);
    await r.v.catalogue.apply();assert.deepEqual(lists(r).at(-1).data,{cid:1,sid:11,tid:111,keyword:'搜索词',ids:F.ids,brand_id:'3,4',store_label_id:'8,9',page:1,limit:10});
    await r.v.loadMore();await r.v.loadMore();assert.equal(r.v.state.list.length,25);assert.equal(r.v.state.hasMore,false);
    assert.deepEqual(lists(r).slice(-2).map(c=>c.data.page),[2,3]);
    await r.v.catalogue.open();r.v.catalogue.resetDraft();await r.v.catalogue.apply();const cleared=lists(r).at(-1).data;assert.equal(cleared.ids,F.ids);assert.equal(cleared.keyword,'搜索词');assert.equal(cleared.brand_id,undefined);assert.equal(cleared.store_label_id,undefined);
    await r.v.switchCate(2);await r.v.setSort('price_desc');const sorted=lists(r).at(-1).data;assert.deepEqual(sorted,{cid:2,keyword:'搜索词',ids:F.ids,page:1,limit:10,priceOrder:'desc'});
    r.v.goDetail(94);assert.deepEqual(r.navigations,['/pages/goods/detail?id=94']);
    r.hooks.onHide();r.hooks.onShow();await tick();assert.equal(lists(r).at(-1).data.ids,F.ids);assert.equal(lists(r).at(-1).data.priceOrder,'desc');
  }finally{r.stop();}
});
test('invalid or conflicting explicit scope never broadens to an unrestricted catalogue',async()=>{
  for(const raw of [{ids:'70',productId:'71'},{productId:''},{brandId:['3','4']},{brand_id:'3',brandId:'4'},{store_label_id:'0'},{ids:'70,garbage'},{keyword:'one',searchValue:'two'}]){
    const r=setup();try{await r.start(raw);assert.ok(r.v.state.routeError,JSON.stringify(raw));await r.v.fetch(true);await r.v.catalogue.open();assert.equal(lists(r).length+facets(r).length,0);}finally{r.stop();}
  }
  const r=setup();try{await r.start({ids:'72,70,70',productId:'70,72'});assert.equal(lists(r)[0].data.ids,'70,72');assert.deepEqual(r.v.goods.value.map(row=>row.id),[70,72]);}finally{r.stop();}
});
test('late product and facet results cannot restore prior route or actor selection',async()=>{
  const oldList=deferred(),oldFacet=deferred();let delayList=true,delayFacet=true;
  const r=setup(c=>c.url.endsWith('/products')&&delayList?(delayList=false,oldList.promise):c.url.endsWith('/search/filter')&&delayFacet?(delayFacet=false,oldFacet.promise):undefined);
  try{await r.start({ids:'70,71'});const pending=r.v.catalogue.open();await tick();
    r.v.setRoute({ids:'80,81',brandId:'3'});await r.v.fetch(true);assert.equal(r.v.state.open,false);
    oldList.resolve({data:F.result({ids:'70,71',page:1,limit:10})});oldFacet.resolve({data:F.choices});await pending;await tick();
    assert.deepEqual(r.v.goods.value.map(row=>row.id),[80]);assert.equal(r.v.state.choices.brands.length,0);
    const delayed=deferred();let fail=true;
    // A direct adapter response from an old signed member is discarded by the real request layer and view revision.
    r.auth.setLogin('other-member',22);await tick();assert.equal(lists(r).at(-1).token,'Bearer other-member');assert.deepEqual(r.v.goods.value.map(row=>row.id),[80]);
  }finally{oldList.resolve({data:{list:[],count:0}});oldFacet.resolve({data:F.choices});r.stop();}
});
test('failed next page retries the same page, scope-invalid or duplicated response fails closed',async()=>{
  let fail=true;const r=setup(c=>c.url.endsWith('/products')&&c.data.page===2&&fail?{transport:'page two offline'}:undefined);
  try{await r.start({ids:F.ids});await r.v.loadMore();assert.match(r.v.state.error,/offline/);assert.equal(r.v.state.page,1);fail=false;await r.v.catalogue.retry();assert.equal(r.v.state.page,2);assert.equal(r.v.state.list.length,20);assert.deepEqual(lists(r).slice(-2).map(c=>c.data.page),[2,2]);}finally{r.stop();}
  const bad=setup(c=>c.url.endsWith('/products')?{data:{list:[F.products[1]],count:1}}:undefined);
  try{await bad.start({ids:'70'});assert.ok(bad.v.state.error);assert.equal(bad.v.state.list.length,0);bad.v.goDetail(71);assert.equal(bad.navigations.length,0);}finally{bad.stop();}
});
test('facet retry after transport failure preserves selected and fixed scope',async()=>{
  let fail=true;const r=setup(c=>c.url.endsWith('/search/filter')&&fail?{transport:'facets offline'}:undefined);
  try{await r.start({productId:'70,71',brandId:'3'});await r.v.catalogue.open();assert.match(r.v.state.facetError,/offline/);await r.v.catalogue.apply();assert.equal(lists(r).length,1);fail=false;await r.v.catalogue.readFacets();assert.deepEqual(r.v.state.draft.brands,[3]);await r.v.catalogue.apply();assert.equal(lists(r).at(-1).data.ids,'70,71');}finally{r.stop();}
});
