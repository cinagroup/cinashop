// Actual account settings launcher and shared five-style member header, through
// real SFC compilation, Vue keyed event hosts, Pinia, and Uni lifecycle.
// Transport (existing user-center reads only) and navigation are synthetic.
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
 isCustomElement:tag=>['view','text','image','picker','input','scroll-view','swiper','swiper-item','navigator','video'].includes(tag)}).code)(vue);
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
 const io=[],writes=[],providers=[],nav=[],toasts=[],tabs=[];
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
 const set=r.uni.setStorageSync,remove=r.uni.removeStorageSync;r.uni.setStorageSync=(k,v)=>{writes.push({k,v});return set(k,v);};r.uni.removeStorageSync=k=>{writes.push({k});return remove(k);};
 const request=r.uni.request;r.uni.request=call=>{request(call);return{abort(){}};};
 for(const name of ['requestPayment','getProvider','login','getLocation','requestSubscribeMessage','navigateToMiniProgram','share','openSetting','getUserInfo','setClipboardData','previewImage','chooseImage','openLocation','saveImageToPhotosAlbum','uploadFile','showModal','reLaunch','redirectTo','switchTab'])r.uni[name]=(...args)=>{providers.push({name,args});assert.fail('Account settings must not call '+name);};
 r.uni.navigateTo=opts=>{nav.push(opts);options.nav?.(opts,r);};r.uni.showToast=o=>toasts.push(o);
 r.uni.showTabBar=o=>{tabs.push('show');o.success?.();};r.uni.hideTabBar=o=>{tabs.push('hide');o.success?.();};
 const componentFile=path.join(root,'src/pages/user',center?'index.vue':'settings.vue'),theme=path.join(root,'src/components/ThemePage.vue');r.load(theme).default.render=compile(theme);
 if(center){
   const menuFile=path.join(root,'src/components/userCenter/UserCenterMenus.vue');r.load(menuFile).default.render=compile(menuFile);
   // Adjacent footer is not the settings entry; retain its actual Page host and
   // anonymous reads, but not its separate decoration or navigation handlers.
   r.load(path.join(root,'src/components/diy/DiyGlobalFooter.vue')).default.setup=()=>()=>vue.h('view',{'data-adjacent-footer':true});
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
 return{...r,tree,dom,io,writes,providers,nav,toasts,unmount,async start(query={}){await r.start(query);},async renew(){r.hooks.onHide();r.hooks.onShow();await tick();},
 finish(){try{
  assert.deepEqual(warnings,[]);assert.deepEqual(errors.map(String),[]);assert.deepEqual(providers,[]);
  assert.equal(r.calls.length,io.length,'no unadmitted request or synthetic swallowed endpoint');
  if(!center)assert.deepEqual(io,[]);else for(const c of io){assert.match(c.url,/\/api\/(?:menu\/(?:user|date)|diy\/diy_version\/0|navigation)$/u);assert.equal(c.method,'GET');assert.deepEqual(c.data,{});}
  assert.ok(writes.every(w=>['uni_token','uni_uid'].includes(w.k)),JSON.stringify(writes));assert.ok([...storage.keys()].every(k=>['uni_token','uni_uid'].includes(k)));
 }finally{unmount();r.stop();if(dom){assert.equal(dom.w.m.size,0);assert.equal(dom.d.m.size,0);dom.restore();}}}
 };
}

test('actual account settings manifest retains exact ordered 161 predecessors plus one settings page and strict scoped alias',()=>{
 const r=mount({authenticated:false});
 try{const m=JSON.parse(fs.readFileSync(path.join(root,'src/pages.json'),'utf8')),routes=m.pages.map(v=>'/'+v.path),nav=r.load(path.join(root,'src/config/navigation.ts'));
  assert.equal(routes.length,162);assert.equal(new Set(routes).size,162);assert.equal(routes[routes.indexOf(PAGE)+1],TARGETS[0]);assert.equal(m.pages.find(p=>'/'+p.path===PAGE).style.navigationBarTitleText,'账户设置');
  assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!==PAGE))).digest('hex'),'512f522e6989001ad076ead069ccefb18bbf01171cc7288725fe4d5f6332fa6e');
  assert.equal(nav.LEGACY_ROUTE_RULES[OLD].target,PAGE);assert.equal(nav.LEGACY_ROUTE_RULES[OLD].coverage,'partial_replacement');
  for(const p of [PAGE,OLD]){assert.equal(nav.resolveRegisteredPageRoute(p,''),PAGE);for(const q of ['uid=1','id=2','%75id=1','redirect='+TARGETS[0],'x=','\n','uid=1&uid=2'])assert.equal(nav.resolveRegisteredPageRoute(p,q),'');}
  assert.equal(nav.resolveRegisteredPageRoute('/pages/users/user_info/index',''),TARGETS[0]);assert.equal(nav.resolveRegisteredPageRoute(TARGETS[0],''),TARGETS[0]);assert.deepEqual(urls(r),[]);
 }finally{r.finish();}
});
test('actual signed settings page shows only fixed four destinations plain text, no account profile or remote action',async()=>{
 const r=mount();try{await r.start();validDestinations(r);assert.deepEqual(destinations(r).map(n=>text(n)),LABELS.map(x=>x+'›'));assert.equal(login(r).length,0);assert.doesNotMatch(text(r.tree),/手机号|昵称|UID|退出登录|注销|支付|清除缓存/u);assert.deepEqual(urls(r),[]);assert.deepEqual(r.writes,[]);}finally{r.finish();}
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
