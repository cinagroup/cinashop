// Actual registered home + opening and coupon modal SFCs, Vue renderer with
// compiler cacheHandlers, Pinia and real anonymous request/parser/controller.
// Native host events, clock, transport, and adjacent DIY renderers only are synthetic.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const vue=require('vue'),pinia=require('pinia'),{runtime,tick,deferred}=require('./uni-store-runtime.cjs');
const root=path.resolve(__dirname,'..'),AD='/api/get_open_adv',DAILY='/api/v2/get_today_coupon',NEW='/api/v2/new_coupon';
const marker='cinashop_open_adv_last',home='/pages/index/index',at=Date.parse('2031-01-01T08:00:00Z');
const row=(img,link='',extra={})=>({id:0,gid:0,img,link,sort:0,status:1,comment:'',add_time:0,...extra});
const pic=(value=[],extra={})=>({status:1,time:8.5,interval_time:12.5,type:'pic',value,video_link:'',...extra});
const video=(source='/uploads/ad.mp4',extra={})=>({status:1,time:8.5,interval_time:12.5,type:'video',value:[],video_link:source,...extra});
const disabled=pic([],{status:0,time:3,interval_time:24});
const coupon={id:701,coupon_title:'测试优惠',coupon_type:1,coupon_price:5,use_min_price:20,coupon_time:3,start_time:0,end_time:0};
const source=(i)=>'/static/open-ad-'+i+'.png';
const product=(id)=>'/pages/goods/detail?id='+id;
const cards=[row(source(1),product(31),{sort:999}),row(source(2),'/pages/user/couponCenter',{sort:100}),row(source(3),'/pages/user/index',{sort:0})];
const copy=x=>JSON.parse(JSON.stringify(x));
function compile(file){
 const sfc=require('@vue/compiler-sfc'),dom=require('@vue/compiler-dom'),d=sfc.parse(fs.readFileSync(file,'utf8'),{filename:file}).descriptor;
 return new Function('Vue',dom.compile(d.template.content,{mode:'function',prefixIdentifiers:true,cacheHandlers:true,
  bindingMetadata:sfc.compileScript(d,{id:'opening-ad-mounted'}).bindings,
  isCustomElement:tag=>['view','text','image','input','picker','scroll-view','swiper','swiper-item','navigator','video'].includes(tag)}).code)(vue);
}
function nodes(n,predicate){const result=[];function visit(v){if(predicate(v))result.push(v);for(const c of v.children??[])visit(c)}visit(n);return result;}
const css=(r,cls)=>nodes(r.tree,n=>String(n.props?.class??'').split(' ').includes(cls));
const txt=n=>n?.tag==='#comment'?'':(n?.text??'')+(n?.children??[]).map(txt).join('');
function handler(n,e='onTap'){const h=n?.props?.[e];assert.ok(h,'missing actual host '+e);return h;}
const event=(detail={})=>({detail,key:'Escape',stopPropagation(){},preventDefault(){}});
function replay(h,e=event()){for(const fn of Array.isArray(h)?h:[h])fn(e);}
function tap(n){replay(handler(n));}
function swipe(r,n,source='touch'){replay(handler(css(r,'open-adv-swiper')[0],'onChange'),event({current:n,source}));}
function current(r){return css(r,'open-adv-swiper')[0]?.props.current;}
function shown(r){return css(r,'open-adv-mask').length===1;}
function clock(start=at){
 const real={now:Date.now,set:global.setTimeout,clear:global.clearTimeout};let now=start,id=0;const timers=new Map();
 Date.now=()=>now;global.setTimeout=(fn,delay=0,...args)=>{const key=++id;timers.set(key,{fn,due:now+Number(delay),args});return key;};global.clearTimeout=key=>timers.delete(key);
 return{timers,get now(){return now;},jump(ms){now+=ms;for(const [key,t] of [...timers])if(t.due<=now&&timers.delete(key))t.fn(...t.args);},restore(){Date.now=real.now;global.setTimeout=real.set;global.clearTimeout=real.clear;}};
}
function browser(hash='#'+home){
 const desc={window:Object.getOwnPropertyDescriptor(globalThis,'window'),document:Object.getOwnPropertyDescriptor(globalThis,'document')};
 const listeners=()=>{const m=new Map();return{m,add:(type,fn)=>{if(!m.has(type))m.set(type,new Set());m.get(type).add(fn);},remove:(type,fn)=>{const group=m.get(type);group?.delete(fn);if(group?.size===0)m.delete(type);},fire:(type,...args)=>{for(const fn of [...(m.get(type)??[])])fn(...args);}}};
 const w=listeners(),d=listeners();Object.defineProperty(globalThis,'window',{configurable:true,value:{location:{hash},addEventListener:w.add,removeEventListener:w.remove}});
 Object.defineProperty(globalThis,'document',{configurable:true,value:{visibilityState:'visible',documentElement:{style:{setProperty(){}}},addEventListener:d.add,removeEventListener:d.remove}});
 return{w,d,hash(value){window.location.hash=value;w.fire('hashchange');},hide(value=true){document.visibilityState=value?'hidden':'visible';d.fire('visibilitychange');},
 restore(){for(const [k,v] of Object.entries(desc)){if(v)Object.defineProperty(globalThis,k,v);else delete globalThis[k];}}};
}
function mount(options={}){
 const io=[],writes=[],providers=[],pauses=[],navigationMethods=[],platform=options.platform??'H5',sdk=[],markerStorage=options.storage??new Map();
 // Build the actual registered page in a fresh Pinia/transport scope without
 // running a fake page lifecycle twice. Only the dummy initial SFC is inert.
 const r=runtime({component:'components/diy/DiyLiveBroadcastCard.vue',platform,authenticated:options.authenticated??false,storage:markerStorage,send:call=>{
  const c={url:call.url,method:call.method,data:copy(call.data??{}),header:copy(call.header??{}),withCredentials:call.withCredentials};io.push(c);
  const result=options.reply?.(call,r);if(result!==undefined)return result;
  if(call.url.endsWith(AD))return{data:options.config??pic(cards)};
  if(call.url.endsWith(DAILY))return{data:{list:[coupon],image:''}};
  if(call.url.endsWith(NEW))return{data:{list:[],image:'',show:0}};
  if(call.url.includes('/diy/diy_version/'))return{data:{version:'opening-ad-v1'}};
  if(call.url.includes('/diy/get_diy/'))return{data:{title:'测试首页',is_show:1,value:[]}};
  if(call.url.endsWith('/navigation'))return{data:{}};
  if(call.url.endsWith('/products'))return{data:{list:[],count:0}};
  if(call.url.endsWith('/share'))return{data:{img:'',title:'Test',synopsis:''}};
  return{data:[]};
 }});
 const set=r.uni.setStorageSync,get=r.uni.getStorageSync;
 for(const method of ['navigateTo','switchTab']){const old=r.uni[method];r.uni[method]=opts=>{navigationMethods.push({method,url:opts.url});return old(opts);};}
 r.uni.setStorageSync=(key,value)=>{writes.push({key,value});if(options.badWrite&&key===marker)throw Error('quota');return set(key,value);};
 r.uni.getStorageSync=key=>{if(options.badRead&&key===marker)throw Error('denied');return get(key);};
 r.uni.createVideoContext=(id,owner)=>{sdk.push({id,owner:!!owner});return{pause(){pauses.push(id);},play(){assert.fail('no forced video play');}};};
 for(const name of ['login','getProvider','getLocation','requestPayment','requestSubscribeMessage','navigateToMiniProgram','share','openSetting','getUserInfo','getPhoneNumber','webView'])r.uni[name]=(...args)=>{providers.push({name,args});assert.fail('opening ad cannot call '+name);};
 const componentFile=path.join(root,'src/pages/index/index.vue');
 for(const [file,name] of [['DiyHomeRenderer','adjacent-diy'],['DiySuspendedNavigation','adjacent-floating'],['DiyGlobalFooter','adjacent-footer']]){
  const loaded=r.load(path.join(root,'src/components/diy',file+'.vue'));
  loaded.default=vue.defineComponent({name:file,props:['modal','blocked','active'],emits:['closed','height'],setup:props=>()=>vue.h('view',{class:name,'data-modal':props.modal,'data-blocked':props.blocked})});
 }
 for(const file of ['ThemePage.vue','ShopPreferences.vue','HomeOpeningAd.vue','HomeCouponDiscovery.vue']){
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
 app.use(pinia.getActivePinia());app.config.warnHandler=m=>warnings.push(m);app.config.errorHandler=e=>errors.push(e);
 const tree=node('root');app.mount(tree);let alive=true;
 const adReads=()=>io.filter(c=>c.url.endsWith(AD)),couponReads=()=>io.filter(c=>c.url.endsWith(DAILY)||c.url.endsWith(NEW));
 function unmount(){if(alive){alive=false;r.hooks.onUnload?.();app.unmount();}}
 return{...r,tree,io,writes,providers,pauses,sdk,navigationMethods,adReads,couponReads,unmount,
  async start(){await r.start({});},finish(){
   try{
    assert.deepEqual(warnings,[]);assert.deepEqual(errors.map(String),[]);assert.deepEqual(providers,[]);
    for(const c of adReads()){assert.equal(c.method,'GET');assert.deepEqual(c.data,{});assert.equal(c.header['Authori-zation'],undefined);assert.notEqual(c.withCredentials,true);assert.equal(c.header['Form-type'],platform==='H5'?'h5':platform==='MP-WEIXIN'?'routine':'app');}
    assert.ok(io.every(c=>c.method==='GET'),'no discovery mutation or telemetry');
    assert.ok(writes.filter(w=>w.key===marker).every(w=>Number.isSafeInteger(w.value)&&w.value>0));
    assert.ok(writes.every(w=>w.key===marker||w.key.startsWith('cinashop_diy_page_')||w.key.startsWith('cinashop_home_coupon_presented_')||['uni_token','uni_uid'].includes(w.key)),JSON.stringify(writes));
   }finally{unmount();r.stop();}
  }};
}
function skip(r){tap(css(r,'open-adv-close')[0]);}
function markerWrites(r){return r.writes.filter(w=>w.key===marker);}
function links(r){return css(r,'open-adv-media').map(n=>n.props.src);}

test('actual registered home manually presents all admitted ordered cards (including repeated zero IDs), modal/footer and precise countdown',async()=>{
 const time=clock(),r=mount({config:pic([cards[0],row(source(99),'',{status:0}),cards[1],row('http://unsafe.invalid/a.png'),cards[2]])});
 try{
  await r.start();assert.equal(r.adReads().length,1);assert.ok(r.io.some(c=>c.url.endsWith('/products')));assert.equal(shown(r),true);
  assert.deepEqual(links(r),cards.map(c=>c.img));assert.equal(current(r),0);assert.equal(css(r,'open-adv-swiper')[0].props.autoplay,false);assert.equal(css(r,'open-adv-swiper')[0].props.circular,false);
  assert.equal(css(r,'open-adv-prev')[0].props.disabled,true);assert.equal(css(r,'open-adv-next')[0].props.disabled,false);
  assert.equal(css(r,'open-adv-card')[0].props['aria-modal'],'true');assert.equal(css(r,'home-content')[0].props.inert,true);assert.equal(css(r,'adjacent-footer')[0].props['data-modal'],true);
  assert.match(txt(css(r,'open-adv-close')[0]),/跳过 9s/u);assert.deepEqual(markerWrites(r),[{key:marker,value:at}]);assert.deepEqual(r.navigations,[]);
  time.jump(1260);await tick();assert.match(txt(css(r,'open-adv-close')[0]),/跳过 8s/u);
  swipe(r,1);await tick();assert.equal(current(r),1);assert.equal(css(r,'open-adv-dot')[1].props['aria-pressed'],true);
  tap(css(r,'open-adv-next')[0]);await tick();assert.equal(current(r),2);assert.equal(css(r,'open-adv-next')[0].props.disabled,true);
  tap(css(r,'open-adv-next')[0]);await tick();assert.equal(current(r),2);tap(css(r,'open-adv-prev')[0]);await tick();assert.equal(current(r),1);
  tap(css(r,'open-adv-dot')[0]);await tick();assert.equal(current(r),0);assert.match(txt(css(r,'open-adv-close')[0]),/跳过 8s/u);
  for(const [n,s] of [[2,''],[2,'autoplay'],[5,'touch'],[-1,'touch'],[1.5,'touch'],['1','touch']]){swipe(r,n,s);await tick();assert.equal(current(r),0);}
  time.jump(7240);await tick();assert.equal(shown(r),false);assert.equal(css(r,'home-content')[0].props.inert,undefined);assert.equal(css(r,'adjacent-footer')[0].props['data-modal'],false);
  assert.equal(markerWrites(r).length,1);r.hooks.onHide();r.hooks.onShow();await tick();assert.equal(r.adReads().length,1);assert.equal(shown(r),false);assert.deepEqual(r.navigations,[]);
 }finally{r.finish();time.restore();}
});
for(const index of [0,1,2])test('actual card '+index+' only navigates its own explicit registered target; cached callbacks cannot follow another card',async()=>{
 const time=clock(),r=mount({authenticated:true});
 try{await r.start();const stale=[handler(css(r,'open-adv-media')[0]),handler(css(r,'open-adv-close')[0]),handler(css(r,'open-adv-media')[0],'onError'),handler(css(r,'open-adv-swiper')[0],'onChange')];
  if(index){swipe(r,index);await tick();for(const h of stale)replay(h,event({source:'touch',current:0}));await tick();assert.equal(shown(r),true);assert.equal(current(r),index);assert.deepEqual(r.navigations,[]);}
  const other=css(r,'open-adv-media')[(index+1)%3];tap(other);await tick();assert.equal(shown(r),true);
  const selected=handler(css(r,'open-adv-link')[0]);replay(selected);replay(selected);for(const h of stale)replay(h);await tick();
  assert.deepEqual(r.navigations,[cards[index].link]);assert.deepEqual(r.navigationMethods,[{method:index===2?'switchTab':'navigateTo',url:cards[index].link}]);assert.equal(shown(r),false);assert.equal(r.couponReads().length,0);assert.equal(markerWrites(r).length,1);
 }finally{r.finish();time.restore();}
});
test('unknown destinations stay inert and picture errors only remove the exact selected card; stale errors/swipes cannot remove the new frame',async()=>{
 const time=clock(),r=mount({config:pic([row(source(1),'https://external.invalid'),cards[1],cards[2]])});
 try{await r.start();assert.equal(css(r,'open-adv-link').length,0);tap(css(r,'open-adv-media')[0]);assert.deepEqual(r.navigations,[]);
  const oldError=handler(css(r,'open-adv-media')[0],'onError'),oldSwipe=handler(css(r,'open-adv-swiper')[0],'onChange');
  replay(handler(css(r,'open-adv-media')[2],'onError'));await tick();assert.equal(links(r).length,3);
  replay(oldError);await tick();assert.deepEqual(links(r),[source(2),source(3)]);assert.equal(current(r),0);
  replay(oldError);replay(oldSwipe,event({source:'touch',current:1}));await tick();assert.deepEqual(links(r),[source(2),source(3)]);assert.equal(current(r),0);
  replay(handler(css(r,'open-adv-media')[0],'onError'));await tick();assert.deepEqual(links(r),[source(3)]);assert.equal(css(r,'open-adv-dots').length,0);
  assert.equal(css(r,'open-adv-close').length,1);replay(handler(css(r,'open-adv-media')[0],'onError'));await tick();assert.equal(shown(r),false);assert.deepEqual(r.navigations,[]);
  assert.equal(markerWrites(r).length,1);
 }finally{r.finish();time.restore();}
});
test('only one modal: actual skip and Escape release the signed coupon after visible ad, while outgoing link does not',async()=>{
 for(const dismissal of ['skip','escape']){
  const time=clock(),r=mount({authenticated:true});try{await r.start();assert.equal(r.couponReads().length,0);assert.equal(css(r,'coupon-discovery-mask').length,0);
   if(dismissal==='skip')skip(r);else replay(handler(css(r,'open-adv-card')[0],'onKeydown'),event());await tick();
   assert.equal(shown(r),false);assert.equal(css(r,'coupon-discovery-mask').length,1);assert.equal(css(r,'home-content')[0].props.inert,true);assert.equal(css(r,'adjacent-footer')[0].props['data-modal'],true);
   assert.deepEqual(r.couponReads().map(c=>c.url),[DAILY]);assert.deepEqual(r.navigations,[]);
  }finally{r.finish();time.restore();}
 }
});
test('pending anonymous opening read has bounded admission; after timeout coupon appears and late data cannot stack or consume cooldown',async()=>{
 const time=clock(),wait=deferred(),r=mount({authenticated:true,reply:c=>c.url.endsWith(AD)?wait.promise:undefined});
 try{await r.start();assert.equal(shown(r),false);assert.equal(r.couponReads().length,0);assert.ok(r.io.some(c=>c.url.endsWith('/products')));
  time.jump(4000);await tick();assert.equal(css(r,'coupon-discovery-mask').length,1);
  wait.resolve({data:pic(cards)});await tick();assert.equal(shown(r),false);assert.equal(css(r,'coupon-discovery-mask').length,1);assert.equal(markerWrites(r).length,0);
  r.hooks.onHide();r.hooks.onShow();await tick();assert.equal(r.adReads().length,1);
 }finally{wait.resolve({data:disabled});r.finish();time.restore();}
});
test('home interaction permanently retires late opening ad for this home instance without consuming cooldown',async()=>{
 const time=clock(),wait=deferred(),r=mount({authenticated:true,reply:c=>c.url.endsWith(AD)?wait.promise:undefined});
 try{await r.start();replay(handler(css(r,'home-content')[0],'onClickCapture'));wait.resolve({data:pic(cards)});await tick();
  assert.equal(shown(r),false);assert.equal(r.couponReads().length,0);assert.equal(markerWrites(r).length,0);r.hooks.onHide();r.hooks.onShow();await tick();assert.equal(r.adReads().length,1);
 }finally{wait.resolve({data:disabled});r.finish();time.restore();}
});
for(const boundary of ['hide','hash','document'])test('abandoned '+boundary+' pending read may be replaced on visible home; old response/timer cannot affect new presentation',async()=>{
 const time=clock(),dom=browser(),first=deferred(),second=deferred();let requests=0;
 const r=mount({reply:c=>c.url.endsWith(AD)?(++requests===1?first.promise:second.promise):undefined});
 try{
  await r.start();const timer=[...time.timers.values()].find(t=>t.due===at+4000);assert.ok(timer);
  if(boundary==='hide')r.hooks.onHide();else if(boundary==='hash')dom.hash('#/pages/user/index');else dom.hide();
  first.resolve({data:pic([cards[0]])});await tick();assert.equal(shown(r),false);assert.equal(markerWrites(r).length,0);
  if(boundary==='hide')r.hooks.onShow();else if(boundary==='hash')dom.hash('#'+home);else dom.hide(false);
  await tick();assert.equal(r.adReads().length,2);second.resolve({data:pic([cards[2]],{interval_time:0})});await tick();
  assert.deepEqual(links(r),[source(3)]);timer.fn(...timer.args);await tick();assert.deepEqual(links(r),[source(3)]);assert.equal(markerWrites(r).length,1);
  const close=handler(css(r,'open-adv-close')[0]),follow=handler(css(r,'open-adv-media')[0]);
  if(boundary==='hide')r.hooks.onHide();else if(boundary==='hash')dom.hash('#/pages/user/index');else dom.hide();
  await tick();replay(close);replay(follow);await tick();assert.equal(shown(r),false);assert.deepEqual(r.navigations,[]);
  if(boundary==='hide')r.hooks.onShow();else if(boundary==='hash')dom.hash('#'+home);else dom.hide(false);
  await tick();assert.equal(r.adReads().length,2);assert.equal(shown(r),false);assert.equal(markerWrites(r).length,1);
 }finally{first.resolve({data:disabled});second.resolve({data:disabled});r.finish();assert.equal(dom.w.m.size,0);assert.equal(dom.d.m.size,0);dom.restore();time.restore();}
});
test('raw H5 hash/visibility changes before host notification fence actual cached click/error/timer and unload cannot reopen',async()=>{
 const time=clock(),dom=browser(),r=mount();
 try{await r.start();const stale=[handler(css(r,'open-adv-close')[0]),handler(css(r,'open-adv-media')[0]),handler(css(r,'open-adv-media')[0],'onError')];
  window.location.hash='#/pages/user/index';for(const h of stale)replay(h);assert.deepEqual(r.navigations,[]);dom.w.fire('hashchange');await tick();assert.equal(shown(r),false);
  dom.hash('#'+home);await tick();assert.equal(r.adReads().length,1);r.unmount();r.hooks.onShow();for(const h of stale)replay(h);await tick();assert.equal(r.adReads().length,1);assert.deepEqual(r.navigations,[]);
 }finally{r.finish();assert.equal(dom.w.m.size,0);assert.equal(dom.d.m.size,0);dom.restore();time.restore();}
});
test('unload retires a held opening response permanently before any media/timestamp or extra request',async()=>{
 const time=clock(),wait=deferred(),r=mount({reply:c=>c.url.endsWith(AD)?wait.promise:undefined});
 try{await r.start();r.unmount();wait.resolve({data:pic(cards)});r.hooks.onShow();await tick();assert.equal(shown(r),false);assert.equal(r.adReads().length,1);assert.equal(markerWrites(r).length,0);}
 finally{wait.resolve({data:disabled});r.finish();time.restore();}
});
test('public ad does not restart on account changes and anonymous auth failures cannot clear a current buyer',async()=>{
 const time=clock(),wait=deferred(),r=mount({authenticated:true,reply:c=>c.url.endsWith(AD)?wait.promise:undefined});
 try{await r.start();r.auth.setLogin('new-synthetic-signed',22);await tick();assert.equal(r.adReads().length,1);
  wait.resolve({status:410000});await tick();assert.equal(r.auth.uid,22);assert.equal(r.auth.token,'new-synthetic-signed');assert.equal(shown(r),false);assert.equal(markerWrites(r).length,0);assert.deepEqual(r.navigations,[]);
  assert.equal(css(r,'coupon-discovery-mask').length,1);
 }finally{wait.resolve({data:disabled});r.finish();time.restore();}
});
test('fractional persisted cooldown exact boundary, interval zero, malformed/future markers and storage denial are safe',async()=>{
 for(const variant of [
  {value:at-45_000_000+1,show:false},{value:at-45_000_000,show:true},{value:String(at-45_000_000+1),show:false},
  {value:at+1,show:true},{value:'0'+at,show:true},{value:'Infinity',show:true},{value:true,show:true},{value:{last:at},show:true},
  {value:at,interval_time:0,show:true},{value:at,badRead:true,badWrite:true,show:true}
 ]){
  const time=clock(),storage=new Map([[marker,variant.value]]),r=mount({storage,badRead:variant.badRead,badWrite:variant.badWrite,config:pic(cards,{interval_time:variant.interval_time??12.5})});
  try{await r.start();assert.equal(shown(r),variant.show,JSON.stringify(variant));assert.equal(markerWrites(r).length,variant.show?1:0);
   if(variant.show){skip(r);await tick();r.hooks.onHide();r.hooks.onShow();await tick();assert.equal(r.adReads().length,1);}
  }finally{r.finish();time.restore();}
 }
});
test('disabled, empty, all rejected media, malformed and transport errors never display a card or write cooldown',async()=>{
 for(const failure of [{data:disabled},{data:pic([])},{data:pic([row('/api/assets/fake?sig=fake')])},{data:pic(cards,{time:'5'})},{data:pic(cards,{interval_time:721})},{data:pic(cards,{status:'1'})},{transport:'offline'}]){
  const time=clock(),r=mount({reply:c=>c.url.endsWith(AD)?failure:undefined});
  try{await r.start();assert.equal(shown(r),false,JSON.stringify(failure));assert.equal(markerWrites(r).length,0);assert.equal(r.adReads().length,1);assert.deepEqual(r.navigations,[]);}
  finally{r.finish();time.restore();}
 }
});
for(const platform of ['H5','MP-WEIXIN','APP-PLUS'])test('actual '+platform+' video is muted looping, never fullscreen/provider; native events and skip are scoped and pause only its host ID',async()=>{
 const time=clock(),r=mount({platform,config:video()});
 try{await r.start();assert.equal(shown(r),true);const node=css(r,'open-adv-video')[0];assert.ok(node);
  assert.equal(node.props.autoplay,true);assert.equal(node.props.muted,true);assert.equal(node.props.loop,true);assert.equal(node.props.controls,false);assert.equal(node.props['show-fullscreen-btn'],false);
  assert.equal(node.props.src,platform==='H5'?'/uploads/ad.mp4':'https://cinashop-api.cinagroup.workers.dev/uploads/ad.mp4');
  const id=node.props.id,play=handler(node,'onPlay'),error=handler(node,'onError'),close=handler(css(r,'open-adv-close')[0]);
  replay(play);time.jump(3500);await tick();assert.equal(shown(r),true);assert.equal(css(r,'open-adv-close').length,1);
  replay(close);await tick();assert.equal(shown(r),false);assert.ok(r.pauses.includes(id));replay(play);replay(error);replay(close);await tick();assert.ok(r.pauses.every(x=>x===id));assert.equal(markerWrites(r).length,1);assert.deepEqual(r.navigations,[]);
 }finally{r.finish();time.restore();}
});
for(const ending of ['error','pause','denial','hide','unload','deadline'])test('video '+ending+' retires native media and cannot block visible home or restart',async()=>{
 const time=clock(),r=mount({config:video(),authenticated:true});
 try{await r.start();const node=css(r,'open-adv-video')[0],id=node.props.id,play=handler(node,'onPlay');
  if(ending==='error')replay(handler(node,'onError'));else if(ending==='pause')replay(handler(node,'onPause'));else if(ending==='denial')time.jump(3000);else if(ending==='hide')r.hooks.onHide();else if(ending==='unload')r.unmount();else{replay(play);time.jump(8500);}
  await tick();assert.equal(shown(r),false);assert.ok(r.pauses.includes(id));replay(play);await tick();assert.equal(shown(r),false);assert.ok(r.pauses.every(x=>x===id));
  if(!['hide','unload'].includes(ending))assert.equal(css(r,'coupon-discovery-mask').length,1);else assert.equal(css(r,'coupon-discovery-mask').length,0);
  r.hooks.onShow();await tick();assert.equal(r.adReads().length,1);assert.deepEqual(r.navigations,[]);
 }finally{r.finish();time.restore();}
});
test('pending and already visible opening ad retire on certain DIY closure, disabled and offline state without overlapping coupon',async()=>{
 for(const boundary of ['closed','disabled','offline']){
  const time=clock(),diy=deferred(),ad=deferred(),storage=boundary==='offline'?new Map([['cinashop_diy_page_v1_0',JSON.stringify({data:{title:'synthetic cached home',is_show:1,value:[]},version:'old-fixture',cachedAt:at-1000,versionVerified:true})]]):new Map();
  const r=mount({authenticated:true,storage,reply:c=>c.url.endsWith(AD)?ad.promise:
   boundary==='offline'&&c.url.includes('/diy/diy_version/')?diy.promise:c.url.includes('/diy/get_diy/')?diy.promise:undefined});
  try{
   await r.start();assert.equal(r.adReads().length,1);assert.equal(shown(r),false);
   if(boundary==='offline')diy.resolve({transport:'offline'});else if(boundary==='closed')diy.resolve({status:410010,msg:'维护'});else diy.resolve({data:{title:'disabled',is_show:0,value:[]}});
   await tick();ad.resolve({data:pic(cards)});await tick();assert.equal(shown(r),false,boundary);assert.equal(css(r,'coupon-discovery-mask').length,0);assert.equal(markerWrites(r).length,0);assert.deepEqual(r.navigations,[]);
  }finally{diy.resolve({transport:'retired'});ad.resolve({data:disabled});r.finish();time.restore();}
 }
 const time=clock(),diy=deferred(),r=mount({authenticated:true,reply:c=>c.url.includes('/diy/get_diy/')?diy.promise:undefined,config:video()});
 try{await r.start();const v=css(r,'open-adv-video')[0],id=v.props.id;assert.equal(shown(r),true);
  replay(handler(v,'onPlay'));diy.resolve({status:410010,msg:'维修'});await tick();assert.equal(shown(r),false);assert.ok(r.pauses.includes(id));assert.equal(css(r,'coupon-discovery-mask').length,0);assert.equal(markerWrites(r).length,1);
 }finally{diy.resolve({status:410010,msg:'维护'});r.finish();time.restore();}
});
test('absolute admission deadline and per-frame callbacks remain bounded after wall-clock rollback',async()=>{
 const time=clock(),r=mount();try{await r.start();const due=[...time.timers.values()].find(t=>t.due===at+8500);assert.ok(due);
  time.jump(2100);await tick();assert.match(txt(css(r,'open-adv-close')[0]),/跳过 7s/u);swipe(r,2);await tick();
  time.jump(-2000);assert.equal(current(r),2);due.fn(...due.args);await tick();assert.equal(shown(r),false);assert.equal(markerWrites(r).length,1);assert.deepEqual(r.navigations,[]);
 }finally{r.finish();time.restore();}
});
test('retired pending ad success after a fresh presentation cannot publish media, consume a second timestamp or change the fresh timer',async()=>{
 const time=clock(),a=deferred(),b=deferred();let n=0;const r=mount({reply:c=>c.url.endsWith(AD)?(++n===1?a.promise:b.promise):undefined});
 try{await r.start();r.hooks.onHide();r.hooks.onShow();await tick();b.resolve({data:pic([cards[2]])});await tick();assert.deepEqual(links(r),[source(3)]);
  a.resolve({data:video('/uploads/retired.mp4')});await tick();assert.deepEqual(links(r),[source(3)]);assert.equal(css(r,'open-adv-video').length,0);assert.equal(markerWrites(r).length,1);
  time.jump(8499);await tick();assert.equal(shown(r),true);time.jump(1);await tick();assert.equal(shown(r),false);
 }finally{a.resolve({data:disabled});b.resolve({data:disabled});r.finish();time.restore();}
});
test('raw hidden document fences actual outgoing card before listener dispatch and does not restart',async()=>{
 const time=clock(),dom=browser(),r=mount({config:pic(cards)});
 try{await r.start();document.visibilityState='hidden';tap(css(r,'open-adv-link')[0]);assert.deepEqual(r.navigations,[]);dom.d.fire('visibilitychange');await tick();assert.equal(shown(r),false);
  dom.hide(false);await tick();assert.equal(r.adReads().length,1);assert.equal(shown(r),false);
 }finally{r.finish();dom.restore();time.restore();}
});
test('H5 global Escape closes current card even before focus, old keyboard listener cannot dismiss a new selection',async()=>{
 const time=clock(),dom=browser(),r=mount({authenticated:true});
 try{await r.start();const old=[...dom.d.m.get('keydown')][0];assert.ok(old);swipe(r,1);await tick();
  assert.equal(dom.d.m.get('keydown').size,1);old(event());await tick();assert.equal(current(r),1);
  dom.d.fire('keydown',event());await tick();assert.equal(shown(r),false);assert.equal(dom.d.m.has('keydown'),false);assert.equal(css(r,'coupon-discovery-mask').length,1);
 }finally{r.finish();assert.equal(dom.d.m.size,0);dom.restore();time.restore();}
});
test('fresh selected native event handler rejects a recycled prior-frame or mismatched-card dataset',async()=>{
 const time=clock(),r=mount({platform:'MP-WEIXIN'});
 try{await r.start();const old=css(r,'open-adv-media')[0].props['data-opening-lease'];swipe(r,1);await tick();
  const media=css(r,'open-adv-media')[1],lease=media.props['data-opening-lease'],position=media.props['data-opening-position'];assert.notEqual(old,lease);
  const native=(openingLease,openingPosition)=>({...event(),currentTarget:{dataset:{openingLease,openingPosition}}});
  replay(handler(media),native(old,position));replay(handler(media),native(lease,0));replay(handler(media,'onError'),native(old,position));
  replay(handler(css(r,'open-adv-close')[0]),native(old));await tick();assert.equal(shown(r),true);assert.equal(current(r),1);assert.deepEqual(r.navigations,[]);
  replay(handler(media),native(String(lease),String(position)));await tick();assert.deepEqual(r.navigations,[cards[1].link]);assert.equal(shown(r),false);
 }finally{r.finish();time.restore();}
});
test('queued H5 route and document ABA notifications retire an old request even when the current raw snapshot is equal',async()=>{
 for(const boundary of ['hash','visibility']){
  const time=clock(),dom=browser(),a=deferred(),b=deferred();let n=0;const r=mount({reply:c=>c.url.endsWith(AD)?(++n===1?a.promise:b.promise):undefined});
  try{await r.start();
   if(boundary==='hash'){window.location.hash='#/pages/user/index';window.location.hash='#'+home;dom.w.fire('hashchange');}
   else{document.visibilityState='hidden';document.visibilityState='visible';dom.d.fire('visibilitychange');}
   await tick();assert.equal(r.adReads().length,2,boundary);a.resolve({data:pic([cards[0]])});await tick();assert.equal(shown(r),false);assert.equal(markerWrites(r).length,0);
   b.resolve({data:pic([cards[2]])});await tick();assert.deepEqual(links(r),[source(3)]);assert.equal(markerWrites(r).length,1);
  }finally{a.resolve({data:disabled});b.resolve({data:disabled});r.finish();dom.restore();time.restore();}
 }
});
