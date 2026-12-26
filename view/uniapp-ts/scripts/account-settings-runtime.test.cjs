// Actual account settings launcher and shared five-style member header, through
// real SFC compilation, Vue keyed event hosts, Pinia, and Uni lifecycle.
// Transport (existing user-center reads and explicit logout only) and navigation are synthetic.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),vue=require('vue'),pinia=require('pinia');
const {runtime,tick,deferred}=require('./uni-store-runtime.cjs');
const root=path.resolve(__dirname,'..'),PAGE='/pages/user/settings',OLD='/pages/users/user_set/index',CENTER='/pages/user/index',LOGIN='/pages/auth/login';
const TARGETS=['/pages/user/profile','/pages/user/address','/pages/user/invoice','/pages/user/agreements'],LABELS=['个人资料','收货地址','发票管理','协议列表'];
const revision='a'.repeat(64),consistency='c'.repeat(64);
function menu(uid,style=1){
 const zero=uid?1:0;return{actor_uid:uid,consistency_key:consistency,diy_data:{member:{style,property:[0,2,4],per_show_type:1},order:{style:2},orderStatic:{style:2,is_show:1},poster:{is_show:0,list:[]},menu:{title:'账户服务',is_show:1,style:3,list:[]},merMenu:{title:'门店工作',is_show:0,style:2,list:[]}},
 user_center_design_state:{revision,configured:true,issues:[]},profile:uid?{uid,nickname:'合成会员',phone:'',avatar:'/static/avatar.png',now_money:'123.45',integral:210,couponCount:4,collectProductCount:8,collectVideoCount:6,visit_num:9,level_name:'黄金会员',vip_discount:'85',is_promoter:1,pay_vip_status:true,service_num:2,commissionCount:'16.20',brokerage_price:'41.70',spread_user_count:3,spread_order_count:2}:null,
 capabilities:{balance:true,member:true,paid_member:true,promotion:!!uid,video:true,merchant:false,writeoff:false,deliveryWorkBench:false,invoice:true,promoter_application:false,agent_application:!!uid,agent_records:!!uid},orderStatusNum:{order_count:zero*6,unpaid_count:zero,unshipped_count:zero*2,received_count:zero,evaluated_count:zero,refund_count:zero},operator_profile:null,routine_contact_type:0};
}
const stats=uid=>({actor_uid:uid,consistency_key:consistency,design_revision:revision,commission:uid?{brokerage_price:'41.70',number:3,order_num:2}:[],order:{user_order:false},not_pay_order:null});
function compile(file){
 const sfc=require('@vue/compiler-sfc'),dom=require('@vue/compiler-dom'),descriptor=sfc.parse(fs.readFileSync(file,'utf8'),{filename:file}).descriptor;
 return new Function('Vue',dom.compile(descriptor.template.content,{mode:'function',prefixIdentifiers:true,cacheHandlers:true,bindingMetadata:sfc.compileScript(descriptor,{id:'account-settings-mounted'}).bindings,
 isCustomElement:tag=>['view','text','image','picker','input','checkbox','checkbox-group','scroll-view','swiper','swiper-item','navigator','video'].includes(tag)}).code)(vue);
}
function nodes(n,predicate){const result=[];function visit(v){if(predicate(v))result.push(v);for(const c of v.children??[])visit(c);}visit(n);return result;}
const css=(r,cls)=>nodes(r.tree,n=>String(n.props?.class??'').split(' ').includes(cls)),text=n=>n?.tag==='#comment'?'':(n?.text??'')+(n?.children??[]).map(text).join('');
const destinations=r=>css(r,'settings-destination'),login=r=>css(r,'settings-login'),gear=r=>nodes(r.tree,n=>n.props?.['aria-label']==='账户设置'),lease=n=>n.props['data-settings-lease'];
const labels=r=>destinations(r).map(n=>n.props['aria-label']),handler=n=>{assert.ok(n?.props?.onTap,'missing actual host tap');return n.props.onTap;};
function replay(h,e={stopPropagation(){}}){for(const fn of Array.isArray(h)?h:[h])fn(e);}
const tap=n=>replay(handler(n)),native=key=>({currentTarget:{dataset:{settingsLease:key}},stopPropagation(){}});
const urls=r=>r.nav.map(n=>n.url),validDestinations=r=>assert.deepEqual(labels(r),LABELS),denied=r=>{assert.deepEqual(destinations(r),[]);assert.deepEqual(login(r),[]);};
function browser(hash='#'+PAGE){
 const desc={window:Object.getOwnPropertyDescriptor(globalThis,'window'),document:Object.getOwnPropertyDescriptor(globalThis,'document')};
 const listeners=()=>{const m=new Map();return{m,add:(n,fn)=>{if(!m.has(n))m.set(n,new Set());m.get(n).add(fn);},remove:(n,fn)=>{const g=m.get(n);g?.delete(fn);if(!g?.size)m.delete(n);},fire:(n,...args)=>{for(const fn of [...(m.get(n)??[])])fn(...args);}}};
 const w=listeners(),d=listeners();Object.defineProperty(globalThis,'window',{configurable:true,value:{location:{hash},addEventListener:w.add,removeEventListener:w.remove}});
 Object.defineProperty(globalThis,'document',{configurable:true,value:{visibilityState:'visible',documentElement:{style:{setProperty(){}}},addEventListener:d.add,removeEventListener:d.remove}});
 return {w,d,hash(value){window.location.hash=value;w.fire('hashchange');},hide(value=true){document.visibilityState=value?'hidden':'visible';d.fire('visibilitychange');},
 restore(){for(const [k,v] of Object.entries(desc)){if(v)Object.defineProperty(globalThis,k,v);else delete globalThis[k];}}};
}
function mount(options={}){
 const platform=options.platform??'H5',center=!!options.center,storage=options.storage??new Map(),dom=platform==='H5'?browser(options.hash??'#'+(center?CENTER:PAGE)):null;
 const io=[],logoutIO=[],writes=[],providers=[],nav=[],toasts=[],tabs=[];
 // The existing harness provides real stores and lifecycle; this inert sibling
 // bootstraps the runtime only. The actual settings/user-center SFC is mounted below.
 const r=runtime({component:'components/diy/DiyLiveBroadcastCard.vue',platform,authenticated:options.authenticated??true,storage,send:call=>{
  const c={url:call.url,method:call.method,data:call.data??{},header:call.header??{}};io.push(c);
  if(!center)assert.fail('Settings launcher has no transport: '+c.url);
  if(c.url.endsWith('/menu/user'))return options.menu?.(c,r)??{data:menu(r.auth.uid,options.style??1)};
  if(c.url.endsWith('/menu/date'))return {data:stats(r.auth.uid)};
  if(c.url.endsWith('/diy/diy_version/0'))return {data:{version:0}};
  if(c.url.endsWith('/navigation'))return {data:{}};
  assert.fail('Settings gear has no additional endpoint: '+c.url);
 }});
 const set=r.uni.setStorageSync,remove=r.uni.removeStorageSync;r.uni.setStorageSync=(k,v)=>{writes.push({k,v});return set(k,v);};r.uni.removeStorageSync=k=>{writes.push({k});if(options.removeFailure===k)throw Error('synthetic local storage failure');return remove(k);};
 const request=r.uni.request;r.uni.request=call=>{
  if(!call.url.endsWith('/api/logout')){request(call);return{abort(){}};}
  const record={url:call.url,method:call.method,data:call.data,hasData:Object.hasOwn(call,'data'),header:{...call.header},withCredentials:call.withCredentials,timeout:call.timeout,call,aborts:0};
  logoutIO.push(record);if(options.logoutThrow)throw Error('synthetic dispatch uncertainty');
  options.logout?.(call,record,r);return{abort(){record.aborts++;options.logoutAbort?.(call,record,r);}};
 };
 for(const name of ['requestPayment','getProvider','login','getLocation','requestSubscribeMessage','navigateToMiniProgram','share','openSetting','getUserInfo','setClipboardData','previewImage','chooseImage','openLocation','saveImageToPhotosAlbum','uploadFile','showModal','reLaunch','redirectTo','switchTab'])r.uni[name]=(...args)=>{providers.push({name,args});assert.fail('Account settings must not call '+name);};
 r.uni.navigateTo=opts=>{nav.push(opts);options.nav?.(opts,r);};r.uni.showToast=o=>toasts.push(o);
 r.uni.showTabBar=o=>{tabs.push('show');o.success?.();};r.uni.hideTabBar=o=>{tabs.push('hide');o.success?.();};
 const componentFile=path.join(root,'src/pages/user',center?'index.vue':'settings.vue'),theme=path.join(root,'src/components/ThemePage.vue');r.load(theme).default.render=compile(theme);
 if(center){
   for(const child of ['ShopPreferences.vue','userCenter/UserCenterMenus.vue']){
     const file=path.join(root,'src/components',child);r.load(file).default.render=compile(file);
   }
   // Adjacent footer is not the settings entry; retain its actual Page host and
   // anonymous reads, but not its separate decoration or navigation handlers.
   r.load(path.join(root,'src/components/diy/DiyGlobalFooter.vue')).default.setup=()=>()=>vue.h('view',{'data-adjacent-footer':true});
 }
 if(!center){
   const privacy=path.join(root,'src/components/AccountCancellation.vue');
   r.load(privacy).default.render=compile(privacy);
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
 const app=renderer.createApp({render:()=>vue.h(component)}),warnings=[],errors=[];app.use(pinia.getActivePinia());app.config.warnHandler=m=>warnings.push(m);app.config.errorHandler=e=>errors.push(e);
 const tree=node('root');app.mount(tree);let alive=true;
 function unmount(){if(alive){alive=false;r.hooks.onUnload?.();app.unmount();}}
 return{...r,tree,dom,io,logoutIO,writes,providers,nav,toasts,unmount,async start(query={}){await r.start(query);},async renew(){r.hooks.onHide();r.hooks.onShow();await tick();},
 finish(){try{
  assert.deepEqual(warnings,[]);assert.deepEqual(errors.map(String),[]);assert.deepEqual(providers,[]);
  assert.equal(r.calls.length,io.length,'no unadmitted request or synthetic swallowed endpoint');
  if(!center)assert.deepEqual(io,[]);else for(const c of io){assert.match(c.url,/\/api\/(?:menu\/(?:user|date)|diy\/diy_version\/0|navigation)$/u);assert.equal(c.method,'GET');assert.deepEqual(c.data,{});}
  assert.equal(logoutIO.length,options.logoutCount??0,'only explicit expected logout commands');
  for(const c of logoutIO){assert.equal(c.url,(platform==='H5'?'':'https://api.shop.cinaseek.si')+'/api/logout');
   assert.equal(c.method,'GET');assert.equal(c.hasData,false);assert.equal(c.data,undefined);assert.equal(c.timeout,12000);assert.equal(c.withCredentials,false);
   assert.deepEqual(c.header,{'Authori-zation':'Bearer '+(options.token??'synthetic-local-token'),'Form-type':platform==='H5'?'h5':platform==='MP-WEIXIN'?'routine':'app'});}
  assert.ok(writes.every(w=>['uni_token','uni_uid'].includes(w.k)),JSON.stringify(writes));assert.ok([...storage.keys()].every(k=>['uni_token','uni_uid'].includes(k)));
 }finally{unmount();r.stop();if(dom){assert.equal(dom.w.m.size,0);assert.equal(dom.d.m.size,0);dom.restore();}}}
 };
}

test('actual account settings manifest retains exact ordered 161 predecessors plus one settings page and strict scoped alias',()=>{
 const r=mount({authenticated:false});
 try{const m=JSON.parse(fs.readFileSync(path.join(root,'src/pages.json'),'utf8')),routes=m.pages.map(v=>'/'+v.path),nav=r.load(path.join(root,'src/config/navigation.ts'));
  assert.equal(routes.length,181);assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/extension/news_list/index'))).digest('hex'),'eccc14374294f9e732deece10433ff48c96f4b2edc91eef29e7b96f74de18f20');assert.equal(routes[routes.indexOf('/pages/extension/news_list/index')+1],'/pages/article/list');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'b7e0e33d3cb011ab503f151e16648e2303d5fe3ac595b2341052926b36777cb7');assert.equal(routes[routes.indexOf('/pages/users/promoter_rank/index')+1],'/pages/user/promoterRank');assert.equal(routes[routes.indexOf('/pages/users/commission_rank/index')+1],'/pages/user/commissionRank');assert.equal(routes[routes.indexOf('/pages/users/user_return_list/index')+1],'/pages/order/refundList');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'086c5537aae33ba8c1bf8f1d9232ce1fafbc59643185cc9bd61f2b0df0854723');assert.equal(routes[routes.indexOf('/pages/users/user_spread_money/index')+1],'/pages/user/distributionLedgers');assert.equal(routes[routes.indexOf('/pages/users/promoter-list/index')+1],'/pages/user/promoterPeople');assert.equal(routes[routes.indexOf('/pages/users/promoter-order/index')+1],'/pages/user/promoterOrders');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'a9ad924a15e7eeec157776e059d805113242764085b03e8ad5b10dd1512d0596');assert.equal(routes[routes.indexOf('/pages/users/user_sgin_list/index')+1],'/pages/user/signRecords');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'2ed1ca39a5abc1c3ebaa22bdd5a74aa78747545b044a2215af1fae0f6b953ea9');assert.equal(routes[routes.indexOf('/pages/users/user_integral_detail/index')+1],'/pages/user/integralLogs');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'b6a59e92ce1088a04dc812cea3d641087169bee64d957624a043dd2e93793a95');assert.equal(routes[routes.indexOf('/pages/annex/vip_paid_rights/index')+1],'/pages/user/vipRights');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'1e02fdcac61d29be2d32f7b7818c42ea3e72185bac900c1de5d0742dcc3277d8');assert.equal(routes[routes.indexOf('/pages/annex/record_list/index')+1],'/pages/user/spendingRecords');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'1bde66b4bb9a3da9fd3fc975b66cdc62ef208ad7db4607cf868b79eb7e5a46b2');assert.equal(routes[routes.indexOf('/pages/users/privacy/index')+1],'/pages/user/legalContent');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'61e8c701e6b6ce5949b84209d4db2d655b41dea04ee9f1dfb71af6825d537497');assert.equal(routes[routes.indexOf('/pages/users/user_agreement_list/index')+1],'/pages/user/agreements');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'8f3d249e6f963d4b45619248d53711541eb297e97e177804e386d108be1d0306');assert.equal(routes[routes.indexOf('/pages/users/user_distribution_info/index')+1],'/pages/user/agentExplanation');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'159acf87633bbd58fac68d3ae6dd03ea7e33a8c48190d96fd25d4ad9178039af');assert.equal(routes[routes.indexOf('/pages/annex/vip_clause/index')+1],'/pages/user/memberClause');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/user_vip_areer/index'&&p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'38537f16975c306c9e0ce71b68f97b7c6bc74fedd710f44996f9ff95e39a7ac3');assert.equal(routes[routes.indexOf('/pages/users/user_vip_areer/index')+1],'/pages/user/growthRecords');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/user_bill/index'&&p!=='/pages/users/user_vip_areer/index'&&p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'a5c821886e97d0b76d57eeaf98c63d789102fc6153795b85a1c1ff41567dcd71');assert.equal(routes[routes.indexOf('/pages/users/user_bill/index')+1],'/pages/user/balanceLogs');assert.equal(new Set(routes).size,181);assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/goods/order_details/index'&&p!=='/pages/users/user_bill/index'&&p!=='/pages/users/user_vip_areer/index'&&p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'0dc885d1029ff537b280d88ccea5ba4fe5bf26351688549e35b1c5f56c6f712b');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/goods/order_after_details/index'&&p!=='/pages/goods/order_details/index'&&p!=='/pages/users/user_bill/index'&&p!=='/pages/users/user_vip_areer/index'&&p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'a472d6ff3299e89f3c332463e19f8373d7835463124d268ccb830a74b35a3d13');assert.equal(routes[routes.indexOf(PAGE)+1],TARGETS[0]);assert.equal(m.pages.find(p=>'/'+p.path===PAGE).style.navigationBarTitleText,'账户设置');
  assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!==PAGE&&p!=='/pages/goods/order_after_details/index'&&p!=='/pages/goods/order_details/index'&&p!=='/pages/users/user_bill/index'&&p!=='/pages/users/user_vip_areer/index'&&p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'512f522e6989001ad076ead069ccefb18bbf01171cc7288725fe4d5f6332fa6e');
  assert.equal(nav.LEGACY_ROUTE_RULES[OLD].target,PAGE);assert.equal(nav.LEGACY_ROUTE_RULES[OLD].coverage,'partial_replacement');
  for(const p of [PAGE,OLD]){assert.equal(nav.resolveRegisteredPageRoute(p,''),PAGE);for(const q of ['uid=1','id=2','%75id=1','redirect='+TARGETS[0],'x=','\n','uid=1&uid=2'])assert.equal(nav.resolveRegisteredPageRoute(p,q),'');}
  assert.equal(nav.resolveRegisteredPageRoute('/pages/users/user_info/index',''),TARGETS[0]);assert.equal(nav.resolveRegisteredPageRoute(TARGETS[0],''),TARGETS[0]);assert.deepEqual(urls(r),[]);
 }finally{r.finish();}
});
test('actual signed settings page shows only fixed four destinations plain text, no account profile or remote action',async()=>{
 const r=mount();try{await r.start();validDestinations(r);assert.deepEqual(destinations(r).map(n=>text(n)),LABELS.map(x=>x+'›'));assert.equal(login(r).length,0);assert.doesNotMatch(text(r.tree),/手机号|昵称|UID|注销|支付|清除缓存/u);assert.equal(css(r,'settings-logout').length,1);assert.deepEqual(r.logoutIO,[]);assert.deepEqual(urls(r),[]);assert.deepEqual(r.writes,[]);}finally{r.finish();}
});
test('privacy requires a deliberate action, never verifies on open, and discards the form on session replacement',async()=>{
 const r=mount();
 try{
   await r.start();
   const entry=css(r,'cancellation')[0];
   assert.equal(text(entry),'账号与隐私');
   tap(nodes(entry,n=>n.tag==='button')[0]);await tick();
   assert.match(text(r.tree),/永久注销当前账号/u);
   assert.equal(nodes(entry,n=>n.tag==='input').length,1);
   assert.deepEqual(r.logoutIO,[]);assert.deepEqual(r.writes,[]);
   r.auth.setLogin('replacement',12);await tick();
   assert.equal(text(css(r,'cancellation')[0]),'账号与隐私');
   assert.doesNotMatch(text(r.tree),/注销/u);
 }finally{r.finish();}
});
for(const [i,label] of LABELS.entries())test('signed settings explicit '+label+' opens only existing canonical destination once',async()=>{
 const r=mount();try{await r.start();const item=destinations(r)[i],old=handler(item);replay(old,native(lease(item)));replay(old);await tick();assert.deepEqual(urls(r),[TARGETS[i]]);assert.ok(destinations(r).every(n=>n.props.disabled));assert.deepEqual(r.writes,[]);}finally{r.finish();}
});
test('actual guest settings renders only explicit login; entering, showing and rejecting unknown event never auto navigates',async()=>{
 const r=mount({authenticated:false});try{await r.start();assert.deepEqual(destinations(r),[]);assert.equal(login(r).length,1);assert.equal(text(login(r)[0]),'去登录');assert.match(text(r.tree),/登录后管理您的账户/u);assert.deepEqual(urls(r),[]);r.hooks.onShow();await tick();const node=login(r)[0];replay(handler(node),native('foreign'));assert.deepEqual(urls(r),[]);tap(node);assert.deepEqual(urls(r),[LOGIN]);assert.deepEqual(r.writes,[]);}finally{r.finish();}
});
test('legacy old settings hash launches same page with no query, canonical return retires exact old handler',async()=>{
 const r=mount({hash:'#'+OLD});try{await r.start();validDestinations(r);const stale=handler(destinations(r)[0]);r.dom.hash('#'+PAGE);await tick();validDestinations(r);replay(stale);assert.deepEqual(urls(r),[]);tap(destinations(r)[1]);assert.deepEqual(urls(r),[TARGETS[1]]);}finally{r.finish();}
});
test('strict raw H5 empty and unrelated hash retire settings actions immediately and exact return cannot replay',async()=>{
 const r=mount();try{await r.start();const stale=handler(destinations(r)[0]);window.location.hash='';replay(stale);assert.deepEqual(urls(r),[]);r.dom.hash('');await tick();denied(r);r.dom.hash('#/pages/user/profile');await tick();denied(r);r.dom.hash('#'+PAGE);await tick();validDestinations(r);replay(stale);assert.deepEqual(urls(r),[]);tap(destinations(r)[0]);assert.deepEqual(urls(r),[TARGETS[0]]);}finally{r.finish();}
});
test('raw H5 query markers including empty, extra, encoded, duplicate and conflicting native options fail closed',async()=>{
 const r=mount();try{await r.start({uid:'11'});denied(r);assert.match(text(r.tree),/链接无效/u);r.hooks.onLoad({});await tick();validDestinations(r);
 for(const p of [PAGE,OLD])for(const q of ['','uid=11','uid=11&uid=12','%75id=11','redirect=/pages/user/profile','id=1\n']){r.dom.hash('#'+p+'?'+q);await tick();denied(r);assert.match(text(r.tree),/链接无效/u);}
 r.dom.hash('#'+PAGE);await tick();validDestinations(r);assert.deepEqual(urls(r),[]);}finally{r.finish();}
});
test('hash ABA without a Vue render retires no-dataset settings handlers while current exact target remains available',async()=>{
 const r=mount();try{await r.start();const stale=handler(destinations(r)[2]);r.dom.hash('#/pages/user/profile');r.dom.hash('#'+PAGE);replay(stale);await tick();validDestinations(r);replay(stale);assert.deepEqual(urls(r),[]);tap(destinations(r)[2]);assert.deepEqual(urls(r),[TARGETS[2]]);}finally{r.finish();}
});
test('document visibility and same-hash ABA retire exact settings lease without new request',async()=>{
 const r=mount();try{await r.start();const stale=handler(destinations(r)[0]);document.visibilityState='hidden';replay(stale);assert.deepEqual(urls(r),[]);r.dom.hide();await tick();denied(r);r.dom.hide(false);await tick();validDestinations(r);replay(stale);assert.deepEqual(urls(r),[]);tap(destinations(r)[3]);assert.deepEqual(urls(r),[TARGETS[3]]);}finally{r.finish();}
});
for(const edge of ['onHide','onUnload'])test('settings '+edge+' invalidates captured native and no-dataset actions',async()=>{
 const r=mount();try{await r.start();const item=destinations(r)[1],stale=handler(item);r.hooks[edge]();replay(stale);replay(stale,native(lease(item)));await tick();denied(r);assert.deepEqual(urls(r),[]);r.hooks.onShow();await tick();
 if(edge==='onHide'){validDestinations(r);replay(stale);assert.deepEqual(urls(r),[]);tap(destinations(r)[1]);assert.deepEqual(urls(r),[TARGETS[1]]);}else denied(r);}finally{r.finish();}
});
for(const edge of ['different-uid','same-uid-token','same-uid-token-ABA','logout-login-ABA'])test('settings '+edge+' retires captured action and rebinds exact local actor/session',async()=>{
 const r=mount();try{await r.start();const stale=handler(destinations(r)[0]);if(edge==='different-uid')r.auth.setLogin('replacement-token',12);else if(edge==='same-uid-token')r.auth.setLogin('replacement-token',11);else if(edge==='same-uid-token-ABA'){r.auth.setLogin('replacement-token',11);r.auth.setLogin('synthetic-local-token',11);}else{r.auth.clear();r.auth.setLogin('synthetic-local-token',11);}
 replay(stale);await tick();validDestinations(r);replay(stale);assert.deepEqual(urls(r),[]);tap(destinations(r)[0]);assert.deepEqual(urls(r),[TARGETS[0]]);}finally{r.finish();}
});
test('guest to signed and signed to guest never reuse prior login or private settings closures',async()=>{
 const r=mount({authenticated:false});try{await r.start();const old=handler(login(r)[0]);r.auth.setLogin('new-token',11);await tick();validDestinations(r);replay(old);assert.deepEqual(urls(r),[]);const signed=handler(destinations(r)[2]);r.auth.clear();replay(signed);await tick();assert.equal(login(r).length,1);assert.equal(destinations(r).length,0);replay(signed);assert.deepEqual(urls(r),[]);tap(login(r)[0]);assert.deepEqual(urls(r),[LOGIN]);}finally{r.finish();}
});
test('persisted actor contradiction denies action before storage notification and never silently clears or switches auth',async()=>{
 const r=mount();try{await r.start();const old=handler(destinations(r)[0]);r.storage.set('uni_uid','12');replay(old);assert.deepEqual(urls(r),[]);r.dom.w.fire('storage');await tick();denied(r);assert.match(text(r.tree),/登录状态待核对/u);assert.equal(r.auth.uid,11);assert.equal(r.auth.token,'synthetic-local-token');assert.deepEqual(r.writes,[]);
 r.storage.set('uni_uid',11);r.dom.w.fire('storage');await tick();validDestinations(r);replay(old);assert.deepEqual(urls(r),[]);tap(destinations(r)[1]);assert.deepEqual(urls(r),[TARGETS[1]]);}finally{r.finish();}
});
test('noncanonical persisted uid, nonstring token or incomplete pair cannot expose destination or login',async()=>{
 const r=mount();try{await r.start();for(const [uid,token] of [['011','synthetic-local-token'],[2147483648,'synthetic-local-token'],['11\n','synthetic-local-token'],[11,42],[11,''],[0,'synthetic-local-token']]){
  r.storage.set('uni_uid',uid);r.storage.set('uni_token',token);r.dom.w.fire('storage');await tick();denied(r);assert.match(text(r.tree),/登录状态待核对/u);}
 assert.equal(r.auth.uid,11);assert.deepEqual(urls(r),[]);assert.deepEqual(r.writes,[]);}finally{r.finish();}
});
test('native dataset cross-destination mismatch only denies; omitted dataset is safe through captured current keyed closure',async()=>{
 const r=mount();try{await r.start();const [a,b]=destinations(r);assert.notEqual(lease(a),lease(b));replay(handler(a),native(lease(b)));replay(handler(b),native(lease(a)));assert.deepEqual(urls(r),[]);tap(b);assert.deepEqual(urls(r),[TARGETS[1]]);}finally{r.finish();}
});
test('current settings navigation failure yields explicit retry with new lease and never automatic duplicate',async()=>{
 const r=mount();try{await r.start();const item=destinations(r)[0],stale=handler(item);tap(item);r.nav[0].fail({errMsg:'synthetic failure'});await tick();assert.match(text(r.tree),/页面暂未打开，请重试/u);const current=destinations(r)[0];assert.notEqual(lease(item),lease(current));replay(stale);r.nav[0].fail();assert.deepEqual(urls(r),[TARGETS[0]]);tap(current);assert.deepEqual(urls(r),[TARGETS[0],TARGETS[0]]);}finally{r.finish();}
});
test('late failure cannot repaint or unlock current replacement route/actor/navigation',async()=>{
 const r=mount();try{await r.start();tap(destinations(r)[0]);r.auth.setLogin('replace',12);await tick();tap(destinations(r)[1]);r.nav[0].fail();await tick();assert.doesNotMatch(text(r.tree),/暂未打开/u);tap(destinations(r)[2]);assert.deepEqual(urls(r),[TARGETS[0],TARGETS[1]]);r.nav[1].fail();await tick();assert.match(text(r.tree),/暂未打开/u);}finally{r.finish();}
});
for(const platform of ['MP-WEIXIN','APP-PLUS'])test('real '+platform+' settings supports exact native empty options and rejects identity or other options',async()=>{
 const r=mount({platform});try{for(const q of [{uid:'11'},{id:1},{redirect:TARGETS[0]},[],1,'',{a:undefined}]){r.hooks.onLoad(q);r.hooks.onShow();await tick();denied(r);}
 r.hooks.onLoad({});await tick();validDestinations(r);tap(destinations(r)[2]);assert.deepEqual(urls(r),[TARGETS[2]]);}finally{r.finish();}
});
for(const style of [1,2,3,4,5])test('actual user-center member style '+style+' gear opens settings while avatar remains personal profile',async()=>{
 const r=mount({center:true,style});try{await r.start();assert.equal(css(r,'member-style-'+style).length,1);assert.equal(gear(r).length,1);const before=r.io.length;assert.deepEqual(urls(r),[]);
 tap(css(r,'avatar-wrap')[0]);tap(gear(r)[0]);assert.deepEqual(urls(r),[TARGETS[0],PAGE]);assert.equal(r.io.length,before);assert.deepEqual(r.writes,[]);}finally{r.finish();}
});
test('actual guest user center gear opens settings only on explicit tap, not login or remote mutation',async()=>{
 const r=mount({center:true,authenticated:false});try{await r.start();assert.equal(gear(r).length,1);assert.deepEqual(urls(r),[]);const before=r.io.length;tap(gear(r)[0]);assert.deepEqual(urls(r),[PAGE]);assert.equal(r.io.length,before);assert.deepEqual(r.writes,[]);}finally{r.finish();}
});
test('actual user-center snapshot refresh retires old gear closure and prevents raw route leave or empty-hash ABA replay',async()=>{
 const r=mount({center:true});try{await r.start();const old=handler(gear(r)[0]);await r.renew();assert.equal(gear(r).length,1);replay(old);assert.deepEqual(urls(r),[]);const current=handler(gear(r)[0]);window.location.hash='';replay(current);r.dom.hash('');r.dom.hash('#'+CENTER);await tick();replay(current);assert.deepEqual(urls(r),[]);tap(gear(r)[0]);assert.deepEqual(urls(r),[PAGE]);}finally{r.finish();}
});
test('actual gear replacement account, native dataset and late fail never navigate across old identity or hide',async()=>{
 const r=mount({center:true});try{await r.start();const stale=handler(gear(r)[0]);r.auth.setLogin('different-token',12);replay(stale);await tick();assert.equal(gear(r).length,1);replay(stale);const next=gear(r)[0];replay(handler(next),native('stale-gear'));assert.deepEqual(urls(r),[]);tap(next);r.hooks.onHide();r.nav[0].fail();await tick();assert.deepEqual(gear(r),[]);assert.deepEqual(r.toasts,[]);assert.deepEqual(urls(r),[PAGE]);}finally{r.finish();}
});

// D291: explicit signed logout is the existing auth command, never a
// read-on-entry or auto-login path. All D290 titles above remain intact.
const logoutButton=r=>css(r,'settings-logout'),confirmButton=r=>css(r,'settings-logout-confirm'),cancelButton=r=>css(r,'settings-logout-cancel');
const confirmation=r=>css(r,'settings-logout-confirmation'),pendingText=/正在确认服务器退出结果/u,unknownText=/服务器退出结果待核对，当前设备登录状态暂未清除。不会自动重复提交。/u,revokedText=/已退出当前账户/u;
const ack=(rec,extra={})=>rec.call.success({statusCode:200,data:{status:200,msg:'退出成功',data:null},...extra});
const refuse=rec=>rec.call.success({statusCode:200,data:{status:410000,msg:'synthetic login expired',data:null}});
const assertSigned=(r,uid=11,token='synthetic-local-token')=>{assert.equal(r.auth.uid,uid);assert.equal(r.auth.token,token);assert.equal(r.auth.isLoggedIn,true);assert.equal(r.storage.get('uni_uid'),uid);assert.equal(r.storage.get('uni_token'),token);};
const assertGuest=r=>{assert.equal(r.auth.uid,0);assert.equal(r.auth.token,'');assert.equal(r.auth.isLoggedIn,false);assert.equal(r.storage.has('uni_uid'),false);assert.equal(r.storage.has('uni_token'),false);};
async function openConfirm(r){assert.equal(logoutButton(r).length,1);tap(logoutButton(r)[0]);await tick();assert.equal(confirmation(r).length,1);assert.equal(confirmButton(r).length,1);assert.equal(cancelButton(r).length,1);}
async function submit(r){await openConfirm(r);tap(confirmButton(r)[0]);await tick();assert.equal(r.logoutIO.length,1);assert.match(text(r.tree),pendingText);return r.logoutIO[0];}
function syntheticClock(){
 const original={set:global.setTimeout,clear:global.clearTimeout};let sequence=0;const active=new Map();
 global.setTimeout=(fn,delay,...args)=>{const id=++sequence;active.set(id,{fn,delay,args});return id;};
 global.clearTimeout=id=>active.delete(id);
 return {active,fire(delay){for(const [id,t] of [...active])if(t.delay===delay&&active.delete(id))t.fn(...t.args);},restore(){global.setTimeout=original.set;global.clearTimeout=original.clear;}};
}
test('explicit signed settings logout opens local confirmation only, exact four destinations and no private read or automatic action',async()=>{
 const r=mount();try{await r.start();const old=handler(destinations(r)[0]);assert.equal(logoutButton(r).length,1);assert.deepEqual(r.logoutIO,[]);assert.deepEqual(r.writes,[]);
 await openConfirm(r);assert.match(text(r.tree),/确定退出当前登录的账户吗/u);assert.equal(text(confirmButton(r)[0]),'确认退出');assert.equal(text(cancelButton(r)[0]),'取消');assert.ok(destinations(r).every(n=>n.props.disabled));validDestinations(r);
 replay(old);tap(destinations(r)[1]);assert.deepEqual(urls(r),[]);assert.deepEqual(r.logoutIO,[]);assert.deepEqual(r.writes,[]);assertSigned(r);
 }finally{r.finish();}
});
test('guest, blocked actor and malformed route cannot open signed logout or confirm through another identity',async()=>{
 const r=mount({authenticated:false});try{await r.start();assert.equal(logoutButton(r).length,0);assert.equal(confirmation(r).length,0);assert.equal(login(r).length,1);assert.deepEqual(r.logoutIO,[]);r.auth.setLogin('new',11);await tick();const stale=handler(logoutButton(r)[0]);
 r.storage.set('uni_uid',12);replay(stale);r.dom.w.fire('storage');await tick();assert.equal(logoutButton(r).length,0);assert.equal(confirmation(r).length,0);r.storage.set('uni_uid',11);r.dom.w.fire('storage');await tick();r.dom.hash('#'+PAGE+'?uid=11');await tick();assert.equal(logoutButton(r).length,0);replay(stale);assert.equal(confirmation(r).length,0);assert.deepEqual(urls(r),[]);
 }finally{r.finish();}
});
test('cancelling explicit settings logout performs no IO or local clear and retires exact prior confirmation closures',async()=>{
 const r=mount();try{await r.start();const initial=handler(logoutButton(r)[0]);await openConfirm(r);const oldConfirm=handler(confirmButton(r)[0]),oldCancel=handler(cancelButton(r)[0]);tap(cancelButton(r)[0]);await tick();assert.equal(confirmation(r).length,0);assert.equal(logoutButton(r).length,1);
 replay(initial);replay(oldConfirm);replay(oldCancel);await tick();assert.equal(confirmation(r).length,0);await openConfirm(r);replay(oldConfirm);replay(oldCancel);await tick();assert.equal(confirmation(r).length,1);assert.deepEqual(r.writes,[]);assert.deepEqual(r.logoutIO,[]);assertSigned(r);
 }finally{r.finish();}
});
test('native cross-action dataset and no-dataset old logout confirmation cannot submit after new lease',async()=>{
 const r=mount();try{await r.start();const open=logoutButton(r)[0];replay(handler(open),native('wrong'));await tick();assert.equal(confirmation(r).length,0);await openConfirm(r);const c=confirmButton(r)[0],x=cancelButton(r)[0];assert.notEqual(lease(c),lease(x));replay(handler(c),native(lease(x)));replay(handler(x),native(lease(c)));await tick();assert.equal(confirmation(r).length,1);
 tap(x);await tick();await openConfirm(r);replay(handler(c));replay(handler(confirmButton(r)[0]),native(lease(c)));await tick();assert.equal(confirmation(r).length,1);assert.deepEqual(r.logoutIO,[]);assertSigned(r);
 }finally{r.finish();}
});
test('exact known server logout success clears only accepted current actor once, guest login remains explicit without navigation',async()=>{
 const r=mount({logoutCount:1});try{await r.start();const version=r.auth.sessionVersion,oldOpen=handler(logoutButton(r)[0]);const rec=await submit(r);assertSigned(r);assert.deepEqual(r.writes,[]);assert.equal(login(r).length,0);assert.equal(logoutButton(r).length,0);
 ack(rec);await tick();assertGuest(r);assert.equal(r.auth.sessionVersion,version+1);assert.deepEqual(r.writes,[{k:'uni_token'},{k:'uni_uid'}]);assert.equal(login(r).length,1);assert.equal(destinations(r).length,0);assert.match(text(r.tree),revokedText);assert.deepEqual(urls(r),[]);
 replay(oldOpen);ack(rec);refuse(rec);await tick();assert.equal(r.auth.sessionVersion,version+1);assert.equal(r.logoutIO.length,1);tap(login(r)[0]);assert.deepEqual(urls(r),[LOGIN]);
 }finally{r.finish();}
});
test('double confirmation, rapid open replay and pending navigation/late cancel send exactly one command',async()=>{
 const r=mount({logoutCount:1});try{await r.start();const open=handler(logoutButton(r)[0]);replay(open);replay(open);await tick();assert.equal(confirmation(r).length,1);const confirm=handler(confirmButton(r)[0]),cancel=handler(cancelButton(r)[0]);replay(confirm);replay(confirm);replay(cancel);replay(open);await tick();assert.equal(r.logoutIO.length,1);assert.match(text(r.tree),pendingText);assert.ok(destinations(r).every(n=>n.props.disabled));
 tap(destinations(r)[3]);assert.deepEqual(urls(r),[]);ack(r.logoutIO[0]);await tick();assertGuest(r);
 }finally{r.finish();}
});
for(const [name,response] of [
 ['auth-expired',{statusCode:200,data:{status:410000,msg:'login expired',data:null}}],
 ['auth-denied',{statusCode:200,data:{status:410001,msg:'login required',data:null}}],
 ['auth-invalid',{statusCode:200,data:{status:410002,msg:'login invalid',data:null}}],
 ['business-rejection',{statusCode:200,data:{status:400,msg:'denied',data:null}}],
 ['HTTP-error',{statusCode:500,data:{status:200,msg:'ok',data:null}}],
 ['HTTP-noncanonical',{statusCode:204,data:{status:200,msg:'ok',data:null}}],
 ['string-status',{statusCode:200,data:{status:'200',msg:'ok',data:null}}],
 ['non-null-data',{statusCode:200,data:{status:200,msg:'ok',data:{uid:11}}}],
 ['missing-data',{statusCode:200,data:{status:200,msg:'ok'}}],
 ['extra-field',{statusCode:200,data:{status:200,msg:'ok',data:null,uid:11}}],
 ['invalid-envelope',{statusCode:200,data:null}],
])test('settings logout '+name+' stays honest unknown, no automatic clear, login, retry or raw server body',async()=>{
 const r=mount({logoutCount:1});try{await r.start();const stale=handler(logoutButton(r)[0]),rec=await submit(r);rec.call.success(response);await tick();assertSigned(r);assert.match(text(r.tree),unknownText);assert.doesNotMatch(text(r.tree),revokedText);assert.equal(logoutButton(r).length,0);assert.equal(confirmation(r).length,0);assert.equal(login(r).length,0);assert.deepEqual(r.writes,[]);assert.deepEqual(urls(r),[]);
 replay(stale);ack(rec);await tick();assert.equal(r.logoutIO.length,1);assertSigned(r);assert.match(text(r.tree),unknownText);
 }finally{r.finish();}
});
test('transport failure or malformed callback never auto repeats logout or mutates signed actor; explicit existing destinations remain',async()=>{
 const r=mount({logoutCount:1});try{await r.start();const rec=await submit(r);rec.call.fail({errMsg:'synthetic private transport text'});await tick();assertSigned(r);assert.match(text(r.tree),unknownText);assert.doesNotMatch(text(r.tree),/synthetic private transport text/u);assert.ok(destinations(r).every(n=>!n.props.disabled));assert.deepEqual(r.writes,[]);
 ack(rec);await tick();assertSigned(r);tap(destinations(r)[0]);assert.deepEqual(urls(r),[TARGETS[0]]);
 }finally{r.finish();}
});
test('native dispatch throw is unknown and local signed actor unchanged without duplicate retry',async()=>{
 const r=mount({logoutCount:1,logoutThrow:true});try{await r.start();await openConfirm(r);tap(confirmButton(r)[0]);await tick();assert.equal(r.logoutIO.length,1);assertSigned(r);assert.match(text(r.tree),unknownText);assert.deepEqual(r.writes,[]);assert.deepEqual(urls(r),[]);
 }finally{r.finish();}
});
test('bounded logout timeout aborts native wait once, late successful callback cannot claim local success',async()=>{
 const clock=syntheticClock(),r=mount({logoutCount:1});try{await r.start();const rec=await submit(r);assert.equal([...clock.active.values()].filter(v=>v.delay===12000).length,1);clock.fire(12000);await tick();assert.equal(rec.aborts,1);assertSigned(r);assert.match(text(r.tree),unknownText);assert.equal([...clock.active.values()].filter(v=>v.delay===12000).length,0);ack(rec);await tick();assertSigned(r);assert.deepEqual(r.writes,[]);assert.deepEqual(urls(r),[]);
 }finally{r.finish();clock.restore();}
});
for(const edge of ['same-uid-reauth','different-uid','actor-ABA','logout-login-ABA','route-ABA','empty-hash-ABA','document-ABA','hide-show','unload','persisted-ABA'])test('settings logout pending '+edge+' retires exact captured request and late success never clears replacement',async()=>{
 const r=mount({logoutCount:1});try{await r.start();const rec=await submit(r);let uid=11,token='synthetic-local-token';
 if(edge==='same-uid-reauth'){token='replacement';r.auth.setLogin(token,uid);}else if(edge==='different-uid'){token='replacement';uid=12;r.auth.setLogin(token,uid);}
 else if(edge==='actor-ABA'){r.auth.setLogin('middle',12);r.auth.setLogin(token,uid);}else if(edge==='logout-login-ABA'){r.auth.clear();r.auth.setLogin(token,uid);}
 else if(edge==='route-ABA'){r.dom.hash('#/pages/user/profile');r.dom.hash('#'+PAGE);}
 else if(edge==='empty-hash-ABA'){r.dom.hash('');r.dom.hash('#'+PAGE);}
 else if(edge==='document-ABA'){r.dom.hide();r.dom.hide(false);}else if(edge==='hide-show'){r.hooks.onHide();r.hooks.onShow();}else if(edge==='unload'){r.hooks.onUnload();}
 else {r.storage.set('uni_uid',12);r.dom.w.fire('storage');r.storage.set('uni_uid',11);r.dom.w.fire('storage');}
 await tick();const afterWrites=r.writes.length,version=r.auth.sessionVersion;assert.equal(rec.aborts,1);ack(rec);refuse(rec);await tick();assertSigned(r,uid,token);assert.equal(r.auth.sessionVersion,version);assert.equal(r.writes.length,afterWrites);assert.deepEqual(urls(r),[]);assert.doesNotMatch(text(r.tree),unknownText);assert.doesNotMatch(text(r.tree),revokedText);
 }finally{r.finish();}
});
test('raw hash or persisted identity change before notification synchronously fences confirm and late known success',async()=>{
 const r=mount({logoutCount:1});try{await r.start();await openConfirm(r);const prior=handler(confirmButton(r)[0]);window.location.hash='#/pages/user/profile';replay(prior);assert.equal(r.logoutIO.length,0);r.dom.hash('#/pages/user/profile');r.dom.hash('#'+PAGE);await tick();const rec=await submit(r);
 r.storage.set('uni_uid',12);ack(rec);await tick();assert.equal(r.auth.uid,11);assert.equal(r.auth.token,'synthetic-local-token');assert.equal(r.storage.get('uni_uid'),12);assert.deepEqual(r.writes,[]);assert.deepEqual(urls(r),[]);
 r.dom.w.fire('storage');await tick();assert.equal(logoutButton(r).length,0);assert.doesNotMatch(text(r.tree),revokedText);
 }finally{r.finish();}
});
test('confirmed old actor request cannot clear account changed synchronously during native dispatch',async()=>{
 const r=mount({logoutCount:1,logout:(call,_record,runtime)=>{runtime.auth.setLogin('replacement',12);call.success({statusCode:200,data:{status:200,msg:'退出成功',data:null}});}});
 try{await r.start();await openConfirm(r);tap(confirmButton(r)[0]);await tick();assertSigned(r,12,'replacement');assert.deepEqual(r.writes,[{k:'uni_token',v:'replacement'},{k:'uni_uid',v:12}]);assert.deepEqual(urls(r),[]);assert.doesNotMatch(text(r.tree),revokedText);assert.equal(logoutButton(r).length,1);
 }finally{r.finish();}
});
test('malformed current local token is not normalized into a logout header or cleared',async()=>{
 const r=mount();try{await r.start();r.auth.setLogin('synthetic token with whitespace',11);await tick();await openConfirm(r);tap(confirmButton(r)[0]);await tick();assert.equal(r.logoutIO.length,0);assertSigned(r,11,'synthetic token with whitespace');assert.match(text(r.tree),unknownText);assert.deepEqual(urls(r),[]);
 }finally{r.finish();}
});
for(const platform of ['MP-WEIXIN','APP-PLUS'])test('actual '+platform+' signed settings asks local confirmation and sends exact existing captured GET, no native provider action',async()=>{
 const r=mount({platform,logoutCount:1});try{await r.start();const rec=await submit(r);assertSigned(r);ack(rec);await tick();assertGuest(r);assert.match(text(r.tree),revokedText);assert.equal(login(r).length,1);assert.deepEqual(urls(r),[]);assert.deepEqual(r.writes,[{k:'uni_token'},{k:'uni_uid'}]);
 }finally{r.finish();}
});

for(const key of ['uni_token','uni_uid'])test('known server logout with local '+key+' clear failure is blocked, never reports fully signed out or retries',async()=>{
 const r=mount({logoutCount:1,removeFailure:key});try{await r.start();const version=r.auth.sessionVersion,rec=await submit(r);ack(rec);await tick();assert.equal(r.auth.sessionVersion,version+1);assert.equal(r.auth.token,'');assert.equal(r.auth.uid,0);
 assert.match(text(r.tree),/登录状态待核对，请重新进入设置/u);assert.doesNotMatch(text(r.tree),revokedText);assert.equal(login(r).length,0);assert.equal(destinations(r).length,0);assert.equal(logoutButton(r).length,0);
 assert.deepEqual(r.writes,key==='uni_token'?[{k:'uni_token'}]:[{k:'uni_token'},{k:'uni_uid'}]);assert.equal(r.storage.get('uni_uid'),11);assert.equal(r.storage.has('uni_token'),key==='uni_token');
 ack(rec);await tick();assert.equal(r.auth.sessionVersion,version+1);assert.equal(r.logoutIO.length,1);assert.deepEqual(urls(r),[]);
 }finally{r.finish();}
});
