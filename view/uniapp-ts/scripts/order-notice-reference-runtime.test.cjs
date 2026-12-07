// Real registered order-notification page SFC, actual Vue keyed event hosts,
// Pinia and Uni lifecycle. Every transport/navigation/actor is synthetic.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),vue=require('vue'),pinia=require('pinia');
const {runtime,tick}=require('./uni-store-runtime.cjs');
const root=path.resolve(__dirname,'..'),PAGE='/pages/goods/order_details/index',DETAIL='/pages/order/detail',LOGIN='/pages/auth/login',MEMBERSHIP='/pages/user/spendingRecords',REF='notice_123';
const query=(reference=REF)=>({order_id:reference}),hash=(reference=REF)=>'#'+PAGE+'?order_id='+reference;
function compile(file){
 const sfc=require('@vue/compiler-sfc'),dom=require('@vue/compiler-dom'),descriptor=sfc.parse(fs.readFileSync(file,'utf8'),{filename:file}).descriptor;
 return new Function('Vue',dom.compile(descriptor.template.content,{mode:'function',prefixIdentifiers:true,cacheHandlers:true,bindingMetadata:sfc.compileScript(descriptor,{id:'order-notice-reference-mounted'}).bindings,
 isCustomElement:tag=>['view','text','image','picker','input','scroll-view','swiper','swiper-item','navigator'].includes(tag)}).code)(vue);
}
function nodes(n,predicate){const result=[];function visit(v){if(predicate(v))result.push(v);for(const c of v.children??[])visit(c);}visit(n);return result;}
const css=(r,cls)=>nodes(r.tree,n=>String(n.props?.class??'').split(' ').includes(cls)),text=n=>n?.tag==='#comment'?'':(n?.text??'')+(n?.children??[]).map(text).join('');
const login=r=>css(r,'order-notice-login'),open=r=>css(r,'order-notice-view'),member=r=>css(r,'order-notice-membership'),retry=r=>css(r,'order-notice-retry'),lease=n=>n.props['data-order-notice-lease'];
function handler(n){assert.ok(n?.props?.onTap,'missing actual host tap');return n.props.onTap;}
function replay(h,e={stopPropagation(){}}){for(const fn of Array.isArray(h)?h:[h])fn(e);}
const tap=n=>replay(handler(n)),native=key=>({currentTarget:{dataset:{orderNoticeLease:key}},stopPropagation(){}});
const urls=r=>r.nav.map(n=>n.url),denied=r=>{assert.deepEqual(login(r),[]);assert.deepEqual(open(r),[]);assert.deepEqual(member(r),[]);assert.deepEqual(retry(r),[]);};
const failure=/订单通知暂不可读取，请核对当前账号后重试/u,loading=/正在核对当前账号的订单通知/u,success=/已确认当前账号的商品订单/u;
function browser(value=hash()){
 const desc={window:Object.getOwnPropertyDescriptor(globalThis,'window'),document:Object.getOwnPropertyDescriptor(globalThis,'document')};
 const listeners=()=>{const m=new Map();return{m,add:(n,fn)=>{if(!m.has(n))m.set(n,new Set());m.get(n).add(fn);},remove:(n,fn)=>{const g=m.get(n);g?.delete(fn);if(!g?.size)m.delete(n);},fire:(n,...args)=>{for(const fn of [...(m.get(n)??[])])fn(...args);}}};
 const w=listeners(),d=listeners();Object.defineProperty(globalThis,'window',{configurable:true,value:{location:{hash:value},addEventListener:w.add,removeEventListener:w.remove}});
 Object.defineProperty(globalThis,'document',{configurable:true,value:{visibilityState:'visible',documentElement:{style:{setProperty(){}}},addEventListener:d.add,removeEventListener:d.remove}});
 return{w,d,hash(value){window.location.hash=value;w.fire('hashchange');},hide(value=true){document.visibilityState=value?'hidden':'visible';d.fire('visibilitychange');},
 restore(){for(const [k,v] of Object.entries(desc)){if(v)Object.defineProperty(globalThis,k,v);else delete globalThis[k];}}};
}
function mount(options={}){
 const platform=options.platform??'H5',storage=options.storage??new Map(),dom=platform==='H5'?browser(options.rawHash??hash(options.reference)):null;
 const io=[],writes=[],providers=[],nav=[],toasts=[];
 const r=runtime({component:'components/diy/DiyLiveBroadcastCard.vue',platform,authenticated:options.authenticated??true,storage,send:()=>{assert.fail('No ordinary/global/order detail transport from notice bridge');}});
 const set=r.uni.setStorageSync,remove=r.uni.removeStorageSync;r.uni.setStorageSync=(k,v)=>{writes.push({k,v});return set(k,v);};r.uni.removeStorageSync=k=>{writes.push({k});return remove(k);};
 r.uni.request=call=>{
  const q=/\/api\/order\/notice\/reference\?order_no=([A-Za-z0-9_-]{1,32})$/u.exec(call.url),record={url:call.url,reference:q?.[1],method:call.method,header:{...call.header},data:call.data,hasData:Object.hasOwn(call,'data'),timeout:call.timeout,withCredentials:call.withCredentials,uid:r.auth.uid,token:r.auth.token,call,aborts:0};io.push(record);
  if(options.throwDispatch)throw Error('synthetic dispatch');
  options.dispatch?.(call,record,r);
  return{abort(){record.aborts++;options.abort?.(call,record,r);}};
 };
 for(const name of ['requestPayment','getProvider','login','getLocation','requestSubscribeMessage','navigateToMiniProgram','share','openSetting','getUserInfo','setClipboardData','previewImage','chooseImage','openLocation','saveImageToPhotosAlbum','uploadFile','showModal','reLaunch','redirectTo','switchTab'])r.uni[name]=(...args)=>{providers.push({name,args});assert.fail('Order notice must not call '+name);};
 r.uni.navigateTo=opts=>{nav.push(opts);options.nav?.(opts,r);};r.uni.showToast=o=>toasts.push(o);
 const componentFile=path.join(root,'src/pages/goods/order_details/index.vue'),theme=path.join(root,'src/components/ThemePage.vue');r.load(theme).default.render=compile(theme);
 const component=r.load(componentFile).default;component.render=compile(componentFile);
 const node=tag=>({tag,props:{},children:[],parent:null,text:''});
 const renderer=vue.createRenderer({
  createElement:node,createText:value=>({...node('#text'),text:value}),createComment:value=>({...node('#comment'),text:value}),setText(n,v){n.text=v;},
  setElementText(n,v){n.text=v;for(const c of n.children)c.parent=null;n.children=[];},parentNode:n=>n?.parent??null,
  nextSibling(n){if(!n?.parent)return null;return n.parent.children[n.parent.children.indexOf(n)+1]??null;},
  patchProp:(n,k,_old,v)=>{n.props[k]=v;},insert(n,p,anchor=null){if(n.parent)n.parent.children=n.parent.children.filter(c=>c!==n);n.parent=p;const i=anchor?p.children.indexOf(anchor):-1;if(i<0)p.children.push(n);else p.children.splice(i,0,n);},
  remove(n){if(n?.parent){n.parent.children=n.parent.children.filter(c=>c!==n);n.parent=null;}}
 });
 const app=renderer.createApp({render:()=>vue.h(component)}),warnings=[],errors=[];app.use(pinia.getActivePinia());app.config.warnHandler=m=>warnings.push(m);app.config.errorHandler=e=>errors.push(e);
 const tree=node('root');app.mount(tree);let alive=true;
 function unmount(){if(alive){alive=false;r.hooks.onUnload?.();app.unmount();}}
 return{...r,tree,dom,io,writes,providers,nav,toasts,unmount,async start(optionsValue=query(options.reference)){await r.start(optionsValue);},
 finish(){try{
  assert.deepEqual(warnings,[]);assert.deepEqual(errors.map(String),[]);assert.deepEqual(providers,[]);assert.deepEqual(toasts,[]);assert.deepEqual(r.calls,[]);
  for(const c of io){assert.ok(c.reference);assert.equal(c.url,(platform==='H5'?'':'https://cinashop-api.cinagroup.workers.dev')+'/api/order/notice/reference?order_no='+c.reference);
   assert.equal(c.method,'GET');assert.equal(c.hasData,false);assert.equal(c.data,undefined);assert.equal(c.timeout,12000);assert.equal(c.withCredentials,false);
   assert.ok(Number.isInteger(c.uid)&&c.uid>0);assert.deepEqual(c.header,{'Authori-zation':'Bearer '+c.token,'Form-type':platform==='H5'?'h5':platform==='MP-WEIXIN'?'routine':'app'});}
  for(const n of nav)assert.ok(n.url===LOGIN||n.url===MEMBERSHIP||/^\/pages\/order\/detail\?orderId=[A-Za-z0-9_-]{1,32}$/u.test(n.url),n.url);
  assert.ok(writes.every(w=>['uni_token','uni_uid'].includes(w.k)),JSON.stringify(writes));assert.ok([...storage.keys()].every(k=>['uni_token','uni_uid'].includes(k)));
 }finally{unmount();r.stop();if(dom){assert.equal(dom.w.m.size,0);assert.equal(dom.d.m.size,0);dom.restore();}}}
 };
}
function ack(c,kind='order',extra={}){c.call.success({statusCode:200,data:{status:200,msg:'synthetic',data:{version:1,owner_uid:c.uid,order_no:c.reference,kind},...extra}});}
function fail(c,status=410000){c.call.success({statusCode:200,data:{status,msg:'synthetic remote detail',data:null}});}
function clock(){const old={set:global.setTimeout,clear:global.clearTimeout};let id=0;const active=new Map();global.setTimeout=(fn,delay,...args)=>{const key=++id;active.set(key,{fn,delay,args});return key;};global.clearTimeout=key=>active.delete(key);return{active,fire(delay){for(const [k,v] of [...active])if(v.delay===delay&&active.delete(k))v.fn(...v.args);},restore(){global.setTimeout=old.set;global.clearTimeout=old.clear;}};}
const detail=(reference=REF)=>DETAIL+'?orderId='+reference;
const membership=/这是当前账号的会员通知。可查看全部消费记录，本页不提供单笔会员订单详情。/u;
test('actual legacy order-notice registration admits one literal query, preserves all 163 prior physical paths and canonical order/refund detail',()=>{
 const r=mount({authenticated:false});try{
 const manifest=JSON.parse(fs.readFileSync(path.join(root,'src/pages.json'),'utf8')),routes=manifest.pages.map(p=>'/'+p.path),nav=r.load(path.join(root,'src/config/navigation.ts'));
 assert.equal(routes.length,180);assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'))).digest('hex'),'b7e0e33d3cb011ab503f151e16648e2303d5fe3ac595b2341052926b36777cb7');assert.equal(routes[routes.indexOf('/pages/users/promoter_rank/index')+1],'/pages/user/promoterRank');assert.equal(routes[routes.indexOf('/pages/users/commission_rank/index')+1],'/pages/user/commissionRank');assert.equal(routes[routes.indexOf('/pages/users/user_return_list/index')+1],'/pages/order/refundList');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'))).digest('hex'),'086c5537aae33ba8c1bf8f1d9232ce1fafbc59643185cc9bd61f2b0df0854723');assert.equal(routes[routes.indexOf('/pages/users/user_spread_money/index')+1],'/pages/user/distributionLedgers');assert.equal(routes[routes.indexOf('/pages/users/promoter-list/index')+1],'/pages/user/promoterPeople');assert.equal(routes[routes.indexOf('/pages/users/promoter-order/index')+1],'/pages/user/promoterOrders');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'))).digest('hex'),'a9ad924a15e7eeec157776e059d805113242764085b03e8ad5b10dd1512d0596');assert.equal(routes[routes.indexOf('/pages/users/user_sgin_list/index')+1],'/pages/user/signRecords');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'))).digest('hex'),'2ed1ca39a5abc1c3ebaa22bdd5a74aa78747545b044a2215af1fae0f6b953ea9');assert.equal(routes[routes.indexOf('/pages/users/user_integral_detail/index')+1],'/pages/user/integralLogs');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'))).digest('hex'),'b6a59e92ce1088a04dc812cea3d641087169bee64d957624a043dd2e93793a95');assert.equal(routes[routes.indexOf('/pages/annex/vip_paid_rights/index')+1],'/pages/user/vipRights');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'))).digest('hex'),'1e02fdcac61d29be2d32f7b7818c42ea3e72185bac900c1de5d0742dcc3277d8');assert.equal(routes[routes.indexOf('/pages/annex/record_list/index')+1],'/pages/user/spendingRecords');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'))).digest('hex'),'1bde66b4bb9a3da9fd3fc975b66cdc62ef208ad7db4607cf868b79eb7e5a46b2');assert.equal(routes[routes.indexOf('/pages/users/privacy/index')+1],'/pages/user/legalContent');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'))).digest('hex'),'61e8c701e6b6ce5949b84209d4db2d655b41dea04ee9f1dfb71af6825d537497');assert.equal(routes[routes.indexOf('/pages/users/user_agreement_list/index')+1],'/pages/user/agreements');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'))).digest('hex'),'8f3d249e6f963d4b45619248d53711541eb297e97e177804e386d108be1d0306');assert.equal(routes[routes.indexOf('/pages/users/user_distribution_info/index')+1],'/pages/user/agentExplanation');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'))).digest('hex'),'159acf87633bbd58fac68d3ae6dd03ea7e33a8c48190d96fd25d4ad9178039af');assert.equal(routes[routes.indexOf('/pages/annex/vip_clause/index')+1],'/pages/user/memberClause');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/user_vip_areer/index'&&p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'))).digest('hex'),'38537f16975c306c9e0ce71b68f97b7c6bc74fedd710f44996f9ff95e39a7ac3');assert.equal(routes[routes.indexOf('/pages/users/user_vip_areer/index')+1],'/pages/user/growthRecords');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/user_bill/index'&&p!=='/pages/users/user_vip_areer/index'&&p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'))).digest('hex'),'a5c821886e97d0b76d57eeaf98c63d789102fc6153795b85a1c1ff41567dcd71');assert.equal(routes[routes.indexOf('/pages/users/user_bill/index')+1],'/pages/user/balanceLogs');assert.equal(new Set(routes).size,180);assert.equal(routes[routes.indexOf(PAGE)+1],DETAIL);assert.equal(manifest.pages.find(p=>'/'+p.path===PAGE).style.navigationBarTitleText,'订单通知');
 assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!==PAGE&&p!=='/pages/users/user_bill/index'&&p!=='/pages/users/user_vip_areer/index'&&p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'))).digest('hex'),'0dc885d1029ff537b280d88ccea5ba4fe5bf26351688549e35b1c5f56c6f712b');
 assert.equal(nav.LEGACY_ROUTE_RULES[PAGE].target,PAGE);assert.equal(nav.LEGACY_ROUTE_RULES[PAGE].coverage,'partial_replacement');
 assert.equal(nav.resolveRegisteredPageRoute(PAGE,'order_id='+REF),hash().slice(1));assert.equal(nav.resolveRegisteredPageRoute(DETAIL,'orderId='+REF),detail());assert.equal(nav.resolveRegisteredPageRoute('/pages/order/refundDetail','id=97'),'/pages/order/refundDetail?id=97');
 assert.equal(nav.resolveRegisteredPageRoute(MEMBERSHIP),MEMBERSHIP);
 for(const q of ['','order_id=','order_id=r1&isReturen=1','order_id=r1&uid=11','order_id=r1&order_id=r2','order_id%5B%5D=r1','order_id=%721','order_id=r1\n','order_id=r.1','order_id='+ 'X'.repeat(33),'orderId=r1'])assert.equal(nav.resolveRegisteredPageRoute(PAGE,q),'',q);
 assert.deepEqual(r.io,[]);
 }finally{r.finish();}
});
test('order notice guest has only explicit login, does not read or automatically open an order',async()=>{
 const r=mount({authenticated:false});try{await r.start();assert.match(text(r.tree),/登录后查看自己的订单通知/u);assert.equal(login(r).length,1);assert.equal(open(r).length,0);assert.equal(member(r).length,0);assert.deepEqual(r.io,[]);assert.deepEqual(urls(r),[]);
 const n=login(r)[0];replay(handler(n),native('foreign'));assert.deepEqual(urls(r),[]);tap(n);tap(n);assert.deepEqual(urls(r),[LOGIN]);assert.deepEqual(r.writes,[]);}finally{r.finish();}
});
test('signed goods notice verifies exact owner/business number, only explicit original canonical same number view, no private values or payment',async()=>{
 const r=mount();try{await r.start();assert.equal(r.io.length,1);assert.equal(r.io[0].reference,REF);assert.match(text(r.tree),loading);denied(r);assert.deepEqual(urls(r),[]);
 ack(r.io[0]);await tick();assert.match(text(r.tree),success);assert.equal(open(r).length,1);assert.equal(member(r).length,0);assert.doesNotMatch(text(r.tree),/notice_123|金额|付款|支付|synthetic/u);assert.deepEqual(urls(r),[]);
 const n=open(r)[0];replay(handler(n),native(lease(n)));tap(n);assert.deepEqual(urls(r),[detail()]);assert.deepEqual(r.writes,[]);}finally{r.finish();}
});
test('membership notice disambiguates domain even with wx-shaped number, honestly exposes only explicit all-consumption history',async()=>{
 const r=mount({reference:'wx-not-member-by-prefix'});try{await r.start();ack(r.io[0],'membership');await tick();assert.match(text(r.tree),membership);assert.equal(open(r).length,0);assert.equal(member(r).length,1);assert.deepEqual(urls(r),[]);
 const n=member(r)[0];assert.match(text(n),/查看消费记录/u);replay(handler(n),native(lease(n)));tap(n);assert.deepEqual(urls(r),[MEMBERSHIP]);assert.equal(r.io.length,1);assert.deepEqual(r.writes,[]);}finally{r.finish();}
});
for(const reference of ['0007','hy-not-member-by-prefix','A'.repeat(32)])test('goods notice retains literal business ref '+reference+' without PK or domain inference',async()=>{
 const r=mount({reference});try{await r.start();assert.equal(r.io[0].reference,reference);ack(r.io[0]);await tick();tap(open(r)[0]);assert.deepEqual(urls(r),[detail(reference)]);assert.equal(member(r).length,0);}finally{r.finish();}
});
for(const platform of ['MP-WEIXIN','APP-PLUS'])for(const kind of ['order','membership'])test('actual '+platform+' native order notice '+kind+' is exact scoped and explicit action only',async()=>{
 const r=mount({platform});try{await r.start();assert.equal(r.io.length,1);ack(r.io[0],kind);await tick();assert.deepEqual(urls(r),[]);const action=kind==='order'?open(r):member(r);assert.equal(action.length,1);tap(action[0]);assert.deepEqual(urls(r),[kind==='order'?detail():MEMBERSHIP]);}finally{r.finish();}
});
test('native invalid missing/extra/array/nontext/out-of-bound order notice options never issue signed read',async()=>{
 const r=mount({platform:'MP-WEIXIN'});try{for(const q of [{},{orderId:REF},{order_id:123},{order_id:[REF]},{order_id:REF,uid:'11'},{order_id:REF,isReturen:'1'},{order_id:'%72'},{order_id:'x\n'},{order_id:'X'.repeat(33)},[],null]){
  r.hooks.onLoad(q);r.hooks.onShow();await tick();denied(r);assert.match(text(r.tree),/订单通知链接无效/u,JSON.stringify(q));assert.deepEqual(r.io,[]);}
 r.hooks.onLoad(query());await tick();assert.equal(r.io.length,1);
 }finally{r.finish();}
});
test('invalid raw H5 single order notice query or contradictory native options fails closed with no request',async()=>{
 const r=mount();try{await r.start(query('contradict'));denied(r);assert.match(text(r.tree),/订单通知链接无效/u);assert.deepEqual(r.io,[]);
 for(const raw of ['','order_id=','orderId='+REF,'order_id='+REF+'&uid=11','order_id='+REF+'&order_id=o2','order_id=%72','order_id=r1\n','order_id='+REF+'&id=97','order_id='+REF+'&isReturen=1']){
  r.dom.hash('#'+PAGE+'?'+raw);await tick();denied(r);assert.match(text(r.tree),/订单通知链接无效/u,raw);assert.deepEqual(r.io,[]);}
 r.dom.hash(hash());await tick();denied(r);assert.deepEqual(r.io,[]);r.hooks.onLoad(query());await tick();assert.equal(r.io.length,1);
 }finally{r.finish();}
});
test('raw different valid order notice reference retires prior read; current domain and exact reference alone determine action',async()=>{
 const r=mount();try{await r.start();const old=r.io[0];r.dom.hash(hash('second'));await tick();assert.equal(r.io.length,2);assert.equal(old.aborts,1);ack(old,'membership');await tick();assert.match(text(r.tree),loading);ack(r.io[1]);await tick();assert.match(text(r.tree),success);tap(open(r)[0]);assert.deepEqual(urls(r),[detail('second')]);}finally{r.finish();}
});
test('strict order notice DTO denies every wrong owner/reference/version/unknown domain/extra field, allows only explicit reread of same reference',async()=>{
 const r=mount();try{await r.start();const variants=[{version:2},{owner_uid:12},{owner_uid:'11'},{order_no:'different'},{kind:'recharge'},{kind:'refund'},{kind:'integral'},{kind:'ORDER'},{kind:null},{kind:1},{amount:'0.00'},{order_id:97},null,[]];
 for(let i=0;i<variants.length;i++){const n=r.io.at(-1),body=variants[i];n.call.success({statusCode:200,data:{status:200,msg:'synthetic',data:body===null||Array.isArray(body)?body:{version:1,owner_uid:11,order_no:REF,kind:'order',...body}}});await tick();assert.match(text(r.tree),failure);assert.equal(open(r).length,0);assert.equal(member(r).length,0);assert.equal(r.io.length,i+1);const old=handler(retry(r)[0]);replay(old);replay(old);await tick();assert.equal(r.io.length,i+2);assert.equal(r.io.at(-1).reference,REF);}
 ack(r.io.at(-1),'membership');await tick();tap(member(r)[0]);assert.deepEqual(urls(r),[MEMBERSHIP]);assert.deepEqual(r.writes,[]);
 }finally{r.finish();}
});
for(const status of [410000,410001,410002,400,404,500])test('order notice business status '+status+' stays generic unavailable, no auth clear/login/retry or leaked remote detail',async()=>{
 const r=mount();try{await r.start();const current=r.io[0];fail(current,status);await tick();assert.match(text(r.tree),failure);assert.doesNotMatch(text(r.tree),/synthetic remote detail/u);assert.equal(r.auth.uid,11);assert.equal(r.auth.token,'synthetic-local-token');assert.deepEqual(r.writes,[]);assert.deepEqual(urls(r),[]);assert.equal(r.io.length,1);ack(current);await tick();assert.equal(open(r).length,0);assert.equal(member(r).length,0);assert.equal(retry(r).length,1);}finally{r.finish();}
});
test('order notice transport/HTTP/envelope/dispatch failure is explicit no fallback',async()=>{
 for(const variant of ['transport','http','envelope','throw']){const r=mount({throwDispatch:variant==='throw'});try{await r.start();const c=r.io[0];if(variant==='transport')c.call.fail({errMsg:'synthetic private error'});if(variant==='http')c.call.success({statusCode:500,data:{status:200,msg:'ok',data:{version:1,owner_uid:11,order_no:REF,kind:'order'}}});if(variant==='envelope')ack(c,'order',{extra:1});
 await tick();assert.match(text(r.tree),failure);assert.equal(open(r).length,0);assert.equal(member(r).length,0);assert.equal(r.io.length,1);assert.deepEqual(urls(r),[]);assert.deepEqual(r.writes,[]);}finally{r.finish();}}
});
test('bounded order notice read timeout aborts once; late response cannot open; explicit reread uses same reference',async()=>{
 const timer=clock(),r=mount();try{await r.start();const old=r.io[0];assert.equal([...timer.active.values()].filter(x=>x.delay===12000).length,1);timer.fire(12000);await tick();assert.equal(old.aborts,1);assert.match(text(r.tree),failure);ack(old,'membership');await tick();assert.equal(member(r).length,0);tap(retry(r)[0]);await tick();assert.equal(r.io.length,2);ack(r.io[1]);await tick();tap(open(r)[0]);assert.deepEqual(urls(r),[detail()]);}finally{r.finish();timer.restore();}
});
for(const edge of ['same-uid-reauth','different-uid','actor-ABA','logout-login-ABA','route-ABA','empty-hash-ABA','document-ABA','hide-show','persisted-ABA'])test('order notice pending '+edge+' retires captured old-domain result; fresh current scope only',async()=>{
 const r=mount();try{await r.start();const old=r.io[0];let uid=11,token='synthetic-local-token';
 if(edge==='same-uid-reauth'){token='replacement';r.auth.setLogin(token,uid);}else if(edge==='different-uid'){token='replacement';uid=12;r.auth.setLogin(token,uid);}
 else if(edge==='actor-ABA'){r.auth.setLogin('middle',12);r.auth.setLogin(token,uid);}else if(edge==='logout-login-ABA'){r.auth.clear();r.auth.setLogin(token,uid);}
 else if(edge==='route-ABA'){r.dom.hash('#/pages/order/list');r.dom.hash(hash());}
 else if(edge==='empty-hash-ABA'){r.dom.hash('');r.dom.hash(hash());}
 else if(edge==='document-ABA'){r.dom.hide();r.dom.hide(false);}else if(edge==='hide-show'){r.hooks.onHide();r.hooks.onShow();}
 else {r.storage.set('uni_uid',12);r.dom.w.fire('storage');r.storage.set('uni_uid',11);r.dom.w.fire('storage');}
 await tick();assert.equal(old.aborts,1);assert.equal(r.io.length,2);assert.equal(r.io[1].uid,uid);assert.equal(r.io[1].token,token);ack(old,'membership');await tick();assert.match(text(r.tree),loading);ack(r.io[1]);await tick();tap(open(r)[0]);assert.deepEqual(urls(r),[detail()]);
 }finally{r.finish();}
});
test('order notice unload retires pending read; later native callbacks cannot publish or act',async()=>{
 const r=mount();try{await r.start();const old=r.io[0];r.hooks.onUnload();ack(old);r.hooks.onShow();await tick();assert.equal(old.aborts,1);assert.equal(r.io.length,1);denied(r);assert.deepEqual(urls(r),[]);}finally{r.finish();}
});
test('raw storage/hash/visibility mismatch before event denies cached order action and pending receipt',async()=>{
 const r=mount();try{await r.start();ack(r.io[0]);await tick();const stale=handler(open(r)[0]);r.storage.set('uni_uid',12);replay(stale);assert.deepEqual(urls(r),[]);r.dom.w.fire('storage');await tick();denied(r);r.storage.set('uni_uid',11);r.dom.w.fire('storage');await tick();assert.equal(r.io.length,2);document.visibilityState='hidden';ack(r.io[1],'membership');await tick();assert.equal(member(r).length,0);r.dom.hide();r.dom.hide(false);await tick();assert.equal(r.io.length,3);ack(r.io[2]);await tick();window.location.hash='#/pages/order/list';replay(handler(open(r)[0]));assert.deepEqual(urls(r),[]);r.dom.hash('#/pages/order/list');await tick();denied(r);}finally{r.finish();}
});
test('resolved order no-dataset old callback and recycled native dataset cannot cross same-reference ABA to membership',async()=>{
 const r=mount();try{await r.start();ack(r.io[0]);await tick();const prior=open(r)[0],stale=handler(prior);r.dom.hash('#/pages/order/list');r.dom.hash(hash());await tick();ack(r.io[1],'membership');await tick();const current=member(r)[0];assert.notEqual(lease(prior),lease(current));replay(stale);replay(handler(current),native(lease(prior)));assert.deepEqual(urls(r),[]);replay(handler(current),native(lease(current)));assert.deepEqual(urls(r),[MEMBERSHIP]);}finally{r.finish();}
});
test('old membership history action cannot cross account switch to ordinary order, even without native dataset',async()=>{
 const r=mount();try{await r.start();ack(r.io[0],'membership');await tick();const old=member(r)[0];r.auth.setLogin('replacement',12);await tick();ack(r.io[1]);await tick();const current=open(r)[0];replay(handler(old));replay(handler(current),native(lease(old)));assert.deepEqual(urls(r),[]);tap(current);assert.deepEqual(urls(r),[detail()]);}finally{r.finish();}
});
for(const kind of ['order','membership'])test('current '+kind+' notice navigation failure allows explicit same action retry only, no additional lookup',async()=>{
 const r=mount();try{await r.start();ack(r.io[0],kind);await tick();const items=()=>kind==='order'?open(r):member(r),target=kind==='order'?detail():MEMBERSHIP,old=handler(items()[0]);replay(old);r.nav[0].fail();await tick();assert.match(text(r.tree),/页面未打开，请重试/u);assert.equal(r.io.length,1);replay(old);assert.deepEqual(urls(r),[target]);tap(items()[0]);r.nav[0].fail();await tick();tap(items()[0]);assert.deepEqual(urls(r),[target,target]);}finally{r.finish();}
});
test('late old order notice navigation failure cannot unlock or repaint current membership action',async()=>{
 const r=mount();try{await r.start();ack(r.io[0]);await tick();tap(open(r)[0]);r.auth.setLogin('replacement',12);await tick();ack(r.io[1],'membership');await tick();tap(member(r)[0]);r.nav[0].fail();await tick();assert.doesNotMatch(text(r.tree),/页面未打开/u);tap(member(r)[0]);assert.deepEqual(urls(r),[detail(),MEMBERSHIP]);}finally{r.finish();}
});
test('order notice guest to signed rereads current exact scope only; signed to guest retires old membership action',async()=>{
 const r=mount({authenticated:false});try{await r.start();const old=handler(login(r)[0]);r.auth.setLogin('new',11);await tick();assert.equal(r.io.length,1);replay(old);assert.deepEqual(urls(r),[]);ack(r.io[0],'membership');await tick();const signed=handler(member(r)[0]);r.auth.clear();await tick();replay(signed);assert.deepEqual(urls(r),[]);assert.equal(login(r).length,1);assert.equal(r.io.length,1);tap(login(r)[0]);assert.deepEqual(urls(r),[LOGIN]);}finally{r.finish();}
});
test('synchronous order notice actor change during dispatch cannot publish old domain or navigate',async()=>{
 let first=true;const r=mount({dispatch:(call,record,runtime)=>{if(first){first=false;runtime.auth.setLogin('replacement',12);ack(record,'membership');}}});
 try{await r.start();assert.equal(r.io.length,2);assert.equal(r.io[0].uid,11);assert.equal(r.io[1].uid,12);ack(r.io[1]);await tick();tap(open(r)[0]);assert.deepEqual(urls(r),[detail()]);}finally{r.finish();}
});
