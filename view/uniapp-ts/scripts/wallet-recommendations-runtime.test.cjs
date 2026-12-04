// Actual registered wallet, private balance and independent public recommendation
// SFC plus installed Vue/Pinia and existing real request layers. Native host,
// clock and synthetic network only; no product/media/provider request is real.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vue=require('vue'),pinia=require('pinia');
const {runtime,tick,deferred}=require('./uni-store-runtime.cjs');
const root=path.resolve(__dirname,'..'),V1='/api/v2/user/wallet_recommendations',PUBLIC=V1+'/v2',PRIVATE='/api/v2/user/wallet_overview';
const WALLET='/pages/user/wallet',OLD='/pages/users/user_money/index',BASE='https://cinashop-api.cinagroup.workers.dev';
const at=Date.parse('2031-01-01T08:00:00Z'),copy=x=>JSON.parse(JSON.stringify(x));
const summary=(owner,extra={})=>({version:1,owner_uid:owner,now_money:'10.01',credited_total:'20.02',debited_total:'3.03',balance_enabled:true,recharge_enabled:true,...extra});
const target=(product_id,kind='product',id=product_id,ends_at=null)=>({version:1,product_id,kind,id,ends_at});
const baseCard=(id,extra={})=>({id,title:'推荐商品 '+id,price:'0.10',image_source:'/static/logo.png',image:'/static/logo.png',recommendation_target:target(id),...extra});
const card=(id,extra={})=>({...baseCard(id),brand:null,labels:[],...extra});
const badge=(id,name)=>({id,name});
const productList=[93,10,88,14,200,53,31,9,81,72,2].map(id=>card(id));
const receipt=(data)=>({data});
const page=(n,list=productList,extra={})=>({version:2,page:n,limit:10,count:list.length,list:list.slice((n-1)*10,n*10),...extra});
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
 const privateIO=[],publicIO=[],v1IO=[],writes=[],providers=[],nav=[],platform=options.platform??'H5',storage=options.storage??new Map();
 const r=runtime({component:'components/diy/DiyLiveBroadcastCard.vue',platform,authenticated:options.authenticated??true,storage,send:call=>{
  const c={url:call.url,method:call.method,data:copy(call.data??{}),header:copy(call.header??{}),withCredentials:call.withCredentials};
  if(call.url.endsWith(PUBLIC)){publicIO.push(c);return options.public?.(call,r)??receipt(page(call.data.page,options.products??productList));}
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
 return{...r,tree,publicIO,privateIO,v1IO,writes,providers,nav,unmount,async start(query={}){await r.start(query);},
  finish(){try{
   assert.deepEqual(warnings,[]);assert.deepEqual(errors.map(String),[]);assert.deepEqual(providers,[]);
   assert.equal(r.calls.length,publicIO.length+v1IO.length+privateIO.length,'no unadmitted per-card, enrichment or mutation endpoint');
   for(const c of publicIO){assert.equal(c.url,(platform==='H5'?'':BASE)+PUBLIC);assert.equal(c.method,'GET');assert.deepEqual(Object.keys(c.data).sort(),['limit','page']);assert.equal(c.data.limit,10);
    assert.ok(Number.isSafeInteger(c.data.page)&&c.data.page>=1&&c.data.page<=1000);assert.equal(c.header['Authori-zation'],undefined);assert.equal(c.header.Authorization,undefined);
    assert.equal(c.header['Form-type'],platform==='H5'?'h5':platform==='MP-WEIXIN'?'routine':'app');assert.notEqual(c.withCredentials,true);}
   assert.equal(v1IO.length,options.allowV1?1:0,'mounted v2 consumer never falls back to v1');
   for(const c of v1IO){assert.equal(c.url,(platform==='H5'?'':BASE)+V1);assert.equal(c.method,'GET');assert.deepEqual(c.data,{page:1,limit:10});assert.equal(c.header['Authori-zation'],undefined);assert.notEqual(c.withCredentials,true);}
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
  assert.throws(()=>old.decodeWalletRecommendations({...v1,list:[card(71)]},1),/响应无效/u);
  assert.throws(()=>old.decodeWalletRecommendations(page(1,[decorated(71)]),1),/响应无效/u);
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
