// Actual registered wallet, private balance and independent public recommendation
// SFC plus installed Vue/Pinia and existing real request layers. Native host,
// clock and synthetic network only; no product/media/provider request is real.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vue=require('vue'),pinia=require('pinia');
const {runtime,tick,deferred}=require('./uni-store-runtime.cjs');
const root=path.resolve(__dirname,'..'),V1='/api/v2/user/wallet_recommendations',V2=V1+'/v2',V3=V1+'/v3',V4=V1+'/v4',PUBLIC=V1+'/v5',PRIVATE='/api/v2/user/wallet_overview';
const WALLET='/pages/user/wallet',OLD='/pages/users/user_money/index',BASE='https://cinashop-api.cinagroup.workers.dev';
const at=Date.parse('2031-01-01T08:00:00Z'),copy=x=>JSON.parse(JSON.stringify(x));
const summary=(owner,extra={})=>({version:1,owner_uid:owner,now_money:'10.01',credited_total:'20.02',debited_total:'3.03',balance_enabled:true,recharge_enabled:true,...extra});
const target=(product_id,kind='product',id=product_id,ends_at=null)=>({version:1,product_id,kind,id,ends_at});
const baseCard=(id,extra={})=>({id,title:'推荐商品 '+id,price:'0.10',image_source:'/static/logo.png',image:'/static/logo.png',recommendation_target:target(id),...extra});
const v2Card=(id,extra={})=>({...baseCard(id),brand:null,labels:[],...extra});
const badge=(id,name)=>({id,name});
const textBadge=(id,name)=>({...badge(id,name),style_type:1,icon_source:'',icon:''});
const iconBadge=(id,name,icon_source='',icon=icon_source)=>({...badge(id,name),style_type:2,icon_source,icon});
const v3Card=(id,extra={})=>{const row=v2Card(id,extra);return {...row,labels:Array.isArray(row.labels)?row.labels.map(label=>label&&Object.hasOwn(label,'style_type')?label:{...label,style_type:1,icon_source:'',icon:''}):row.labels};};
const v4Card=(id,extra={})=>({activity_frame:null,...v3Card(id,extra)});
const card=(id,extra={})=>{const row=v4Card(id,extra);return {...row,labels:Array.isArray(row.labels)?row.labels.map(label=>({palette:null,...label})):row.labels};};
const productList=[93,10,88,14,200,53,31,9,81,72,2].map(id=>card(id));
const receipt=(data)=>({data});
const page=(n,list=productList,extra={})=>({version:5,page:n,limit:10,count:list.length,list:list.slice((n-1)*10,n*10),...extra});
const v4Page=(n,list=[v4Card(71)],extra={})=>({version:4,page:n,limit:10,count:list.length,list:list.slice((n-1)*10,n*10),...extra});
const v3Page=(n,list=[v3Card(71)],extra={})=>({version:3,page:n,limit:10,count:list.length,list:list.slice((n-1)*10,n*10),...extra});
const v2Page=(n,list=[v2Card(71)],extra={})=>({version:2,page:n,limit:10,count:list.length,list:list.slice((n-1)*10,n*10),...extra});
const imageTicket=(id,expires=at/1000+20)=>'/api/assets/'+id+'?expires='+expires+'&signature='+'A'.repeat(43);
function compile(file){
 const sfc=require('@vue/compiler-sfc'),dom=require('@vue/compiler-dom'),descriptor=sfc.parse(fs.readFileSync(file,'utf8'),{filename:file}).descriptor;
 return new Function('Vue',dom.compile(descriptor.template.content,{mode:'function',prefixIdentifiers:true,cacheHandlers:true,bindingMetadata:sfc.compileScript(descriptor,{id:'wallet-recommendations-mounted'}).bindings,
 isCustomElement:tag=>['view','text','image','picker','input','scroll-view','swiper','swiper-item','navigator'].includes(tag)}).code)(vue);
}
function nodes(n,predicate){const result=[];function visit(v){if(predicate(v))result.push(v);for(const c of v.children??[])visit(c);}visit(n);return result;}
const css=(r,cls)=>nodes(r.tree,n=>String(n.props?.class??'').split(' ').includes(cls));
const text=n=>n?.tag==='#comment'?'':(n?.text??'')+(n?.children??[]).map(text).join('');
function handler(n,e='onTap'){const h=n?.props?.[e];assert.ok(h,'missing actual host '+e);return h;}
function replay(h,e={stopPropagation(){}}){for(const fn of Array.isArray(h)?h:[h])fn(e);}
const tap=n=>replay(handler(n));
const titles=r=>css(r,'wallet-recommend-product').map(text);
const urls=r=>css(r,'wallet-recommend-image').map(n=>n.props.src);
const requests=r=>r.publicIO.map(c=>c.data);
const refresh=r=>tap(css(r,'wallet-recommend-refresh')[0]),retry=r=>tap(css(r,'wallet-recommend-retry')[0]),more=r=>tap(css(r,'wallet-recommend-more')[0]);
function clock(start=at){
 const real={now:Date.now,set:global.setTimeout,clear:global.clearTimeout};let now=start,id=0;const timers=new Map();
 Date.now=()=>now;global.setTimeout=(fn,delay=0,...args)=>{const key=++id;timers.set(key,{fn,due:now+Number(delay),args});return key;};global.clearTimeout=key=>timers.delete(key);
 return{timers,jump(ms){now+=ms;for(const [key,t] of [...timers])if(t.due<=now&&timers.delete(key))t.fn(...t.args);},restore(){Date.now=real.now;global.setTimeout=real.set;global.clearTimeout=real.clear;}};
}
function browser(hash='#'+WALLET){
 const desc={window:Object.getOwnPropertyDescriptor(globalThis,'window'),document:Object.getOwnPropertyDescriptor(globalThis,'document')};
 const listeners=()=>{const m=new Map();return{m,add:(n,fn)=>{if(!m.has(n))m.set(n,new Set());m.get(n).add(fn);},remove:(n,fn)=>{const g=m.get(n);g?.delete(fn);if(!g?.size)m.delete(n);},fire:(n,...args)=>{for(const fn of [...(m.get(n)??[])])fn(...args);}}};
 const w=listeners(),d=listeners();Object.defineProperty(globalThis,'window',{configurable:true,value:{location:{hash},addEventListener:w.add,removeEventListener:w.remove}});
 Object.defineProperty(globalThis,'document',{configurable:true,value:{visibilityState:'visible',documentElement:{style:{setProperty(){}}},addEventListener:d.add,removeEventListener:d.remove}});
 return{w,d,hash(value){window.location.hash=value;w.fire('hashchange');},hide(value=true){document.visibilityState=value?'hidden':'visible';d.fire('visibilitychange');},
 restore(){for(const [k,v] of Object.entries(desc)){if(v)Object.defineProperty(globalThis,k,v);else delete globalThis[k];}}};
}
function mount(options={}){
 const privateIO=[],publicIO=[],v1IO=[],v2IO=[],v3IO=[],v4IO=[],writes=[],providers=[],nav=[],platform=options.platform??'H5',storage=options.storage??new Map();
 const r=runtime({component:'components/diy/DiyLiveBroadcastCard.vue',platform,authenticated:options.authenticated??true,storage,send:call=>{
  const c={url:call.url,method:call.method,data:copy(call.data??{}),header:copy(call.header??{}),withCredentials:call.withCredentials};
  if(call.url.endsWith(PUBLIC)){publicIO.push(c);return options.public?.(call,r)??receipt(page(call.data.page,options.products??productList));}
  if(call.url.endsWith(V4)){v4IO.push(c);return options.v4?.(call,r)??receipt(v4Page(call.data.page,[v4Card(71,{activity_frame:null,labels:[iconBadge(72,'旧图标','/static/logo.png')]})]));}
  if(call.url.endsWith(V3)){v3IO.push(c);return options.v3?.(call,r)??receipt(v3Page(call.data.page,[v3Card(71,{brand:badge(70,'旧公开品牌'),labels:[iconBadge(72,'旧图标','/static/logo.png')]})]));}
  if(call.url.endsWith(V2)){v2IO.push(c);return options.v2?.(call,r)??receipt(v2Page(call.data.page,[v2Card(71,{brand:badge(70,'旧公开品牌'),labels:[badge(72,'旧文字标签')]})]));}
  if(call.url.endsWith(V1)){v1IO.push(c);return options.v1?.(call,r)??receipt({version:1,page:call.data.page,limit:10,count:1,list:call.data.page===1?[baseCard(71)]:[]});}
  if(call.url.endsWith(PRIVATE)){privateIO.push(c);return options.private?.(call,r)??receipt(summary(r.auth.uid));}
  assert.fail('Wallet recommendations must not call other endpoint: '+call.url);
 }});
 const set=r.uni.setStorageSync,remove=r.uni.removeStorageSync;
 r.uni.setStorageSync=(key,value)=>{writes.push({key,value});return set(key,value);};
 r.uni.removeStorageSync=key=>{writes.push({key});return remove(key);};
 for(const name of ['requestPayment','getProvider','login','getLocation','requestSubscribeMessage','navigateToMiniProgram','share','openSetting','getUserInfo','addToCart','requestPayment','setClipboardData','webView','openLocation'])r.uni[name]=(...args)=>{providers.push({name,args});assert.fail('Wallet recommendation cannot call '+name);};
 const oldNavigate=r.uni.navigateTo;r.uni.navigateTo=opts=>{nav.push(opts);if(options.nav)options.nav(opts,r);else oldNavigate(opts);};
 const componentFile=path.join(root,'src/pages/user/wallet.vue');
 for(const file of ['ThemePage.vue','WalletRecommendations.vue']){
  const p=path.join(root,'src/components',file);r.load(p).default.render=compile(p);
 }
 const component=r.load(componentFile).default;component.render=compile(componentFile);
 const node=tag=>({tag,props:{},children:[],parent:null,text:''});
 const renderer=vue.createRenderer({
  createElement:node,createText:value=>({...node('#text'),text:value}),createComment:value=>({...node('#comment'),text:value}),setText(n,v){n.text=v;},
  setElementText(n,v){n.text=v;for(const c of n.children)c.parent=null;n.children=[];},parentNode:n=>n?.parent??null,
  nextSibling(n){if(!n?.parent)return null;return n.parent.children[n.parent.children.indexOf(n)+1]??null;},
  patchProp:(n,k,_old,v)=>{n.props[k]=v;},insert(n,p,anchor=null){if(n.parent)n.parent.children=n.parent.children.filter(c=>c!==n);n.parent=p;const i=anchor?p.children.indexOf(anchor):-1;if(i<0)p.children.push(n);else p.children.splice(i,0,n);},
  remove(n){if(n?.parent){n.parent.children=n.parent.children.filter(c=>c!==n);n.parent=null;}}
 });
 const app=renderer.createApp({render:()=>vue.h(component)}),warnings=[],errors=[];
 app.use(pinia.getActivePinia());app.component('DiySuspendedNavigation',vue.defineComponent({name:'AdjacentSuspendedNavigation',setup:()=>()=>vue.h('view',{'data-floating-nav':true})}));
 app.config.warnHandler=m=>warnings.push(m);app.config.errorHandler=e=>errors.push(e);
 const tree=node('root');app.mount(tree);let alive=true;
 function unmount(){if(alive){alive=false;r.hooks.onUnload?.();app.unmount();}}
 return{...r,tree,publicIO,privateIO,v1IO,v2IO,v3IO,v4IO,writes,providers,nav,unmount,async start(query={}){await r.start(query);},
  finish(){try{
   assert.deepEqual(warnings,[]);assert.deepEqual(errors.map(String),[]);assert.deepEqual(providers,[]);
   assert.equal(r.calls.length,publicIO.length+v1IO.length+v2IO.length+v3IO.length+v4IO.length+privateIO.length,'no unadmitted per-card, enrichment or mutation endpoint');
   for(const c of publicIO){assert.equal(c.url,(platform==='H5'?'':BASE)+PUBLIC);assert.equal(c.method,'GET');assert.deepEqual(Object.keys(c.data).sort(),['limit','page']);assert.equal(c.data.limit,10);
    assert.ok(Number.isSafeInteger(c.data.page)&&c.data.page>=1&&c.data.page<=1000);assert.equal(c.header['Authori-zation'],undefined);assert.equal(c.header.Authorization,undefined);
    assert.equal(c.header['Form-type'],platform==='H5'?'h5':platform==='MP-WEIXIN'?'routine':'app');assert.notEqual(c.withCredentials,true);}
   assert.equal(v1IO.length,options.allowV1?1:0,'mounted v5 consumer never falls back to v1');
   for(const c of v1IO){assert.equal(c.url,(platform==='H5'?'':BASE)+V1);assert.equal(c.method,'GET');assert.deepEqual(c.data,{page:1,limit:10});assert.equal(c.header['Authori-zation'],undefined);assert.notEqual(c.withCredentials,true);}
   assert.equal(v2IO.length,options.allowV2?1:0,'mounted v5 consumer never falls back to v2');
   for(const c of v2IO){assert.equal(c.url,(platform==='H5'?'':BASE)+V2);assert.equal(c.method,'GET');assert.deepEqual(c.data,{page:1,limit:10});assert.equal(c.header['Authori-zation'],undefined);assert.notEqual(c.withCredentials,true);}
   assert.equal(v3IO.length,options.allowV3?1:0,'mounted v5 consumer never falls back to v3');
   for(const c of v3IO){assert.equal(c.url,(platform==='H5'?'':BASE)+V3);assert.equal(c.method,'GET');assert.deepEqual(c.data,{page:1,limit:10});assert.equal(c.header['Authori-zation'],undefined);assert.equal(c.header.Authorization,undefined);assert.notEqual(c.withCredentials,true);}
   assert.equal(v4IO.length,options.allowV4?1:0,'mounted v5 consumer never falls back to v4');
   for(const c of v4IO){assert.equal(c.url,(platform==='H5'?'':BASE)+V4);assert.equal(c.method,'GET');assert.deepEqual(c.data,{page:1,limit:10});assert.equal(c.header['Authori-zation'],undefined);assert.equal(c.header.Authorization,undefined);assert.notEqual(c.withCredentials,true);}
   for(const c of privateIO){assert.equal(c.url,(platform==='H5'?'':BASE)+PRIVATE);assert.equal(c.method,'GET');assert.deepEqual(c.data,{});assert.match(c.header['Authori-zation'],/^Bearer /u);}
   assert.ok(writes.every(w=>['uni_token','uni_uid'].includes(w.key)),JSON.stringify(writes));assert.ok([...r.storage.keys()].every(k=>['uni_token','uni_uid'].includes(k)));
  }finally{unmount();r.stop();}}
 };
}
test('guest wallet renders the public recommended cards with exact cents and no private summary; explicit login remains separate',async()=>{
 const r=mount({authenticated:false,products:[card(11,{title:'<b>测试公开商品</b>',price:'9999999999.01'})]});
 try{await r.start({uid:'999'});assert.deepEqual(r.privateIO,[]);assert.deepEqual(requests(r),[{page:1,limit:10}]);assert.match(text(r.tree),/登录后查看我的账户余额/u);
  assert.deepEqual(titles(r),['<b>测试公开商品</b>']);assert.equal(text(css(r,'wallet-recommend-price')[0]),'¥9999999999.01');assert.match(text(r.tree),/展示价格以商品详情为准/u);assert.equal(nodes(r.tree,n=>n.tag==='b').length,0);
  assert.equal(css(r,'wallet-recommend-more').length,0);assert.match(text(r.tree),/没有更多推荐了/u);assert.deepEqual(r.navigations,[]);
  tap(css(r,'wallet-login')[0]);assert.deepEqual(r.navigations,['/pages/auth/login']);assert.equal(r.publicIO.length,1);
 }finally{r.finish();}
});
test('signed wallet privately reads exact balances and independently reads the same anonymous catalogue, no owner or offer fields',async()=>{
 const r=mount({products:[card(93,{price:'0.00'}),card(12,{price:'123.40'})]});
 try{await r.start({owner_uid:999,id:22});assert.equal(r.privateIO.length,1);assert.equal(r.privateIO[0].header['Authori-zation'],'Bearer synthetic-local-token');
  assert.deepEqual(requests(r),[{page:1,limit:10}]);assert.equal(text(css(r,'wallet-balance-amount')[0]),'¥10.01');assert.deepEqual(css(r,'wallet-recommend-price').map(text),['¥0.00','¥123.40']);
  assert.equal(css(r,'wallet-recharge').length,1);assert.equal(css(r,'wallet-debit').length,1);assert.equal(css(r,'wallet-activity').length,3);
  assert.deepEqual(r.navigations,[]);
 }finally{r.finish();}
});
test('private summary failure or held read cannot suppress public cards; private retry does not restart public feed',async()=>{
 const wait=deferred();let fail=true;const r=mount({products:[card(22)],private:()=>fail?wait.promise:receipt(summary(11))});
 try{await r.start();assert.equal(css(r,'wallet-balance-amount').length,0);assert.deepEqual(titles(r),['推荐商品 22']);assert.equal(r.publicIO.length,1);
  wait.resolve({transport:'offline'});await tick();assert.match(text(r.tree),/账户余额读取失败/u);assert.deepEqual(titles(r),['推荐商品 22']);
  fail=false;tap(css(r,'wallet-retry')[0]);await tick();assert.equal(text(css(r,'wallet-balance-amount')[0]),'¥10.01');assert.equal(r.publicIO.length,1);assert.equal(r.privateIO.length,2);
 }finally{wait.resolve({transport:'retired'});r.finish();}
});
test('public failure, held read, retry and honest empty are independent of current signed summary and login',async()=>{
 const wait=deferred();let mode='held';const r=mount({public:c=>mode==='held'?wait.promise:mode==='empty'?receipt(page(c.data.page,[])):receipt(page(c.data.page,[card(71)]))});
 try{await r.start();assert.equal(text(css(r,'wallet-balance-amount')[0]),'¥10.01');assert.match(text(r.tree),/正在读取推荐商品/u);assert.equal(css(r,'wallet-recommend-card').length,0);
  wait.resolve({status:410000});await tick();assert.match(text(r.tree),/推荐商品读取失败/u);assert.equal(r.auth.uid,11);assert.equal(r.auth.token,'synthetic-local-token');assert.equal(css(r,'wallet-recharge').length,1);assert.deepEqual(r.navigations,[]);
  mode='empty';retry(r);await tick();assert.match(text(r.tree),/暂无推荐商品/u);assert.equal(r.privateIO.length,1);assert.equal(css(r,'wallet-recommend-more').length,0);
  mode='ok';refresh(r);await tick();assert.deepEqual(titles(r),['推荐商品 71']);assert.equal(r.privateIO.length,1);
 }finally{wait.resolve({transport:'retired'});r.finish();}
});
test('actual 10+1 pagination preserves authoritative order and row host identity, count exact, one load per explicit action and reach-bottom',async()=>{
 const r=mount();
 try{await r.start();assert.equal(css(r,'wallet-recommend-card').length,10);assert.deepEqual(titles(r),productList.slice(0,10).map(v=>v.title));
  const first=css(r,'wallet-recommend-card')[0],old=handler(css(r,'wallet-recommend-more')[0]);replay(old);replay(old);r.hooks.onReachBottom();await tick();
  assert.deepEqual(titles(r),productList.map(v=>v.title));assert.strictEqual(css(r,'wallet-recommend-card')[0],first);assert.equal(css(r,'wallet-recommend-more').length,0);
  replay(old);r.hooks.onReachBottom();await tick();assert.deepEqual(requests(r),[{page:1,limit:10},{page:2,limit:10}]);assert.match(text(r.tree),/没有更多推荐了/u);
  assert.equal(r.privateIO.length,1);assert.deepEqual(r.navigations,[]);
 }finally{r.finish();}
});
test('native reach-bottom alone extends the next canonical page; exact count prevents extra request after full final page',async()=>{
 const rows=Array.from({length:20},(_,i)=>card(200-i)),r=mount({products:rows,authenticated:false});
 try{await r.start();r.hooks.onReachBottom();r.hooks.onReachBottom();await tick();assert.equal(css(r,'wallet-recommend-card').length,20);
  assert.equal(css(r,'wallet-recommend-more').length,0);r.hooks.onReachBottom();await tick();assert.deepEqual(requests(r),[{page:1,limit:10},{page:2,limit:10}]);assert.deepEqual(r.privateIO,[]);
 }finally{r.finish();}
});
test('append transport or structural failure retains previous public rows and exact next-page retry only, never reloads private balance',async()=>{
 let mode='network';const r=mount({public:c=>c.data.page===2&&mode!=='ok'?mode==='network'?{transport:'offline'}:receipt(page(2,productList,{page:1})):undefined});
 try{await r.start();const first=css(r,'wallet-recommend-card')[0];more(r);await tick();assert.equal(css(r,'wallet-recommend-card').length,10);assert.match(text(r.tree),/已显示上次读取的商品/u);assert.strictEqual(css(r,'wallet-recommend-card')[0],first);
  r.hooks.onReachBottom();await tick();assert.equal(r.publicIO.length,2);mode='malformed';retry(r);await tick();assert.equal(css(r,'wallet-recommend-card').length,10);
  mode='ok';const retryOld=handler(css(r,'wallet-recommend-retry')[0]);replay(retryOld);replay(retryOld);await tick();assert.equal(css(r,'wallet-recommend-card').length,11);
  assert.deepEqual(requests(r).map(v=>v.page),[1,2,2,2]);assert.equal(r.privateIO.length,1);
 }finally{r.finish();}
});
for(const edge of ['count','duplicate'])test('changed public catalogue '+edge+' across pages fails closed and restarts only by explicit refresh',async()=>{
 let bad=true;const r=mount({public:c=>bad&&c.data.page===2?receipt(edge==='count'?page(2,productList,{count:10,list:[]}):page(2,productList,{list:[card(productList[0].id)]})):undefined});
 try{await r.start();const stale=handler(css(r,'wallet-recommend-open')[0]);more(r);await tick();assert.equal(css(r,'wallet-recommend-card').length,0);assert.match(text(r.tree),/推荐商品已变化/u);
  assert.equal(css(r,'wallet-recommend-more').length,0);replay(stale);r.hooks.onReachBottom();await tick();assert.equal(r.publicIO.length,2);assert.deepEqual(r.navigations,[]);
  bad=false;retry(r);await tick();assert.equal(css(r,'wallet-recommend-card').length,10);assert.deepEqual(requests(r).map(v=>v.page),[1,2,1]);assert.equal(r.privateIO.length,1);
 }finally{r.finish();}
});
test('strict public version/page/count/card/title/exact cents/duplicates/extra private fields fail closed, then retry real page',async()=>{
 const variants={version:d=>d.version=1,page:d=>d.page=2,limit:d=>d.limit=15,count:d=>d.count=-1,countText:d=>d.count='11',short:d=>d.list.pop(),sparse:d=>delete d.list[0],
 owner:d=>d.owner_uid=22,global:d=>d.phone='not admitted',duplicate:d=>d.list[1].id=d.list[0].id,private:d=>d.list[0].uid=11,offer:d=>d.list[0].vip_price='0.01',
 id:d=>d.list[0].id=0,idText:d=>d.list[0].id='93',title:d=>d.list[0].title=' x ',controls:d=>d.list[0].title='x\u0000',empty:d=>d.list[0].title='',long:d=>d.list[0].title='a'.repeat(257),
 number:d=>d.list[0].price=0.1,precision:d=>d.list[0].price='0.100',leading:d=>d.list[0].price='01.00',negative:d=>d.list[0].price='-0.01',newline:d=>d.list[0].price='0.10\n',overflow:d=>d.list[0].price='10000000000.00',
 media:d=>d.list[0].image_source=42};
 let variant;const r=mount({public:c=>{const d=copy(page(c.data.page));variants[variant]?.(d);return receipt(d);}});
 try{for(const name of Object.keys(variants)){variant=name;if(!r.publicIO.length)await r.start();else retry(r);await tick();assert.equal(css(r,'wallet-recommend-card').length,0,name);assert.match(text(r.tree),/推荐商品读取失败/u,name);assert.equal(css(r,'wallet-recharge').length,1);}
  variant=undefined;retry(r);await tick();assert.equal(css(r,'wallet-recommend-card').length,10);assert.equal(r.privateIO.length,1);
 }finally{r.finish();}
});
for(const [kind,id,ends,expected] of [
 ['product',70,null,'/pages/goods/detail?id=70'],
 ['presale',70,null,'/pages/activity/presaleDetail?id=70'],
 ['seckill',701,'2032-01-01T00:00:00.000Z','/pages/activity/seckillDetail?id=701'],
 ['bargain',702,null,'/pages/activity/bargainDetail?id=702'],
 ['combination',703,'2032-01-01T00:00:00.000Z','/pages/activity/detail?id=703']])
test('only the explicit versioned '+kind+' target opens its exact registered identifier (no product-ID fallback for activities)',async()=>{
 const time=clock(),r=mount({products:[card(70,{recommendation_target:target(70,kind,id,ends)})],authenticated:false});
 try{await r.start();assert.equal(css(r,'wallet-recommend-open').length,1);assert.deepEqual(r.navigations,[]);const h=handler(css(r,'wallet-recommend-open')[0]);replay(h);replay(h);
  assert.deepEqual(r.navigations,[expected]);assert.equal(r.publicIO.length,1);assert.deepEqual(r.privateIO,[]);
  const registry=r.load(path.join(root,'src/config/navigation.ts'));assert.ok(registry.REGISTERED_PAGE_ROUTES.has(expected.split('?')[0]));
 }finally{r.finish();time.restore();}
});
test('unavailable, malformed, mismatched, unknown, stale and missing-target shapes never navigate or guess another route',async()=>{
 const time=clock(),bad=[target(1,'unavailable',null),target(2,'seckill',2,null),target(3,'product',9),target(4,'presale',4,'2032-01-01T00:00:00.000Z'),
  target(500,'bargain',5),target(6,'unknown',6),{...target(7),version:2},null,{...target(9),phone:'private'},target(10,'combination',55,'2030-01-01T00:00:00.000Z'),
  target(11,'bargain',56,'2032-02-30T00:00:00.000Z')];
 const r=mount({products:bad.map((v,i)=>card(i+1,{recommendation_target:v}))});
 try{await r.start();more(r);await tick();assert.equal(css(r,'wallet-recommend-card').length,11);assert.equal(css(r,'wallet-recommend-open').length,0);assert.equal(css(r,'wallet-recommend-unavailable').length,11);
  assert.deepEqual(r.navigations,[]);assert.match(text(r.tree),/活动已结束/u);assert.match(text(r.tree),/商品链接暂不可用/u);
 }finally{r.finish();time.restore();}
});
test('media admits exact matched public raster or canonical signed preview, withholds raw aliases, wrong ID, credentials, unsafe paths and expired tickets',async()=>{
 const time=clock(),valid=[card(1,{image_source:'/api/assets/7',image:imageTicket(7)}),card(2,{image_source:'https://static.example.test/catalog/p.png',image:'https://static.example.test/catalog/p.png'}),
  card(3,{image_source:'/uploads/item.png',image:'/uploads/item.png'})];
 const pairs=[['/api/assets/7','/api/assets/7'],['/api/assets/7',imageTicket(8)],['https://other.test/api/assets/7',imageTicket(7)],
  ['https://user@host.test/a.png','https://user@host.test/a.png'],['//host.test/a.png','//host.test/a.png'],['/static/../api/assets/7','/static/../api/assets/7'],
  ['/static/a.png','/static/b.png'],['/api/assets/7',imageTicket(7,at/1000)],['/api/assets/7',imageTicket(7)+'&expires=4']];
 const r=mount({products:[...valid,...pairs.map(([image_source,image],i)=>card(i+4,{image_source,image}))]});
 try{await r.start();more(r);await tick();assert.deepEqual(urls(r),[imageTicket(7),'https://static.example.test/catalog/p.png','/uploads/item.png']);assert.equal(css(r,'wallet-recommend-placeholder').length,pairs.length);assert.match(text(r.tree),/图片已过期/u);assert.equal(css(r,'wallet-recommend-open').length,valid.length+pairs.length);}
 finally{r.finish();time.restore();}
});
for(const platform of ['MP-WEIXIN','APP-PLUS'])test('actual '+platform+' public feed safely renders canonical signed and static images without browser URL global',async()=>{
 const time=clock(),r=mount({platform,authenticated:false,products:[card(1,{image_source:'/api/assets/7',image:imageTicket(7)}),card(2,{image_source:'/uploads/p.png',image:'/uploads/p.png'}),card(3)]});const saved=global.URL;
 try{global.URL=undefined;await r.start();assert.deepEqual(urls(r),[BASE+imageTicket(7),BASE+'/uploads/p.png','/static/logo.png']);assert.deepEqual(r.privateIO,[]);tap(css(r,'wallet-recommend-open')[0]);assert.deepEqual(r.navigations,['/pages/goods/detail?id=1']);}
 finally{global.URL=saved;r.finish();time.restore();}
});
test('media and activity expiry remove exact host at deadline without a network read; stale cached click cannot navigate expired target',async()=>{
 const time=clock(),r=mount({products:[card(1,{image_source:'/api/assets/7',image:imageTicket(7,at/1000+1),recommendation_target:target(1,'seckill',71,new Date(at+2000).toISOString())}),card(2)]});
 try{await r.start();const old=handler(css(r,'wallet-recommend-open')[0]);assert.equal(css(r,'wallet-recommend-image').length,2);time.jump(1000);await tick();assert.equal(css(r,'wallet-recommend-image').length,1);
  assert.match(text(r.tree),/图片已过期/u);assert.equal(css(r,'wallet-recommend-open').length,2);time.jump(1000);replay(old);await tick();assert.equal(css(r,'wallet-recommend-open').length,1);
  assert.match(text(r.tree),/活动已结束/u);assert.deepEqual(r.navigations,[]);assert.equal(r.publicIO.length,1);assert.equal(r.privateIO.length,1);
 }finally{r.finish();time.restore();}
});
test('per-card image failure is localized even for duplicated sources; stale image and product callbacks from refresh cannot affect new row identity',async()=>{
 const r=mount({products:[card(1),card(2)]});
 try{await r.start();const error=handler(css(r,'wallet-recommend-image')[0],'onError'),open=handler(css(r,'wallet-recommend-open')[0]);replay(error);await tick();
  assert.equal(css(r,'wallet-recommend-image').length,1);assert.equal(css(r,'wallet-recommend-placeholder').length,1);refresh(r);await tick();
  replay(error);replay(open);await tick();assert.equal(css(r,'wallet-recommend-image').length,2);assert.deepEqual(r.navigations,[]);
  tap(css(r,'wallet-recommend-open')[0]);assert.deepEqual(r.navigations,['/pages/goods/detail?id=1']);
 }finally{r.finish();}
});
for(const edge of ['hide','hide-show','unload','logout','owner','owner-ABA','renew'])test('late public append and old rendered callbacks retire across '+edge+' without mixing page identity',async()=>{
 const wait=deferred();let held=false;const r=mount({public:c=>c.data.page===2&&!held?(held=true,wait.promise):undefined});
 try{await r.start();const stale=[handler(css(r,'wallet-recommend-more')[0]),handler(css(r,'wallet-recommend-refresh')[0]),handler(css(r,'wallet-recommend-open')[0]),handler(css(r,'wallet-recommend-image')[0],'onError')];more(r);await tick();
  if(edge==='hide')r.hooks.onHide();else if(edge==='hide-show'){r.hooks.onHide();r.hooks.onShow();}else if(edge==='unload')r.unmount();else if(edge==='logout')r.auth.clear();
  else if(edge==='owner')r.auth.setLogin('second-synthetic-token',22);else if(edge==='owner-ABA'){r.auth.setLogin('second-synthetic-token',22);await tick();r.auth.setLogin('synthetic-local-token',11);}else r.auth.setLogin(r.auth.token,11);
  await tick();const before=r.publicIO.length;wait.resolve(receipt(page(2,productList,{list:[card(999)]})));for(const h of stale)replay(h);await tick();
  assert.equal(r.publicIO.length,before);assert.ok(!titles(r).includes('推荐商品 999'));assert.deepEqual(r.navigations,[]);
  if(['hide','unload'].includes(edge))assert.equal(css(r,'wallet-recommend-card').length,0);else assert.equal(css(r,'wallet-recommend-card').length,10);
  if(edge==='logout')assert.equal(css(r,'wallet-balance-amount').length,0);
 }finally{wait.resolve({transport:'retired'});r.finish();}
});
test('guest actor login starts one fresh anonymous scope and raw storage change before event fences cached action; no same-actor focus duplicate',async()=>{
 const dom=browser(),r=mount({authenticated:false});
 try{await r.start();const guest=handler(css(r,'wallet-recommend-open')[0]);r.auth.setLogin('signin-synthetic',22);await tick();replay(guest);await tick();
  assert.equal(r.publicIO.length,2);assert.equal(r.privateIO.length,1);assert.equal(r.auth.uid,22);assert.deepEqual(r.navigations,[]);
  dom.w.fire('focus');await tick();assert.equal(r.publicIO.length,2);
  const old=handler(css(r,'wallet-recommend-open')[0]);r.storage.set('uni_token','external-synthetic');r.storage.set('uni_uid',33);replay(old);assert.deepEqual(r.navigations,[]);
  dom.w.fire('storage');await tick();assert.equal(r.auth.uid,33);assert.equal(r.publicIO.length,3);assert.equal(css(r,'wallet-recommend-card').length,10);replay(old);assert.deepEqual(r.navigations,[]);
 }finally{r.finish();assert.equal(dom.w.m.size,0);assert.equal(dom.d.m.size,0);dom.restore();}
});
test('hash and document boundaries retire old public page even before native event; current legacy wallet alias rereads only public page1',async()=>{
 const dom=browser(),r=mount({authenticated:false});
 try{await r.start();const stale=handler(css(r,'wallet-recommend-open')[0]);window.location.hash='#/pages/user/balanceLogs';replay(stale);assert.deepEqual(r.navigations,[]);
  dom.w.fire('hashchange');await tick();assert.equal(css(r,'wallet-recommend-card').length,0);assert.equal(r.publicIO.length,1);
  dom.hash('#'+OLD+'?uid=999');await tick();assert.equal(r.publicIO.length,2);assert.equal(css(r,'wallet-recommend-card').length,10);
  const hidden=handler(css(r,'wallet-recommend-open')[0]);document.visibilityState='hidden';replay(hidden);assert.deepEqual(r.navigations,[]);dom.d.fire('visibilitychange');await tick();assert.equal(css(r,'wallet-recommend-card').length,0);
  dom.hide(false);await tick();assert.equal(r.publicIO.length,3);assert.deepEqual(requests(r).map(c=>c.page),[1,1,1]);replay(stale);replay(hidden);assert.deepEqual(r.navigations,[]);
  r.hooks.onHide();assert.equal(dom.w.m.size,0);assert.equal(dom.d.m.size,0);
 }finally{r.finish();dom.restore();}
});
test('queued H5 hash/document ABA invalidates old anonymous response even if latest raw snapshot equals original',async()=>{
 for(const boundary of ['hash','document']){
  const dom=browser(),a=deferred(),b=deferred();let calls=0;const r=mount({authenticated:false,public:()=>++calls===1?a.promise:b.promise});
  try{await r.start();if(boundary==='hash'){window.location.hash='#/pages/user/index';window.location.hash='#'+WALLET;dom.w.fire('hashchange');}
   else{document.visibilityState='hidden';document.visibilityState='visible';dom.d.fire('visibilitychange');}
   await tick();assert.equal(r.publicIO.length,2);a.resolve(receipt(page(1,[card(999)])));await tick();assert.equal(css(r,'wallet-recommend-card').length,0);
   b.resolve(receipt(page(1,[card(22)])));await tick();assert.deepEqual(titles(r),['推荐商品 22']);assert.deepEqual(r.navigations,[]);
  }finally{a.resolve({transport:'retired'});b.resolve({transport:'retired'});r.finish();dom.restore();}
 }
});
test('bounded public admission timeout does not block independent private summary; late success cannot replace explicit retry',async()=>{
 const time=clock(),old=deferred(),fresh=deferred();let calls=0;const r=mount({public:()=>++calls===1?old.promise:fresh.promise});
 try{await r.start();assert.equal(text(css(r,'wallet-balance-amount')[0]),'¥10.01');time.jump(12000);await tick();assert.match(text(r.tree),/推荐商品读取超时/u);retry(r);await tick();
  old.resolve(receipt(page(1,[card(999)])));await tick();assert.equal(css(r,'wallet-recommend-card').length,0);fresh.resolve(receipt(page(1,[card(77)])));await tick();
  assert.deepEqual(titles(r),['推荐商品 77']);assert.equal(r.privateIO.length,1);assert.equal(r.publicIO.length,2);
 }finally{old.resolve({transport:'retired'});fresh.resolve({transport:'retired'});r.finish();time.restore();}
});
test('navigation failure only allows explicit current-row retry; old failure cannot unlock or toast over replaced scope',async()=>{
 const r=mount({products:[card(1)],nav:()=>{}});
 try{await r.start();tap(css(r,'wallet-recommend-open')[0]);assert.equal(r.nav.length,1);r.nav[0].fail();await tick();assert.match(r.toasts.at(-1).title,/商品详情打开失败/u);tap(css(r,'wallet-recommend-open')[0]);assert.equal(r.nav.length,2);
  r.hooks.onHide();r.hooks.onShow();await tick();const toasts=r.toasts.length;tap(css(r,'wallet-recommend-open')[0]);assert.equal(r.nav.length,3);r.nav[1].fail();await tick();assert.equal(r.toasts.length,toasts);
  tap(css(r,'wallet-recommend-open')[0]);assert.equal(r.nav.length,3);
 }finally{r.finish();}
});
test('exact 256 Unicode code-point catalogue title admitted; API page cap and count consistency enforced without extra network reads',async()=>{
 const title='😀'.repeat(256),r=mount({authenticated:false,products:[card(1,{title})]});
 try{await r.start();assert.deepEqual(titles(r),[title]);const api=r.load(path.join(root,'src/api/walletRecommendations.ts'));
  await assert.rejects(api.apiWalletRecommendations(0),/响应无效/u);await assert.rejects(api.apiWalletRecommendations(1001),/响应无效/u);assert.equal(r.publicIO.length,1);
  const last=api.decodeWalletRecommendations({version:1,page:1000,limit:10,count:9991,list:[baseCard(12)]},1000);assert.equal(last.list[0].id,12);
  assert.throws(()=>api.decodeWalletRecommendations({version:1,page:1000,limit:10,count:9992,list:[baseCard(12)]},1000),/响应无效/u);
 }finally{r.finish();}
});
test('actual native recycled event dispatch with prior dataset cannot reuse a fresh card or load control lease',async()=>{
 const r=mount({platform:'MP-WEIXIN',authenticated:false});
 try{await r.start();const oldCard=css(r,'wallet-recommend-open')[0].props['data-recommend-lease'],oldAction=css(r,'wallet-recommend-more')[0].props['data-recommend-lease'];
  refresh(r);await tick();const newCard=css(r,'wallet-recommend-open')[0],newMore=css(r,'wallet-recommend-more')[0],newImage=css(r,'wallet-recommend-image')[0];
  assert.notEqual(newCard.props['data-recommend-lease'],oldCard);assert.notEqual(newMore.props['data-recommend-lease'],oldAction);
  const native=lease=>({currentTarget:{dataset:{recommendLease:lease}},stopPropagation(){}});
  replay(handler(newCard),native(oldCard));replay(handler(newImage,'onError'),native(oldCard));replay(handler(newMore),native(oldAction));await tick();
  assert.deepEqual(r.navigations,[]);assert.equal(r.publicIO.length,2);assert.equal(css(r,'wallet-recommend-image').length,10);
  replay(handler(newCard),native(newCard.props['data-recommend-lease']));assert.deepEqual(r.navigations,['/pages/goods/detail?id='+productList[0].id]);
 }finally{r.finish();}
});

// D285 explicitly selects v2 on the actual registered wallet; the v1
// endpoint/decoder remains a separate exact compatibility contract.
const brands=r=>css(r,'wallet-recommend-brand').map(text);
const labels=r=>css(r,'wallet-recommend-label').map(text);
const decorated=(id,brandName='品牌 '+id,labelNames=['标签 '+id])=>card(id,{brand:brandName===null?null:badge(id,brandName),labels:labelNames.map((name,i)=>badge(1000+i,name))});
function cardBadges(n){return {brands:brands({tree:n}),labels:labels({tree:n})};}
test('actual guest wallet v2 renders authority brand and ordered label text literally; absent metadata never removes the product',async()=>{
 const products=[card(1,{brand:badge(11,'<b>公开品牌</b>'),labels:[badge(42,'<img src=x>'),badge(3,'普通标签')]}),card(2)];
 const r=mount({authenticated:false,products});
 try{await r.start();assert.deepEqual(r.privateIO,[]);assert.deepEqual(requests(r),[{page:1,limit:10}]);assert.deepEqual(r.v1IO,[]);
  assert.deepEqual(titles(r),products.map(v=>v.title));assert.deepEqual(brands(r),['<b>公开品牌</b>']);assert.deepEqual(labels(r),['<img src=x>','普通标签']);
  const cards=css(r,'wallet-recommend-card');assert.equal(cards.length,2);assert.deepEqual(cardBadges(cards[0]),{brands:['<b>公开品牌</b>'],labels:['<img src=x>','普通标签']});assert.deepEqual(cardBadges(cards[1]),{brands:[],labels:[]});
  assert.equal(css(r,'wallet-recommend-labels').length,1);assert.equal(css(r,'wallet-recommend-image').length,2);
  assert.equal(nodes(r.tree,n=>['b','img','rich-text','a'].includes(n.tag)).length,0);
  for(const node of [...css(r,'wallet-recommend-brand'),...css(r,'wallet-recommend-label')]){
   assert.equal(node.tag,'text');assert.equal(node.props.onTap,undefined);assert.equal(node.props.onClick,undefined);assert.equal(node.props.href,undefined);assert.equal(node.props.src,undefined);assert.equal(node.props.style,undefined);
  }
  assert.equal(css(r,'wallet-recommend-open').length,2);assert.deepEqual(r.navigations,[]);
 }finally{r.finish();}
});
test('actual signed wallet v2 badges and exact price are independent of a held or failed private overview and private retry',async()=>{
 const held=deferred();let first=true;const r=mount({products:[decorated(71,'公开品牌',['标签A','标签B'])],private:()=>first?(first=false,held.promise):receipt(summary(11))});
 try{await r.start();assert.deepEqual(brands(r),['公开品牌']);assert.deepEqual(labels(r),['标签A','标签B']);assert.equal(css(r,'wallet-balance-amount').length,0);assert.equal(text(css(r,'wallet-recommend-price')[0]),'¥0.10');
  held.resolve({transport:'private unavailable'});await tick();assert.match(text(r.tree),/账户余额读取失败/u);assert.deepEqual(brands(r),['公开品牌']);assert.equal(r.publicIO.length,1);
  tap(css(r,'wallet-retry')[0]);await tick();assert.equal(text(css(r,'wallet-balance-amount')[0]),'¥10.01');assert.deepEqual(labels(r),['标签A','标签B']);assert.equal(r.publicIO.length,1);assert.equal(r.privateIO.length,2);
 }finally{held.resolve({transport:'retired'});r.finish();}
});
test('brand-only, label-only and null-empty public metadata never invent a badge, price, private field or alternate route',async()=>{
 const r=mount({products:[decorated(1,'仅品牌',[]),decorated(2,null,['仅标签']),card(3)]});
 try{await r.start();const cards=css(r,'wallet-recommend-card');assert.deepEqual(cards.map(cardBadges),[{brands:['仅品牌'],labels:[]},{brands:[],labels:['仅标签']},{brands:[],labels:[]}]);
  assert.deepEqual(titles(r),['推荐商品 1','推荐商品 2','推荐商品 3']);assert.deepEqual(css(r,'wallet-recommend-price').map(text),['¥0.10','¥0.10','¥0.10']);assert.equal(css(r,'wallet-recommend-open').length,3);
  assert.deepEqual(r.navigations,[]);tap(css(r,'wallet-recommend-open')[1]);assert.deepEqual(r.navigations,['/pages/goods/detail?id=2']);assert.equal(r.publicIO.length,1);
 }finally{r.finish();}
});
test('v1 exact decoder and actual anonymous default transport stay separate; v1 rejects v2 or appended fields and v2 rejects v1',async()=>{
 const r=mount({allowV1:true,products:[decorated(71)]});
 try{await r.start();assert.deepEqual(r.v1IO,[]);assert.deepEqual(brands(r),['品牌 71']);
  const old=r.load(path.join(root,'src/api/walletRecommendations.ts')),v2=r.load(path.join(root,'src/api/walletRecommendationBadges.ts'));
  const result=await old.apiWalletRecommendations(1);assert.equal(result.list.length,1);assert.deepEqual(Object.keys(result.list[0]).sort(),['id','media','price','target','title']);assert.equal(result.list[0].id,71);
  assert.equal(r.v1IO.length,1);assert.equal(r.publicIO.length,1);assert.equal(r.privateIO.length,1);
  const v1={version:1,page:1,limit:10,count:1,list:[baseCard(71)]};
  assert.equal(old.decodeWalletRecommendations(v1,1).list[0].id,71);
  assert.throws(()=>old.decodeWalletRecommendations({...v1,list:[v2Card(71)]},1),/响应无效/u);
  assert.throws(()=>old.decodeWalletRecommendations(v2Page(1,[v2Card(71,{brand:badge(71,'品牌 71'),labels:[badge(1000,'标签 71')]})]),1),/响应无效/u);
  assert.throws(()=>v2.decodeWalletRecommendationsV2(v1,1),/响应无效/u);
  assert.throws(()=>v2.decodeWalletRecommendationsV2({...v1,version:2},1),/响应无效/u);
  await assert.rejects(v2.apiWalletRecommendationsV2(0),/响应无效/u);await assert.rejects(v2.apiWalletRecommendationsV2(1001),/响应无效/u);
  assert.equal(r.publicIO.length,1);
 }finally{r.finish();}
});
test('strict v2 badge shape, IDs, names, capacity, duplicates, unknown presentation keys and missing metadata fail closed without v1 fallback',async()=>{
 const variants={
  missingBrand:d=>delete d.list[0].brand,missingLabels:d=>delete d.list[0].labels,brandArray:d=>d.list[0].brand=[],brandText:d=>d.list[0].brand='品牌',
  brandIdZero:d=>d.list[0].brand.id=0,brandIdOverflow:d=>d.list[0].brand.id=2147483648,brandIdText:d=>d.list[0].brand.id='1',
  brandName:d=>d.list[0].brand.name='',brandTrim:d=>d.list[0].brand.name=' x ',brandControl:d=>d.list[0].brand.name='x\u0000y',brandC1:d=>d.list[0].brand.name='x\u0085y',brandBidi:d=>d.list[0].brand.name='x\u202ey',brandSurrogate:d=>d.list[0].brand.name='x\ud800y',brandInvisible:d=>d.list[0].brand.name='\u200d\ufe0f',brandLong:d=>d.list[0].brand.name='😀'.repeat(101),
  brandExtra:d=>d.list[0].brand.style='author css',brandMissingName:d=>delete d.list[0].brand.name,
  labelNull:d=>d.list[0].labels=null,labelString:d=>d.list[0].labels='文字',labelSparse:d=>delete d.list[0].labels[0],labelNullRow:d=>d.list[0].labels[0]=null,
  labelIdZero:d=>d.list[0].labels[0].id=0,labelIdFloat:d=>d.list[0].labels[0].id=1.5,labelIdOverflow:d=>d.list[0].labels[0].id=2147483648,
  labelIdDuplicate:d=>d.list[0].labels[1].id=d.list[0].labels[0].id,labelName:d=>d.list[0].labels[0].name='',labelTrim:d=>d.list[0].labels[0].name='a\n',
  labelControl:d=>d.list[0].labels[0].name='x\u007fy',labelC1:d=>d.list[0].labels[0].name='x\u009fy',labelBidi:d=>d.list[0].labels[0].name='x\u2066y',labelFormat:d=>d.list[0].labels[0].name='x\u200cy',labelSurrogate:d=>d.list[0].labels[0].name='x\udfffy',labelInvisible:d=>d.list[0].labels[0].name='\u0301',labelLong:d=>d.list[0].labels[0].name='😀'.repeat(256),labelIcon:d=>d.list[0].labels[0].icon='/api/assets/7',
  labelExtra:d=>d.list[0].labels[0].bg_color='red',labelCap:d=>d.list[0].labels=Array.from({length:101},(_,i)=>badge(i+1,'标签')),
  rowFrame:d=>d.list[0].activity_frame={image:'/x'},rowOffer:d=>d.list[0].vip_price='0.01',
 };
 let variant;const r=mount({public:c=>{const d=page(c.data.page,[decorated(71,'品牌',['一','二'])]);variants[variant]?.(d);return receipt(d);}});
 try{for(const key of Object.keys(variants)){variant=key;if(!r.publicIO.length)await r.start();else retry(r);await tick();assert.equal(css(r,'wallet-recommend-card').length,0,key);
   assert.equal(brands(r).length,0,key);assert.equal(labels(r).length,0,key);assert.match(text(r.tree),/推荐商品读取失败/u,key);assert.equal(css(r,'wallet-recharge').length,1);assert.deepEqual(r.v1IO,[]);}
  variant=undefined;retry(r);await tick();assert.deepEqual(brands(r),['品牌']);assert.deepEqual(labels(r),['一','二']);assert.equal(r.privateIO.length,1);assert.equal(r.publicIO.length,Object.keys(variants).length+1);
 }finally{r.finish();}
});
test('exact brand100 and ordered unique labels100 with label255 Unicode code points are rendered, not silently truncated or name-deduplicated',async()=>{
 const brandName='😀'.repeat(100),longLabel='😀'.repeat(255);
 const all=Array.from({length:100},(_,i)=>badge(i===99?2147483647:100-i,i===0?longLabel:i===1||i===2?'同名标签':'标签 '+i));
 const r=mount({authenticated:false,products:[card(1,{brand:badge(2147483647,brandName),labels:all})]});
 try{await r.start();assert.deepEqual(brands(r),[brandName]);assert.deepEqual(labels(r),all.map(v=>v.name));assert.equal(css(r,'wallet-recommend-label').length,100);
  assert.equal(css(r,'wallet-recommend-card').length,1);assert.equal(r.publicIO.length,1);assert.deepEqual(r.privateIO,[]);assert.deepEqual(r.navigations,[]);
 }finally{r.finish();}
});
test('v2 actual 10+1 paging preserves configured badge order, product identity, prior host and count; reaches exact exhausted end',async()=>{
 const rows=productList.map((v,i)=>card(v.id,{brand:badge(100+i,'B'+i),labels:[badge(900-i,'L'+i+'-a'),badge(42,'L'+i+'-b')]}));
 const r=mount({products:rows});
 try{await r.start();const first=css(r,'wallet-recommend-card')[0],firstLabel=css(r,'wallet-recommend-label')[0];
  assert.deepEqual(brands(r),rows.slice(0,10).map(x=>x.brand.name));r.hooks.onReachBottom();await tick();
  assert.equal(css(r,'wallet-recommend-card').length,11);assert.strictEqual(css(r,'wallet-recommend-card')[0],first);assert.strictEqual(css(r,'wallet-recommend-label')[0],firstLabel);
  assert.deepEqual(css(r,'wallet-recommend-card').map(cardBadges),rows.map(x=>({brands:[x.brand.name],labels:x.labels.map(y=>y.name)})));
  assert.deepEqual(titles(r),rows.map(v=>v.title));assert.deepEqual(requests(r),[{page:1,limit:10},{page:2,limit:10}]);assert.equal(css(r,'wallet-recommend-more').length,0);assert.equal(r.privateIO.length,1);
 }finally{r.finish();}
});
test('malformed badge on appended page retains previous exact badge hosts and retries only that page; no cross-page metadata adoption',async()=>{
 const rows=productList.map((v,i)=>decorated(v.id,'B'+i,['L'+i]));let bad=true;
 const r=mount({products:rows,public:c=>c.data.page===2&&bad?receipt(page(2,rows,{list:[card(rows[10].id,{brand:badge(0,'坏品牌'),labels:[]})]})):undefined});
 try{await r.start();const first=css(r,'wallet-recommend-card')[0],before=brands(r);more(r);await tick();
  assert.deepEqual(brands(r),before);assert.equal(css(r,'wallet-recommend-card').length,10);assert.strictEqual(css(r,'wallet-recommend-card')[0],first);assert.match(text(r.tree),/已显示上次读取的商品/u);assert.ok(!brands(r).includes('坏品牌'));
  bad=false;retry(r);await tick();assert.deepEqual(brands(r),rows.map(x=>x.brand.name));assert.deepEqual(requests(r).map(v=>v.page),[1,2,2]);assert.equal(r.privateIO.length,1);
 }finally{r.finish();}
});
test('refresh of same product identity replaces public badge text and retires old action/image lease without changing private data',async()=>{
 let generation=0;const r=mount({public:c=>receipt(page(c.data.page,[decorated(71,'B'+(++generation),['L'+generation])]))});
 try{await r.start();const old=handler(css(r,'wallet-recommend-open')[0]),image=handler(css(r,'wallet-recommend-image')[0],'onError');
  refresh(r);await tick();assert.deepEqual(brands(r),['B2']);assert.deepEqual(labels(r),['L2']);replay(old);replay(image);await tick();assert.equal(css(r,'wallet-recommend-image').length,1);
  assert.deepEqual(r.navigations,[]);assert.equal(r.privateIO.length,1);tap(css(r,'wallet-recommend-open')[0]);assert.deepEqual(r.navigations,['/pages/goods/detail?id=71']);
 }finally{r.finish();}
});
for(const edge of ['actor','hide','hash'])test('late v2 badge metadata from retired '+edge+' scope cannot attach to same product ID in fresh view',async()=>{
 const dom=browser(),old=deferred(),fresh=deferred();let calls=0;const r=mount({public:()=>++calls===1?old.promise:fresh.promise});
 try{await r.start();if(edge==='actor')r.auth.setLogin('new-badge-synthetic',22);else if(edge==='hide'){r.hooks.onHide();r.hooks.onShow();}
  else{window.location.hash='#/pages/user/index';window.location.hash='#'+WALLET;dom.w.fire('hashchange');}
  await tick();assert.equal(r.publicIO.length,2);fresh.resolve(receipt(page(1,[decorated(71,'新品牌',['新标签'])])));await tick();
  assert.deepEqual(brands(r),['新品牌']);assert.deepEqual(labels(r),['新标签']);
  old.resolve(receipt(page(1,[decorated(71,'旧品牌',['旧标签'])])));await tick();assert.deepEqual(brands(r),['新品牌']);assert.deepEqual(labels(r),['新标签']);assert.deepEqual(titles(r),['推荐商品 71']);
  assert.deepEqual(r.navigations,[]);assert.equal(r.publicIO.length,2);assert.deepEqual(r.v1IO,[]);
 }finally{old.resolve({transport:'retired'});fresh.resolve({transport:'retired'});r.finish();dom.restore();}
});
for(const platform of ['MP-WEIXIN','APP-PLUS'])test('actual '+platform+' v2 badges are plain text and never add an image, external link or provider call',async()=>{
 const r=mount({platform,authenticated:false,products:[decorated(71,'<script>品牌</script>',['<a href=x>标签</a>'])]});
 try{await r.start();assert.deepEqual(brands(r),['<script>品牌</script>']);assert.deepEqual(labels(r),['<a href=x>标签</a>']);
  assert.equal(css(r,'wallet-recommend-image').length,1);assert.equal(nodes(r.tree,n=>['script','a','rich-text'].includes(n.tag)).length,0);
  assert.deepEqual(r.privateIO,[]);assert.deepEqual(r.navigations,[]);tap(css(r,'wallet-recommend-open')[0]);assert.deepEqual(r.navigations,['/pages/goods/detail?id=71']);
 }finally{r.finish();}
});
test('normal Unicode code-point text including emoji ZWJ clusters, variation selectors and combining marks remains exact plain badges',async()=>{
 const brandName='👩‍💻 品牌 ✨',names=['❤️','Cafe\u0301','家庭 👨‍👩‍👧‍👦'];const r=mount({products:[decorated(71,brandName,names)]});
 try{await r.start();assert.deepEqual(brands(r),[brandName]);assert.deepEqual(labels(r),names);assert.equal(css(r,'wallet-recommend-card').length,1);assert.equal(r.publicIO.length,1);assert.deepEqual(r.navigations,[]);
 }finally{r.finish();}
});

// D286 retains the exact historical test names above while the actual page
// now selects v3. The style-1 fixtures are the same text badges with explicit
// empty icon fields; legacy v1/v2 direct transports remain separate.
const iconNodes=r=>css(r,'wallet-recommend-label-icon');
const iconUrls=r=>iconNodes(r).map(n=>n.props.src);
const iconNames=r=>iconNodes(r).map(n=>n.props['aria-label']);
const labelSlots=n=>nodes(n,node=>['wallet-recommend-label','wallet-recommend-label-icon'].some(cls=>String(node.props?.class??'').split(' ').includes(cls)))
 .map(node=>node.tag==='image'?['icon',node.props['aria-label']]:['text',text(node)]);
const iconLease=node=>node.props['data-recommend-lease'];
test('actual v3 guest wallet preserves mixed configured text/icon/empty-fallback label order and exact accessible names',async()=>{
 const rows=[card(1,{brand:badge(11,'公开品牌'),labels:[textBadge(8,'文字A'),iconBadge(42,'图标 <b>名</b>','/static/logo.png'),textBadge(3,'文字B'),iconBadge(90,'无图标')]}),card(2)];
 const r=mount({authenticated:false,products:rows});
 try{await r.start();const cards=css(r,'wallet-recommend-card');assert.equal(cards.length,2);assert.deepEqual(labelSlots(cards[0]),[['text','文字A'],['icon','图标 <b>名</b>'],['text','文字B'],['text','无图标']]);assert.deepEqual(labelSlots(cards[1]),[]);
  assert.deepEqual(brands(r),['公开品牌']);assert.deepEqual(titles(r),rows.map(v=>v.title));assert.deepEqual(iconUrls(r),['/static/logo.png']);assert.deepEqual(r.privateIO,[]);
  const icon=iconNodes(r)[0];assert.equal(icon.props.role,'img');assert.equal(icon.props.mode,'aspectFit');assert.match(iconLease(icon),/^label:\d+:1:42$/u);
  for(const attr of ['onTap','onClick','href','style'])assert.equal(icon.props[attr],undefined);assert.equal(nodes(r.tree,n=>['b','a','rich-text'].includes(n.tag)).length,0);
  assert.equal(css(r,'wallet-recommend-open').length,2);assert.equal(r.publicIO.length,1);assert.deepEqual(r.navigations,[]);
 }finally{r.finish();}
});
test('admitted style2 label uses only safe paired public or canonical signed icon; denied, expired, mismatched and raw private references keep own text',async()=>{
 const time=clock(),valid=[iconBadge(1,'签名图标','/api/assets/7',imageTicket(7)),iconBadge(2,'公开图标','https://static.example.test/catalog/l.png'),iconBadge(3,'上传图标','/uploads/l.png')];
 const denied=[iconBadge(4,'无预览','/api/assets/7',''),iconBadge(5,'错误附件','/api/assets/7',imageTicket(8)),iconBadge(6,'裸附件','/api/assets/7'),
  iconBadge(7,'外部私有','https://other.test/api/assets/7',imageTicket(7)),iconBadge(8,'认证网址','https://user@host.test/a.png'),iconBadge(9,'协议相对','//host.test/a.png'),
  iconBadge(10,'遍历路径','/static/../api/assets/7'),iconBadge(11,'错误静态配对','/static/a.png','/static/b.png'),iconBadge(12,'过期图标','/api/assets/7',imageTicket(7,at/1000)),
  iconBadge(13,'伪签名','/api/assets/7',imageTicket(7)+'&expires=4'),iconBadge(14,'仅预览','',imageTicket(7)),iconBadge(15,'空图标')];
 const r=mount({products:[card(71,{labels:[...valid,...denied]})]});
 try{await r.start();assert.deepEqual(iconUrls(r),[imageTicket(7),'https://static.example.test/catalog/l.png','/uploads/l.png']);assert.deepEqual(iconNames(r),valid.map(v=>v.name));assert.deepEqual(labels(r),denied.map(v=>v.name));
  assert.deepEqual(labelSlots(css(r,'wallet-recommend-card')[0]),[...valid.map(v=>['icon',v.name]),...denied.map(v=>['text',v.name])]);assert.equal(css(r,'wallet-recommend-image').length,1);assert.equal(css(r,'wallet-recommend-open').length,1);
  assert.doesNotMatch(text(r.tree),/部分推荐图片已过期/u);assert.equal(r.publicIO.length,1);assert.deepEqual(r.navigations,[]);
 }finally{r.finish();time.restore();}
});
test('strict v3 label variant keys and media field bounds, style1 nonempty icons, unknown/private metadata and older versions fail closed',async()=>{
 const variants={
  v1:d=>d.version=1,v2:d=>d.version=2,missingStyle:d=>delete d.list[0].labels[0].style_type,styleZero:d=>d.list[0].labels[0].style_type=0,styleThree:d=>d.list[0].labels[0].style_type=3,styleText:d=>d.list[0].labels[0].style_type='2',
  missingSource:d=>delete d.list[0].labels[0].icon_source,missingIcon:d=>delete d.list[0].labels[0].icon,
  sourceNull:d=>d.list[0].labels[0].icon_source=null,sourceNumber:d=>d.list[0].labels[0].icon_source=7,iconNull:d=>d.list[0].labels[0].icon=null,iconArray:d=>d.list[0].labels[0].icon=[],
  sourceOverflow:d=>d.list[0].labels[0].icon_source='😀'.repeat(256),previewOverflow:d=>d.list[0].labels[0].icon='x'.repeat(8193),
  textSource:d=>d.list[0].labels[1].icon_source='/static/a.png',textPreview:d=>d.list[0].labels[1].icon='/static/a.png',
  textBoth:d=>{d.list[0].labels[1].icon_source='/static/a.png';d.list[0].labels[1].icon='/static/a.png';},
  extraOwner:d=>d.list[0].labels[0].owner_uid=11,extraCss:d=>d.list[0].labels[0].style='background:url(x)',extraLink:d=>d.list[0].labels[0].link='https://x.test',
  duplicate:d=>d.list[0].labels[1].id=d.list[0].labels[0].id,unknownRow:d=>d.list[0].icon='/x',missingLabels:d=>delete d.list[0].labels,
  cap:d=>d.list[0].labels=Array.from({length:101},(_,i)=>textBadge(i+1,'标签')),
 };
 let variant;const r=mount({public:c=>{const d=page(c.data.page,[card(71,{labels:[iconBadge(7,'图标','/static/logo.png'),textBadge(8,'文字')]})]);variants[variant]?.(d);return receipt(d);}});
 try{for(const key of Object.keys(variants)){variant=key;if(!r.publicIO.length)await r.start();else retry(r);await tick();assert.equal(css(r,'wallet-recommend-card').length,0,key);assert.equal(iconNodes(r).length,0,key);
   assert.equal(labels(r).length,0,key);assert.match(text(r.tree),/推荐商品读取失败/u,key);assert.equal(css(r,'wallet-recharge').length,1);assert.deepEqual(r.v1IO,[]);assert.deepEqual(r.v2IO,[]);}
  variant=undefined;retry(r);await tick();assert.deepEqual(iconNames(r),['图标']);assert.deepEqual(labels(r),['文字']);assert.equal(r.privateIO.length,1);assert.equal(r.publicIO.length,Object.keys(variants).length+1);
 }finally{r.finish();}
});
test('v2 exact text decoder and actual anonymous transport remain separate; v1/v2 reject v3 and v3 rejects exact earlier replies',async()=>{
 const r=mount({allowV1:true,allowV2:true,products:[card(71,{labels:[iconBadge(7,'当前图标','/static/logo.png')]})]});
 try{await r.start();assert.equal(r.v1IO.length,0);assert.equal(r.v2IO.length,0);assert.deepEqual(iconNames(r),['当前图标']);
  const v1=r.load(path.join(root,'src/api/walletRecommendations.ts')),v2=r.load(path.join(root,'src/api/walletRecommendationBadges.ts')),v3=r.load(path.join(root,'src/api/walletRecommendationLabelIcons.ts'));
  const old1=await v1.apiWalletRecommendations(1),old2=await v2.apiWalletRecommendationsV2(1);
  assert.deepEqual(Object.keys(old1.list[0]).sort(),['id','media','price','target','title']);assert.deepEqual(Object.keys(old2.list[0].labels[0]).sort(),['id','name']);
  assert.deepEqual(old2.list[0].brand,{id:70,name:'旧公开品牌'});assert.deepEqual(old2.list[0].labels,[{id:72,name:'旧文字标签'}]);
  const first={version:1,page:1,limit:10,count:1,list:[baseCard(71)]},second=v2Page(1,[v2Card(71,{labels:[badge(7,'旧文字')]})]),third=v3Page(1,[v3Card(71,{labels:[iconBadge(7,'当前图标','/static/logo.png')]})]);
  assert.equal(v1.decodeWalletRecommendations(first,1).list[0].id,71);assert.equal(v2.decodeWalletRecommendationsV2(second,1).list[0].labels[0].name,'旧文字');
  for(const raw of [first,second])assert.throws(()=>v3.decodeWalletRecommendationsV3(raw,1),/响应无效/u);
  assert.throws(()=>v1.decodeWalletRecommendations(third,1),/响应无效/u);assert.throws(()=>v2.decodeWalletRecommendationsV2(third,1),/响应无效/u);
  assert.throws(()=>v2.decodeWalletRecommendationsV2({...third,version:2},1),/响应无效/u);
  await assert.rejects(v3.apiWalletRecommendationsV3(0),/响应无效/u);await assert.rejects(v3.apiWalletRecommendationsV3(1001),/响应无效/u);
  assert.equal(r.publicIO.length,1);assert.equal(r.privateIO.length,1);
 }finally{r.finish();}
});
test('v3 exact mixed 100 label cap and Unicode names remain admitted, with no icon limit truncation or name dedup',async()=>{
 const all=Array.from({length:100},(_,i)=>i%2?iconBadge(100-i,'同名 '+(i%3),'/static/logo.png'):textBadge(100-i,i===0?'😀'.repeat(255):'文字 '+i));
 const r=mount({authenticated:false,products:[card(71,{labels:all})]});
 try{await r.start();assert.equal(iconNodes(r).length,50);assert.equal(css(r,'wallet-recommend-label').length,50);
  assert.deepEqual(labelSlots(css(r,'wallet-recommend-card')[0]),all.map(v=>[v.style_type===2?'icon':'text',v.name]));assert.equal(r.publicIO.length,1);assert.deepEqual(r.privateIO,[]);assert.deepEqual(r.navigations,[]);
 }finally{r.finish();}
});
test('v3 actual 10+1 paging keeps stable row and label icon hosts, persisted order and separate per-product leases for shared labels',async()=>{
 const rows=productList.map((v,i)=>card(v.id,{labels:[textBadge(31,'文字 '+i),iconBadge(7,'共享标签','/static/logo.png'),iconBadge(99-i,'另一图标 '+i,'/uploads/label.png')]}));
 const r=mount({products:rows});
 try{await r.start();const first=css(r,'wallet-recommend-card')[0],firstIcon=iconNodes(r)[0];assert.equal(iconNodes(r).length,20);assert.equal(new Set(iconNodes(r).map(iconLease)).size,20);
  r.hooks.onReachBottom();await tick();assert.equal(css(r,'wallet-recommend-card').length,11);assert.strictEqual(css(r,'wallet-recommend-card')[0],first);assert.strictEqual(iconNodes(r)[0],firstIcon);
  assert.equal(new Set(iconNodes(r).map(iconLease)).size,22);assert.deepEqual(titles(r),rows.map(v=>v.title));assert.deepEqual(css(r,'wallet-recommend-card').map(labelSlots),rows.map(x=>x.labels.map(v=>[v.style_type===2?'icon':'text',v.name])));
  assert.deepEqual(requests(r),[{page:1,limit:10},{page:2,limit:10}]);assert.equal(css(r,'wallet-recommend-more').length,0);assert.equal(r.privateIO.length,1);
 }finally{r.finish();}
});
test('v3 malformed label variant on append preserves prior exact image and label hosts, retry only exact next page',async()=>{
 const rows=productList.map((v,i)=>card(v.id,{labels:[iconBadge(7,'图标 '+i,'/static/logo.png')]}));let bad=true;
 const r=mount({products:rows,public:c=>c.data.page===2&&bad?receipt(page(2,rows,{list:[card(rows[10].id,{labels:[{...textBadge(7,'坏文字'),icon:'/static/logo.png'}]})]})):undefined});
 try{await r.start();const first=iconNodes(r)[0],before=iconNames(r);more(r);await tick();assert.deepEqual(iconNames(r),before);assert.strictEqual(iconNodes(r)[0],first);assert.match(text(r.tree),/已显示上次读取的商品/u);
  bad=false;retry(r);await tick();assert.deepEqual(iconNames(r),rows.map(v=>v.labels[0].name));assert.deepEqual(requests(r).map(v=>v.page),[1,2,2]);assert.equal(r.privateIO.length,1);
 }finally{r.finish();}
});
test('localized label image error affects only exact row and label even with repeated label ID/source, not main picture or other labels',async()=>{
 const rows=[card(1,{labels:[iconBadge(7,'同一标签','/static/logo.png'),iconBadge(8,'另一标签同图','/static/logo.png')]}),
  card(2,{labels:[iconBadge(7,'同一标签','/static/logo.png')]})];const r=mount({products:rows});
 try{await r.start();const cards=css(r,'wallet-recommend-card'),first=iconNodes(r)[0],others=iconNodes(r).slice(1),productImage=css(r,'wallet-recommend-image')[0];
  replay(handler(first,'onError'));await tick();assert.deepEqual(labelSlots(cards[0]),[['text','同一标签'],['icon','另一标签同图']]);assert.deepEqual(labelSlots(cards[1]),[['icon','同一标签']]);
  assert.strictEqual(iconNodes(r)[0],others[0]);assert.strictEqual(iconNodes(r)[1],others[1]);assert.strictEqual(css(r,'wallet-recommend-image')[0],productImage);
  replay(handler(productImage,'onError'));await tick();assert.equal(css(r,'wallet-recommend-image').length,1);assert.equal(iconNodes(r).length,2);
  assert.equal(css(r,'wallet-recommend-open').length,2);assert.equal(r.publicIO.length,1);assert.deepEqual(r.navigations,[]);
 }finally{r.finish();}
});
test('absolute nearest icon expiries fall back in order without network and without retiring independent product picture or current activity',async()=>{
 const time=clock(),r=mount({products:[card(71,{image_source:'/api/assets/9',image:imageTicket(9,at/1000+3),
  recommendation_target:target(71,'seckill',701,new Date(at+4000).toISOString()),labels:[iconBadge(7,'第一图标','/api/assets/7',imageTicket(7,at/1000+1)),iconBadge(8,'第二图标','/api/assets/8',imageTicket(8,at/1000+2)),textBadge(9,'固定文字')]})]});
 try{await r.start();const old=handler(css(r,'wallet-recommend-open')[0]);assert.deepEqual(iconNames(r),['第一图标','第二图标']);assert.equal(css(r,'wallet-recommend-image').length,1);
  time.jump(1000);await tick();assert.deepEqual(iconNames(r),['第二图标']);assert.deepEqual(labels(r),['第一图标','固定文字']);assert.equal(css(r,'wallet-recommend-image').length,1);assert.doesNotMatch(text(r.tree),/部分推荐图片已过期/u);
  time.jump(1000);await tick();assert.deepEqual(iconNames(r),[]);assert.deepEqual(labels(r),['第一图标','第二图标','固定文字']);assert.equal(css(r,'wallet-recommend-image').length,1);
  time.jump(1000);await tick();assert.equal(css(r,'wallet-recommend-image').length,0);assert.match(text(r.tree),/部分推荐图片已过期/u);assert.equal(css(r,'wallet-recommend-open').length,1);
  time.jump(1000);replay(old);await tick();assert.equal(css(r,'wallet-recommend-open').length,0);assert.match(text(r.tree),/活动已结束/u);assert.deepEqual(r.navigations,[]);assert.equal(r.publicIO.length,1);assert.equal(r.privateIO.length,1);
 }finally{r.finish();time.restore();}
});
test('icon capability already expired before response is never installed and exact same-label fallback remains without retry or page loss',async()=>{
 const time=clock(),wait=deferred(),r=mount({authenticated:false,public:()=>wait.promise});
 try{await r.start();time.jump(2000);wait.resolve(receipt(page(1,[card(71,{labels:[iconBadge(7,'已失效','/api/assets/7',imageTicket(7,at/1000+1)),textBadge(8,'当前文字')]})])));await tick();
  assert.equal(iconNodes(r).length,0);assert.deepEqual(labels(r),['已失效','当前文字']);assert.equal(css(r,'wallet-recommend-image').length,1);assert.equal(css(r,'wallet-recommend-open').length,1);
  assert.equal(r.publicIO.length,1);assert.deepEqual(r.privateIO,[]);assert.deepEqual(r.navigations,[]);
 }finally{wait.resolve({transport:'retired'});r.finish();time.restore();}
});
test('same-ID refreshed icon label has a new lease; old native callback, reused dataset and old expiry timer cannot hide fresh slot',async()=>{
 const time=clock();let calls=0;const r=mount({public:c=>receipt(page(c.data.page,[card(71,{labels:[iconBadge(7,'标记 '+(++calls),'/api/assets/7',imageTicket(7,at/1000+(calls===1?1:20)))]})]))});
 try{await r.start();const staleNode=iconNodes(r)[0],staleError=handler(staleNode,'onError'),staleLease=iconLease(staleNode);const oldTimer=[...time.timers.values()].find(t=>t.due===at+1000);assert.ok(oldTimer);
  refresh(r);await tick();const fresh=iconNodes(r)[0];assert.notEqual(iconLease(fresh),staleLease);assert.deepEqual(iconNames(r),['标记 2']);
  const native=lease=>({currentTarget:{dataset:{recommendLease:lease}},stopPropagation(){}});replay(staleError,native(staleLease));replay(handler(fresh,'onError'),native(staleLease));
  oldTimer.fn(...oldTimer.args);time.jump(1000);await tick();assert.deepEqual(iconNames(r),['标记 2']);assert.equal(r.publicIO.length,2);
  replay(handler(fresh,'onError'),native(iconLease(fresh)));await tick();assert.equal(iconNodes(r).length,0);assert.deepEqual(labels(r),['标记 2']);assert.equal(css(r,'wallet-recommend-image').length,1);
 }finally{r.finish();time.restore();}
});
test('native recycled label dataset from another row or label slot never aliases a current icon or product event',async()=>{
 const r=mount({platform:'MP-WEIXIN',authenticated:false,products:[card(1,{labels:[iconBadge(7,'A','/static/logo.png'),iconBadge(8,'B','/static/logo.png')]}),card(2,{labels:[iconBadge(7,'C','/static/logo.png')]})]});
 try{await r.start();const [a,b,c]=iconNodes(r),product=css(r,'wallet-recommend-image')[0];const native=lease=>({currentTarget:{dataset:{recommendLease:lease}},stopPropagation(){}});
  assert.notEqual(iconLease(a),iconLease(b));assert.notEqual(iconLease(a),iconLease(c));assert.notEqual(iconLease(a),product.props['data-recommend-lease']);
  replay(handler(a,'onError'),native(iconLease(b)));replay(handler(c,'onError'),native(iconLease(a)));replay(handler(a,'onError'),native(product.props['data-recommend-lease']));replay(handler(product,'onError'),native(iconLease(a)));await tick();
  assert.deepEqual(iconNames(r),['A','B','C']);assert.equal(css(r,'wallet-recommend-image').length,2);
  replay(handler(c,'onError'),native(iconLease(c)));await tick();assert.deepEqual(iconNames(r),['A','B']);assert.deepEqual(labels(r),['C']);assert.equal(css(r,'wallet-recommend-image').length,2);
 }finally{r.finish();}
});
for(const edge of ['actor','renew','hide','hash','document','unload'])test('stale label icon callback retires across '+edge+' and cannot hide fresh same product-label identity',async()=>{
 const dom=browser();let calls=0;const r=mount({public:c=>receipt(page(c.data.page,[card(71,{labels:[iconBadge(7,'图标 '+(++calls),'/static/logo.png')]})]))});
 try{await r.start();const node=iconNodes(r)[0],old=handler(node,'onError'),lease=iconLease(node);
  if(edge==='actor')r.auth.setLogin('new-icon-synthetic',22);else if(edge==='renew')r.auth.setLogin(r.auth.token,11);
  else if(edge==='hide'){r.hooks.onHide();r.hooks.onShow();}else if(edge==='hash'){window.location.hash='#/pages/user/index';window.location.hash='#'+WALLET;dom.w.fire('hashchange');}
  else if(edge==='document'){document.visibilityState='hidden';document.visibilityState='visible';dom.d.fire('visibilitychange');}else r.unmount();
  await tick();replay(old,{currentTarget:{dataset:{recommendLease:lease}},stopPropagation(){}});await tick();assert.deepEqual(r.navigations,[]);
  if(edge==='unload'){assert.equal(iconNodes(r).length,0);assert.equal(r.publicIO.length,1);}
  else{const fresh=iconNodes(r)[0];assert.ok(fresh);assert.notEqual(iconLease(fresh),lease);assert.deepEqual(iconNames(r),['图标 2']);assert.equal(r.publicIO.length,2);
   replay(handler(fresh,'onError'),{currentTarget:{dataset:{recommendLease:lease}},stopPropagation(){}});await tick();assert.deepEqual(iconNames(r),['图标 2']);}
 }finally{r.finish();assert.equal(dom.w.m.size,0);assert.equal(dom.d.m.size,0);dom.restore();}
});
test('retired pending public icon response cannot attach old media to fresh same row and label ID after account replacement',async()=>{
 const a=deferred(),b=deferred();let calls=0;const r=mount({public:()=>++calls===1?a.promise:b.promise});
 try{await r.start();r.auth.setLogin('icon-next',22);await tick();b.resolve(receipt(page(1,[card(71,{labels:[iconBadge(7,'新图标','/uploads/new.png')]})])));await tick();
  assert.deepEqual(iconNames(r),['新图标']);assert.deepEqual(iconUrls(r),['/uploads/new.png']);a.resolve(receipt(page(1,[card(71,{labels:[iconBadge(7,'旧图标','/uploads/old.png')]})])));await tick();
  assert.deepEqual(iconNames(r),['新图标']);assert.deepEqual(iconUrls(r),['/uploads/new.png']);assert.equal(r.publicIO.length,2);assert.deepEqual(r.navigations,[]);
 }finally{a.resolve({transport:'retired'});b.resolve({transport:'retired'});r.finish();}
});
for(const platform of ['MP-WEIXIN','APP-PLUS'])test('actual '+platform+' v3 label icons use portable canonical safe media without URL global or icon navigation',async()=>{
 const time=clock(),r=mount({platform,authenticated:false,products:[card(71,{labels:[iconBadge(7,'签名图标','/api/assets/7',imageTicket(7)),iconBadge(8,'上传图标','/uploads/label.png'),iconBadge(9,'不可用','/api/assets/9',''),textBadge(10,'文字')]})]});const saved=global.URL;
 try{global.URL=undefined;await r.start();assert.deepEqual(iconUrls(r),[BASE+imageTicket(7),BASE+'/uploads/label.png']);assert.deepEqual(iconNames(r),['签名图标','上传图标']);assert.deepEqual(labels(r),['不可用','文字']);
  assert.deepEqual(r.privateIO,[]);assert.deepEqual(r.navigations,[]);for(const node of iconNodes(r)){assert.equal(node.props.onTap,undefined);assert.equal(node.props.href,undefined);}
  tap(css(r,'wallet-recommend-open')[0]);assert.deepEqual(r.navigations,['/pages/goods/detail?id=71']);assert.equal(r.publicIO.length,1);
 }finally{global.URL=saved;r.finish();time.restore();}
});
test('signed v3 icon presentation and local fallback remain independent of held and failed private summary with private retry',async()=>{
 const wait=deferred();let first=true;const r=mount({private:()=>first?(first=false,wait.promise):receipt(summary(11)),products:[card(71,{labels:[iconBadge(7,'公开图标','/static/logo.png')]})]});
 try{await r.start();assert.equal(css(r,'wallet-balance-amount').length,0);assert.deepEqual(iconNames(r),['公开图标']);wait.resolve({transport:'private offline'});await tick();assert.match(text(r.tree),/账户余额读取失败/u);
  replay(handler(iconNodes(r)[0],'onError'));await tick();assert.deepEqual(labels(r),['公开图标']);tap(css(r,'wallet-retry')[0]);await tick();assert.equal(text(css(r,'wallet-balance-amount')[0]),'¥10.01');
  assert.deepEqual(labels(r),['公开图标']);assert.equal(r.publicIO.length,1);assert.equal(r.privateIO.length,2);assert.deepEqual(r.navigations,[]);
 }finally{wait.resolve({transport:'retired'});r.finish();}
});

// D287 actual v4 decoration. Use the existing real mounted page/component
// transport, clock and native host: no image download or provider execution.
const frameDeadline=(seconds=60)=>new Date(at+seconds*1000).toISOString();
const activityFrame=(id,name='活动边框',image_source='/static/frame.png',image=image_source,ends_at=frameDeadline())=>({id,name,ends_at,image_source,image});
const framed=(id,frame=activityFrame(7),extra={})=>card(id,{activity_frame:frame,...extra});
const frameNodes=r=>css(r,'wallet-recommend-frame');
const frameUrls=r=>frameNodes(r).map(n=>n.props.src);
const pictures=r=>css(r,'wallet-recommend-image');
const lease=n=>n.props['data-recommend-lease'];
const nativeEvent=key=>({currentTarget:{dataset:{recommendLease:key}},stopPropagation(){}});
const pictureLoad=n=>replay(handler(n,'onLoad'),nativeEvent(lease(n)));
const loadPictures=r=>pictures(r).forEach(pictureLoad);
const frameActivity=n=>replay(handler(n,'onError'),nativeEvent(lease(n)));

test('actual v4 guest wallet renders decorative frame only after current admitted picture load, with existing price and explicit product target',async()=>{
 const time=clock(),r=mount({authenticated:false,products:[framed(71,activityFrame(7,'原活动 <b>边框</b>'),{price:'123.45',labels:[textBadge(8,'固定文字')]})]});
 try{await r.start();assert.equal(frameNodes(r).length,0);assert.equal(pictures(r).length,1);
  const main=pictures(r)[0],key=lease(main);assert.match(key,/^\d+:71$/u);assert.deepEqual(r.privateIO,[]);
  pictureLoad(main);await tick();const overlay=frameNodes(r)[0];assert.ok(overlay);assert.strictEqual(pictures(r)[0],main);assert.equal(overlay.props.src,'/static/frame.png');
  assert.strictEqual(overlay.parent,main.parent);assert.equal(overlay.parent.props.class,'wallet-recommend-picture');assert.equal(overlay.props.mode,'scaleToFill');assert.equal(overlay.props['aria-hidden'],'true');assert.match(lease(overlay),/^frame:\d+:71:7$/u);
  for(const attr of ['onTap','onClick','href','style','role','aria-label'])assert.equal(overlay.props[attr],undefined,attr);
  assert.equal(nodes(r.tree,n=>['b','a','rich-text'].includes(n.tag)).length,0);assert.doesNotMatch(text(r.tree),/原活动/u);
  const style=fs.readFileSync(path.join(root,'src/components/WalletRecommendations.vue'),'utf8');
  assert.match(style,/\.wallet-recommend-picture\{position:relative;width:100%;height:300rpx;max-height:240px/);assert.match(style,/\.wallet-recommend-frame\{position:absolute;inset:0;pointer-events:none\}/);
  assert.equal(text(css(r,'wallet-recommend-price')[0]),'¥123.45');assert.deepEqual(labels(r),['固定文字']);assert.deepEqual(r.navigations,[]);
  tap(css(r,'wallet-recommend-open')[0]);assert.deepEqual(r.navigations,['/pages/goods/detail?id=71']);assert.equal(r.publicIO.length,1);
 }finally{r.finish();time.restore();}
});
test('null and bounded denied frame-media pairs do not erase valid cards or show unadmitted raw image',async()=>{
 const time=clock(),rows=[card(1),framed(2,activityFrame(7,'不匹配','/api/assets/7',imageTicket(8))),framed(3,activityFrame(7,'空','/api/assets/7','')),
  framed(4,activityFrame(7,'私有','/api/kefu/7')),framed(5,activityFrame(7,'原始','javascript:alert(1)')),framed(6,activityFrame(7,'差异','/uploads/frame.png','/uploads/other.png')),
  framed(7,activityFrame(7,'非公开地址','https://x.test/adminapi/frame.png')),framed(8,activityFrame(7,'已停止','/static/frame.png','/static/frame.png',frameDeadline(-1))),
  framed(9,activityFrame(7,'过期签名','/api/assets/7',imageTicket(7,at/1000))),framed(10,activityFrame(7,'允许','/uploads/frame.png'))];
 const r=mount({authenticated:false,products:rows});
 try{await r.start();loadPictures(r);await tick();assert.deepEqual(titles(r),rows.map(v=>v.title));assert.deepEqual(frameUrls(r),['/uploads/frame.png']);assert.equal(pictures(r).length,10);assert.equal(css(r,'wallet-recommend-open').length,10);assert.equal(r.publicIO.length,1);assert.deepEqual(r.navigations,[]);
 }finally{r.finish();time.restore();}
});
test('strict v4 frame identity/name/time/exact fields and string bounds reject malformed page without v1-v3 fallback',async()=>{
 const variants={v1:d=>d.version=1,v2:d=>d.version=2,v3:d=>d.version=3,missing:d=>delete d.list[0].activity_frame,array:d=>d.list[0].activity_frame=[],scalar:d=>d.list[0].activity_frame='frame',
  idZero:f=>f.id=0,idOverflow:f=>f.id=2147483648,idFraction:f=>f.id=1.5,idString:f=>f.id='7',nameEmpty:f=>f.name='',nameTrim:f=>f.name=' 边框 ',nameControl:f=>f.name='x\u0000y',nameC1:f=>f.name='x\u0085y',
  nameFormat:f=>f.name='x\u200cy',nameBidi:f=>f.name='x\u202ey',nameSurrogate:f=>f.name='x\ud800y',nameInvisible:f=>f.name='\u200d\ufe0f',nameLong:f=>f.name='😀'.repeat(256),
  timeNumber:f=>f.ends_at=123,timeDate:f=>f.ends_at='2031-01-01',timeZone:f=>f.ends_at='2031-01-01T08:00:01+00:00',timeMillis:f=>f.ends_at='2031-01-01T08:00:01.001Z',timeInvalid:f=>f.ends_at='2031-02-30T08:00:01.000Z',timeNewline:f=>f.ends_at+='\n',timeZero:f=>f.ends_at='1970-01-01T00:00:00.000Z',timeBelow:f=>f.ends_at='1970-01-01T00:00:01.000Z',timeAbove:f=>f.ends_at='2038-01-19T03:14:09.000Z',
  sourceMissing:f=>delete f.image_source,sourceNumber:f=>f.image_source=7,sourceLong:f=>f.image_source='😀'.repeat(256),imageMissing:f=>delete f.image,imageArray:f=>f.image=[],imageLong:f=>f.image='x'.repeat(8193),
  extraOwner:f=>f.owner_uid=22,extraStyle:f=>f.style='background:red',extraLink:f=>f.link='/pages/goods/detail?id=999',extraDiscount:f=>f.discount='1.00'};
 let variant;const rowVariants=new Set(['v1','v2','v3','missing','array','scalar']),r=mount({public:c=>{const d=page(c.data.page,[framed(71)]);if(variant)variants[variant](rowVariants.has(variant)?d:d.list[0].activity_frame);return receipt(d);}});
 try{for(const key of Object.keys(variants)){variant=key;if(!r.publicIO.length)await r.start();else retry(r);await tick();
   assert.equal(css(r,'wallet-recommend-card').length,0,key);assert.deepEqual(frameNodes(r),[],key);assert.match(text(r.tree),/推荐商品读取失败/u,key);assert.equal(css(r,'wallet-recharge').length,1);}
  variant=undefined;retry(r);await tick();loadPictures(r);await tick();assert.deepEqual(frameUrls(r),['/static/frame.png']);assert.equal(r.privateIO.length,1);assert.equal(r.publicIO.length,Object.keys(variants).length+1);
 }finally{r.finish();}
});
test('all exact v1-v3 standalone anonymous transports persist and reject new frame field/version; v4 rejects old exact pages',async()=>{
 const r=mount({allowV1:true,allowV2:true,allowV3:true,products:[framed(71)]});
 try{await r.start();const v1=r.load(path.join(root,'src/api/walletRecommendations.ts')),v2=r.load(path.join(root,'src/api/walletRecommendationBadges.ts')),v3=r.load(path.join(root,'src/api/walletRecommendationLabelIcons.ts')),v4=r.load(path.join(root,'src/api/walletRecommendationActivityFrames.ts'));
  assert.deepEqual([r.v1IO.length,r.v2IO.length,r.v3IO.length],[0,0,0]);const one=await v1.apiWalletRecommendations(1),two=await v2.apiWalletRecommendationsV2(1),three=await v3.apiWalletRecommendationsV3(1);
  assert.deepEqual(Object.keys(one.list[0]).sort(),['id','media','price','target','title']);assert.deepEqual(Object.keys(two.list[0].labels[0]).sort(),['id','name']);
  assert.deepEqual(Object.keys(three.list[0]).sort(),['brand','id','labels','media','price','target','title']);assert.deepEqual(Object.keys(three.list[0].labels[0]).sort(),['id','media','name','style_type']);assert.equal(three.list[0].labels[0].name,'旧图标');
  const a={version:1,page:1,limit:10,count:1,list:[baseCard(71)]},b=v2Page(1),c=v3Page(1),d=v4Page(1,[v4Card(71,{activity_frame:activityFrame(7)})]);
  const decoders=[v1.decodeWalletRecommendations,v2.decodeWalletRecommendationsV2,v3.decodeWalletRecommendationsV3,v4.decodeWalletRecommendationsV4];
  for(const [i,decode] of decoders.entries())for(const [j,wire] of [a,b,c,d].entries()){
   if(i===j)assert.equal(decode(wire,1).list[0].id,71);else assert.throws(()=>decode(wire,1),/响应无效/u,i+':'+j);
  }
  assert.throws(()=>v3.decodeWalletRecommendationsV3({...d,version:3},1),/响应无效/u);
  for(const bound of [2_000,2_147_483_648_000]){const f=activityFrame(7,'边框','/static/frame.png','/static/frame.png',new Date(bound).toISOString());assert.equal(v4.decodeWalletRecommendationsV4(v4Page(1,[v4Card(71,{activity_frame:f})]),1).list[0].activityFrame.endsAt,bound);}
  await assert.rejects(v4.apiWalletRecommendationsV4(0),/响应无效/u);await assert.rejects(v4.apiWalletRecommendationsV4(1001),/响应无效/u);
  assert.deepEqual(requests(r),[{page:1,limit:10}]);assert.equal(r.privateIO.length,1);
 }finally{r.finish();}
});
test('exact Unicode 255-code-point frame name, positive int32 identity and canonical media survive without textual promotion or product alteration',async()=>{
 const name='👩‍💻'+ '😀'.repeat(252),r=mount({authenticated:false,products:[framed(71,activityFrame(2147483647,name),{title:'不变商品',price:'0.00'})]});
 try{await r.start();loadPictures(r);await tick();assert.equal(frameNodes(r).length,1);assert.match(lease(frameNodes(r)[0]),/:2147483647$/u);assert.ok(!text(r.tree).includes(name));assert.equal(text(css(r,'wallet-recommend-price')[0]),'¥0.00');assert.deepEqual(titles(r),['不变商品']);assert.equal(r.publicIO.length,1);
 }finally{r.finish();}
});
test('same frame identity across two products has independent exact row lease and local frame failure',async()=>{
 const r=mount({products:[framed(1,activityFrame(7),{labels:[iconBadge(7,'图标A','/static/logo.png')]}),framed(2,activityFrame(7),{labels:[iconBadge(7,'图标B','/static/logo.png')]})]});
 try{await r.start();const [first,second]=pictures(r);pictureLoad(second);await tick();assert.equal(frameNodes(r).length,1);assert.match(lease(frameNodes(r)[0]),/:2:7$/u);
  pictureLoad(first);await tick();const [a,b]=frameNodes(r);assert.notEqual(lease(a),lease(b));frameActivity(a);await tick();assert.deepEqual(frameNodes(r),[b]);assert.deepEqual(pictures(r),[first,second]);assert.deepEqual(iconNames(r),['图标A','图标B']);
  assert.equal(css(r,'wallet-recommend-open').length,2);assert.equal(r.publicIO.length,1);assert.deepEqual(r.navigations,[]);
 }finally{r.finish();}
});
test('main image missing, pre-load failure, post-load failure and late load cannot display frame over placeholder',async()=>{
 const r=mount({authenticated:false,products:[framed(1,activityFrame(7),{image_source:'',image:''}),framed(2),framed(3)]});
 try{await r.start();const [a,b]=pictures(r);assert.equal(css(r,'wallet-recommend-placeholder').length,1);const oldLoad=handler(a,'onLoad');replay(handler(a,'onError'),nativeEvent(lease(a)));await tick();
  replay(oldLoad,nativeEvent(lease(a)));await tick();assert.equal(frameNodes(r).length,0);pictureLoad(b);await tick();assert.equal(frameNodes(r).length,1);assert.match(lease(frameNodes(r)[0]),/:3:7$/u);
  replay(handler(b,'onError'),nativeEvent(lease(b)));await tick();assert.equal(frameNodes(r).length,0);assert.equal(css(r,'wallet-recommend-placeholder').length,3);assert.equal(css(r,'wallet-recommend-open').length,3);assert.equal(r.publicIO.length,1);
 }finally{r.finish();}
});
test('label icon load error and frame load error retire only own visual slot, never card or base picture or navigation',async()=>{
 const r=mount({authenticated:false,products:[framed(71,activityFrame(7),{labels:[iconBadge(7,'同 ID 标签','/static/logo.png'),iconBadge(8,'其他标签','/static/logo.png')]})]});
 try{await r.start();loadPictures(r);await tick();const frame=frameNodes(r)[0],picture=pictures(r)[0],open=css(r,'wallet-recommend-open')[0];replay(handler(iconNodes(r)[0],'onError'));await tick();
  assert.deepEqual(labels(r),['同 ID 标签']);assert.strictEqual(frameNodes(r)[0],frame);assert.strictEqual(pictures(r)[0],picture);frameActivity(frame);await tick();
  assert.equal(frameNodes(r).length,0);assert.deepEqual(iconNames(r),['其他标签']);assert.strictEqual(pictures(r)[0],picture);assert.strictEqual(css(r,'wallet-recommend-open')[0],open);tap(open);assert.deepEqual(r.navigations,['/pages/goods/detail?id=71']);assert.equal(r.publicIO.length,1);
 }finally{r.finish();}
});
test('independent exact frame authority exclusive instant and signed capability deadlines expire locally in nearest order',async()=>{
 const time=clock(),rows=[framed(1,activityFrame(7,'活动时间先结束','/api/assets/7',imageTicket(7,at/1000+5),frameDeadline(1))),
  framed(2,activityFrame(7,'签名先结束','/api/assets/7',imageTicket(7,at/1000+2),frameDeadline(5))),
  framed(3,activityFrame(8,'后续活动','/static/frame.png','/static/frame.png',frameDeadline(3)),{labels:[iconBadge(8,'标签','/static/logo.png')]})],r=mount({products:rows});
 try{await r.start();loadPictures(r);await tick();assert.equal(frameNodes(r).length,3);time.jump(999);await tick();assert.equal(frameNodes(r).length,3);
  time.jump(1);await tick();assert.deepEqual(frameNodes(r).map(lease).map(v=>v.split(':').slice(-2)),[['2','7'],['3','8']]);
  time.jump(1000);await tick();assert.equal(frameNodes(r).length,1);assert.match(lease(frameNodes(r)[0]),/:3:8$/u);time.jump(1000);await tick();assert.equal(frameNodes(r).length,0);
  assert.equal(pictures(r).length,3);assert.deepEqual(iconNames(r),['标签']);assert.equal(css(r,'wallet-recommend-open').length,3);assert.doesNotMatch(text(r.tree),/部分推荐图片已过期/u);assert.equal(r.publicIO.length,1);assert.equal(r.privateIO.length,1);
 }finally{r.finish();time.restore();}
});
test('base picture capability expiry hides ready overlay but independent label and exact activity navigation survive',async()=>{
 const time=clock(),expiry=frameDeadline(2),r=mount({products:[framed(71,activityFrame(7),{image_source:'/api/assets/71',image:imageTicket(71,at/1000+1),labels:[iconBadge(8,'标签','/static/logo.png')],recommendation_target:target(71,'seckill',80,expiry)})]});
 try{await r.start();const old=handler(pictures(r)[0],'onLoad');loadPictures(r);await tick();assert.equal(frameNodes(r).length,1);assert.equal(iconNodes(r).length,1);
  time.jump(1000);replay(old);await tick();assert.equal(frameNodes(r).length,0);assert.equal(pictures(r).length,0);assert.equal(css(r,'wallet-recommend-placeholder').length,1);assert.equal(iconNodes(r).length,1);assert.equal(css(r,'wallet-recommend-open').length,1);
  time.jump(1000);await tick();assert.equal(css(r,'wallet-recommend-open').length,0);assert.match(text(r.tree),/活动已结束/u);assert.equal(r.publicIO.length,1);
 }finally{r.finish();time.restore();}
});
test('held v4 page response after frame authority expiry and delayed base load after signature expiry never installs overlay',async()=>{
 const time=clock(),wait=deferred(),r=mount({authenticated:false,public:()=>wait.promise});
 try{await r.start();time.jump(1000);wait.resolve(receipt(page(1,[framed(1,activityFrame(7,'过期','/static/frame.png','/static/frame.png',frameDeadline(1))),
   framed(2,activityFrame(7,'签名短','/api/assets/7',imageTicket(7,at/1000+2),frameDeadline(10)))])));await tick();assert.equal(pictures(r).length,2);
  pictureLoad(pictures(r)[0]);await tick();assert.equal(frameNodes(r).length,0);time.jump(1000);pictureLoad(pictures(r)[1]);await tick();assert.equal(frameNodes(r).length,0);assert.equal(css(r,'wallet-recommend-open').length,2);assert.equal(r.publicIO.length,1);
 }finally{wait.resolve({transport:'retired'});r.finish();time.restore();}
});
test('actual frame 10+1 paging retains ready picture and accepted first frame host, no implicit overlay on next unloaded picture',async()=>{
 const rows=Array.from({length:11},(_,i)=>framed(i+1)),r=mount({products:rows});
 try{await r.start();pictureLoad(pictures(r)[0]);await tick();const first=pictures(r)[0],overlay=frameNodes(r)[0];more(r);await tick();
  assert.equal(pictures(r).length,11);assert.strictEqual(pictures(r)[0],first);assert.deepEqual(frameNodes(r),[overlay]);pictureLoad(pictures(r)[10]);await tick();assert.equal(frameNodes(r).length,2);assert.strictEqual(frameNodes(r)[0],overlay);assert.match(lease(frameNodes(r)[1]),/:11:7$/u);assert.deepEqual(requests(r),[{page:1,limit:10},{page:2,limit:10}]);assert.match(text(r.tree),/没有更多推荐了/u);
 }finally{r.finish();}
});
test('malformed appended frame retains old ready picture/overlay and retries only exact next page; changed catalogue resets readiness',async()=>{
 const rows=Array.from({length:11},(_,i)=>framed(i+1));let mode='bad';const r=mount({products:rows,public:c=>c.data.page===2&&mode==='bad'?receipt(page(2,rows,{list:[framed(11,{image:'/raw'})]})):c.data.page===2&&mode==='changed'?receipt(page(2,rows,{count:10,list:[]})):undefined});
 try{await r.start();pictureLoad(pictures(r)[0]);await tick();const old=frameNodes(r)[0];more(r);await tick();assert.deepEqual(frameNodes(r),[old]);assert.match(text(r.tree),/已显示上次读取的商品/u);
  mode='changed';retry(r);await tick();assert.equal(frameNodes(r).length,0);assert.equal(pictures(r).length,0);assert.match(text(r.tree),/推荐商品已变化/u);
  mode='ok';retry(r);await tick();assert.equal(pictures(r).length,10);assert.equal(frameNodes(r).length,0);assert.deepEqual(requests(r).map(v=>v.page),[1,2,2,1]);assert.equal(r.privateIO.length,1);
 }finally{r.finish();}
});
test('same product/frame refresh retires old picture load, overlay error, recycled dataset and stale timer before new ready frame',async()=>{
 const time=clock();let calls=0;const r=mount({public:c=>receipt(page(c.data.page,[framed(71,activityFrame(7,'边框','/api/assets/7',imageTicket(7,at/1000+(++calls===1?1:20))))]))});
 try{await r.start();const oldPicture=pictures(r)[0],oldLoad=handler(oldPicture,'onLoad'),oldPictureLease=lease(oldPicture);pictureLoad(oldPicture);await tick();const old=frameNodes(r)[0],oldError=handler(old,'onError'),oldLease=lease(old);
  const oldTimer=[...time.timers.values()].find(t=>t.due===at+1000);assert.ok(oldTimer);refresh(r);await tick();const freshPicture=pictures(r)[0];
  assert.notEqual(lease(freshPicture),oldPictureLease);replay(oldLoad,nativeEvent(oldPictureLease));replay(handler(freshPicture,'onLoad'),nativeEvent(oldPictureLease));await tick();assert.equal(frameNodes(r).length,0);
  pictureLoad(freshPicture);await tick();const fresh=frameNodes(r)[0];assert.notEqual(lease(fresh),oldLease);replay(oldError,nativeEvent(oldLease));replay(handler(fresh,'onError'),nativeEvent(oldLease));
  oldTimer.fn(...oldTimer.args);time.jump(1000);await tick();assert.deepEqual(frameUrls(r),[imageTicket(7,at/1000+20)]);assert.strictEqual(frameNodes(r)[0],fresh);assert.equal(r.publicIO.length,2);
 }finally{r.finish();time.restore();}
});
test('native recycled frame, label and product datasets cannot cross rows or visual slot types',async()=>{
 const r=mount({platform:'MP-WEIXIN',authenticated:false,products:[framed(1,activityFrame(7),{labels:[iconBadge(7,'图标','/static/logo.png')]}),framed(2)]});
 try{await r.start();const [a,b]=pictures(r),icon=iconNodes(r)[0];replay(handler(a,'onLoad'),nativeEvent(lease(b)));replay(handler(b,'onLoad'),nativeEvent(lease(icon)));await tick();assert.equal(frameNodes(r).length,0);
  pictureLoad(a);pictureLoad(b);await tick();const [x,y]=frameNodes(r);
  for(const [node,event,foreign] of [[x,'onError',y],[y,'onError',x],[x,'onError',a],[x,'onError',icon],[a,'onError',x],[icon,'onError',x]])replay(handler(node,event),nativeEvent(lease(foreign)));
  await tick();assert.deepEqual(frameNodes(r),[x,y]);assert.equal(pictures(r).length,2);assert.equal(iconNodes(r).length,1);frameActivity(y);await tick();assert.deepEqual(frameNodes(r),[x]);assert.equal(r.publicIO.length,1);
 }finally{r.finish();}
});
for(const edge of ['actor','renew','hide','hash','document','unload'])test('v4 frame and base load callbacks retire across '+edge+' and cannot affect fresh same row/frame identity',async()=>{
 const dom=browser();let calls=0;const r=mount({public:c=>receipt(page(c.data.page,[framed(71,activityFrame(7,'活动','/uploads/frame-'+(++calls)+'.png'))]))});
 try{await r.start();const oldPicture=pictures(r)[0],oldLoad=handler(oldPicture,'onLoad'),oldPictureLease=lease(oldPicture);pictureLoad(oldPicture);await tick();const oldFrame=frameNodes(r)[0],oldError=handler(oldFrame,'onError'),oldFrameLease=lease(oldFrame);
  if(edge==='actor')r.auth.setLogin('frame-new-synthetic',22);else if(edge==='renew')r.auth.setLogin(r.auth.token,11);else if(edge==='hide'){r.hooks.onHide();r.hooks.onShow();}
  else if(edge==='hash'){window.location.hash='#/pages/user/index';window.location.hash='#'+WALLET;dom.w.fire('hashchange');}
  else if(edge==='document'){document.visibilityState='hidden';document.visibilityState='visible';dom.d.fire('visibilitychange');}else r.unmount();
  await tick();replay(oldLoad,nativeEvent(oldPictureLease));replay(oldError,nativeEvent(oldFrameLease));await tick();assert.equal(frameNodes(r).length,0);assert.deepEqual(r.navigations,[]);
  if(edge==='unload'){assert.equal(pictures(r).length,0);assert.equal(r.publicIO.length,1);}
  else{const main=pictures(r)[0];assert.notEqual(lease(main),oldPictureLease);replay(handler(main,'onLoad'),nativeEvent(oldPictureLease));await tick();assert.equal(frameNodes(r).length,0);
   pictureLoad(main);await tick();const fresh=frameNodes(r)[0];assert.notEqual(lease(fresh),oldFrameLease);replay(handler(fresh,'onError'),nativeEvent(oldFrameLease));await tick();assert.deepEqual(frameUrls(r),['/uploads/frame-2.png']);assert.equal(r.publicIO.length,2);}
 }finally{r.finish();assert.equal(dom.w.m.size,0);assert.equal(dom.d.m.size,0);dom.restore();}
});
test('late retired public frame response cannot attach old media to same product/frame after actor replacement',async()=>{
 const a=deferred(),b=deferred();let calls=0;const r=mount({public:()=>++calls===1?a.promise:b.promise});
 try{await r.start();r.auth.setLogin('frame-next',22);await tick();b.resolve(receipt(page(1,[framed(71,activityFrame(7,'新','/uploads/new-frame.png'))])));await tick();loadPictures(r);await tick();
  const fresh=frameNodes(r)[0];assert.deepEqual(frameUrls(r),['/uploads/new-frame.png']);a.resolve(receipt(page(1,[framed(71,activityFrame(7,'旧','/uploads/old-frame.png'))])));await tick();
  assert.deepEqual(frameNodes(r),[fresh]);assert.deepEqual(frameUrls(r),['/uploads/new-frame.png']);assert.equal(r.publicIO.length,2);assert.deepEqual(r.navigations,[]);
 }finally{a.resolve({transport:'retired'});b.resolve({transport:'retired'});r.finish();}
});
for(const platform of ['MP-WEIXIN','APP-PLUS'])test('actual '+platform+' v4 frame uses portable authorized image, readiness and decorative nonnavigation with no global URL',async()=>{
 const time=clock(),r=mount({platform,authenticated:false,products:[framed(71,activityFrame(7,'签名边框','/api/assets/7',imageTicket(7)),{labels:[iconBadge(8,'标签','/uploads/label.png')]}),framed(72,activityFrame(9,'公开边框','/uploads/frame.png'))]}),saved=global.URL;
 try{global.URL=undefined;await r.start();assert.equal(frameNodes(r).length,0);loadPictures(r);await tick();assert.deepEqual(frameUrls(r),[BASE+imageTicket(7),BASE+'/uploads/frame.png']);assert.deepEqual(iconUrls(r),[BASE+'/uploads/label.png']);
  for(const n of frameNodes(r)){assert.equal(n.props['aria-hidden'],'true');assert.equal(n.props.onTap,undefined);assert.equal(n.props.href,undefined);}assert.deepEqual(r.navigations,[]);assert.deepEqual(r.privateIO,[]);
  tap(css(r,'wallet-recommend-open')[0]);assert.deepEqual(r.navigations,['/pages/goods/detail?id=71']);assert.equal(r.publicIO.length,1);
 }finally{global.URL=saved;r.finish();time.restore();}
});
test('signed current frame and local error remain independent of held/failed private summary and explicit private retry',async()=>{
 const wait=deferred();let first=true;const r=mount({private:()=>first?(first=false,wait.promise):receipt(summary(11)),products:[framed(71,activityFrame(7),{labels:[iconBadge(8,'边框旁标签','/static/logo.png')]})]});
 try{await r.start();loadPictures(r);await tick();const frame=frameNodes(r)[0];assert.ok(frame);assert.equal(css(r,'wallet-balance-amount').length,0);wait.resolve({transport:'private offline'});await tick();
  assert.match(text(r.tree),/账户余额读取失败/u);assert.deepEqual(frameNodes(r),[frame]);frameActivity(frame);await tick();assert.equal(frameNodes(r).length,0);assert.equal(pictures(r).length,1);assert.deepEqual(iconNames(r),['边框旁标签']);
  tap(css(r,'wallet-retry')[0]);await tick();assert.equal(text(css(r,'wallet-balance-amount')[0]),'¥10.01');assert.deepEqual(iconNames(r),['边框旁标签']);assert.equal(frameNodes(r).length,0);assert.equal(r.publicIO.length,1);assert.equal(r.privateIO.length,2);
 }finally{wait.resolve({transport:'retired'});r.finish();}
});

// D288 explicit v5 optional opaque colour palettes for verified style1 text
// labels. Transport contains only structured integer channels, not raw CSS.
const rgb=(r,g=r,b=r)=>({r,g,b});
const paletteFixture=(text=rgb(10,20,30),background=rgb(250,240,230),border=rgb(0,15,255))=>({text,background,border});
const colored=(id,name,palette=paletteFixture())=>({...textBadge(id,name),palette});
const paletteNodes=r=>css(r,'wallet-recommend-label');
const renderedPalettes=r=>paletteNodes(r).map(n=>[text(n),n.props.style]);
const exactStyle=(color='#0a141e',backgroundColor='#faf0e6',borderColor='#000fff')=>({color,backgroundColor,borderColor});
test('actual v5 guest text palette renders exact local six-digit colours only on style1 text; null default and style2 icon remain unchanged',async()=>{
 const r=mount({authenticated:false,products:[card(71,{brand:badge(3,'公开品牌'),price:'0.10',labels:[colored(7,'配置 <b>标签</b>'),textBadge(8,'默认文字'),iconBadge(9,'图片标签','/static/logo.png'),iconBadge(10,'无图片文本')]})]});
 try{await r.start();assert.deepEqual(renderedPalettes(r),[['配置 <b>标签</b>',exactStyle()],['默认文字',undefined],['无图片文本',undefined]]);assert.deepEqual(iconNames(r),['图片标签']);
  assert.equal(nodes(r.tree,n=>['a','b','rich-text'].includes(n.tag)).length,0);for(const n of paletteNodes(r))for(const attr of ['onClick','onTap','href','src','role'])assert.equal(n.props[attr],undefined);
  for(const n of [iconNodes(r)[0],css(r,'wallet-recommend-brand')[0],pictures(r)[0],css(r,'wallet-recommend-open')[0],css(r,'wallet-recommend-card')[0]])assert.equal(n.props.style,undefined);
  assert.deepEqual(r.privateIO,[]);assert.equal(text(css(r,'wallet-recommend-price')[0]),'¥0.10');assert.deepEqual(r.navigations,[]);tap(css(r,'wallet-recommend-open')[0]);assert.deepEqual(r.navigations,['/pages/goods/detail?id=71']);assert.deepEqual(requests(r),[{page:1,limit:10}]);
 }finally{r.finish();}
});
test('opaque RGB endpoints and exact absent border render a constant transparent border without changing label text or geometry',async()=>{
 const r=mount({authenticated:false,products:[card(71,{labels:[colored(7,'黑白',paletteFixture(rgb(0),rgb(255),null)),colored(8,'白黑',paletteFixture(rgb(255),rgb(0),rgb(255,0,16)))]})]});
 try{await r.start();assert.deepEqual(renderedPalettes(r),[['黑白',exactStyle('#000000','#ffffff','transparent')],['白黑',exactStyle('#ffffff','#000000','#ff0010')]]);
  for(const n of paletteNodes(r))assert.deepEqual(Object.keys(n.props.style).sort(),['backgroundColor','borderColor','color']);
  const src=fs.readFileSync(path.join(root,'src/components/WalletRecommendations.vue'),'utf8');assert.match(src,/\.wallet-recommend-label\{max-width:100%;border:1rpx solid #e6d8d0;border-radius:8rpx/);assert.equal(r.publicIO.length,1);
 }finally{r.finish();}
});
test('unrounded contrast floor accepts actual adjacent readable RGB pairs and falls back entire preset for below-floor valid channels',async()=>{
 const r=mount({authenticated:false,products:[card(71,{labels:[
  colored(1,'黑灰可读',paletteFixture(rgb(0),rgb(117))),colored(2,'黑灰不足',paletteFixture(rgb(0),rgb(116))),
  colored(3,'白灰可读',paletteFixture(rgb(255),rgb(118))),colored(4,'白灰不足',paletteFixture(rgb(255),rgb(119))),
  colored(5,'相同颜色',paletteFixture(rgb(255,1,1),rgb(255,1,1),rgb(0))),colored(6,'小通道可读',paletteFixture(rgb(10,11,0),rgb(255,254,253),null))
 ]})]});
 try{await r.start();assert.deepEqual(renderedPalettes(r),[
  ['黑灰可读',exactStyle('#000000','#757575')],['黑灰不足',undefined],['白灰可读',exactStyle('#ffffff','#767676')],['白灰不足',undefined],['相同颜色',undefined],['小通道可读',exactStyle('#0a0b00','#fffefd','transparent')]
 ]);assert.equal(css(r,'wallet-recommend-card').length,1);assert.equal(r.publicIO.length,1);assert.doesNotMatch(text(r.tree),/推荐商品读取失败/u);
 }finally{r.finish();}
});
test('strict v5 label/palette/RGB structural variants and style2 nonnull cannot introduce raw CSS or unbounded channel; explicit retry only',async()=>{
 const variants={v1:d=>d.version=1,v2:d=>d.version=2,v3:d=>d.version=3,v4:d=>d.version=4,missing:d=>delete d.list[0].labels[0].palette,
  extraLabel:d=>d.list[0].labels[0].color='red',imagePalette:d=>d.list[0].labels[1].palette=paletteFixture(),
  string:p=>p.labels[0].palette='red',array:p=>p.labels[0].palette=[],bool:p=>p.labels[0].palette=false,
  raw:p=>p.labels[0].palette={color:'#000',background:'url(x)'},missingText:p=>delete p.labels[0].palette.text,missingBackground:p=>delete p.labels[0].palette.background,missingBorder:p=>delete p.labels[0].palette.border,
  extraPreset:p=>p.labels[0].palette.style='background:url(x)',unknownPreset:p=>p.labels[0].palette.foreground=rgb(10),
  textNull:p=>p.labels[0].palette.text=null,textArray:p=>p.labels[0].palette.text=[0,0,0],textRaw:p=>p.labels[0].palette.text='#000',
  backgroundNull:p=>p.labels[0].palette.background=null,borderRaw:p=>p.labels[0].palette.border='transparent',borderArray:p=>p.labels[0].palette.border=[],
  channelMissing:p=>delete p.labels[0].palette.text.r,channelExtra:p=>p.labels[0].palette.background.a=1,channelString:p=>p.labels[0].palette.text.r='0',
  channelBoolean:p=>p.labels[0].palette.background.r=true,channelNegative:p=>p.labels[0].palette.text.g=-1,channelOverflow:p=>p.labels[0].palette.border.b=256,channelFraction:p=>p.labels[0].palette.text.b=1.5,
  channelNull:p=>p.labels[0].palette.background.r=null,channelNaN:p=>p.labels[0].palette.text.g=NaN,channelInf:p=>p.labels[0].palette.text.g=Infinity,
  channelHuge:p=>p.labels[0].palette.text.g=Number.MAX_SAFE_INTEGER+1,extraProto:p=>Object.defineProperty(p.labels[0].palette.text,'__proto__',{value:'x',enumerable:true}),
 };
 let variant;const envelope=new Set(['v1','v2','v3','v4','missing','extraLabel','imagePalette']),r=mount({public:c=>{const d=page(c.data.page,[card(71,{labels:[colored(7,'颜色'),iconBadge(8,'图标','/static/logo.png')]})]);if(variant)variants[variant](envelope.has(variant)?d:d.list[0]);return receipt(d);}});
 try{for(const name of Object.keys(variants)){variant=name;if(!r.publicIO.length)await r.start();else retry(r);await tick();assert.equal(css(r,'wallet-recommend-card').length,0,name);assert.deepEqual(paletteNodes(r),[],name);assert.match(text(r.tree),/推荐商品读取失败/u,name);assert.equal(css(r,'wallet-recharge').length,1);}
  variant=undefined;retry(r);await tick();assert.deepEqual(renderedPalettes(r),[['颜色',exactStyle()]]);assert.deepEqual(iconNames(r),['图标']);assert.equal(r.privateIO.length,1);assert.equal(r.publicIO.length,Object.keys(variants).length+1);
 }finally{r.finish();}
});
test('all exact v1-v4 anonymous standalone transports remain separate and mutually reject v5 with palette, v5 rejects old exact wire',async()=>{
 const r=mount({allowV1:true,allowV2:true,allowV3:true,allowV4:true,products:[card(71,{labels:[colored(7,'现颜色')]})]});
 try{await r.start();const v1=r.load(path.join(root,'src/api/walletRecommendations.ts')),v2=r.load(path.join(root,'src/api/walletRecommendationBadges.ts')),v3=r.load(path.join(root,'src/api/walletRecommendationLabelIcons.ts')),v4=r.load(path.join(root,'src/api/walletRecommendationActivityFrames.ts')),v5=r.load(path.join(root,'src/api/walletRecommendationLabelColors.ts'));
  assert.deepEqual([r.v1IO.length,r.v2IO.length,r.v3IO.length,r.v4IO.length],[0,0,0,0]);
  const one=await v1.apiWalletRecommendations(1),two=await v2.apiWalletRecommendationsV2(1),three=await v3.apiWalletRecommendationsV3(1),four=await v4.apiWalletRecommendationsV4(1);
  assert.deepEqual(Object.keys(one.list[0]).sort(),['id','media','price','target','title']);assert.deepEqual(Object.keys(two.list[0].labels[0]).sort(),['id','name']);
  assert.deepEqual(Object.keys(three.list[0].labels[0]).sort(),['id','media','name','style_type']);assert.deepEqual(Object.keys(four.list[0]).sort(),['activityFrame','brand','id','labels','media','price','target','title']);assert.deepEqual(Object.keys(four.list[0].labels[0]).sort(),['id','media','name','style_type']);
  const a={version:1,page:1,limit:10,count:1,list:[baseCard(71)]},b=v2Page(1),c=v3Page(1),d=v4Page(1,[v4Card(71,{labels:[textBadge(7,'旧')],activity_frame:null})]),e=page(1,[card(71,{labels:[colored(7,'新的')]})]);
  const decoders=[v1.decodeWalletRecommendations,v2.decodeWalletRecommendationsV2,v3.decodeWalletRecommendationsV3,v4.decodeWalletRecommendationsV4,v5.decodeWalletRecommendationsV5];
  for(const [i,decode] of decoders.entries())for(const [j,wire] of [a,b,c,d,e].entries())if(i===j)assert.equal(decode(wire,1).list[0].id,71);else assert.throws(()=>decode(wire,1),/响应无效/u,i+':'+j);
  assert.throws(()=>v4.decodeWalletRecommendationsV4({...e,version:4},1),/响应无效/u);
  await assert.rejects(v5.apiWalletRecommendationsV5(0),/响应无效/u);await assert.rejects(v5.apiWalletRecommendationsV5(1001),/响应无效/u);assert.deepEqual(renderedPalettes(r),[['现颜色',exactStyle()]]);assert.deepEqual(requests(r),[{page:1,limit:10}]);assert.equal(r.privateIO.length,1);
 }finally{r.finish();}
});
test('same verified label identity across distinct admitted products uses only its corresponding ordered palette and no name deduplication',async()=>{
 const rows=[card(1,{labels:[colored(7,'同名',paletteFixture(rgb(0),rgb(255),null)),colored(9,'同名',paletteFixture(rgb(255),rgb(0)))]}),card(2,{labels:[colored(7,'同名',paletteFixture(rgb(255),rgb(118))),textBadge(9,'同名')]})],r=mount({authenticated:false,products:rows});
 try{await r.start();assert.deepEqual(renderedPalettes(r),[['同名',exactStyle('#000000','#ffffff','transparent')],['同名',exactStyle('#ffffff','#000000')],['同名',exactStyle('#ffffff','#767676')],['同名',undefined]]);assert.deepEqual(titles(r),rows.map(v=>v.title));assert.deepEqual(r.navigations,[]);assert.equal(r.publicIO.length,1);
 }finally{r.finish();}
});
test('exact maximum configured 100 labels preserves Unicode name order with individually admitted text colors and style2 fallback',async()=>{
 const all=Array.from({length:100},(_,i)=>i%3===0?colored(i+1,i===0?'👩‍💻'+'😀'.repeat(252):'文字'+i):i%3===1?textBadge(i+1,'默认'+i):iconBadge(i+1,'无图'+i)),r=mount({authenticated:false,products:[card(71,{labels:all})]});
 try{await r.start();assert.deepEqual(paletteNodes(r).map(text),all.map(v=>v.name));for(const [i,n] of paletteNodes(r).entries())assert.deepEqual(n.props.style,i%3===0?exactStyle():undefined);assert.equal(css(r,'wallet-recommend-card').length,1);assert.equal(r.publicIO.length,1);
 }finally{r.finish();}
});
test('style2 image failure and signed capability expiry keep original plain safe text preset while admitted style1 colors stay exact',async()=>{
 const time=clock(),r=mount({authenticated:false,products:[card(71,{labels:[colored(7,'配置'),iconBadge(8,'错误后文字','/static/logo.png'),iconBadge(9,'过期后文字','/api/assets/9',imageTicket(9,at/1000+1))]})]});
 try{await r.start();assert.deepEqual(renderedPalettes(r),[['配置',exactStyle()]]);const textHost=paletteNodes(r)[0];replay(handler(iconNodes(r)[0],'onError'));await tick();
  assert.deepEqual(renderedPalettes(r),[['配置',exactStyle()],['错误后文字',undefined]]);assert.strictEqual(paletteNodes(r)[0],textHost);
  time.jump(1000);await tick();assert.deepEqual(renderedPalettes(r),[['配置',exactStyle()],['错误后文字',undefined],['过期后文字',undefined]]);assert.strictEqual(paletteNodes(r)[0],textHost);assert.equal(pictures(r).length,1);assert.equal(r.publicIO.length,1);
 }finally{r.finish();time.restore();}
});
test('palette does not alter current frame readiness, frame local error, base image failure or independent explicit target',async()=>{
 const r=mount({products:[framed(71,activityFrame(7),{labels:[colored(7,'文字颜色'),iconBadge(8,'图片标签','/static/logo.png')]})]});
 try{await r.start();const labelNode=paletteNodes(r)[0],main=pictures(r)[0];assert.equal(frameNodes(r).length,0);pictureLoad(main);await tick();const frame=frameNodes(r)[0];assert.ok(frame);assert.equal(frame.props.style,undefined);assert.deepEqual(labelNode.props.style,exactStyle());
  frameActivity(frame);await tick();assert.equal(frameNodes(r).length,0);assert.strictEqual(paletteNodes(r)[0],labelNode);assert.deepEqual(iconNames(r),['图片标签']);
  replay(handler(main,'onError'),nativeEvent(lease(main)));await tick();assert.equal(css(r,'wallet-recommend-placeholder').length,1);assert.deepEqual(renderedPalettes(r),[['文字颜色',exactStyle()]]);assert.strictEqual(paletteNodes(r)[0],labelNode);
  tap(css(r,'wallet-recommend-open')[0]);assert.deepEqual(r.navigations,['/pages/goods/detail?id=71']);assert.equal(r.publicIO.length,1);assert.equal(r.privateIO.length,1);
 }finally{r.finish();}
});
test('independent activity-frame and main-image expiry, activity navigation expiry and label icon deadline do not change admitted text palette',async()=>{
 const time=clock(),r=mount({products:[framed(71,activityFrame(7,'边框','/static/frame.png','/static/frame.png',frameDeadline(1)),{image_source:'/api/assets/71',image:imageTicket(71,at/1000+3),recommendation_target:target(71,'seckill',80,frameDeadline(4)),labels:[colored(7,'配置'),iconBadge(8,'图标','/api/assets/8',imageTicket(8,at/1000+2))]})]});
 try{await r.start();loadPictures(r);await tick();const labelNode=paletteNodes(r)[0];assert.equal(frameNodes(r).length,1);
  time.jump(1000);await tick();assert.equal(frameNodes(r).length,0);assert.equal(iconNodes(r).length,1);
  time.jump(1000);await tick();assert.deepEqual(renderedPalettes(r),[['配置',exactStyle()],['图标',undefined]]);
  time.jump(1000);await tick();assert.equal(pictures(r).length,0);assert.equal(css(r,'wallet-recommend-open').length,1);
  time.jump(1000);await tick();assert.equal(css(r,'wallet-recommend-open').length,0);assert.strictEqual(paletteNodes(r)[0],labelNode);assert.deepEqual(labelNode.props.style,exactStyle());assert.equal(r.publicIO.length,1);
 }finally{r.finish();time.restore();}
});
test('actual v5 stable 10+1 paging preserves exact first palette node and each persisted next row color order',async()=>{
 const rows=Array.from({length:11},(_,i)=>card(i+1,{labels:[colored(7,'文字'+i,i%2===0?paletteFixture(rgb(0),rgb(255),null):paletteFixture(rgb(255),rgb(0)))]})),r=mount({authenticated:false,products:rows});
 try{await r.start();const first=paletteNodes(r)[0];assert.equal(paletteNodes(r).length,10);more(r);await tick();assert.equal(paletteNodes(r).length,11);assert.strictEqual(paletteNodes(r)[0],first);
  assert.deepEqual(renderedPalettes(r),rows.map((_,i)=>['文字'+i,i%2===0?exactStyle('#000000','#ffffff','transparent'):exactStyle('#ffffff','#000000')]));assert.deepEqual(requests(r).map(v=>v.page),[1,2]);assert.match(text(r.tree),/没有更多推荐了/u);
 }finally{r.finish();}
});
test('malformed appended palette keeps prior exact colored host, retries only next page; changed count retires entire previous palette state',async()=>{
 const rows=Array.from({length:11},(_,i)=>card(i+1,{labels:[colored(7,'标签'+i)]}));let mode='bad';const r=mount({products:rows,public:c=>c.data.page===2&&mode==='bad'?receipt(page(2,rows,{list:[card(11,{labels:[colored(7,'坏',{text:rgb(0),background:rgb(255),border:'red'})]})]})): c.data.page===2&&mode==='changed'?receipt(page(2,rows,{count:10,list:[]})):undefined});
 try{await r.start();const first=paletteNodes(r)[0];more(r);await tick();assert.strictEqual(paletteNodes(r)[0],first);assert.deepEqual(first.props.style,exactStyle());assert.match(text(r.tree),/已显示上次读取的商品/u);
  mode='changed';retry(r);await tick();assert.equal(paletteNodes(r).length,0);assert.match(text(r.tree),/推荐商品已变化/u);mode='ok';retry(r);await tick();assert.notStrictEqual(paletteNodes(r)[0],first);assert.deepEqual(paletteNodes(r)[0].props.style,exactStyle());assert.deepEqual(requests(r).map(v=>v.page),[1,2,2,1]);assert.equal(r.privateIO.length,1);
 }finally{r.finish();}
});
test('explicit refresh of same product and label identities replaces exact palette and retires old media action callback without recoloring fresh row',async()=>{
 const time=clock();let calls=0;const r=mount({public:c=>{const first=++calls===1;return receipt(page(c.data.page,[framed(71,activityFrame(7),{labels:[colored(7,'同标签',first?paletteFixture(rgb(0),rgb(255),null):paletteFixture(rgb(255),rgb(0))),iconBadge(8,'图标','/static/logo.png')]})]));}});
 try{await r.start();loadPictures(r);await tick();const stalePicture=pictures(r)[0],staleFrame=frameNodes(r)[0],staleIcon=iconNodes(r)[0],staleLabel=paletteNodes(r)[0],oldOpen=handler(css(r,'wallet-recommend-open')[0]);refresh(r);await tick();
  assert.deepEqual(renderedPalettes(r),[['同标签',exactStyle('#ffffff','#000000')]]);assert.notStrictEqual(paletteNodes(r)[0],staleLabel);loadPictures(r);await tick();const fresh=frameNodes(r)[0];
  replay(handler(stalePicture,'onError'),nativeEvent(lease(stalePicture)));replay(handler(staleIcon,'onError'),nativeEvent(lease(staleIcon)));replay(handler(staleFrame,'onError'),nativeEvent(lease(staleFrame)));replay(oldOpen);await tick();
  assert.deepEqual(frameNodes(r),[fresh]);assert.deepEqual(iconNames(r),['图标']);assert.deepEqual(renderedPalettes(r),[['同标签',exactStyle('#ffffff','#000000')]]);assert.deepEqual(r.navigations,[]);assert.equal(r.publicIO.length,2);
 }finally{r.finish();time.restore();}
});
for(const edge of ['actor','renew','hide','hash','document','unload'])test('v5 palette held callback retires across '+edge+' and cannot adopt stale palette on fresh same product-label identity',async()=>{
 const dom=browser(),a=deferred(),b=deferred();let calls=0;const r=mount({public:()=>++calls===1?a.promise:b.promise});
 const result=value=>receipt(page(1,[card(71,{labels:[colored(7,'同标签',value)]})]));
 try{await r.start();if(edge==='actor')r.auth.setLogin('colors-new-synthetic',22);else if(edge==='renew')r.auth.setLogin(r.auth.token,11);else if(edge==='hide'){r.hooks.onHide();r.hooks.onShow();}
  else if(edge==='hash'){window.location.hash='#/pages/user/index';window.location.hash='#'+WALLET;dom.w.fire('hashchange');}else if(edge==='document'){document.visibilityState='hidden';document.visibilityState='visible';dom.d.fire('visibilitychange');}else r.unmount();
  await tick();if(edge!=='unload'){b.resolve(result(paletteFixture(rgb(255),rgb(0))));await tick();assert.deepEqual(renderedPalettes(r),[['同标签',exactStyle('#ffffff','#000000')]]);}
  a.resolve(result(paletteFixture(rgb(0),rgb(255),null)));await tick();assert.deepEqual(renderedPalettes(r),edge==='unload'?[]:[['同标签',exactStyle('#ffffff','#000000')]]);assert.deepEqual(r.navigations,[]);assert.equal(r.publicIO.length,edge==='unload'?1:2);
 }finally{a.resolve({transport:'retired'});b.resolve({transport:'retired'});r.finish();assert.equal(dom.w.m.size,0);assert.equal(dom.d.m.size,0);dom.restore();}
});
for(const platform of ['MP-WEIXIN','APP-PLUS'])test('actual '+platform+' v5 palette uses fixed local style props on plain text only with independent native picture/label/frame events',async()=>{
 const time=clock(),r=mount({platform,authenticated:false,products:[framed(71,activityFrame(7,'边框','/uploads/frame.png'),{labels:[colored(7,'配置'),iconBadge(8,'图标','/uploads/icon.png'),textBadge(9,'默认')]})]}),saved=global.URL;
 try{global.URL=undefined;await r.start();loadPictures(r);await tick();assert.deepEqual(renderedPalettes(r),[['配置',exactStyle()],['默认',undefined]]);assert.equal(frameNodes(r)[0].props.style,undefined);assert.equal(iconNodes(r)[0].props.style,undefined);
  const icon=iconNodes(r)[0],frame=frameNodes(r)[0];replay(handler(frame,'onError'),nativeEvent(lease(icon)));replay(handler(icon,'onError'),nativeEvent(lease(frame)));await tick();assert.equal(frameNodes(r).length,1);assert.equal(iconNodes(r).length,1);
  frameActivity(frame);replay(handler(icon,'onError'),nativeEvent(lease(icon)));await tick();assert.deepEqual(renderedPalettes(r),[['配置',exactStyle()],['图标',undefined],['默认',undefined]]);assert.deepEqual(r.privateIO,[]);assert.deepEqual(r.navigations,[]);
  tap(css(r,'wallet-recommend-open')[0]);assert.deepEqual(r.navigations,['/pages/goods/detail?id=71']);assert.equal(r.publicIO.length,1);
 }finally{global.URL=saved;r.finish();time.restore();}
});
test('signed v5 palettes remain independent of held/failed private summary and explicit private retry with exact anonymous public page',async()=>{
 const wait=deferred();let first=true;const r=mount({private:()=>first?(first=false,wait.promise):receipt(summary(11)),products:[card(71,{labels:[colored(7,'公开标签')]})]});
 try{await r.start();assert.equal(css(r,'wallet-balance-amount').length,0);const firstNode=paletteNodes(r)[0];assert.deepEqual(renderedPalettes(r),[['公开标签',exactStyle()]]);
  wait.resolve({transport:'private offline'});await tick();assert.match(text(r.tree),/账户余额读取失败/u);assert.strictEqual(paletteNodes(r)[0],firstNode);tap(css(r,'wallet-retry')[0]);await tick();
  assert.equal(text(css(r,'wallet-balance-amount')[0]),'¥10.01');assert.strictEqual(paletteNodes(r)[0],firstNode);assert.deepEqual(renderedPalettes(r),[['公开标签',exactStyle()]]);assert.equal(r.privateIO.length,2);assert.deepEqual(requests(r),[{page:1,limit:10}]);assert.deepEqual(r.navigations,[]);
 }finally{wait.resolve({transport:'retired'});r.finish();}
});
