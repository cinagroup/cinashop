// Actual physical raw paid-membership-rights entry SFC, Vue keyed closures, real Pinia and Uni
// lifecycle. All identities/options/navigation synthetic; no remote transport.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),vue=require('vue'),pinia=require('pinia');
const {runtime,tick}=require('./uni-store-runtime.cjs');
const root=path.resolve(__dirname,'..'),PAGE='/pages/annex/vip_paid_rights/index',HISTORY='/pages/user/vipRights',LOGIN='/pages/auth/login';
const hash=(id=null)=>'#'+PAGE+(id===null?'':'?id='+id),url=(id=null)=>HISTORY+(id===null?'':'?id='+id);
function compile(file){
 const sfc=require('@vue/compiler-sfc'),dom=require('@vue/compiler-dom'),descriptor=sfc.parse(fs.readFileSync(file,'utf8'),{filename:file}).descriptor;
 return new Function('Vue',dom.compile(descriptor.template.content,{mode:'function',prefixIdentifiers:true,cacheHandlers:true,bindingMetadata:sfc.compileScript(descriptor,{id:'paid-membership-rights-entry-mounted'}).bindings,
 isCustomElement:tag=>['view','text','image','picker','input','scroll-view','swiper','swiper-item','navigator'].includes(tag)}).code)(vue);
}
function nodes(n,predicate){const result=[];function visit(v){if(predicate(v))result.push(v);for(const c of v.children??[])visit(c);}visit(n);return result;}
const css=(r,cls)=>nodes(r.tree,n=>String(n.props?.class??'').split(' ').includes(cls)),text=n=>n?.tag==='#comment'?'':(n?.text??'')+(n?.children??[]).map(text).join('');
const login=r=>css(r,'paid-membership-rights-entry-login'),open=r=>css(r,'paid-membership-rights-entry-view'),lease=n=>n.props['data-paid-membership-rights-lease'];
function handler(n){assert.ok(n?.props?.onTap,'missing actual host tap');return n.props.onTap;}
function replay(h,e={stopPropagation(){}}){for(const fn of Array.isArray(h)?h:[h])fn(e);}
const tap=n=>replay(handler(n),native(lease(n))),native=key=>({currentTarget:{dataset:{paidMembershipRightsLease:key}},stopPropagation(){}});
const urls=r=>r.nav.map(n=>n.url),denied=r=>{assert.deepEqual(login(r),[]);assert.deepEqual(open(r),[]);};
const invalid=/会员权益入口无效/u,blocked=/登录状态待核对，请重新进入/u,signed=/此入口仅供查看，不授予权益，不涉及开通、激活或支付/u;
function browser(value=hash()){
 const desc={window:Object.getOwnPropertyDescriptor(globalThis,'window'),document:Object.getOwnPropertyDescriptor(globalThis,'document')};
 const listeners=()=>{const m=new Map();return{m,add:(n,fn)=>{if(!m.has(n))m.set(n,new Set());m.get(n).add(fn);},remove:(n,fn)=>{const g=m.get(n);g?.delete(fn);if(!g?.size)m.delete(n);},fire:(n,...args)=>{for(const fn of [...(m.get(n)??[])])fn(...args);}}};
 const w=listeners(),d=listeners();Object.defineProperty(globalThis,'window',{configurable:true,value:{location:{hash:value},addEventListener:w.add,removeEventListener:w.remove}});
 Object.defineProperty(globalThis,'document',{configurable:true,value:{visibilityState:'visible',documentElement:{style:{setProperty(){}}},addEventListener:d.add,removeEventListener:d.remove}});
 return{w,d,hash(value){window.location.hash=value;w.fire('hashchange');},hide(value=true){document.visibilityState=value?'hidden':'visible';d.fire('visibilitychange');},
 restore(){for(const [k,v] of Object.entries(desc)){if(v)Object.defineProperty(globalThis,k,v);else delete globalThis[k];}}};
}
function mount(options={}){
 const platform=options.platform??'H5',storage=options.storage??new Map(),dom=platform==='H5'&&!options.noBrowser?browser(options.rawHash??hash(options.id??null)):null;
 const io=[],writes=[],providers=[],nav=[],toasts=[];
 const r=runtime({component:'components/diy/DiyLiveBroadcastCard.vue',platform,authenticated:options.authenticated??true,storage,send:()=>{assert.fail('No network in rights launcher');}});
 const set=r.uni.setStorageSync,remove=r.uni.removeStorageSync;r.uni.setStorageSync=(k,v)=>{writes.push({k,v});return set(k,v);};r.uni.removeStorageSync=k=>{writes.push({k});return remove(k);};
 r.uni.request=call=>{io.push(call);assert.fail('Rights entry must not call any private or public transport');};
 for(const name of ['requestPayment','getProvider','login','getLocation','requestSubscribeMessage','navigateToMiniProgram','share','openSetting','getUserInfo','setClipboardData','previewImage','chooseImage','openLocation','saveImageToPhotosAlbum','uploadFile','showModal','makePhoneCall','createVideoContext','openDocument','reLaunch','redirectTo','switchTab'])r.uni[name]=(...args)=>{providers.push({name,args});assert.fail('Rights entry must not call '+name);};
 r.uni.navigateTo=opts=>{nav.push(opts);options.nav?.(opts,r);};r.uni.showToast=o=>toasts.push(o);
 const componentFile=path.join(root,'src/pages/annex/vip_paid_rights/index.vue'),theme=path.join(root,'src/components/ThemePage.vue');r.load(theme).default.render=compile(theme);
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
 return{...r,tree,dom,io,writes,providers,nav,toasts,unmount,async start(optionsValue=options.id==null?{}:{id:options.id}){await r.start(optionsValue);},
 finish(){try{
  assert.deepEqual(warnings,[]);assert.deepEqual(errors.map(String),[]);assert.deepEqual(providers,[]);assert.deepEqual(toasts,[]);assert.deepEqual(r.calls,[]);assert.deepEqual(io,[]);
  for(const n of nav){assert.ok([LOGIN,HISTORY].includes(n.url)||n.url.startsWith(HISTORY+'?id=')&&/^[1-9][0-9]{0,9}$/u.test(n.url.slice((HISTORY+'?id=').length))&&String(Number(n.url.slice((HISTORY+'?id=').length)))===n.url.slice((HISTORY+'?id=').length)&&Number(n.url.slice((HISTORY+'?id=').length))<=2147483647,n.url);assert.deepEqual(Object.keys(n).sort(),['fail','url']);}
  assert.ok(writes.every(w=>['uni_token','uni_uid'].includes(w.k)),JSON.stringify(writes));assert.ok([...storage.keys()].every(k=>['uni_token','uni_uid'].includes(k)));
 }finally{unmount();r.stop();if(dom){assert.equal(dom.w.m.size,0);assert.equal(dom.d.m.size,0);dom.restore();}}}
 };
}
test('actual legacy paid-membership rights registration adds one physical route immediately before canonical with prior171 and both managed aliases exact',()=>{
 const r=mount({authenticated:false});try{
  const manifest=JSON.parse(fs.readFileSync(path.join(root,'src/pages.json'),'utf8')),routes=manifest.pages.map(p=>'/'+p.path),nav=r.load(path.join(root,'src/config/navigation.ts'));
  assert.equal(routes.length,181);assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/extension/news_list/index'))).digest('hex'),'eccc14374294f9e732deece10433ff48c96f4b2edc91eef29e7b96f74de18f20');assert.equal(routes[routes.indexOf('/pages/extension/news_list/index')+1],'/pages/article/list');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'b7e0e33d3cb011ab503f151e16648e2303d5fe3ac595b2341052926b36777cb7');assert.equal(routes[routes.indexOf('/pages/users/promoter_rank/index')+1],'/pages/user/promoterRank');assert.equal(routes[routes.indexOf('/pages/users/commission_rank/index')+1],'/pages/user/commissionRank');assert.equal(routes[routes.indexOf('/pages/users/user_return_list/index')+1],'/pages/order/refundList');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'086c5537aae33ba8c1bf8f1d9232ce1fafbc59643185cc9bd61f2b0df0854723');assert.equal(routes[routes.indexOf('/pages/users/user_spread_money/index')+1],'/pages/user/distributionLedgers');assert.equal(routes[routes.indexOf('/pages/users/promoter-list/index')+1],'/pages/user/promoterPeople');assert.equal(routes[routes.indexOf('/pages/users/promoter-order/index')+1],'/pages/user/promoterOrders');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'a9ad924a15e7eeec157776e059d805113242764085b03e8ad5b10dd1512d0596');assert.equal(routes[routes.indexOf('/pages/users/user_sgin_list/index')+1],'/pages/user/signRecords');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'2ed1ca39a5abc1c3ebaa22bdd5a74aa78747545b044a2215af1fae0f6b953ea9');assert.equal(routes[routes.indexOf('/pages/users/user_integral_detail/index')+1],'/pages/user/integralLogs');assert.equal(new Set(routes).size,181);assert.equal(routes[routes.indexOf(PAGE)+1],HISTORY);
  assert.deepEqual(manifest.pages.find(p=>'/'+p.path===PAGE),{path:PAGE.slice(1),style:{navigationBarTitleText:'会员权益'}});
  const prior=routes.filter(p=>p!==PAGE&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index');
  assert.equal(crypto.createHash('sha256').update(JSON.stringify(prior)).digest('hex'),'b6a59e92ce1088a04dc812cea3d641087169bee64d957624a043dd2e93793a95');
  assert.equal(crypto.createHash('sha256').update(JSON.stringify([...prior].sort())).digest('hex'),'31454db4a001cbf517432ce2bea071a024d42b402f042d28f85d897f794fb464');
  assert.deepEqual([...nav.REGISTERED_PAGE_ROUTES].sort(),[...routes].sort());
  assert.deepEqual(nav.LEGACY_ROUTE_RULES[PAGE],{target:HISTORY,coverage:'candidate_covered'});
  const fab=fs.readFileSync(path.join(root,'../../workers-ts/src/services/content/FabRouteRegistry.ts'),'utf8');
  assert.match(fab,/"\/pages\/annex\/vip_paid_rights\/index": \{ target: "\/pages\/user\/vipRights", coverage: "candidate_covered" \}/u);
  assert.equal(nav.resolveRegisteredPageRoute(PAGE),HISTORY);assert.equal(nav.resolveRegisteredPageRoute(HISTORY),HISTORY);
  // Keep managed generic query forwarding byte-equivalent; the physical raw route is strict.
  for(const query of ['id=3','id=01','id=1&id=2','uid=11','token=synthetic','extra=x','x=%30','returnUrl=%2Fpages%2Fuser%2Flevel'])assert.equal(nav.resolveRegisteredPageRoute(PAGE,query),HISTORY+'?'+query);
  assert.deepEqual(urls(r),[]);assert.deepEqual(r.io,[]);assert.deepEqual(r.writes,[]);
 }finally{r.finish();}
});
for(const platform of ['H5','MP-WEIXIN','APP-PLUS'])for(const authenticated of [false,true])test('actual '+platform+' '+(authenticated?'signed':'guest')+' rights entry grants only explicit current view or login for no-query and exact positive selector',async()=>{
 for(const id of [null,'1','502','2147483647']){
  const r=mount({platform,authenticated,id});try{
   await r.start();const target=authenticated?url(id):LOGIN,items=authenticated?open(r):login(r);
   assert.match(text(r.tree),authenticated?signed:/登录后查看会员权益说明/u);assert.equal(items.length,1);assert.equal((authenticated?login(r):open(r)).length,0);
   assert.deepEqual(urls(r),[]);const n=items[0],act=handler(n);assert.equal(text(n),authenticated?'查看会员权益':'去登录');
   assert.doesNotMatch(lease(n),/synthetic-local-token|Bearer/u);
   replay(act,native('foreign'));assert.deepEqual(urls(r),[]);
   if(platform==='H5')replay(act);else {replay(act);assert.deepEqual(urls(r),[]);tap(n);}
   tap(n);assert.deepEqual(urls(r),[target]);assert.deepEqual(r.writes,[]);
  }finally{r.finish();}
 }
});
for(const platform of ['MP-WEIXIN','APP-PLUS'])test('native '+platform+' permits only absent own-empty or one own enumerated canonical string id; exotic and extra options fail closed',async()=>{
 const r=mount({platform});try{
  for(const o of [undefined,null,{},Object.create(null),Object.freeze({}),{id:'1'},{id:'502'},{id:'2147483647'},Object.assign(Object.create(null),{id:'3'}),Object.freeze({id:'3'})]){
   r.hooks.onLoad(o);r.hooks.onShow();await tick();assert.equal(open(r).length,1);assert.deepEqual(urls(r),[]);
  }
  for(const o of [{id:'0'},{id:'01'},{id:'2147483648'},{id:'9999999999'},{id:'10000000000'},{id:'3\n'},{id:'3 '},{id:'+3'},{id:'-3'},{id:'3.0'},{id:'1e3'},{id:'%33'},{id:'３'},
    {id:3},{id:null},{id:undefined},{id:''},{id:['3']},{id:{}},{uid:11},{owner_uid:11},{token:'synthetic'},{id:'3',filter:'all'},{id:'3',rights:'1'},
    {'id[]':['3']},{a:undefined},[],new Date(),{id:'3',[Symbol('extra')]:true},Object.create({id:'3'}),'',1,Object.defineProperty({},'id',{value:'3'}),{get id(){assert.fail('native accessor must not execute');}},
    Object.create({extra:true}),new Proxy({},{getPrototypeOf(){throw Error('synthetic failed reflection');}}),new Proxy({},{ownKeys(){throw Error('synthetic failed reflection');}})]){
   r.hooks.onLoad(o);r.hooks.onShow();await tick();denied(r);assert.match(text(r.tree),invalid);assert.deepEqual(urls(r),[]);
  }
  r.hooks.onLoad({id:'2147483647'});await tick();tap(open(r)[0]);assert.deepEqual(urls(r),[url('2147483647')]);assert.deepEqual(r.writes,[]);
 }finally{r.finish();}
});
test('raw H5 rights rejects every malformed encoded or extra selector query despite matching normalized native id',async()=>{
 const r=mount({id:'502'});try{
  await r.start();const old=open(r)[0];
  for(const query of ['','id','id=','id=0502','id=0','id=-502','id=+502','id=502.0','id=5e2','id=502%20','id=502\n','id=%35%30%32','%69d=502','id=2147483648','id=502&id=502','id=502&id=1','id[]=502','ID=502','id=502&','&id=502','id=502;','id=502#','id=502#x','id=502?','id=502&uid=11','id=502&owner_uid=11','id=502&token=synthetic','id=502&rights=1','id=502&order=1','id=502&plan=1','id=502&card=1','id=502&coupon=1','id=502&payment=1','id=502&returnUrl='+HISTORY,'id=502&page=1','id=502&limit=15','id=502&filter=x','id=502&unknown=','%ZZ']){
   window.location.hash='#'+PAGE+'?'+query;replay(handler(old));assert.deepEqual(urls(r),[]);r.dom.hash(window.location.hash);await tick();denied(r);assert.match(text(r.tree),invalid,query);
  }
  r.dom.hash(hash('502'));await tick();tap(old);assert.deepEqual(urls(r),[]);tap(open(r)[0]);assert.deepEqual(urls(r),[url('502')]);assert.deepEqual(r.writes,[]);
 }finally{r.finish();}
});
test('raw H5 no-query rights entry rejects dangling query, all native id contradictions and hidden own properties without default fallback',async()=>{
 const r=mount();try{
  await r.start();const old=open(r)[0];
  for(const raw of ['','#'+PAGE+'?','#'+PAGE+'?id=1','#'+PAGE+'?uid=11','#'+PAGE+'?x=']){r.dom.hash(raw);await tick();denied(r);tap(old);assert.deepEqual(urls(r),[]);}
  r.dom.hash(hash());await tick();
  for(const nativeQuery of [{id:'1'},{id:'0'},{owner_uid:'11'},Object.create({id:'1'}),Object.defineProperty({},'id',{value:'1'}),{get id(){assert.fail('accessor executed');}},new Proxy({},{ownKeys(){throw Error('reflection');}})]){
   r.hooks.onLoad(nativeQuery);await tick();denied(r);assert.match(text(r.tree),invalid);
  }
  r.dom.hash(hash('1'));r.dom.hash(hash());await tick();denied(r);
  r.hooks.onLoad(Object.create(null));await tick();tap(old);assert.deepEqual(urls(r),[]);tap(open(r)[0]);assert.deepEqual(urls(r),[HISTORY]);assert.deepEqual(r.writes,[]);
 }finally{r.finish();}
});
test('guest raw rights selector contradiction cannot route to login or canonical fallback',async()=>{
 const r=mount({authenticated:false,id:'502',rawHash:hash('1')});try{
  await r.start();denied(r);assert.match(text(r.tree),invalid);assert.deepEqual(urls(r),[]);
  r.dom.hash(hash('502'));await tick();tap(login(r)[0]);assert.deepEqual(urls(r),[LOGIN]);assert.deepEqual(r.writes,[]);
 }finally{r.finish();}
});
test('H5 raw rights path must include exact leading hash and old physical path; altered path and fragments deny stale taps',async()=>{
 const r=mount({id:'502'});try{
  await r.start();const old=open(r)[0];
  for(const raw of ['',PAGE+'?id=502','#'+url('502'),'#/pages/user/level','#'+PAGE+'/extra?id=502','#/pages/annex/%76ip_paid_rights/index?id=502','#'+PAGE+'#?id=502','#'+PAGE+'#fragment','#'+PAGE+'/?id=502','#'+PAGE+'\n?id=502','##'+PAGE+'?id=502']){
   window.location.hash=raw;replay(handler(old));assert.deepEqual(urls(r),[]);r.dom.hash(raw);await tick();denied(r);
  }
  r.dom.hash(hash('502'));await tick();tap(old);assert.deepEqual(urls(r),[]);tap(open(r)[0]);assert.deepEqual(urls(r),[url('502')]);
 }finally{r.finish();}
});
test('H5 without a browser hash cannot admit native-only rights selector fallback',async()=>{
 const r=mount({noBrowser:true,id:'502'});try{await r.start();denied(r);assert.deepEqual(urls(r),[]);assert.deepEqual(r.writes,[]);}finally{r.finish();}
});
for(const platform of ['H5','MP-WEIXIN','APP-PLUS'])test('rights '+platform+' onShow before native onLoad cannot navigate; only fresh exact load grants action',async()=>{
 const r=mount({platform,id:'502'});try{
  r.hooks.onShow();await tick();denied(r);assert.deepEqual(urls(r),[]);
  if(platform==='H5'){r.hooks.onLoad({});await tick();denied(r);}
  r.hooks.onLoad({id:'502'});await tick();tap(open(r)[0]);assert.deepEqual(urls(r),[url('502')]);
 }finally{r.finish();}
});
for(const platform of ['MP-WEIXIN','APP-PLUS'])test('native '+platform+' rights selector load ABA to a list or another ID retires old keyed handlers and requires exact current dataset',async()=>{
 const r=mount({platform,id:'502'});try{
  await r.start();const first=open(r)[0];r.hooks.onLoad({id:'1'});await tick();const other=open(r)[0];r.hooks.onLoad({});await tick();const list=open(r)[0];r.hooks.onLoad({id:'502'});await tick();
  const current=open(r)[0];assert.ok([first,other,list].every(n=>lease(n)!==lease(current)));
  for(const previous of [first,other,list]){tap(previous);replay(handler(current),native(lease(previous)));}
  replay(handler(current));assert.deepEqual(urls(r),[]);
  tap(current);assert.deepEqual(urls(r),[url('502')]);assert.deepEqual(r.writes,[]);
 }finally{r.finish();}
});
test('H5 selector transitions require exact native and raw agreement; list and selected ID ABA retire every earlier closure',async()=>{
 const r=mount({id:'502'});try{
  await r.start();const first=open(r)[0];
  r.dom.hash(hash('1'));await tick();denied(r);assert.match(text(r.tree),invalid);
  r.hooks.onLoad({id:'1'});await tick();const other=open(r)[0];
  r.hooks.onLoad({});await tick();denied(r);r.dom.hash(hash());await tick();const list=open(r)[0];
  r.hooks.onLoad({id:'502'});await tick();denied(r);r.dom.hash(hash('502'));await tick();const last=open(r)[0];
  for(const n of [first,other,list]){assert.notEqual(lease(n),lease(last));replay(handler(n));tap(n);replay(handler(last),native(lease(n)));}
  assert.deepEqual(urls(r),[]);tap(last);assert.deepEqual(urls(r),[url('502')]);assert.deepEqual(r.writes,[]);
 }finally{r.finish();}
});
for(const edge of ['same-uid-reauth','same-exact-session-renew','different-uid','actor-ABA','logout-login-ABA','route-ABA','empty-hash-ABA','document-ABA','hide-show','persisted-ABA','persisted-event-ABA'])test('legacy paid-membership rights '+edge+' retires captured action and recycled dataset; only fresh current selector can navigate',async()=>{
 const r=mount({id:'502'});try{
  await r.start();const old=open(r)[0];let uid=11,token='synthetic-local-token';
  if(edge==='same-uid-reauth'){token='replacement';r.auth.setLogin(token,uid);}else if(edge==='same-exact-session-renew'){r.auth.setLogin(token,uid);}
  else if(edge==='different-uid'){token='replacement';uid=12;r.auth.setLogin(token,uid);}
  else if(edge==='actor-ABA'){r.auth.setLogin('middle',12);r.auth.setLogin(token,uid);}else if(edge==='logout-login-ABA'){r.auth.clear();r.auth.setLogin(token,uid);}
  else if(edge==='route-ABA'){r.dom.hash('#'+PAGE+'?id=1');r.dom.hash(hash('502'));}
  else if(edge==='empty-hash-ABA'){r.dom.hash('');r.dom.hash(hash('502'));}
  else if(edge==='document-ABA'){r.dom.hide();r.dom.hide(false);}else if(edge==='hide-show'){r.hooks.onHide();r.hooks.onShow();}
  else if(edge==='persisted-ABA'){r.storage.set('uni_uid',12);r.dom.w.fire('storage');r.storage.set('uni_uid',11);r.dom.w.fire('storage');}
  else {r.storage.set('uni_uid',12);r.storage.set('uni_uid',11);r.dom.w.fire('storage',{key:'uni_uid',oldValue:'11',newValue:'12'});r.dom.w.fire('storage',{key:'uni_uid',oldValue:'12',newValue:'11'});}
  await tick();assert.equal(r.auth.uid,uid);assert.equal(r.auth.token,token);const current=open(r)[0];assert.notEqual(lease(current),lease(old));
  replay(handler(old));tap(old);replay(handler(current),native(lease(old)));assert.deepEqual(urls(r),[]);
  const writes=r.writes.length;tap(current);assert.deepEqual(urls(r),[url('502')]);assert.equal(r.writes.length,writes);
 }finally{r.finish();}
});
test('a live rights selector raw mismatch observed before hashchange retires lease and cannot revive silently',async()=>{
 const r=mount({id:'502'});try{
  await r.start();const first=open(r)[0];window.location.hash=hash('1');tap(first);await tick();denied(r);
  window.location.hash=hash('502');tap(first);await tick();denied(r);assert.deepEqual(urls(r),[]);
  r.dom.w.fire('focus');await tick();const fresh=open(r)[0];assert.notEqual(lease(first),lease(fresh));tap(fresh);assert.deepEqual(urls(r),[url('502')]);
 }finally{r.finish();}
});
for(const authenticated of [false,true])test('rights '+(authenticated?'signed':'guest')+' contradictory persisted actor blocks both actions with no fallback until fresh coherent scope',async()=>{
 const r=mount({authenticated,id:'502'});try{
  await r.start();const old=(authenticated?open(r):login(r))[0];r.storage.set('uni_uid',12);
  tap(old);assert.deepEqual(urls(r),[]);await tick();denied(r);assert.match(text(r.tree),blocked);
  for(const raw of ['011','11\n',-1,2147483648,{},true,Infinity]){r.storage.set('uni_uid',raw);r.dom.w.fire('storage');await tick();denied(r);}
  if(authenticated)r.storage.set('uni_uid','11');else r.storage.delete('uni_uid');
  for(const token of ['bad token','x\n',47,{},'x'.repeat(8193)]){r.storage.set('uni_token',token);r.dom.w.fire('storage');await tick();denied(r);}
  if(authenticated)r.storage.set('uni_token','synthetic-local-token');else r.storage.delete('uni_token');
  r.dom.w.fire('focus');await tick();tap(old);assert.deepEqual(urls(r),[]);tap((authenticated?open(r):login(r))[0]);assert.deepEqual(urls(r),[authenticated?url('502'):LOGIN]);assert.deepEqual(r.writes,[]);
 }finally{r.finish();}
});
test('initial rights persisted half-pair or malformed actor never receives login or signed selector action',async()=>{
 for(const entries of [['uni_uid',11],['uni_token','synthetic-unpaired-token'],['uni_uid','invalid'],['uni_token',47],['uni_uid','0 ']]){
  const r=mount({authenticated:false,storage:new Map([entries]),id:'502'});try{await r.start();denied(r);assert.match(text(r.tree),blocked);assert.deepEqual(urls(r),[]);assert.deepEqual(r.writes,[]);}finally{r.finish();}
 }
});
test('guest selector ABA and guest-to-signed or signed-to-guest retire prior modes; no selector forwarded to login',async()=>{
 const r=mount({authenticated:false,id:'502'});try{
  await r.start();const first=login(r)[0];
  r.dom.hash(hash('1'));r.hooks.onLoad({id:'1'});await tick();const other=login(r)[0];
  r.dom.hash(hash('502'));r.hooks.onLoad({id:'502'});await tick();const restored=login(r)[0];
  for(const n of [first,other]){tap(n);replay(handler(restored),native(lease(n)));}assert.deepEqual(urls(r),[]);
  r.auth.setLogin('new',11);replay(handler(restored));await tick();tap(restored);assert.deepEqual(urls(r),[]);
  const signed=open(r)[0];r.auth.clear();replay(handler(signed));await tick();tap(signed);assert.deepEqual(urls(r),[]);
  const current=login(r)[0];assert.notEqual(lease(first),lease(current));replay(handler(current),native(lease(first)));assert.deepEqual(urls(r),[]);
  const writes=r.writes.length;tap(current);assert.deepEqual(urls(r),[LOGIN]);assert.equal(r.writes.length,writes);
 }finally{r.finish();}
});
test('rights hidden document or onHide fences taps immediately; unload irreversibly retires each platform page',async()=>{
 for(const platform of ['H5','MP-WEIXIN','APP-PLUS']){
  const r=mount({platform,id:'502'});try{
   await r.start();let old=open(r)[0];if(r.dom){document.visibilityState='hidden';tap(old);assert.deepEqual(urls(r),[]);r.dom.hide();await tick();denied(r);r.dom.hide(false);await tick();old=open(r)[0];}
   r.hooks.onHide();tap(old);assert.deepEqual(urls(r),[]);r.hooks.onShow();await tick();const prior=open(r)[0];
   r.hooks.onUnload();tap(prior);r.hooks.onLoad({id:'502'});r.hooks.onShow();await tick();denied(r);assert.deepEqual(urls(r),[]);assert.deepEqual(r.writes,[]);
  }finally{r.finish();}
 }
});
for(const authenticated of [false,true])test('current '+(authenticated?'signed':'guest')+' rights navigation failure permits only explicit retry with same captured selector and fresh attempt ticket',async()=>{
 const r=mount({authenticated,id:'502'});try{
  await r.start();const items=()=>authenticated?open(r):login(r),target=authenticated?url('502'):LOGIN,old=items()[0];
  tap(old);tap(old);assert.deepEqual(urls(r),[target]);r.nav[0].fail();await tick();assert.match(text(r.tree),/页面未打开，请重试/u);tap(old);assert.deepEqual(urls(r),[target]);
  const retry=items()[0];assert.notEqual(lease(old),lease(retry));tap(retry);r.nav[0].fail();await tick();assert.doesNotMatch(text(r.tree),/页面未打开/u);
  tap(items()[0]);assert.deepEqual(urls(r),[target,target]);r.nav[1].fail();await tick();assert.match(text(r.tree),/页面未打开，请重试/u);tap(items()[0]);
  assert.deepEqual(urls(r),[target,target,target]);assert.deepEqual(r.writes,[]);
 }finally{r.finish();}
});
test('late rights failure from retired actor route ID or document cannot repaint or unlock new selected attempt',async()=>{
 const r=mount({id:'502'});try{
  await r.start();tap(open(r)[0]);r.auth.setLogin('replacement',12);r.dom.hash('#/pages/user/level');r.dom.hash(hash('1'));r.hooks.onLoad({id:'1'});r.dom.hide();r.dom.hide(false);await tick();
  tap(open(r)[0]);r.nav[0].fail();await tick();assert.doesNotMatch(text(r.tree),/页面未打开/u);tap(open(r)[0]);assert.deepEqual(urls(r),[url('502'),url('1')]);
  r.nav[1].fail();await tick();assert.match(text(r.tree),/页面未打开，请重试/u);tap(open(r)[0]);assert.deepEqual(urls(r),[url('502'),url('1'),url('1')]);
 }finally{r.finish();}
});
test('native synchronous rights navigation throw is local explicit retry only with no fallback transport',async()=>{
 let fail=true;const r=mount({platform:'APP-PLUS',id:'502',nav:()=>{if(fail){fail=false;throw Error('synthetic local navigation');}}});try{
  await r.start();tap(open(r)[0]);await tick();assert.match(text(r.tree),/页面未打开，请重试/u);assert.deepEqual(urls(r),[url('502')]);
  tap(open(r)[0]);assert.deepEqual(urls(r),[url('502'),url('502')]);assert.deepEqual(r.writes,[]);
 }finally{r.finish();}
});
