// Actual search.vue template + installed Vue host. Preserve the 82 historical cases plus independent discovery coverage.
// Hotword reads are anonymous. Explicit product GETs preserve optional shopper
// identity and the server's existing history/cache writes; this suite only
// prevents stale native callbacks from starting additional operations.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vue=require('vue'),pinia=require('pinia');
const {runtime,tick,deferred}=require('./uni-store-runtime.cjs');
const root=path.resolve(__dirname,'..'),pageFile=path.join(root,'src/pages/goods/search.vue'),hookFile=path.join(root,'src/composables/useGoodsSearch.ts'),HISTORY='h5_search_history';
const copy=value=>JSON.parse(JSON.stringify(value));
const word=(id=801,extra={})=>({id,name:'A&B 中文热词',keyword:'A&B 中文热词',color:'#123456',bg_color:'rgba(1,2,3,0.4)',border_color:'#abc',icon:'/static/hotword.png',...extra});
const product=(id=901,extra={})=>({id,store_name:'真实蛇形商品名称'+id,image:'/products/'+id+'.png',price:'7.00',ot_price:'9.00',vip_price:'',sales:0,stock:10,is_vip:0,is_vip_product:0,cart_button:1,unit_name:'件',star:'5',brand_name:'',spec_type:0,is_presale_product:0,cart_num:0,...extra});
const receipt=data=>({data});
function compile(file){const sfc=require('@vue/compiler-sfc'),dom=require('@vue/compiler-dom'),descriptor=sfc.parse(fs.readFileSync(file,'utf8'),{filename:file}).descriptor;return new Function('Vue',dom.compile(descriptor.template.content,{mode:'function',prefixIdentifiers:true,cacheHandlers:true,bindingMetadata:sfc.compileScript(descriptor,{id:'search-production-cache'}).bindings,isCustomElement:tag=>['view','text','image','input','scroll-view'].includes(tag)}).code)(vue);}
function nodes(tree,predicate){const result=[];function visit(n){if(predicate(n))result.push(n);for(const child of n.children??[])visit(child);}visit(tree);return result;}
const css=(m,name)=>nodes(m.tree,n=>String(n.props?.class??'').split(' ').includes(name));
const text=n=>n.tag==='#comment'?'':(n.text??'')+(n.children??[]).map(text).join('');
function handler(node,event){const value=node?.props?.[event];assert.ok(value,`Missing actual host ${event}`);return value;}
function replay(value,event={stopPropagation(){}}){for(const fn of Array.isArray(value)?value:[value])fn(event);}
function fire(node,event='onTap',value){replay(handler(node,event),{stopPropagation(){},detail:{value}});}
const hotReads=r=>r.io.filter(c=>c.url.endsWith('/search/hot_keyword'));
const searches=r=>r.io.filter(c=>c.url.endsWith('/products'));
const localHistoryWrites=r=>r.writes.filter(c=>c.key===HISTORY);
const isSuggestion=c=>c.url.endsWith('/search/keyword'),isPreview=c=>/\/search\/recommend\/[123]$/u.test(c.url);
const suggestionReads=r=>r.discoveryIo.filter(isSuggestion),rankReads=r=>r.discoveryIo.filter(isPreview);
function assertRequests(r){assert(r.io.every(c=>c.method==='GET'&&(c.url.endsWith('/search/hot_keyword')||c.url.endsWith('/products'))));for(const c of hotReads(r)){assert.deepEqual(c.data,{});assert.equal(Object.keys(c.header).some(k=>/authori-zation|authorization/iu.test(k)),false);assert.notEqual(c.withCredentials,true);}for(const c of searches(r)){assert.deepEqual(Object.keys(c.data).sort(),['keyword','limit','page']);assert.equal(c.data.page,1);assert.equal(c.data.limit,20);}for(const c of r.discoveryIo){assert.equal(c.method,'GET');assert.equal(Object.keys(c.header).some(k=>/authori-zation|authorization/iu.test(k)),false);assert.notEqual(c.withCredentials,true);if(isSuggestion(c)){assert.deepEqual(Object.keys(c.data),['keyword']);assert.equal(typeof c.data.keyword,'string');}else{assert.ok(isPreview(c));assert.deepEqual(c.data,{});}}assert.deepEqual(r.sdk,[]);assert.equal([...r.storage.keys()].some(k=>/journal|claim|cart.*intent|order.*intent/iu.test(k)),false);}

function mount({platform='H5',authenticated=false,storage=new Map([[HISTORY,JSON.stringify(['本机旧词','另一旧词'])]]),words=[word()],products=[product()],send,discoverySend}={}){
  const io=[],discoveryIo=[],writes=[],sdk=[];
  // This already-accepted pure Card only initializes the shared native/Pinia
  // loader. Its computed view is never rendered and installs no lifecycle/feed.
  // The real search page/controller are instantiated once by the Vue app below.
  const r=runtime({component:'components/diy/DiyLiveBroadcastCard.vue',props:{},platform,authenticated,storage,send:call=>{
    const captured={url:call.url,method:call.method,header:copy(call.header??{}),data:copy(call.data??{}),withCredentials:call.withCredentials};
    if(isSuggestion(call)||isPreview(call)){discoveryIo.push(captured);return discoverySend?discoverySend(call):receipt(isSuggestion(call)?{keyword:call.data.keyword,list:[]}:[]);}
    io.push(captured);
    assert(call.url.endsWith('/search/hot_keyword')||call.url.endsWith('/products'),'Unexpected search-page I/O '+call.url);
    if(send)return send(call);
    return call.url.endsWith('/search/hot_keyword')?receipt(words):receipt({list:products,count:products.length});
  }});
  const set=r.uni.setStorageSync,remove=r.uni.removeStorageSync;
  r.uni.setStorageSync=(key,value)=>{writes.push({kind:'set',key,value});return set(key,value);};r.uni.removeStorageSync=key=>{writes.push({kind:'remove',key});return remove(key);};
  for(const name of['requestSubscribeMessage','login','getProvider','navigateToMiniProgram'])r.uni[name]=(...args)=>{sdk.push({name,args});assert.fail('Search must not invoke SDK/login/provider '+name);};
  const mod=r.load(hookFile),originalHook=mod.useGoodsSearch;let controller;
  mod.useGoodsSearch=(...args)=>(controller=originalHook(...args));
  const component=r.load(pageFile).default;component.render=compile(pageFile);
  // ThemePage is real and rendered. Floating navigation is an adjacent tested
  // feature: preserve its actual template slot without starting a second feed.
  const themeFile=path.join(root,'src/components/ThemePage.vue');r.load(themeFile).default.render=compile(themeFile);
  const node=tag=>({tag,props:{},children:[],parent:null,text:''});
  const renderer=vue.createRenderer({createElement:node,createText:value=>({...node('#text'),text:value}),createComment:value=>({...node('#comment'),text:value}),setText(n,value){n.text=value;},setElementText(n,value){n.text=value;for(const child of n.children)child.parent=null;n.children=[];},parentNode:n=>n?.parent??null,nextSibling(n){if(!n?.parent)return null;const siblings=n.parent.children;return siblings[siblings.indexOf(n)+1]??null;},patchProp:(n,key,_old,value)=>{n.props[key]=value;},insert(n,parent,anchor=null){if(n.parent)n.parent.children=n.parent.children.filter(c=>c!==n);const at=anchor?parent.children.indexOf(anchor):-1;n.parent=parent;if(at<0)parent.children.push(n);else parent.children.splice(at,0,n);},remove(n){if(n?.parent){n.parent.children=n.parent.children.filter(c=>c!==n);n.parent=null;}}});
  const app=renderer.createApp({render:()=>vue.h(component)}),warnings=[],errors=[];
  app.use(pinia.getActivePinia());app.component('DiySuspendedNavigation',vue.defineComponent({name:'AdjacentSuspendedNavigation',setup:()=>()=>vue.h('view',{'data-adjacent-floating-navigation':true})}));app.config.warnHandler=value=>warnings.push(value);app.config.errorHandler=value=>errors.push(value);
  const tree=node('root');app.mount(tree);let alive=true;
  return{...r,io,discoveryIo,writes,sdk,tree,get c(){return controller;},async start(query={}){await r.start(query);},unmount(){if(alive){alive=false;r.hooks.onUnload?.();app.unmount();}},finish(){try{assert.deepEqual(warnings,[]);assert.deepEqual(errors.map(String),[]);assertRequests(this);}finally{if(alive){alive=false;r.hooks.onUnload?.();app.unmount();}mod.useGoodsSearch=originalHook;r.stop();}}};
}
async function type(r,value){const input=css(r,'search-input')[0];assert.ok(input);fire(input,'onInput',value);await tick();return input;}
async function search(r,value,confirm=false){if(value!==undefined)await type(r,value);fire(css(r,confirm?'search-input':'search-btn')[0],confirm?'onConfirm':'onTap');await tick();}

test('actual page renders all three safe colours,24rpx icon/full name and retains ThemePage plus floating-navigation slot',async()=>{const raw=[word()],before=copy(raw),r=mount({words:raw});try{await r.start();const tag=css(r,'hotword')[0];assert.deepEqual(tag.props.style,{color:'#123456',backgroundColor:'rgba(1,2,3,0.4)',border:'1px solid #abc'});assert.equal(text(tag),'A&B 中文热词');assert.equal(css(r,'hotword-icon')[0].tag,'image');assert.equal(css(r,'hotword-icon')[0].props.src,'/static/hotword.png');assert.equal(css(r,'hotword-icon')[0].props.mode,'aspectFill');assert.equal(css(r,'theme-page').length,1);assert.equal(nodes(r.tree,n=>n.props['data-adjacent-floating-navigation']).length,1);assert.deepEqual(raw,before);assert.equal(searches(r).length,0);assert.equal(localHistoryWrites(r).length,0);
  const source=fs.readFileSync(pageFile,'utf8');assert.match(source,/\.hotword-icon\s*\{[^}]*width:\s*24rpx;[^}]*height:\s*24rpx;[^}]*border-radius:\s*4rpx;[^}]*margin-right:\s*8rpx;/u);
}finally{r.finish();}});
test('empty style values keep PHP label fallbacks and no border/icon rather than deleting the word',async()=>{const r=mount({words:[word(801,{color:'',bg_color:'',border_color:'',icon:''})]});try{await r.start();assert.deepEqual(css(r,'hotword')[0].props.style,{color:'#666',backgroundColor:'#f5f5f5',border:'none'});assert.equal(css(r,'hotword-icon').length,0);assert.equal(text(css(r,'hotword')[0]),'A&B 中文热词');fire(css(r,'hotword')[0]);await tick();assert.equal(searches(r).at(-1).data.keyword,'A&B 中文热词');assert.equal(css(r,'goods-name')[0].text,'真实蛇形商品名称901');}finally{r.finish();}});
for(const name of['中'.repeat(128),'A'.repeat(128),'🙂'.repeat(128)])test(`full historical name${name.slice(0,4)} displays without a15-character or128-UTF16 truncation`,async()=>{const r=mount({words:[word(801,{name,keyword:name})]});try{await r.start();assert.equal(text(css(r,'hotword')[0]),name);assert.equal(r.c.hotWords.value[0].name,name);fire(css(r,'hotword')[0]);await tick();if(name.length<=255){assert.equal(searches(r).length,1);assert.equal(searches(r)[0].data.keyword,name);assert.equal(JSON.parse(r.storage.get(HISTORY))[0],name);}else{assert.equal(searches(r).length,0);assert.match(r.c.searchError.value,/255/);assert.equal(localHistoryWrites(r).length,0);assert.equal(r.c.keyword.value,name);}}finally{r.finish();}});
test('typing keeps the exact host input node and current fast input listener while query actions refresh their closures',async()=>{const r=mount();try{await r.start();const input=css(r,'search-input')[0],liveInput=handler(input,'onInput');assert.equal(input.props.maxlength,-1);for(const value of['A','AB','ABC','A&B 中文']){replay(liveInput,{detail:{value}});await tick();assert.strictEqual(css(r,'search-input')[0],input,'A keystroke must not remount the focused native input');assert.equal(input.props.value,value);assert.equal(r.c.keyword.value,value);}assert.equal(searches(r).length,0);fire(input,'onConfirm');await tick();assert.equal(searches(r)[0].data.keyword,'A&B 中文');assert.strictEqual(css(r,'search-input')[0],input);assert.equal(css(r,'goods-name')[0].text,'真实蛇形商品名称901');}finally{r.finish();}});
for(const authenticated of[false,true])test(`actual ${authenticated?'logged optional-auth':'guest'} confirm searches exact normalized word and navigates current base product ID`,async()=>{const r=mount({authenticated});try{await r.start();await search(r,'  A&B 中文  ',true);const io=searches(r)[0];assert.deepEqual(io.data,{keyword:'A&B 中文',page:1,limit:20});assert.equal(Object.keys(io.header).some(k=>/authori-zation/iu.test(k)),authenticated);if(authenticated)assert.equal(io.header['Authori-zation'],'Bearer synthetic-local-token');assert.equal(css(r,'goods-name')[0].text,'真实蛇形商品名称901');assert.equal(text(css(r,'goods-price')[0]),'¥7.00');assert.equal(JSON.parse(r.storage.get(HISTORY))[0],'A&B 中文');fire(css(r,'goods-item')[0]);assert.deepEqual(r.navigations,['/pages/goods/detail?id=901']);assert.equal(searches(r).length,1);}finally{r.finish();}});
for(const alias of['keyword','searchVal'])for(const authenticated of[false,true])test(`route ${alias} ${authenticated?'owner':'guest'} first loads old local history then searches once onShow`,async()=>{const r=mount({authenticated});try{await r.start({[alias]:'  路由初始词  '});assert.equal(hotReads(r).length,1);assert.equal(searches(r).length,1);assert.equal(searches(r)[0].data.keyword,'路由初始词');assert.deepEqual(JSON.parse(r.storage.get(HISTORY)),['路由初始词','本机旧词','另一旧词']);r.hooks.onShow();await tick();assert.equal(searches(r).length,1);assert.equal(hotReads(r).length,1);r.hooks.onHide();assert.equal(r.c.keyword.value,'路由初始词');r.hooks.onShow();await tick();assert.equal(hotReads(r).length,2);assert.equal(searches(r).length,1,'Visibility alone must not duplicate a server search-history write');assert.equal(r.c.searched.value,false);assert.equal(css(r,'goods-item').length,0);}finally{r.finish();}});
for(const initial of[7,null,{keyword:'invalid'}])test(`malformed/absent route initial${JSON.stringify(initial)} is handled without searching or replacing local history`,async()=>{const storage=new Map([[HISTORY,'["保留历史"]']]),r=mount({storage});try{await r.start({keyword:initial});assert.equal(searches(r).length,0);if(initial!==null)assert.match(r.c.searchError.value,/无效/);else assert.equal(r.c.searchError.value,'');assert.equal(storage.get(HISTORY),'["保留历史"]');assert.equal(localHistoryWrites(r).length,0);}finally{r.finish();}});
test('owner/session retirement coalesces one public reload and never replays the previous product query',async()=>{const r=mount({authenticated:true});try{await r.start();await search(r,'上一个身份的明确搜索');const input=css(r,'search-input')[0],before=searches(r).length,h=hotReads(r).length;r.auth.setLogin('owner22',22);await tick();assert.equal(hotReads(r).length,h+1);assert.equal(searches(r).length,before);assert.equal(r.c.keyword.value,'');assert.equal(r.c.results.value.length,0);assert.notStrictEqual(css(r,'search-input')[0],input);assert.equal(JSON.parse(r.storage.get(HISTORY))[0],'上一个身份的明确搜索','Retirement does not erase existing browser history or server records');await search(r,'当前身份明确搜索');assert.equal(searches(r).at(-1).header['Authori-zation'],'Bearer owner22');}finally{r.finish();}});

for(const raw of['{bad','null','{}','1','[" leading "]','[4]','["a","b","c","d","e","f","g","h","i","j","k"]',['not a serialized history']])test(`malformed local history${JSON.stringify(raw)} is not automatically repaired or overwritten by a search`,async()=>{const storage=new Map([[HISTORY,raw]]),r=mount({storage});try{await r.start();assert.match(r.c.historyError.value,/格式无效/);assert.equal(r.c.history.value.length,0);assert.deepEqual(storage.get(HISTORY),raw);await search(r,'明确的新搜索');assert.equal(searches(r).length,1);assert.deepEqual(storage.get(HISTORY),raw);assert.equal(localHistoryWrites(r).length,0);fire(css(r,'clear')[0]);await tick();assert.equal(storage.has(HISTORY),false);assert.equal(r.c.historyError.value,'');await search(r,'清空后的明确搜索');assert.deepEqual(JSON.parse(storage.get(HISTORY)),['清空后的明确搜索']);}finally{r.finish();}});
test('valid browser history keeps10-entry deduplication and explicit current clear without another HTTP operation',async()=>{const before=Array.from({length:10},(_,i)=>'历史'+i),r=mount({storage:new Map([[HISTORY,JSON.stringify(before)]])});try{await r.start();fire(css(r,'gray')[7]);await tick();assert.deepEqual(JSON.parse(r.storage.get(HISTORY)),['历史7',...before.filter(v=>v!=='历史7')]);assert.equal(r.c.history.value.length,10);await search(r,'新的词');assert.deepEqual(JSON.parse(r.storage.get(HISTORY)),['新的词','历史7',...before.filter(v=>v!=='历史7').slice(0,8)]);const reads=r.io.length;fire(css(r,'clear')[0]);await tick();assert.equal(r.storage.has(HISTORY),false);assert.equal(css(r,'gray').length,0);assert.equal(r.io.length,reads);}finally{r.finish();}});
for(const invalid of['','   ','bad\u0000word','x'.repeat(256),'🙂'.repeat(128)])test(`invalid query${JSON.stringify(invalid.slice(0,8))} gives explicit error and no GET or implicit history write`,async()=>{const r=mount();try{await r.start();const before=r.storage.get(HISTORY);await search(r,invalid);assert.ok(r.c.searchError.value);assert.equal(r.c.searched.value,true);assert.equal(searches(r).length,0);assert.equal(r.storage.get(HISTORY),before);assert.equal(localHistoryWrites(r).length,0);assert.equal(r.toasts.length,0);}finally{r.finish();}});
test('hot transport/invalid-tail/real-empty are distinct and only an explicit current refresh retries',async()=>{let mode='transport';const r=mount({send:c=>c.url.endsWith('/products')?receipt({list:[product()],count:1}):mode==='transport'?{transport:'热词网络失败'}:mode==='invalid'?receipt([word(),word(802,{name:'坏尾',keyword:'坏尾',color:'url(evil)'})]):mode==='empty'?receipt([]):receipt([word()])});try{await r.start();assert.match(r.c.hotError.value,/热词网络失败/);for(const next of['invalid','empty','ok']){mode=next;fire(css(r,'refresh')[0]);await tick();if(next==='invalid'){assert.ok(r.c.hotError.value);assert.equal(css(r,'hotword').length,0);}else if(next==='empty'){assert.equal(r.c.hotError.value,'');assert.match(text(r.tree),/暂无热词/);}else{assert.equal(r.c.hotError.value,'');assert.equal(css(r,'hotword').length,1);}}assert.equal(hotReads(r).length,4);assert.equal(searches(r).length,0);assert.equal(localHistoryWrites(r).length,0);}finally{r.finish();}});
test('anonymous hotword auth-style failure neither clears the shopper owner nor navigates to login',async()=>{const r=mount({authenticated:true,send:c=>c.url.endsWith('/search/hot_keyword')?{status:410001,msg:'公开目录读取失败'}:receipt({list:[],count:0})});try{await r.start();assert.equal(r.auth.token,'synthetic-local-token');assert.equal(r.auth.uid,11);assert.match(r.c.hotError.value,/公开目录读取失败/);assert.deepEqual(r.navigations,[]);assert.equal(localHistoryWrites(r).length,0);}finally{r.finish();}});
for(const invalid of['bad-tail','sparse'])test(`actual product parser rejects${invalid} instead of publishing partial results or pretending empty`,async()=>{const rows=invalid==='sparse'?Array(1):[product(),product(902,{price:'bad'})],r=mount({send:c=>c.url.endsWith('/search/hot_keyword')?receipt([word()]):receipt({list:rows,count:2})});try{await r.start();await search(r,'明确搜索');assert.equal(r.c.results.value.length,0);assert.ok(r.c.searchError.value);assert.equal(css(r,'goods-item').length,0);assert.equal(text(r.tree).includes('未找到相关商品'),false);assert.match(text(r.tree),/重新搜索/);}finally{r.finish();}});
test('search transport error genuine empty and current retry preserve honest state and exact snake-case name',async()=>{let mode='transport';const r=mount({send:c=>c.url.endsWith('/search/hot_keyword')?receipt([word()]):mode==='transport'?{transport:'商品网络失败'}:receipt({list:mode==='empty'?[]:[product()],count:mode==='empty'?0:1})});try{await r.start();await search(r,'同一个明确搜索');assert.match(r.c.searchError.value,/商品网络失败/);mode='empty';await search(r);assert.equal(r.c.searchError.value,'');assert.match(text(r.tree),/未找到相关商品/);mode='ok';await search(r);assert.equal(css(r,'goods-name')[0].text,'真实蛇形商品名称901');assert.equal(searches(r).length,3);assert.equal(r.c.searchLoading.value,false);}finally{r.finish();}});

for(const oldFailure of[false,true])test(`reversed old${oldFailure?'failure':'success'} and finally cannot replace newer results or release its spinner`,async()=>{const old=deferred(),next=deferred();let count=0;const r=mount({send:c=>c.url.endsWith('/search/hot_keyword')?receipt([word()]):++count===1?old.promise:next.promise});try{await r.start();await search(r,'A');assert.equal(r.c.searchLoading.value,true);await search(r,'B');assert.equal(searches(r).length,2);old.resolve(oldFailure?{transport:'旧A失败'}:receipt({list:[product(999)],count:1}));await tick();assert.equal(r.c.searchLoading.value,true);assert.equal(r.c.searchError.value,'');assert.equal(r.c.results.value.length,0);next.resolve(receipt({list:[product(902)],count:1}));await tick();assert.equal(r.c.searchLoading.value,false);assert.equal(r.c.results.value[0].id,902);assert.equal(css(r,'goods-name')[0].text,'真实蛇形商品名称902');assert.equal(JSON.parse(r.storage.get(HISTORY))[0],'B');}finally{old.resolve(receipt({list:[],count:0}));next.resolve(receipt({list:[],count:0}));r.finish();}});
test('query A→B→A keeps the two A request identities separate even though their final text is equal',async()=>{const gates=[deferred(),deferred(),deferred()];let n=0;const r=mount({send:c=>c.url.endsWith('/search/hot_keyword')?receipt([word()]):gates[n++].promise});try{await r.start();await search(r,'A');await search(r,'B');await search(r,'A');assert.equal(searches(r).length,3);gates[0].resolve(receipt({list:[product(990)],count:1}));gates[1].resolve({transport:'旧B失败'});await tick();assert.equal(r.c.results.value.length,0);assert.equal(r.c.searchLoading.value,true);assert.equal(r.c.searchError.value,'');gates[2].resolve(receipt({list:[product(901)],count:1}));await tick();assert.deepEqual(r.c.results.value.map(p=>p.id),[901]);assert.equal(JSON.parse(r.storage.get(HISTORY))[0],'A');}finally{for(const gate of gates)gate.resolve(receipt({list:[],count:0}));r.finish();}});
for(const oldFailure of[false,true])test(`old hot refresh${oldFailure?'failure':'success'} cannot clear a current refresh spinner or publish old words`,async()=>{const old=deferred(),next=deferred();let n=0;const r=mount({send:c=>c.url.endsWith('/search/hot_keyword')?++n===1?old.promise:next.promise:receipt({list:[],count:0})});try{await r.start();assert.equal(r.c.hotLoading.value,true);fire(css(r,'refresh')[0]);await tick();assert.equal(hotReads(r).length,2);old.resolve(oldFailure?{transport:'旧热词失败'}:receipt([word(899,{name:'旧热词',keyword:'旧热词'})]));await tick();assert.equal(r.c.hotLoading.value,true);assert.equal(r.c.hotError.value,'');assert.equal(css(r,'hotword').length,0);next.resolve(receipt([word()]));await tick();assert.equal(css(r,'hotword').length,1);assert.equal(r.c.hotLoading.value,false);assert.equal(localHistoryWrites(r).length,0);}finally{old.resolve(receipt([]));next.resolve(receipt([]));r.finish();}});

const edges=['hide','hide-show','unload','owner','owner-ABA','same-session'];
async function cross(r,edge){if(edge==='hide')r.hooks.onHide();else if(edge==='hide-show'){r.hooks.onHide();r.hooks.onShow();}else if(edge==='unload')r.unmount();else if(edge==='owner')r.auth.setLogin('owner22',22);else if(edge==='owner-ABA'){const before={uid:r.auth.uid,token:r.auth.token};r.auth.setLogin('owner22',22);await tick();r.auth.setLogin(before.token,before.uid);}else if(edge==='same-session')r.auth.setLogin(r.auth.token,r.auth.uid);else assert.fail(edge);await tick();}
for(const edge of edges)for(const kind of['hot','search'])for(const failure of[false,true])test(`late${failure?'failure':'success'} ${kind} response cannot cross${edge} or create feedback for the current page`,async()=>{const wait=deferred();let blocked=true;const r=mount({authenticated:true,send:c=>{if(c.url.endsWith('/search/hot_keyword'))return kind==='hot'&&blocked?(blocked=false,wait.promise):receipt([word(802,{name:'当前词',keyword:'当前词'})]);return kind==='search'&&blocked?(blocked=false,wait.promise):receipt({list:[product(902)],count:1});}});try{await r.start();if(kind==='search')await search(r,'旧明确搜索');assert.equal(kind==='search'?r.c.searchLoading.value:r.c.hotLoading.value,true);await cross(r,edge);const writes=copy(localHistoryWrites(r));wait.resolve(failure?{transport:'失效上下文不应显示此错误'}:kind==='hot'?receipt([word(899,{name:'失效旧词',keyword:'失效旧词'})]):receipt({list:[product(999)],count:1}));await tick();assert.equal(r.c.hotWords.value.some(row=>row.id===899),false);assert.equal(r.c.results.value.some(row=>row.id===999),false);assert.equal(r.c.hotError.value.includes('失效上下文'),false);assert.equal(r.c.searchError.value.includes('失效上下文'),false);assert.deepEqual(localHistoryWrites(r),writes);assert.deepEqual(r.navigations,[]);assert.equal(searches(r).length,kind==='search'?1:0,'Show/owner recovery must not replay product search');}finally{wait.resolve(receipt([]));r.finish();}});

function captured(r){return[
  ['search',handler(css(r,'search-btn')[0],'onTap')],['confirm',handler(css(r,'search-input')[0],'onConfirm')],['refresh',handler(css(r,'refresh')[0],'onTap')],['clear',handler(css(r,'clear')[0],'onTap')],
  ['hot tap',handler(css(r,'hotword')[0],'onTap')],['history tap',handler(css(r,'gray')[0],'onTap')],['result tap',handler(css(r,'goods-item')[0],'onTap')],['icon error',handler(css(r,'hotword-icon')[0],'onError')],
  // Input intentionally comes LAST: its legitimate current-context draft edit
  // must not retire an otherwise incorrectly accepted old search/tap and hide a
  // bug. Old-context input must do nothing; query-only input may update a draft.
  ['input',handler(css(r,'search-input')[0],'onInput')],
];}
for(const edge of[...edges,'query-ABA'])test(`actual cached search/confirm/input/refresh/clear/tag/result/error functions retire across${edge}`,async()=>{const r=mount({authenticated:true});try{await r.start();await search(r,'A');const old=captured(r);if(edge==='query-ABA'){await type(r,'B');await type(r,'A');}else await cross(r,edge);const before={io:r.io.length,history:r.storage.get(HISTORY),writes:copy(localHistoryWrites(r)),navigation:copy(r.navigations),keyword:r.c.keyword.value};for(const[name,fn]of old){replay(fn,{stopPropagation(){},detail:{value:'旧原生输入'}});await tick();assert.equal(r.io.length,before.io,`${name} must not start another server-history operation`);assert.equal(r.storage.get(HISTORY),before.history,`${name} must not write browser history`);assert.deepEqual(localHistoryWrites(r),before.writes);assert.deepEqual(r.navigations,before.navigation);if(edge!=='query-ABA')assert.equal(r.c.keyword.value,before.keyword);}if(!['hide','unload'].includes(edge)){fire(css(r,'hotword')[0]);await tick();assert.equal(searches(r).length,2);fire(css(r,'goods-item')[0]);assert.deepEqual(r.navigations,['/pages/goods/detail?id=901']);}}finally{r.finish();}});
test('same-word explicit reload retires a same-ID result host tap and retains a working new product tap',async()=>{let version=0;const r=mount({send:c=>c.url.endsWith('/search/hot_keyword')?receipt([word()]):receipt({list:[product(901,{store_name:version?'第二次同ID资料':'第一次同ID资料'})],count:1})});try{await r.start();await search(r,'A');const old=handler(css(r,'goods-item')[0],'onTap');version=1;await search(r);replay(old);assert.deepEqual(r.navigations,[]);assert.equal(css(r,'goods-name')[0].text,'第二次同ID资料');fire(css(r,'goods-item')[0]);assert.deepEqual(r.navigations,['/pages/goods/detail?id=901']);assert.equal(searches(r).length,2);}finally{r.finish();}});
for(const replacement of['refresh-same-ID-same-URL','same-object-icon','same-object-name'])test(`old hotword tap/error cannot cross${replacement} while the replacement remains usable`,async()=>{const r=mount();try{await r.start();const oldTag=handler(css(r,'hotword')[0],'onTap'),oldError=handler(css(r,'hotword-icon')[0],'onError');if(replacement==='refresh-same-ID-same-URL'){fire(css(r,'refresh')[0]);await tick();}else if(replacement==='same-object-icon'){r.c.hotWords.value[0].icon='/static/new-icon.png';await tick();}else{r.c.hotWords.value[0].name='当前新名称';await tick();}const before=r.io.length,history=r.storage.get(HISTORY),currentName=r.c.hotWords.value[0].name,icon=r.c.hotWords.value[0].icon;replay(oldTag);replay(oldError);await tick();assert.equal(r.io.length,before);assert.equal(r.storage.get(HISTORY),history);assert.equal(css(r,'hotword-icon')[0].props.src,icon);assert.equal(text(css(r,'hotword')[0]),currentName);fire(css(r,'hotword-icon')[0],'onError');await tick();assert.equal(css(r,'hotword-icon').length,0);assert.equal(text(css(r,'hotword')[0]),currentName);fire(css(r,'hotword')[0]);await tick();assert.equal(searches(r).at(-1).data.keyword,currentName);assert.equal(css(r,'goods-item').length,1);}finally{r.finish();}});
for(const replacement of['same-object-id','same-object-title','same-ID-new-object'])test(`old result tap cannot forward to${replacement} and current result remains navigable`,async()=>{const r=mount();try{await r.start();await search(r,'A');const old=handler(css(r,'goods-item')[0],'onTap');if(replacement==='same-object-id')r.c.results.value[0].id=902;else if(replacement==='same-object-title')r.c.results.value[0].store_name='同ID新完整资料';else r.c.results.value[0]={...r.c.results.value[0],store_name:'新的同ID对象'};await tick();replay(old);assert.deepEqual(r.navigations,[]);fire(css(r,'goods-item')[0]);assert.deepEqual(r.navigations,[`/pages/goods/detail?id=${replacement==='same-object-id'?902:901}`]);assert.equal(searches(r).length,1);}finally{r.finish();}});
test('a current icon error hides only that source and neither removes the word nor starts a request',async()=>{const r=mount({words:[word(),word(802,{name:'第二个词',keyword:'第二个词',icon:'/static/other.png'})]});try{await r.start();fire(css(r,'hotword-icon')[0],'onError');await tick();assert.equal(css(r,'hotword').length,2);assert.equal(css(r,'hotword-icon').length,1);assert.equal(css(r,'hotword-icon')[0].props.src,'/static/other.png');assert.equal(hotReads(r).length,1);assert.equal(searches(r).length,0);assert.equal(localHistoryWrites(r).length,0);fire(css(r,'hotword')[0]);await tick();assert.equal(searches(r)[0].data.keyword,'A&B 中文热词');}finally{r.finish();}});
for(const platform of['H5','APP-PLUS','MP-WEIXIN'])test(`actual ${platform} search lifecycle works without window/URL globals or SDK login and retains anonymous hot/optional-auth products`,async()=>{const saved={window:global.window,URL:global.URL};delete global.window;delete global.URL;let r;try{r=mount({platform,authenticated:true});await r.start();assert.equal(css(r,'hotword-icon')[0].props.src,'/static/hotword.png');await search(r,'三端完整搜索');assert.equal(css(r,'goods-name')[0].text,'真实蛇形商品名称901');fire(css(r,'goods-item')[0]);assert.deepEqual(r.navigations,['/pages/goods/detail?id=901']);r.hooks.onHide();r.hooks.onShow();await tick();assert.equal(searches(r).length,1);assert.equal(hotReads(r).length,2);}finally{if(r)r.finish();if(saved.window===undefined)delete global.window;else global.window=saved.window;if(saved.URL===undefined)delete global.URL;else global.URL=saved.URL;}});

// Discovery uses the same actual Vue renderer and native transport as the
// existing 82 hotword/history assertions; only synthetic GET responses differ.
const preview=(id,extra={})=>({...product(id),store_info:'测试商品简介 '+id,preview_image:'/static/preview-'+id+'.png',
  image:'/api/assets/999',activity:'0,1,2,3',recommendation_target:{version:1,product_id:id,kind:'product',id,ends_at:null},...extra});
const panelType=c=>Number(c.url.split('/').at(-1));
const rankFixture=type=>Array.from({length:8},(_,i)=>preview(type*100+i+1));
const suggestion=(id,store_name)=>({id,store_name});
const suggestionsReply=(keyword,...list)=>receipt({keyword,list});
const discoveryFixture=c=>isSuggestion(c)?suggestionsReply(c.data.keyword,suggestion(70,'测试 '+c.data.keyword+' 商品')):receipt(rankFixture(panelType(c)));
const panel=(r,type)=>css(r,'rank-preview').find(node=>Number(node.props['data-rank-type'])===type);
const panelCss=(r,type,cls)=>nodes(panel(r,type),n=>String(n.props?.class??'').split(' ').includes(cls));
function fakeClock(at=Date.now()){
  const native={now:Date.now,set:global.setTimeout,clear:global.clearTimeout};let now=at,next=1;const timers=new Map();
  Date.now=()=>now;global.setTimeout=(fn,ms,...args)=>{const id=next++;timers.set(id,{at:now+Number(ms||0),fn,args});return id;};global.clearTimeout=id=>timers.delete(id);
  async function advance(ms){now+=ms;for(let repeat=0;repeat<20;repeat++){const due=[...timers].filter(([,t])=>t.at<=now).sort((a,b)=>a[1].at-b[1].at);if(!due.length)break;for(const [id,t] of due)if(timers.delete(id))t.fn(...t.args);await tick();}await tick();}
  return{advance,restore(){Date.now=native.now;global.setTimeout=native.set;global.clearTimeout=native.clear;},now:()=>now};
}
const noDiscoveryWrites=r=>{assert.equal(searches(r).length,0);assert.equal(localHistoryWrites(r).length,0);assert.equal(r.navigations.filter(url=>url.includes('/pages/goods/detail')||url.includes('/activity/')).length,0);};

test('actual search page renders independently mounted bounded sales/rating/collection previews and heads to all existing rank tabs',async()=>{
  const r=mount({authenticated:true,discoverySend:discoveryFixture});try{
    await r.start();assert.deepEqual(rankReads(r).map(panelType),[1,2,3]);assert.equal(css(r,'rank-preview').length,3);
    for(const [type,label] of [[1,'销量榜'],[2,'好评榜'],[3,'收藏榜']]){
      assert.match(text(panel(r,type)),new RegExp(label));assert.equal(panelCss(r,type,'rank-preview-featured').length,3);
      assert.equal(panelCss(r,type,'rank-preview-compact').length,5);assert.equal(panelCss(r,type,'rank-preview-name').length,8);
      assert.equal(panelCss(r,type,'rank-preview-description')[0].text,'测试商品简介 '+(type*100+1));
      assert.equal(panelCss(r,type,'rank-preview-image')[0].props.src,'/static/preview-'+(type*100+1)+'.png');
      fire(panelCss(r,type,'rank-preview-heading')[0]);assert.equal(r.navigations.at(-1),'/pages/columnGoods/rank/index?type='+type);
      r.hooks.onHide();r.hooks.onShow();await tick();
    }
    assert.equal(rankReads(r).length,12);assert.equal(suggestionReads(r).length,0);assert.equal(searches(r).length,0);assert.equal(localHistoryWrites(r).length,0);
    assert.equal(css(r,'hotword').length,1);assert.equal(css(r,'gray').length,2);
    const manifest=JSON.parse(fs.readFileSync(path.join(root,'src/pages.json'),'utf8'));assert.ok(manifest.pages.some(v=>v.path==='pages/columnGoods/rank/index'));
  }finally{r.finish();}
});
test('actual rank preview cards use only resolved product/presale/activity targets, reject expiry or unavailable identity',async()=>{
  const rows=[
    preview(11),preview(12,{is_presale_product:1,recommendation_target:{version:1,product_id:12,kind:'presale',id:12,ends_at:null}}),
    preview(13,{activity:'1,0',recommendation_target:{version:1,product_id:13,kind:'seckill',id:913,ends_at:'2099-01-01T00:00:00.000Z'}}),
    preview(14,{activity:'2,0',recommendation_target:{version:1,product_id:14,kind:'bargain',id:914,ends_at:null}}),
    preview(15,{activity:'3,0',recommendation_target:{version:1,product_id:15,kind:'combination',id:915,ends_at:null}}),
    preview(16,{activity:'1,0',recommendation_target:{version:1,product_id:16,kind:'seckill',id:916,ends_at:'2000-01-01T00:00:00.000Z'}}),
    preview(17,{activity:'1,0',recommendation_target:{version:1,product_id:999,kind:'seckill',id:917,ends_at:'2099-01-01T00:00:00.000Z'}}),
    preview(18,{activity:'2,0',recommendation_target:null}),
  ];
  const r=mount({discoverySend:c=>receipt(isPreview(c)&&panelType(c)===1?rows:[])});try{
    await r.start();for(const index of [5,6,7])fire(panelCss(r,1,'rank-preview-card')[index]);
    assert.deepEqual(r.navigations,[]);assert.equal(r.toasts.length,3);assert.match(r.toasts[0].title,/过期/);assert.match(r.toasts[1].title,/待确认/);
    assert.match(text(panel(r,1)),/活动已过期/);
    const destinations=['/pages/goods/detail?id=11','/pages/activity/presaleDetail?id=12','/pages/activity/seckillDetail?id=913',
      '/pages/activity/bargainDetail?id=914','/pages/activity/detail?id=915'];
    for(let i=0;i<5;i++){const old=handler(panelCss(r,1,'rank-preview-card')[i],'onTap');replay(old);replay(old);
      assert.equal(r.navigations.at(-1),destinations[i]);assert.equal(r.navigations.length,i+1);r.hooks.onHide();r.hooks.onShow();await tick();replay(old);assert.equal(r.navigations.length,i+1);}
    assert.deepEqual(r.navigations,destinations);assert.equal(searches(r).length,0);assert.equal(localHistoryWrites(r).length,0);
  }finally{r.finish();}
});
test('rank failure and malformed panel are independent, retry one tab and never expose raw media or partial products',async()=>{
  let failure=true;const r=mount({discoverySend:c=>{if(!isPreview(c))return suggestionsReply(c.data.keyword);const type=panelType(c);
    if(type===1&&failure)return{status:410001,msg:'旧公开接口错误'};if(type===2)return receipt([...rankFixture(2).slice(0,7),preview(201)]);
    return receipt(type===1?rankFixture(1):[]);},authenticated:true});
  try{await r.start();assert.equal(r.auth.token,'synthetic-local-token');assert.deepEqual(r.navigations,[]);
    assert.match(text(panel(r,1)),/暂不可用/);assert.match(text(panel(r,2)),/暂不可用/);assert.match(text(panel(r,3)),/暂无排行商品/);
    assert.equal(css(r,'rank-preview-card').length,0);const oldRetry=handler(panelCss(r,1,'rank-preview-retry')[0],'onTap');
    failure=false;replay(oldRetry);await tick();assert.equal(panelCss(r,1,'rank-preview-card').length,8);assert.equal(rankReads(r).length,4);
    replay(oldRetry);await tick();assert.equal(rankReads(r).length,4);assert.match(text(panel(r,2)),/暂不可用/);assert.match(text(panel(r,3)),/暂无排行商品/);
    await search(r,'明确文字');assert.equal(searches(r).length,1);assert.equal(css(r,'goods-item').length,1);
  }finally{r.finish();}
});
test('rank image capabilities use preview_image only, remove expired/private aliases without re-fetching, and fence stale image error',async()=>{
  const clock=fakeClock(Date.parse('2030-08-01T00:00:00Z')),expiry=Math.floor(clock.now()/1000)+2;
  let fresh=false;const signed=n=>'/api/assets/17?expires='+n+'&signature='+'a'.repeat(43);
  const rows=()=>[preview(31,{preview_image:signed(fresh?expiry+60:expiry),image:'/static/raw-never.png'}),preview(32,{preview_image:'/api/assets/18'}),
    preview(33,{preview_image:'https://foreign.invalid/api/assets/18?expires='+expiry+'&signature='+'a'.repeat(43)}),
    preview(34,{preview_image:'/api/assets/18?expires='+expiry+'&signature=bad'}),preview(35,{preview_image:'javascript:alert(1)'}),
    preview(36,{preview_image:'https://example.invalid/image.png'}),preview(37,{preview_image:'/static/final.png'})];
  const r=mount({discoverySend:c=>receipt(isPreview(c)&&panelType(c)===1?rows():[])});try{
    await r.start();assert.equal(panelCss(r,1,'rank-preview-image').length,1);const image=panelCss(r,1,'rank-preview-image')[0];
    assert.equal(image.props.src,signed(expiry));assert.equal(panelCss(r,1,'rank-preview-thumbnail').length,2);assert.equal(text(panel(r,1)).includes('raw-never'),false);
    const old=handler(image,'onError');await clock.advance(2001);assert.equal(panelCss(r,1,'rank-preview-image').length,0);assert.equal(rankReads(r).length,3);
    r.hooks.onHide();fresh=true;r.hooks.onShow();await tick();assert.equal(panelCss(r,1,'rank-preview-image')[0].props.src,signed(expiry+60));replay(old);await tick();
    assert.equal(panelCss(r,1,'rank-preview-image').length,1);fire(panelCss(r,1,'rank-preview-image')[0],'onError');await tick();
    assert.equal(panelCss(r,1,'rank-preview-image').length,0);assert.equal(panelCss(r,1,'rank-preview-card').length,7);noDiscoveryWrites(r);
  }finally{r.finish();clock.restore();}
});
test('actual input debounces literal metacharacter suggestions, renders title as text, and taps only exact scoped goods list',async()=>{
  const clock=fakeClock(),r=mount({authenticated:true,discoverySend:c=>isSuggestion(c)?suggestionsReply(c.data.keyword,suggestion(73,'A%_ <b>标签</b>')):receipt([])});
  try{await r.start();await type(r,'A');await clock.advance(120);await type(r,'  a%_  ');await clock.advance(279);
    assert.equal(suggestionReads(r).length,0);await clock.advance(1);assert.deepEqual(suggestionReads(r).map(c=>c.data),[{keyword:'a%_'}]);
    assert.equal(css(r,'suggestion-row').length,1);assert.equal(text(css(r,'suggestion-name')[0]),'A%_ <b>标签</b>');
    assert.ok(!nodes(r.tree,n=>n.tag==='b').length);assert.equal(searches(r).length,0);assert.equal(localHistoryWrites(r).length,0);
    const tap=handler(css(r,'suggestion-row')[0],'onTap');replay(tap);replay(tap);assert.deepEqual(r.navigations,['/pages/goods/list?ids=73']);
    assert.equal(css(r,'suggestion-row').length,1,'render updates next tick');await tick();assert.equal(css(r,'suggestion-row').length,0);
    assert.deepEqual(JSON.parse(r.storage.get(HISTORY)),['本机旧词','另一旧词']);assert.equal(localHistoryWrites(r).length,0);
    assert.equal(searches(r).length,0);assert.equal(suggestionReads(r).length,1);
  }finally{r.finish();clock.restore();}
});
test('draft clear/invalid input and explicit submit racing debounce or in-flight suggestions never create a predictive history write',async()=>{
  const clock=fakeClock(),wait=deferred();let delayed=false;
  const r=mount({discoverySend:c=>isSuggestion(c)?delayed?wait.promise:suggestionsReply(c.data.keyword,suggestion(81,'测试 '+c.data.keyword)):receipt([])});
  try{await r.start();
    for(const invalid of ['',' ','%','bad\u0000word','\nA','x'.repeat(256),'🙂'.repeat(128)]){await type(r,invalid);await clock.advance(500);assert.equal(suggestionReads(r).length,0);assert.equal(css(r,'suggestion-row').length,0);}
    await type(r,'即将提交');await clock.advance(100);fire(css(r,'search-btn')[0]);await tick();await clock.advance(500);
    assert.equal(suggestionReads(r).length,0);assert.equal(searches(r).length,1);assert.equal(localHistoryWrites(r).length,1);
    delayed=true;await type(r,'稍后明确提交');await clock.advance(280);assert.equal(suggestionReads(r).length,1);
    fire(css(r,'search-input')[0],'onConfirm');await tick();wait.resolve(suggestionsReply('稍后明确提交',suggestion(81,'测试 稍后明确提交')));await tick();
    assert.equal(css(r,'suggestion-row').length,0);assert.equal(searches(r).length,2);assert.equal(localHistoryWrites(r).length,2);
    await type(r,'清空前');fire(css(r,'search-input-clear')[0]);await tick();await clock.advance(500);assert.equal(r.c.keyword.value,'');assert.equal(suggestionReads(r).length,1);
  }finally{wait.resolve(suggestionsReply('稍后明确提交'));r.finish();clock.restore();}
});
test('malformed suggestion echo, ID/title, duplicate or oversized list fails closed and never blocks explicit search',async()=>{
  const clock=fakeClock();let mode;
  const r=mount({discoverySend:c=>isSuggestion(c)?mode:receipt([])});try{await r.start();
    for(const make of [
      word=>receipt({keyword:word+'-old',list:[suggestion(1,word)]}),
      word=>suggestionsReply(word,suggestion(0,word)),word=>suggestionsReply(word,suggestion(2147483648,word)),
      word=>suggestionsReply(word,suggestion(1,word),suggestion(1,word)),word=>suggestionsReply(word,suggestion(1,'unrelated')),
      word=>suggestionsReply(word,suggestion(1,word+'\u0000')),word=>suggestionsReply(word,suggestion(1,'x'.repeat(257))),
      word=>suggestionsReply(word,...Array.from({length:11},(_,i)=>suggestion(i+1,word))),
      word=>({status:410001,msg:'公开联想失败'}),word=>({transport:'synthetic offline'}),
    ]){const term='term-'+suggestionReads(r).length;mode=make(term);await type(r,term);await clock.advance(280);
      assert.equal(css(r,'suggestion-row').length,0);assert.match(text(r.tree),/联想暂不可用/);assert.equal(searches(r).length,0);assert.equal(localHistoryWrites(r).length,0);}
    mode=suggestionsReply('term-ok',suggestion(7,'TERM-OK'));await type(r,'term-ok');await clock.advance(280);assert.equal(css(r,'suggestion-row').length,1);
    await search(r,'明确搜索');assert.equal(searches(r).length,1);assert.equal(localHistoryWrites(r).length,1);assert.equal(css(r,'suggestion-row').length,0);
  }finally{r.finish();clock.restore();}
});
test('reversed A→B→A suggestion success/error and stale actual callbacks are fenced by exact draft generation',async()=>{
  const clock=fakeClock(),gates=[deferred(),deferred(),deferred()];let n=0;
  const r=mount({discoverySend:c=>isSuggestion(c)?gates[n++].promise:receipt([])});
  try{await r.start();for(const term of ['A','B','A']){await type(r,term);await clock.advance(280);}
    gates[0].resolve(suggestionsReply('A',suggestion(91,'A old')));gates[1].resolve({transport:'old failure'});await tick();
    assert.equal(css(r,'suggestion-row').length,0);assert.equal(r.c.discovery.suggestionLoading.value,true);assert.equal(r.c.discovery.suggestionError.value,'');
    gates[2].resolve(suggestionsReply('A',suggestion(92,'A current')));await tick();assert.equal(text(css(r,'suggestion-name')[0]),'A current');
    const old=handler(css(r,'suggestion-row')[0],'onTap');await type(r,'B');await tick();replay(old);assert.deepEqual(r.navigations,[]);assert.equal(css(r,'suggestion-row').length,0);noDiscoveryWrites(r);
  }finally{for(const gate of gates)gate.resolve(suggestionsReply('A'));r.finish();clock.restore();}
});
test('late suggestion and rank responses and cached heading callbacks cannot cross hide/show, unload, owner or same-session boundaries',async()=>{
  for(const edge of ['hide','hide-show','unload','owner','same-session']){
    const clock=fakeClock(),rankWait=deferred(),wordWait=deferred();let firstRank=true,firstWord=true;
    const r=mount({authenticated:true,discoverySend:c=>isSuggestion(c)?firstWord?(firstWord=false,wordWait.promise):suggestionsReply(c.data.keyword):
      panelType(c)===1&&firstRank?(firstRank=false,rankWait.promise):receipt(rankFixture(panelType(c)))});
    try{await r.start();const heading=handler(panelCss(r,1,'rank-preview-heading')[0],'onTap');await type(r,'old');await clock.advance(280);await cross(r,edge);
      rankWait.resolve(receipt([preview(999)]));wordWait.resolve(suggestionsReply('old',suggestion(999,'old result')));await tick();replay(heading);
      assert.equal(css(r,'suggestion-row').length,0);assert.equal(text(r.tree).includes('测试商品简介 999'),false);assert.deepEqual(r.navigations,[]);
      assert.equal(searches(r).length,0);assert.equal(localHistoryWrites(r).length,0);
      if(!['hide','unload'].includes(edge))assert.equal(panelCss(r,1,'rank-preview-card').length,8);
    }finally{rankWait.resolve(receipt([]));wordWait.resolve(suggestionsReply('old'));r.finish();clock.restore();}
  }
});
test('H5 hash and document visibility retire discovery without auto-submitting old text and clean listeners',async()=>{
  const clock=fakeClock(),old=new Map(['window','document'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)])),handlers=new Map();
  const location={hash:'#/pages/goods/search',origin:'https://test.invalid'};
  for(const [k,v] of Object.entries({window:{location,addEventListener:(n,f)=>handlers.set(n,f),removeEventListener:n=>handlers.delete(n)},
    document:{visibilityState:'visible',documentElement:{style:{setProperty(){}}},addEventListener:(n,f)=>handlers.set(n,f),removeEventListener:n=>handlers.delete(n)}}))Object.defineProperty(globalThis,k,{configurable:true,value:v});
  const gate=deferred();let first=true;const r=mount({discoverySend:c=>isSuggestion(c)&&first?(first=false,gate.promise):discoveryFixture(c)});
  try{await r.start();await type(r,'old');await clock.advance(280);const heading=handler(panelCss(r,2,'rank-preview-heading')[0],'onTap');
    location.hash='#/pages/goods/list?ids=1';handlers.get('hashchange')();gate.resolve(suggestionsReply('old',suggestion(88,'old result')));await tick();replay(heading);
    assert.equal(css(r,'suggestion-row').length,0);assert.equal(css(r,'rank-preview-card').length,0);assert.deepEqual(r.navigations,[]);
    location.hash='#/pages/goods/search';handlers.get('hashchange')();await tick();assert.equal(css(r,'rank-preview-card').length,24);assert.equal(suggestionReads(r).length,1);
    document.visibilityState='hidden';handlers.get('visibilitychange')();await tick();assert.equal(css(r,'rank-preview-card').length,0);
    document.visibilityState='visible';handlers.get('visibilitychange')();await tick();assert.equal(css(r,'rank-preview-card').length,24);
    assert.equal(suggestionReads(r).length,1);noDiscoveryWrites(r);
  }finally{gate.resolve(suggestionsReply('old'));try{r.finish();assert.equal(handlers.size,0);}finally{for(const[k,d]of old){if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k];}clock.restore();}}
});
