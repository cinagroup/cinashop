// Actual physical raw news-list entry SFC, Vue keyed closures, real Pinia and Uni
// lifecycle. All identities/options/navigation synthetic; no remote transport.
const runTest=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),vue=require('vue'),pinia=require('pinia');
const {runtime,tick}=require('./uni-store-runtime.cjs');
const test=(title,...args)=>runTest('news list | '+title,...args);
const root=path.resolve(__dirname,'..'),PAGE='/pages/extension/news_list/index',HISTORY='/pages/article/list';
const hash=()=> '#'+PAGE;
function compile(file){
 const sfc=require('@vue/compiler-sfc'),dom=require('@vue/compiler-dom'),descriptor=sfc.parse(fs.readFileSync(file,'utf8'),{filename:file}).descriptor;
 return new Function('Vue',dom.compile(descriptor.template.content,{mode:'function',prefixIdentifiers:true,cacheHandlers:true,bindingMetadata:sfc.compileScript(descriptor,{id:'news-list-entry-mounted'}).bindings,
 isCustomElement:tag=>['view','text','image','picker','input','scroll-view','swiper','swiper-item','navigator'].includes(tag)}).code)(vue);
}
function nodes(n,predicate){const result=[];function visit(v){if(predicate(v))result.push(v);for(const c of v.children??[])visit(c);}visit(n);return result;}
const css=(r,cls)=>nodes(r.tree,n=>String(n.props?.class??'').split(' ').includes(cls)),text=n=>n?.tag==='#comment'?'':(n?.text??'')+(n?.children??[]).map(text).join('');
const open=r=>css(r,'news-list-entry-view'),lease=n=>n.props['data-news-list-lease'];
function handler(n){assert.ok(n?.props?.onTap,'missing actual host tap');return n.props.onTap;}
function replay(h,e={stopPropagation(){}}){for(const fn of Array.isArray(h)?h:[h])fn(e);}
const tap=n=>replay(handler(n),native(lease(n))),native=key=>({currentTarget:{dataset:{newsListLease:key}},stopPropagation(){}});
const urls=r=>r.nav.map(n=>n.url),denied=r=>{assert.deepEqual(open(r),[]);assert.deepEqual(css(r,'news-list-entry-login'),[]);};
const invalid=/品牌资讯入口无效/u,blocked=/当前身份待核对，请重新进入/u,publicRead=/打开现有公开品牌资讯列表，无需登录。此入口不读取资讯或修改数据。/u;
function browser(value=hash()){
 const desc={window:Object.getOwnPropertyDescriptor(globalThis,'window'),document:Object.getOwnPropertyDescriptor(globalThis,'document')};
 const listeners=()=>{const m=new Map();return{m,add:(n,fn)=>{if(!m.has(n))m.set(n,new Set());m.get(n).add(fn);},remove:(n,fn)=>{const g=m.get(n);g?.delete(fn);if(!g?.size)m.delete(n);},fire:(n,...args)=>{for(const fn of [...(m.get(n)??[])])fn(...args);}}};
 const w=listeners(),d=listeners(),cssVars=new Map(),cssWrites=[];Object.defineProperty(globalThis,'window',{configurable:true,value:{location:{hash:value},addEventListener:w.add,removeEventListener:w.remove}});
 Object.defineProperty(globalThis,'document',{configurable:true,value:{visibilityState:'visible',documentElement:{style:{setProperty(key,value){cssWrites.push([key,value]);cssVars.set(key,value);}}},addEventListener:d.add,removeEventListener:d.remove}});
 return{w,d,cssVars,cssWrites,hash(value){window.location.hash=value;w.fire('hashchange');},hide(value=true){document.visibilityState=value?'hidden':'visible';d.fire('visibilitychange');},
 restore(){for(const [k,v] of Object.entries(desc)){if(v)Object.defineProperty(globalThis,k,v);else delete globalThis[k];}}};
}
function mount(options={}){
 const platform=options.platform??'H5',storage=options.storage??new Map(),dom=platform==='H5'&&!options.noBrowser?browser(options.rawHash??hash()):null;
 const io=[],writes=[],providers=[],nav=[],toasts=[],themeSync=[],themeActions=[];
 const cacheKey='cinashop_theme_v1',cacheHad=storage.has(cacheKey),cacheBefore=structuredClone(storage.get(cacheKey));
 const r=runtime({component:'components/diy/DiyLiveBroadcastCard.vue',platform,authenticated:options.authenticated??true,storage,send:()=>{assert.fail('No network in news-list launcher');}});
 const set=r.uni.setStorageSync,remove=r.uni.removeStorageSync;r.uni.setStorageSync=(k,v)=>{writes.push({k,v});return set(k,v);};r.uni.removeStorageSync=k=>{writes.push({k});return remove(k);};
 r.uni.request=call=>{io.push(call);assert.fail('News list entry must not call any private or public transport');};
 for(const name of ['requestPayment','getProvider','login','getLocation','requestSubscribeMessage','navigateToMiniProgram','share','openSetting','getUserInfo','setClipboardData','previewImage','chooseImage','openLocation','saveImageToPhotosAlbum','uploadFile','showModal','makePhoneCall','createVideoContext','openDocument','reLaunch','redirectTo','switchTab','setNavigationBarColor','setNavigationBarTitle','setBackgroundColor','setBackgroundTextStyle'])r.uni[name]=(...args)=>{providers.push({name,args});assert.fail('News list entry must not call '+name);};
 r.uni.navigateTo=opts=>{nav.push(opts);options.nav?.(opts,r);};r.uni.showToast=o=>toasts.push(o);
 // The existing ThemePage local host may synchronize the already cached
 // palette (CSS variables/native tabbar). Every transport, refresh and
 // business write remains forbidden, including theme cache mutation.
 const theme=r.load(path.join(root,'src/stores/theme.ts')).useThemeStore();
 const unsubscribeTheme=theme.$onAction(({name})=>themeActions.push(name));
 r.uni.setTabBarStyle=opts=>{themeSync.push(opts);assert.deepEqual(Object.keys(opts).sort(),['fail','selectedColor']);assert.equal(opts.selectedColor,theme.preset.theme);assert.equal(typeof opts.fail,'function');if(options.tabbarFail)opts.fail({errMsg:'synthetic no tabbar on non-tab page'});};
 const componentFile=path.join(root,'src/pages/extension/news_list/index.vue'),themeFile=path.join(root,'src/components/ThemePage.vue');
 r.load(themeFile).default.render=compile(themeFile);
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
 return{...r,tree,dom,io,writes,providers,nav,toasts,theme,themeSync,themeActions,unmount,async start(optionsValue={}){await r.start(optionsValue);},
 finish(){try{
  assert.deepEqual(warnings,[]);assert.deepEqual(errors.map(String),[]);assert.deepEqual(providers,[]);assert.deepEqual(toasts,[]);assert.deepEqual(r.calls,[]);assert.deepEqual(io,[]);
  for(const n of nav){assert.equal(n.url,HISTORY);assert.deepEqual(Object.keys(n).sort(),['fail','url']);}
  assert.ok(themeSync.length>=1,'actual ThemePage must sync local host');
  assert.ok(themeActions.length>=1&&themeActions.every(name=>name==='syncPlatform'),JSON.stringify(themeActions));
  assert.equal(theme.loading,false);assert.equal(theme.configured,false);assert.equal(theme.stale,true);
  assert.equal(storage.has(cacheKey),cacheHad);assert.deepEqual(storage.get(cacheKey),cacheBefore);
  assert.ok(writes.every(w=>['uni_token','uni_uid'].includes(w.k)),JSON.stringify(writes));assert.ok([...storage.keys()].every(k=>['uni_token','uni_uid',...(cacheHad?[cacheKey]:[])].includes(k)));
 }finally{unmount();unsubscribeTheme();r.stop();if(dom){assert.equal(dom.w.m.size,0);assert.equal(dom.d.m.size,0);dom.restore();}}}
 };
}
test('actual legacy news list registration adds exactly one physical route before public canonical preserving prior180 and all managed query forwarding',()=>{
 const r=mount({authenticated:false});try{
  const manifest=JSON.parse(fs.readFileSync(path.join(root,'src/pages.json'),'utf8')),routes=manifest.pages.map(p=>'/'+p.path),nav=r.load(path.join(root,'src/config/navigation.ts'));
  assert.equal(routes.length,181);assert.equal(new Set(routes).size,181);
  assert.equal(routes[routes.indexOf(PAGE)+1],HISTORY);
  assert.deepEqual(manifest.pages.find(p=>'/'+p.path===PAGE),{path:PAGE.slice(1),style:{navigationBarTitleText:'品牌资讯'}});
  assert.deepEqual(manifest.pages.find(p=>'/'+p.path===HISTORY),{path:HISTORY.slice(1),style:{navigationBarTitleText:'品牌资讯',enablePullDownRefresh:true}});
  const prior=routes.filter(p=>p!==PAGE);
  assert.equal(crypto.createHash('sha256').update(JSON.stringify(prior)).digest('hex'),'eccc14374294f9e732deece10433ff48c96f4b2edc91eef29e7b96f74de18f20');
  assert.equal(crypto.createHash('sha256').update(JSON.stringify([...prior].sort())).digest('hex'),'50528fef94374f74e36eb88711d80162740faafe7095fdb1e43c30434953dd4b');
  assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes)).digest('hex'),'719549d06e1c9a39fd1f3634c82a9e2b464566235b636c1272ba3715259db7f8');
  assert.equal(crypto.createHash('sha256').update(JSON.stringify([...routes].sort())).digest('hex'),'0e05d114b20fffd9681afb8c18b34c05db3bcaca6727c770b0508b8eee296572');
  assert.deepEqual([...nav.REGISTERED_PAGE_ROUTES].sort(),[...routes].sort());
  assert.deepEqual(nav.LEGACY_ROUTE_RULES[PAGE],{target:HISTORY,coverage:'candidate_covered'});
  const fab=fs.readFileSync(path.join(root,'../../workers-ts/src/services/content/FabRouteRegistry.ts'),'utf8');
  assert.ok(fab.includes('"'+PAGE+'": { target: "'+HISTORY+'", coverage: "candidate_covered" }'));
  assert.equal(nav.resolveRegisteredPageRoute(PAGE),HISTORY);assert.equal(nav.resolveRegisteredPageRoute(HISTORY),HISTORY);
  // Managed generic forwarding is unchanged; physical raw path remains strict.
  for(const query of ['uid=11','page=1&limit=20','cid=1','id=1','keyword=sample','type=hot','token=synthetic','duplicate=1&duplicate=2','x=%30','returnUrl=%2Fpages%2Farticle%2Fdetail'])assert.equal(nav.resolveRegisteredPageRoute(PAGE,query),HISTORY+'?'+query);
  assert.deepEqual(urls(r),[]);assert.deepEqual(r.io,[]);assert.deepEqual(r.writes,[]);
 }finally{r.finish();}
});
for(const platform of ['H5','MP-WEIXIN','APP-PLUS'])for(const authenticated of [false,true])test('actual '+platform+' '+(authenticated?'signed':'guest')+' raw news list entry presents one explicit same public list action, no login, API, theme, article counter, like or other feature operation',async()=>{
 const r=mount({platform,authenticated});try{
  await r.start();const target=HISTORY,items=open(r);
  assert.match(text(r.tree),publicRead);assert.equal(items.length,1);assert.equal(css(r,'news-list-entry-login').length,0);
  assert.deepEqual(urls(r),[]);const n=items[0],act=handler(n);assert.equal(text(n),'查看品牌资讯');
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
  for(const o of [{cid:'1'},{category:'1'},{article_id:'1'},{articleId:'1'},{like:'1'},{status:'1'},{uid:11},{owner_uid:11},{token:'synthetic'},{page:'1'},{limit:'20'},{type:'week'},{period:'month'},{grade:'1'},{keyword:'foo'},{filter:'pending'},{q:'foo'},{cursor:'abc'},{id:'1'},{orderId:'1'},{date:'2026-12-06'},{start:'0'},{stop:'0'},{returnUrl:HISTORY},{order_id:'order-1'},{type:'7'},{filter:'all'},
    {'uid[]':['11']},{a:undefined},[],new Date(),{[Symbol('extra')]:true},Object.create({uid:11}),'',1,Object.defineProperty({},'uid',{value:11}),{get uid(){assert.fail('native accessor must not execute');}},
    Object.create({extra:true}),new Proxy({},{getPrototypeOf(){throw Error('synthetic failed reflection');}}),new Proxy({},{ownKeys(){throw Error('synthetic failed reflection');}})]){
   r.hooks.onLoad(o);r.hooks.onShow();await tick();denied(r);assert.match(text(r.tree),invalid);assert.deepEqual(urls(r),[]);
  }
  r.hooks.onLoad({});await tick();tap(open(r)[0]);assert.deepEqual(urls(r),[HISTORY]);assert.deepEqual(r.writes,[]);
 }finally{r.finish();}
});
test('every raw H5 news list query including dangling question mark fails closed despite empty native options',async()=>{
 const r=mount();try{
  await r.start();const old=open(r)[0];
  for(const raw of ['','cid=1','category=1','article_id=1','id=1','articleId=1','type=hot','sort=1','limit=5','view=detail','like=1','status=1','uid=11','owner_uid=11','token=synthetic','page=1','limit=20','type=week','period=month','grade=1','keyword=foo','filter=pending','q=foo','cursor=abc','id=1','orderId=1','date=2026-12-06','start=0','stop=0','type=7','uid=11&uid=12','uid[]=11','%75id=11','x=%00','x=','returnUrl='+HISTORY,'order_id=123','filter=x','%ZZ','x=\n','&','x=#extra']){
   window.location.hash='#'+PAGE+'?'+raw;replay(handler(old));assert.deepEqual(urls(r),[]);r.dom.hash(window.location.hash);await tick();denied(r);assert.match(text(r.tree),invalid,raw);
  }
  r.dom.hash(hash());await tick();tap(old);assert.deepEqual(urls(r),[]);tap(open(r)[0]);assert.deepEqual(urls(r),[HISTORY]);assert.deepEqual(r.writes,[]);
 }finally{r.finish();}
});
test('H5 exact raw news list route and native own-empty options must agree; no query fallback or default',async()=>{
 const r=mount();try{
  await r.start({uid:'11'});denied(r);assert.match(text(r.tree),invalid);assert.deepEqual(urls(r),[]);
  for(const raw of [[],{owner_uid:'11'},Object.create({x:1}),{page:undefined},{get x(){assert.fail('accessor executed');}},new Proxy({},{ownKeys(){throw Error('reflection');}})]){
   r.hooks.onLoad(raw);await tick();denied(r);assert.match(text(r.tree),invalid);
  }
  r.dom.hash('#/pages/user/level');r.dom.hash(hash());await tick();denied(r);
  r.hooks.onLoad(Object.create(null));await tick();tap(open(r)[0]);assert.deepEqual(urls(r),[HISTORY]);assert.deepEqual(r.writes,[]);
 }finally{r.finish();}
});
test('guest invalid raw news list query cannot route either to login or public canonical fallback',async()=>{
 const r=mount({authenticated:false,rawHash:'#'+PAGE+'?returnUrl='+HISTORY});try{
  await r.start();denied(r);assert.match(text(r.tree),invalid);assert.deepEqual(urls(r),[]);
  r.dom.hash(hash());await tick();tap(open(r)[0]);assert.deepEqual(urls(r),[HISTORY]);assert.deepEqual(r.writes,[]);
 }finally{r.finish();}
});
test('H5 raw news list path must exactly include leading hash and old physical path; altered and unrelated paths deny stale taps',async()=>{
 const r=mount();try{
  await r.start();const old=open(r)[0];
  for(const raw of ['',PAGE,'#'+HISTORY,'#/pages/user/level','#/pages/user/points','#/pages/user/integral','#/pages/user/sign','#/pages/users/user_integral/index','#/pages/user/integralLogs','#/pages/users/user_integral_detail/index','#/pages/users/user_sgin/index','#/pages/goods/goods_return_list/index','#/pages/users/user_return_list/index','#/pages/order/refundList','#/pages/users/commission_rank/index','#/pages/user/commissionRank','#'+PAGE+'/extra','#/pages/extension/%6Eews_list/index','#/pages/extension/news_details/index','#/pages/article/detail','#/pages/article/detail?id=1','#/pages/goods/goods_list/index','#/pages/goods/list','#'+PAGE+'#','#'+PAGE+'#fragment','#'+PAGE+'/', '#'+PAGE+'\n','##'+PAGE]){
   window.location.hash=raw;replay(handler(old));assert.deepEqual(urls(r),[]);r.dom.hash(raw);await tick();denied(r);
  }
  r.dom.hash(hash());await tick();tap(old);assert.deepEqual(urls(r),[]);tap(open(r)[0]);assert.deepEqual(urls(r),[HISTORY]);
 }finally{r.finish();}
});
test('H5 without a browser hash cannot admit native-only fallback navigation',async()=>{
 const r=mount({noBrowser:true});try{await r.start();denied(r);assert.deepEqual(urls(r),[]);assert.deepEqual(r.writes,[]);}finally{r.finish();}
});
for(const platform of ['H5','MP-WEIXIN','APP-PLUS'])test('news list '+platform+' onShow before native onLoad cannot navigate; only fresh valid native load grants action',async()=>{
 const r=mount({platform});try{
  r.hooks.onShow();await tick();denied(r);assert.deepEqual(urls(r),[]);r.hooks.onLoad({});await tick();tap(open(r)[0]);assert.deepEqual(urls(r),[HISTORY]);
 }finally{r.finish();}
});
for(const platform of ['MP-WEIXIN','APP-PLUS'])test('native '+platform+' news list entry load ABA retires old keyed handlers and requires exact current dataset',async()=>{
 const r=mount({platform});try{
  await r.start();const first=open(r)[0];r.hooks.onLoad({page:'1'});await tick();denied(r);
  r.hooks.onLoad({});await tick();const current=open(r)[0];assert.notEqual(lease(first),lease(current));
  tap(first);replay(handler(first));replay(handler(current),native(lease(first)));replay(handler(current));assert.deepEqual(urls(r),[]);
  tap(current);assert.deepEqual(urls(r),[HISTORY]);assert.deepEqual(r.writes,[]);
 }finally{r.finish();}
});
for(const edge of ['same-uid-reauth','same-exact-session-renew','different-uid','actor-ABA','logout-login-ABA','route-ABA','empty-hash-ABA','document-ABA','hide-show','persisted-ABA','persisted-event-ABA'])test('legacy news list '+edge+' retires captured action and recycled dataset; only fresh current action can navigate',async()=>{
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
for(const authenticated of [false,true])test('news list '+(authenticated?'signed':'guest')+' contradictory persisted actor blocks the public action with no downgraded guest or signed fallback until fresh coherent scope',async()=>{
 const r=mount({authenticated});try{
  await r.start();const old=open(r)[0];r.storage.set('uni_uid',12);
  tap(old);assert.deepEqual(urls(r),[]);await tick();denied(r);assert.match(text(r.tree),blocked);
  for(const raw of ['011','11\n',-1,2147483648,{},true,Infinity]){r.storage.set('uni_uid',raw);r.dom.w.fire('storage');await tick();denied(r);}
  if(authenticated)r.storage.set('uni_uid','11');else r.storage.delete('uni_uid');
  for(const token of ['bad token','x\n',47,{},'x'.repeat(8193)]){r.storage.set('uni_token',token);r.dom.w.fire('storage');await tick();denied(r);}
  if(authenticated)r.storage.set('uni_token','synthetic-local-token');else r.storage.delete('uni_token');
  r.dom.w.fire('focus');await tick();tap(old);assert.deepEqual(urls(r),[]);tap(open(r)[0]);assert.deepEqual(urls(r),[HISTORY]);assert.deepEqual(r.writes,[]);
 }finally{r.finish();}
});
test('initial persisted half pair or malformed actor never receives the public action',async()=>{
 for(const entries of [['uni_uid',11],['uni_token','synthetic-unpaired-token'],['uni_uid','invalid'],['uni_token',47],['uni_uid','0 ']]){
  const r=mount({authenticated:false,storage:new Map([entries])});try{await r.start();denied(r);assert.match(text(r.tree),blocked);assert.deepEqual(urls(r),[]);assert.deepEqual(r.writes,[]);}finally{r.finish();}
 }
});
test('guest-to-signed and signed-to-guest news list entry retire old mode actions and never auto-login or auto-open public list',async()=>{
 const r=mount({authenticated:false});try{
  await r.start();const first=open(r)[0];r.auth.setLogin('new',11);replay(handler(first));await tick();tap(first);assert.deepEqual(urls(r),[]);
  const signed=open(r)[0];r.auth.clear();replay(handler(signed));await tick();tap(signed);assert.deepEqual(urls(r),[]);
  const current=open(r)[0];assert.notEqual(lease(first),lease(current));replay(handler(current),native(lease(first)));assert.deepEqual(urls(r),[]);
  const writes=r.writes.length;tap(current);assert.deepEqual(urls(r),[HISTORY]);assert.equal(r.writes.length,writes);
 }finally{r.finish();}
});
test('news list hidden document or onHide fences taps immediately; unload irreversibly retires each platform page',async()=>{
 for(const platform of ['H5','MP-WEIXIN','APP-PLUS']){
  const r=mount({platform});try{
   await r.start();let old=open(r)[0];if(r.dom){document.visibilityState='hidden';tap(old);assert.deepEqual(urls(r),[]);r.dom.hide();await tick();denied(r);r.dom.hide(false);await tick();old=open(r)[0];}
   r.hooks.onHide();tap(old);assert.deepEqual(urls(r),[]);r.hooks.onShow();await tick();const prior=open(r)[0];
   r.hooks.onUnload();tap(prior);r.hooks.onLoad({});r.hooks.onShow();await tick();denied(r);assert.deepEqual(urls(r),[]);assert.deepEqual(r.writes,[]);
  }finally{r.finish();}
 }
});
for(const authenticated of [false,true])test('current '+(authenticated?'signed':'guest')+' news list navigation failure permits only explicit retry in the same scope with fresh attempt ticket',async()=>{
 const r=mount({authenticated});try{
  await r.start();const items=()=>open(r),target=HISTORY,old=items()[0];
  tap(old);tap(old);assert.deepEqual(urls(r),[target]);r.nav[0].fail();await tick();assert.match(text(r.tree),/页面未打开，请重试/u);tap(old);assert.deepEqual(urls(r),[target]);
  const retry=items()[0];assert.notEqual(lease(old),lease(retry));tap(retry);r.nav[0].fail();await tick();assert.doesNotMatch(text(r.tree),/页面未打开/u);
  tap(items()[0]);assert.deepEqual(urls(r),[target,target]);r.nav[1].fail();await tick();assert.match(text(r.tree),/页面未打开，请重试/u);tap(items()[0]);
  assert.deepEqual(urls(r),[target,target,target]);assert.deepEqual(r.writes,[]);
 }finally{r.finish();}
});
test('late news list failure from retired actor route or document cannot repaint or unlock the new current attempt',async()=>{
 const r=mount();try{
  await r.start();tap(open(r)[0]);r.auth.setLogin('replacement',12);r.dom.hash('#/pages/user/level');r.dom.hash(hash());r.dom.hide();r.dom.hide(false);await tick();
  tap(open(r)[0]);r.nav[0].fail();await tick();assert.doesNotMatch(text(r.tree),/页面未打开/u);tap(open(r)[0]);assert.deepEqual(urls(r),[HISTORY,HISTORY]);
  r.nav[1].fail();await tick();assert.match(text(r.tree),/页面未打开，请重试/u);tap(open(r)[0]);assert.deepEqual(urls(r),[HISTORY,HISTORY,HISTORY]);
 }finally{r.finish();}
});
test('native synchronous news list navigation throw is local explicit retry only with no fallback transport',async()=>{
 let fail=true;const r=mount({platform:'APP-PLUS',nav:()=>{if(fail){fail=false;throw Error('synthetic local navigation');}}});try{
  await r.start();tap(open(r)[0]);await tick();assert.match(text(r.tree),/页面未打开，请重试/u);assert.deepEqual(urls(r),[HISTORY]);
  tap(open(r)[0]);assert.deepEqual(urls(r),[HISTORY,HISTORY]);assert.deepEqual(r.writes,[]);
 }finally{r.finish();}
});

for(const platform of ['H5','MP-WEIXIN','APP-PLUS'])test('actual '+platform+' real ThemePage applies only cached palette and native tabbar local style without refresh, transport, cache write or auth operation',async()=>{
 const cache={version:1,status:1},r=mount({platform,authenticated:false,storage:new Map([['cinashop_theme_v1',cache]]),tabbarFail:true});
 try{
  await r.start();const host=css(r,'theme-page');assert.equal(host.length,1);
  assert.equal(host[0].props.style,r.theme.style);assert.match(r.theme.style,/--view-theme:\s*#1DB0FC/u);assert.match(r.theme.style,/--view-priceColor:\s*#FD502F/u);
  assert.equal(r.theme.status,1);assert.equal(r.theme.configured,false);assert.equal(r.theme.stale,true);
  assert.ok(r.themeSync.length>=2);assert.ok(r.themeSync.every(x=>x.selectedColor==='#1DB0FC'));
  if(r.dom){assert.deepEqual(Object.fromEntries(r.dom.cssVars),r.theme.variables);assert.ok(r.dom.cssWrites.length>=Object.keys(r.theme.variables).length*2);assert.ok(r.dom.cssWrites.every(([key,value])=>r.theme.variables[key]===value));}
  assert.ok(r.themeActions.every(name=>name==='syncPlatform'));assert.deepEqual(r.io,[]);assert.deepEqual(r.writes,[]);assert.deepEqual(urls(r),[]);
  tap(open(r)[0]);assert.deepEqual(urls(r),[HISTORY]);assert.deepEqual(r.storage.get('cinashop_theme_v1'),cache);
  assert.deepEqual(r.io,[]);assert.deepEqual(r.writes,[]);assert.ok(r.themeActions.every(name=>name==='syncPlatform'));
 }finally{r.finish();}
});
