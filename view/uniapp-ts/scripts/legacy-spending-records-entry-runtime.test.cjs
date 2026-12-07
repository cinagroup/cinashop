// Actual physical raw spending-records entry SFC, Vue keyed closures, real Pinia and Uni
// lifecycle. All identities/options/navigation synthetic; no remote transport.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),vue=require('vue'),pinia=require('pinia');
const {runtime,tick}=require('./uni-store-runtime.cjs');
const root=path.resolve(__dirname,'..'),PAGE='/pages/annex/record_list/index',HISTORY='/pages/user/spendingRecords',LOGIN='/pages/auth/login';
const hash=()=> '#'+PAGE;
function compile(file){
 const sfc=require('@vue/compiler-sfc'),dom=require('@vue/compiler-dom'),descriptor=sfc.parse(fs.readFileSync(file,'utf8'),{filename:file}).descriptor;
 return new Function('Vue',dom.compile(descriptor.template.content,{mode:'function',prefixIdentifiers:true,cacheHandlers:true,bindingMetadata:sfc.compileScript(descriptor,{id:'spending-records-entry-mounted'}).bindings,
 isCustomElement:tag=>['view','text','image','picker','input','scroll-view','swiper','swiper-item','navigator'].includes(tag)}).code)(vue);
}
function nodes(n,predicate){const result=[];function visit(v){if(predicate(v))result.push(v);for(const c of v.children??[])visit(c);}visit(n);return result;}
const css=(r,cls)=>nodes(r.tree,n=>String(n.props?.class??'').split(' ').includes(cls)),text=n=>n?.tag==='#comment'?'':(n?.text??'')+(n?.children??[]).map(text).join('');
const login=r=>css(r,'spending-records-entry-login'),open=r=>css(r,'spending-records-entry-view'),lease=n=>n.props['data-spending-records-lease'];
function handler(n){assert.ok(n?.props?.onTap,'missing actual host tap');return n.props.onTap;}
function replay(h,e={stopPropagation(){}}){for(const fn of Array.isArray(h)?h:[h])fn(e);}
const tap=n=>replay(handler(n),native(lease(n))),native=key=>({currentTarget:{dataset:{spendingRecordsLease:key}},stopPropagation(){}});
const urls=r=>r.nav.map(n=>n.url),denied=r=>{assert.deepEqual(login(r),[]);assert.deepEqual(open(r),[]);};
const invalid=/消费记录入口无效/u,blocked=/登录状态待核对，请重新进入/u,signed=/此入口仅供查看，不发起支付或更改账户资金/u;
function browser(value=hash()){
 const desc={window:Object.getOwnPropertyDescriptor(globalThis,'window'),document:Object.getOwnPropertyDescriptor(globalThis,'document')};
 const listeners=()=>{const m=new Map();return{m,add:(n,fn)=>{if(!m.has(n))m.set(n,new Set());m.get(n).add(fn);},remove:(n,fn)=>{const g=m.get(n);g?.delete(fn);if(!g?.size)m.delete(n);},fire:(n,...args)=>{for(const fn of [...(m.get(n)??[])])fn(...args);}}};
 const w=listeners(),d=listeners();Object.defineProperty(globalThis,'window',{configurable:true,value:{location:{hash:value},addEventListener:w.add,removeEventListener:w.remove}});
 Object.defineProperty(globalThis,'document',{configurable:true,value:{visibilityState:'visible',documentElement:{style:{setProperty(){}}},addEventListener:d.add,removeEventListener:d.remove}});
 return{w,d,hash(value){window.location.hash=value;w.fire('hashchange');},hide(value=true){document.visibilityState=value?'hidden':'visible';d.fire('visibilitychange');},
 restore(){for(const [k,v] of Object.entries(desc)){if(v)Object.defineProperty(globalThis,k,v);else delete globalThis[k];}}};
}
function mount(options={}){
 const platform=options.platform??'H5',storage=options.storage??new Map(),dom=platform==='H5'&&!options.noBrowser?browser(options.rawHash??hash()):null;
 const io=[],writes=[],providers=[],nav=[],toasts=[];
 const r=runtime({component:'components/diy/DiyLiveBroadcastCard.vue',platform,authenticated:options.authenticated??true,storage,send:()=>{assert.fail('No network in spending-records launcher');}});
 const set=r.uni.setStorageSync,remove=r.uni.removeStorageSync;r.uni.setStorageSync=(k,v)=>{writes.push({k,v});return set(k,v);};r.uni.removeStorageSync=k=>{writes.push({k});return remove(k);};
 r.uni.request=call=>{io.push(call);assert.fail('Spending entry must not call any private or public transport');};
 for(const name of ['requestPayment','getProvider','login','getLocation','requestSubscribeMessage','navigateToMiniProgram','share','openSetting','getUserInfo','setClipboardData','previewImage','chooseImage','openLocation','saveImageToPhotosAlbum','uploadFile','showModal','makePhoneCall','createVideoContext','openDocument','reLaunch','redirectTo','switchTab'])r.uni[name]=(...args)=>{providers.push({name,args});assert.fail('Spending entry must not call '+name);};
 r.uni.navigateTo=opts=>{nav.push(opts);options.nav?.(opts,r);};r.uni.showToast=o=>toasts.push(o);
 const componentFile=path.join(root,'src/pages/annex/record_list/index.vue'),theme=path.join(root,'src/components/ThemePage.vue');r.load(theme).default.render=compile(theme);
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
 return{...r,tree,dom,io,writes,providers,nav,toasts,unmount,async start(optionsValue={}){await r.start(optionsValue);},
 finish(){try{
  assert.deepEqual(warnings,[]);assert.deepEqual(errors.map(String),[]);assert.deepEqual(providers,[]);assert.deepEqual(toasts,[]);assert.deepEqual(r.calls,[]);assert.deepEqual(io,[]);
  for(const n of nav){assert.ok([LOGIN,HISTORY].includes(n.url),n.url);assert.deepEqual(Object.keys(n).sort(),['fail','url']);}
  assert.ok(writes.every(w=>['uni_token','uni_uid'].includes(w.k)),JSON.stringify(writes));assert.ok([...storage.keys()].every(k=>['uni_token','uni_uid'].includes(k)));
 }finally{unmount();r.stop();if(dom){assert.equal(dom.w.m.size,0);assert.equal(dom.d.m.size,0);dom.restore();}}}
 };
}
test('actual legacy spending raw registration adds only one physical route before canonical preserving prior170 and managed canonical member target',()=>{
 const r=mount({authenticated:false});try{
  const manifest=JSON.parse(fs.readFileSync(path.join(root,'src/pages.json'),'utf8')),routes=manifest.pages.map(p=>'/'+p.path),nav=r.load(path.join(root,'src/config/navigation.ts'));
  assert.equal(routes.length,181);assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/extension/news_list/index'))).digest('hex'),'eccc14374294f9e732deece10433ff48c96f4b2edc91eef29e7b96f74de18f20');assert.equal(routes[routes.indexOf('/pages/extension/news_list/index')+1],'/pages/article/list');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'b7e0e33d3cb011ab503f151e16648e2303d5fe3ac595b2341052926b36777cb7');assert.equal(routes[routes.indexOf('/pages/users/promoter_rank/index')+1],'/pages/user/promoterRank');assert.equal(routes[routes.indexOf('/pages/users/commission_rank/index')+1],'/pages/user/commissionRank');assert.equal(routes[routes.indexOf('/pages/users/user_return_list/index')+1],'/pages/order/refundList');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'086c5537aae33ba8c1bf8f1d9232ce1fafbc59643185cc9bd61f2b0df0854723');assert.equal(routes[routes.indexOf('/pages/users/user_spread_money/index')+1],'/pages/user/distributionLedgers');assert.equal(routes[routes.indexOf('/pages/users/promoter-list/index')+1],'/pages/user/promoterPeople');assert.equal(routes[routes.indexOf('/pages/users/promoter-order/index')+1],'/pages/user/promoterOrders');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'a9ad924a15e7eeec157776e059d805113242764085b03e8ad5b10dd1512d0596');assert.equal(routes[routes.indexOf('/pages/users/user_sgin_list/index')+1],'/pages/user/signRecords');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'2ed1ca39a5abc1c3ebaa22bdd5a74aa78747545b044a2215af1fae0f6b953ea9');assert.equal(routes[routes.indexOf('/pages/users/user_integral_detail/index')+1],'/pages/user/integralLogs');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'b6a59e92ce1088a04dc812cea3d641087169bee64d957624a043dd2e93793a95');assert.equal(routes[routes.indexOf('/pages/annex/vip_paid_rights/index')+1],'/pages/user/vipRights');assert.equal(new Set(routes).size,181);assert.equal(routes[routes.indexOf(PAGE)+1],HISTORY);
  assert.deepEqual(manifest.pages.find(p=>'/'+p.path===PAGE),{path:PAGE.slice(1),style:{navigationBarTitleText:'消费记录'}});
  const prior=routes.filter(p=>p!==PAGE&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index');
  assert.equal(crypto.createHash('sha256').update(JSON.stringify(prior)).digest('hex'),'1e02fdcac61d29be2d32f7b7818c42ea3e72185bac900c1de5d0742dcc3277d8');
  assert.equal(crypto.createHash('sha256').update(JSON.stringify([...prior].sort())).digest('hex'),'72ffd0c279bf693e54346636efa8c4a266fd93c78e3603bf69a8a176e57077a2');
  assert.deepEqual([...nav.REGISTERED_PAGE_ROUTES].sort(),[...routes].sort());
  assert.deepEqual(nav.LEGACY_ROUTE_RULES[PAGE],{target:HISTORY,coverage:'candidate_covered'});
  const fab=fs.readFileSync(path.join(root,'../../workers-ts/src/services/content/FabRouteRegistry.ts'),'utf8');
  assert.match(fab,/"\/pages\/annex\/record_list\/index": \{ target: "\/pages\/user\/spendingRecords", coverage: "candidate_covered" \}/u);
  assert.equal(nav.resolveRegisteredPageRoute(PAGE),HISTORY);assert.equal(nav.resolveRegisteredPageRoute(HISTORY),HISTORY);
  // Existing managed normalization stays forwarding, not the physical raw entry contract.
  for(const query of ['uid=11','page=1&limit=15&start=0&stop=0','type=7','token=synthetic','duplicate=1&duplicate=2','x=%30','returnUrl=%2Fpages%2Fuser%2Flevel'])assert.equal(nav.resolveRegisteredPageRoute(PAGE,query),HISTORY+'?'+query);
  assert.deepEqual(urls(r),[]);assert.deepEqual(r.io,[]);assert.deepEqual(r.writes,[]);
 }finally{r.finish();}
});
for(const platform of ['H5','MP-WEIXIN','APP-PLUS'])for(const authenticated of [false,true])test('actual '+platform+' '+(authenticated?'signed':'guest')+' raw spending entry presents exactly one explicit current owner or login action without new read or payment',async()=>{
 const r=mount({platform,authenticated});try{
  await r.start();const target=authenticated?HISTORY:LOGIN,items=authenticated?open(r):login(r);
  assert.match(text(r.tree),authenticated?signed:/登录后查看本人的消费记录/u);assert.equal(items.length,1);assert.equal((authenticated?login(r):open(r)).length,0);
  assert.deepEqual(urls(r),[]);const n=items[0],act=handler(n);assert.equal(text(n),authenticated?'查看消费记录':'去登录');
  assert.doesNotMatch(lease(n),/synthetic-local-token|Bearer/u);
  replay(act,native('foreign'));assert.deepEqual(urls(r),[]);
  if(platform==='H5')replay(act);else {replay(act);assert.deepEqual(urls(r),[]);tap(n);}
  tap(n);assert.deepEqual(urls(r),[target]);assert.deepEqual(r.writes,[]);
 }finally{r.finish();}
});
for(const platform of ['MP-WEIXIN','APP-PLUS'])test('native '+platform+' absent null or own empty plain queries only; exotic objects and any own keys fail closed',async()=>{
 const r=mount({platform});try{
  for(const o of [undefined,null,{},Object.create(null),Object.freeze({})]){
   r.hooks.onLoad(o);r.hooks.onShow();await tick();assert.equal(open(r).length,1);assert.deepEqual(urls(r),[]);
  }
  for(const o of [{uid:11},{owner_uid:11},{token:'synthetic'},{page:'1'},{limit:'15'},{start:'0'},{stop:'0'},{returnUrl:HISTORY},{order_id:'order-1'},{type:'7'},{filter:'all'},
    {'uid[]':['11']},{a:undefined},[],new Date(),{[Symbol('extra')]:true},Object.create({uid:11}),'',1,Object.defineProperty({},'uid',{value:11}),{get uid(){assert.fail('native accessor must not execute');}},
    Object.create({extra:true}),new Proxy({},{getPrototypeOf(){throw Error('synthetic failed reflection');}}),new Proxy({},{ownKeys(){throw Error('synthetic failed reflection');}})]){
   r.hooks.onLoad(o);r.hooks.onShow();await tick();denied(r);assert.match(text(r.tree),invalid);assert.deepEqual(urls(r),[]);
  }
  r.hooks.onLoad({});await tick();tap(open(r)[0]);assert.deepEqual(urls(r),[HISTORY]);assert.deepEqual(r.writes,[]);
 }finally{r.finish();}
});
test('every raw H5 spending query including dangling question mark fails closed despite empty native options',async()=>{
 const r=mount();try{
  await r.start();const old=open(r)[0];
  for(const raw of ['','uid=11','owner_uid=11','token=synthetic','page=1','limit=15','start=0','stop=0','type=7','uid=11&uid=12','uid[]=11','%75id=11','x=%00','x=','returnUrl='+HISTORY,'order_id=123','filter=x','%ZZ','x=\n','&','x=#extra']){
   window.location.hash='#'+PAGE+'?'+raw;replay(handler(old));assert.deepEqual(urls(r),[]);r.dom.hash(window.location.hash);await tick();denied(r);assert.match(text(r.tree),invalid,raw);
  }
  r.dom.hash(hash());await tick();tap(old);assert.deepEqual(urls(r),[]);tap(open(r)[0]);assert.deepEqual(urls(r),[HISTORY]);assert.deepEqual(r.writes,[]);
 }finally{r.finish();}
});
test('H5 exact raw spending route and native own-empty options must agree; no query fallback or default',async()=>{
 const r=mount();try{
  await r.start({uid:'11'});denied(r);assert.match(text(r.tree),invalid);assert.deepEqual(urls(r),[]);
  for(const raw of [[],{owner_uid:'11'},Object.create({x:1}),{page:undefined},{get x(){assert.fail('accessor executed');}},new Proxy({},{ownKeys(){throw Error('reflection');}})]){
   r.hooks.onLoad(raw);await tick();denied(r);assert.match(text(r.tree),invalid);
  }
  r.dom.hash('#/pages/user/level');r.dom.hash(hash());await tick();denied(r);
  r.hooks.onLoad(Object.create(null));await tick();tap(open(r)[0]);assert.deepEqual(urls(r),[HISTORY]);assert.deepEqual(r.writes,[]);
 }finally{r.finish();}
});
test('guest invalid raw spending query cannot route to login or signed canonical fallback',async()=>{
 const r=mount({authenticated:false,rawHash:'#'+PAGE+'?returnUrl='+HISTORY});try{
  await r.start();denied(r);assert.match(text(r.tree),invalid);assert.deepEqual(urls(r),[]);
  r.dom.hash(hash());await tick();tap(login(r)[0]);assert.deepEqual(urls(r),[LOGIN]);assert.deepEqual(r.writes,[]);
 }finally{r.finish();}
});
test('H5 raw spending path must exactly include leading hash and old physical path; altered and unrelated paths deny stale taps',async()=>{
 const r=mount();try{
  await r.start();const old=open(r)[0];
  for(const raw of ['',PAGE,'#'+HISTORY,'#/pages/user/level','#'+PAGE+'/extra','#/pages/annex/%72ecord_list/index','#'+PAGE+'#','#'+PAGE+'#fragment','#'+PAGE+'/', '#'+PAGE+'\n','##'+PAGE]){
   window.location.hash=raw;replay(handler(old));assert.deepEqual(urls(r),[]);r.dom.hash(raw);await tick();denied(r);
  }
  r.dom.hash(hash());await tick();tap(old);assert.deepEqual(urls(r),[]);tap(open(r)[0]);assert.deepEqual(urls(r),[HISTORY]);
 }finally{r.finish();}
});
test('H5 without a browser hash cannot admit native-only fallback navigation',async()=>{
 const r=mount({noBrowser:true});try{await r.start();denied(r);assert.deepEqual(urls(r),[]);assert.deepEqual(r.writes,[]);}finally{r.finish();}
});
for(const platform of ['H5','MP-WEIXIN','APP-PLUS'])test('spending '+platform+' onShow before native onLoad cannot navigate; only fresh valid native load grants action',async()=>{
 const r=mount({platform});try{
  r.hooks.onShow();await tick();denied(r);assert.deepEqual(urls(r),[]);r.hooks.onLoad({});await tick();tap(open(r)[0]);assert.deepEqual(urls(r),[HISTORY]);
 }finally{r.finish();}
});
for(const platform of ['MP-WEIXIN','APP-PLUS'])test('native '+platform+' spending entry load ABA retires old keyed handlers and requires exact current dataset',async()=>{
 const r=mount({platform});try{
  await r.start();const first=open(r)[0];r.hooks.onLoad({page:'1'});await tick();denied(r);
  r.hooks.onLoad({});await tick();const current=open(r)[0];assert.notEqual(lease(first),lease(current));
  tap(first);replay(handler(first));replay(handler(current),native(lease(first)));replay(handler(current));assert.deepEqual(urls(r),[]);
  tap(current);assert.deepEqual(urls(r),[HISTORY]);assert.deepEqual(r.writes,[]);
 }finally{r.finish();}
});
for(const edge of ['same-uid-reauth','same-exact-session-renew','different-uid','actor-ABA','logout-login-ABA','route-ABA','empty-hash-ABA','document-ABA','hide-show','persisted-ABA','persisted-event-ABA'])test('legacy spending records '+edge+' retires captured action and recycled dataset; only fresh current action can navigate',async()=>{
 const r=mount();try{
  await r.start();const old=open(r)[0];let uid=11,token='synthetic-local-token';
  if(edge==='same-uid-reauth'){token='replacement';r.auth.setLogin(token,uid);}else if(edge==='same-exact-session-renew'){r.auth.setLogin(token,uid);}
  else if(edge==='different-uid'){token='replacement';uid=12;r.auth.setLogin(token,uid);}
  else if(edge==='actor-ABA'){r.auth.setLogin('middle',12);r.auth.setLogin(token,uid);}else if(edge==='logout-login-ABA'){r.auth.clear();r.auth.setLogin(token,uid);}
  else if(edge==='route-ABA'){r.dom.hash('#'+PAGE+'?uid=11');r.dom.hash(hash());}
  else if(edge==='empty-hash-ABA'){r.dom.hash('');r.dom.hash(hash());}
  else if(edge==='document-ABA'){r.dom.hide();r.dom.hide(false);}else if(edge==='hide-show'){r.hooks.onHide();r.hooks.onShow();}
  else if(edge==='persisted-ABA'){r.storage.set('uni_uid',12);r.dom.w.fire('storage');r.storage.set('uni_uid',11);r.dom.w.fire('storage');}
  else {r.storage.set('uni_uid',12);r.storage.set('uni_uid',11);r.dom.w.fire('storage',{key:'uni_uid',oldValue:'11',newValue:'12'});r.dom.w.fire('storage',{key:'uni_uid',oldValue:'12',newValue:'11'});}
  await tick();assert.equal(r.auth.uid,uid);assert.equal(r.auth.token,token);const current=open(r)[0];assert.notEqual(lease(current),lease(old));
  replay(handler(old));tap(old);replay(handler(current),native(lease(old)));assert.deepEqual(urls(r),[]);
  const writes=r.writes.length;tap(current);assert.deepEqual(urls(r),[HISTORY]);assert.equal(r.writes.length,writes);
 }finally{r.finish();}
});
test('a live raw route mismatch observed by a tap retires its lease even before hashchange and cannot be silently revived',async()=>{
 const r=mount();try{
  await r.start();const first=open(r)[0];window.location.hash='#'+PAGE+'?uid=11';tap(first);await tick();denied(r);
  window.location.hash=hash();tap(first);await tick();denied(r);assert.deepEqual(urls(r),[]);
  r.dom.w.fire('focus');await tick();const fresh=open(r)[0];assert.notEqual(lease(first),lease(fresh));tap(fresh);assert.deepEqual(urls(r),[HISTORY]);
 }finally{r.finish();}
});
for(const authenticated of [false,true])test('spending '+(authenticated?'signed':'guest')+' contradictory persisted actor blocks both actions with no downgraded guest or owner fallback until fresh coherent scope',async()=>{
 const r=mount({authenticated});try{
  await r.start();const old=(authenticated?open(r):login(r))[0];r.storage.set('uni_uid',12);
  tap(old);assert.deepEqual(urls(r),[]);await tick();denied(r);assert.match(text(r.tree),blocked);
  for(const raw of ['011','11\n',-1,2147483648,{},true,Infinity]){r.storage.set('uni_uid',raw);r.dom.w.fire('storage');await tick();denied(r);}
  if(authenticated)r.storage.set('uni_uid','11');else r.storage.delete('uni_uid');
  for(const token of ['bad token','x\n',47,{},'x'.repeat(8193)]){r.storage.set('uni_token',token);r.dom.w.fire('storage');await tick();denied(r);}
  if(authenticated)r.storage.set('uni_token','synthetic-local-token');else r.storage.delete('uni_token');
  r.dom.w.fire('focus');await tick();tap(old);assert.deepEqual(urls(r),[]);tap((authenticated?open(r):login(r))[0]);assert.deepEqual(urls(r),[authenticated?HISTORY:LOGIN]);assert.deepEqual(r.writes,[]);
 }finally{r.finish();}
});
test('initial persisted half pair or malformed actor never receives guest or signed action',async()=>{
 for(const entries of [['uni_uid',11],['uni_token','synthetic-unpaired-token'],['uni_uid','invalid'],['uni_token',47],['uni_uid','0 ']]){
  const r=mount({authenticated:false,storage:new Map([entries])});try{await r.start();denied(r);assert.match(text(r.tree),blocked);assert.deepEqual(urls(r),[]);assert.deepEqual(r.writes,[]);}finally{r.finish();}
 }
});
test('guest-to-signed and signed-to-guest spending entry retire old mode actions and never auto-login or auto-open history',async()=>{
 const r=mount({authenticated:false});try{
  await r.start();const first=login(r)[0];r.auth.setLogin('new',11);replay(handler(first));await tick();tap(first);assert.deepEqual(urls(r),[]);
  const signed=open(r)[0];r.auth.clear();replay(handler(signed));await tick();tap(signed);assert.deepEqual(urls(r),[]);
  const current=login(r)[0];assert.notEqual(lease(first),lease(current));replay(handler(current),native(lease(first)));assert.deepEqual(urls(r),[]);
  const writes=r.writes.length;tap(current);assert.deepEqual(urls(r),[LOGIN]);assert.equal(r.writes.length,writes);
 }finally{r.finish();}
});
test('spending hidden document or onHide fences taps immediately; unload irreversibly retires each platform page',async()=>{
 for(const platform of ['H5','MP-WEIXIN','APP-PLUS']){
  const r=mount({platform});try{
   await r.start();let old=open(r)[0];if(r.dom){document.visibilityState='hidden';tap(old);assert.deepEqual(urls(r),[]);r.dom.hide();await tick();denied(r);r.dom.hide(false);await tick();old=open(r)[0];}
   r.hooks.onHide();tap(old);assert.deepEqual(urls(r),[]);r.hooks.onShow();await tick();const prior=open(r)[0];
   r.hooks.onUnload();tap(prior);r.hooks.onLoad({});r.hooks.onShow();await tick();denied(r);assert.deepEqual(urls(r),[]);assert.deepEqual(r.writes,[]);
  }finally{r.finish();}
 }
});
for(const authenticated of [false,true])test('current '+(authenticated?'signed':'guest')+' spending navigation failure permits only explicit retry in the same scope with fresh attempt ticket',async()=>{
 const r=mount({authenticated});try{
  await r.start();const items=()=>authenticated?open(r):login(r),target=authenticated?HISTORY:LOGIN,old=items()[0];
  tap(old);tap(old);assert.deepEqual(urls(r),[target]);r.nav[0].fail();await tick();assert.match(text(r.tree),/页面未打开，请重试/u);tap(old);assert.deepEqual(urls(r),[target]);
  const retry=items()[0];assert.notEqual(lease(old),lease(retry));tap(retry);r.nav[0].fail();await tick();assert.doesNotMatch(text(r.tree),/页面未打开/u);
  tap(items()[0]);assert.deepEqual(urls(r),[target,target]);r.nav[1].fail();await tick();assert.match(text(r.tree),/页面未打开，请重试/u);tap(items()[0]);
  assert.deepEqual(urls(r),[target,target,target]);assert.deepEqual(r.writes,[]);
 }finally{r.finish();}
});
test('late spending failure from retired actor route or document cannot repaint or unlock the new current attempt',async()=>{
 const r=mount();try{
  await r.start();tap(open(r)[0]);r.auth.setLogin('replacement',12);r.dom.hash('#/pages/user/level');r.dom.hash(hash());r.dom.hide();r.dom.hide(false);await tick();
  tap(open(r)[0]);r.nav[0].fail();await tick();assert.doesNotMatch(text(r.tree),/页面未打开/u);tap(open(r)[0]);assert.deepEqual(urls(r),[HISTORY,HISTORY]);
  r.nav[1].fail();await tick();assert.match(text(r.tree),/页面未打开，请重试/u);tap(open(r)[0]);assert.deepEqual(urls(r),[HISTORY,HISTORY,HISTORY]);
 }finally{r.finish();}
});
test('native synchronous spending navigation throw is local explicit retry only with no fallback transport',async()=>{
 let fail=true;const r=mount({platform:'APP-PLUS',nav:()=>{if(fail){fail=false;throw Error('synthetic local navigation');}}});try{
  await r.start();tap(open(r)[0]);await tick();assert.match(text(r.tree),/页面未打开，请重试/u);assert.deepEqual(urls(r),[HISTORY]);
  tap(open(r)[0]);assert.deepEqual(urls(r),[HISTORY,HISTORY]);assert.deepEqual(r.writes,[]);
 }finally{r.finish();}
});
