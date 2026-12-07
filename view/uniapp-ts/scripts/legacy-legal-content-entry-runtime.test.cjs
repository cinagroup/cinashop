// Actual physical raw typed legal detail entry SFC, Vue keyed closures, real Pinia and Uni
// lifecycle. All identities/options/navigation synthetic; no remote transport.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),vue=require('vue'),pinia=require('pinia');
const {runtime,tick}=require('./uni-store-runtime.cjs');
const root=path.resolve(__dirname,'..'),PAGE='/pages/users/privacy/index',CANONICAL='/pages/user/legalContent';
const TYPES=['user','privacy','cancel','supplier','payVip'], TITLES=['用户协议','隐私协议','注销协议','供应商入驻协议','会员服务协议'];
const url=type=>CANONICAL+'?type='+type, hash=(type='privacy')=>'#'+PAGE+'?type='+type;
const targets=TYPES.map(url);
function compile(file){
 const sfc=require('@vue/compiler-sfc'),dom=require('@vue/compiler-dom'),descriptor=sfc.parse(fs.readFileSync(file,'utf8'),{filename:file}).descriptor;
 return new Function('Vue',dom.compile(descriptor.template.content,{mode:'function',prefixIdentifiers:true,cacheHandlers:true,bindingMetadata:sfc.compileScript(descriptor,{id:'legal-content-entry-mounted'}).bindings,
 isCustomElement:tag=>['view','text','image','picker','input','scroll-view','swiper','swiper-item','navigator'].includes(tag)}).code)(vue);
}
function nodes(n,predicate){const result=[];function visit(v){if(predicate(v))result.push(v);for(const c of v.children??[])visit(c);}visit(n);return result;}
const css=(r,cls)=>nodes(r.tree,n=>String(n.props?.class??'').split(' ').includes(cls)),text=n=>n?.tag==='#comment'?'':(n?.text??'')+(n?.children??[]).map(text).join('');
const login=r=>css(r,'legal-content-entry-login'),open=r=>css(r,'legal-content-entry-view'),lease=n=>n.props['data-legal-content-lease'];
function handler(n){assert.ok(n?.props?.onTap,'missing actual host tap');return n.props.onTap;}
function replay(h,e={stopPropagation(){}}){for(const fn of Array.isArray(h)?h:[h])fn(e);}
const tap=n=>replay(handler(n),native(lease(n))),native=key=>({currentTarget:{dataset:{legalContentLease:key}},stopPropagation(){}});
const urls=r=>r.nav.map(n=>n.url),denied=r=>{assert.deepEqual(login(r),[]);assert.deepEqual(open(r),[]);};
const invalid=/协议详情入口无效/u,blocked=/登录状态待核对，请重新进入/u,publicState=/访客也可查看。此入口仅供阅读，不代表同意协议或注销账户/u;
function browser(value=hash()){
 const desc={window:Object.getOwnPropertyDescriptor(globalThis,'window'),document:Object.getOwnPropertyDescriptor(globalThis,'document')};
 const listeners=()=>{const m=new Map();return{m,add:(n,fn)=>{if(!m.has(n))m.set(n,new Set());m.get(n).add(fn);},remove:(n,fn)=>{const g=m.get(n);g?.delete(fn);if(!g?.size)m.delete(n);},fire:(n,...args)=>{for(const fn of [...(m.get(n)??[])])fn(...args);}}};
 const w=listeners(),d=listeners();Object.defineProperty(globalThis,'window',{configurable:true,value:{location:{hash:value},addEventListener:w.add,removeEventListener:w.remove}});
 Object.defineProperty(globalThis,'document',{configurable:true,value:{visibilityState:'visible',documentElement:{style:{setProperty(){}}},addEventListener:d.add,removeEventListener:d.remove}});
 return{w,d,hash(value){window.location.hash=value;w.fire('hashchange');},hide(value=true){document.visibilityState=value?'hidden':'visible';d.fire('visibilitychange');},
 restore(){for(const [k,v] of Object.entries(desc)){if(v)Object.defineProperty(globalThis,k,v);else delete globalThis[k];}}};
}
function mount(options={}){
 const platform=options.platform??'H5',storage=options.storage??new Map(),dom=platform==='H5'?browser(options.rawHash??hash(options.type)):null;
 const io=[],writes=[],providers=[],nav=[],toasts=[];
 const r=runtime({component:'components/diy/DiyLiveBroadcastCard.vue',platform,authenticated:options.authenticated??true,storage,send:()=>{assert.fail('No network in legal-content launcher');}});
 const set=r.uni.setStorageSync,remove=r.uni.removeStorageSync;r.uni.setStorageSync=(k,v)=>{writes.push({k,v});return set(k,v);};r.uni.removeStorageSync=k=>{writes.push({k});return remove(k);};
 r.uni.request=call=>{io.push(call);assert.fail('Legal content entry must not call any private or public transport');};
 for(const name of ['requestPayment','getProvider','login','getLocation','requestSubscribeMessage','navigateToMiniProgram','share','openSetting','getUserInfo','setClipboardData','previewImage','chooseImage','openLocation','saveImageToPhotosAlbum','uploadFile','showModal','makePhoneCall','createVideoContext','createInnerAudioContext','openDocument','reLaunch','redirectTo','switchTab'])r.uni[name]=(...args)=>{providers.push({name,args});assert.fail('Legal content entry must not call '+name);};
 r.uni.navigateTo=opts=>{nav.push(opts);options.nav?.(opts,r);};r.uni.showToast=o=>toasts.push(o);
 const componentFile=path.join(root,'src/pages/users/privacy/index.vue'),theme=path.join(root,'src/components/ThemePage.vue');r.load(theme).default.render=compile(theme);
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
 return{...r,tree,dom,io,writes,providers,nav,toasts,unmount,async start(optionsValue={type:options.type??'privacy'}){await r.start(optionsValue);},
 finish(){try{
  assert.deepEqual(warnings,[]);assert.deepEqual(errors.map(String),[]);assert.deepEqual(providers,[]);assert.deepEqual(toasts,[]);assert.deepEqual(r.calls,[]);assert.deepEqual(io,[]);
  for(const n of nav){assert.ok(targets.includes(n.url),n.url);assert.deepEqual(Object.keys(n).sort(),['fail','url']);}
  assert.ok(writes.every(w=>['uni_token','uni_uid'].includes(w.k)),JSON.stringify(writes));assert.ok([...storage.keys()].every(k=>['uni_token','uni_uid'].includes(k)));
 }finally{unmount();r.stop();if(dom){assert.equal(dom.w.m.size,0);assert.equal(dom.d.m.size,0);dom.restore();}}}
 };
}
test('actual legacy legal content raw registration adds one physical route before canonical preserving prior169 and both managed partial aliases',()=>{
 const r=mount({authenticated:false});try{
 const manifest=JSON.parse(fs.readFileSync(path.join(root,'src/pages.json'),'utf8')),routes=manifest.pages.map(p=>'/'+p.path),nav=r.load(path.join(root,'src/config/navigation.ts'));
 assert.equal(routes.length,181);assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/extension/news_list/index'))).digest('hex'),'eccc14374294f9e732deece10433ff48c96f4b2edc91eef29e7b96f74de18f20');assert.equal(routes[routes.indexOf('/pages/extension/news_list/index')+1],'/pages/article/list');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'b7e0e33d3cb011ab503f151e16648e2303d5fe3ac595b2341052926b36777cb7');assert.equal(routes[routes.indexOf('/pages/users/promoter_rank/index')+1],'/pages/user/promoterRank');assert.equal(routes[routes.indexOf('/pages/users/commission_rank/index')+1],'/pages/user/commissionRank');assert.equal(routes[routes.indexOf('/pages/users/user_return_list/index')+1],'/pages/order/refundList');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'086c5537aae33ba8c1bf8f1d9232ce1fafbc59643185cc9bd61f2b0df0854723');assert.equal(routes[routes.indexOf('/pages/users/user_spread_money/index')+1],'/pages/user/distributionLedgers');assert.equal(routes[routes.indexOf('/pages/users/promoter-list/index')+1],'/pages/user/promoterPeople');assert.equal(routes[routes.indexOf('/pages/users/promoter-order/index')+1],'/pages/user/promoterOrders');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'a9ad924a15e7eeec157776e059d805113242764085b03e8ad5b10dd1512d0596');assert.equal(routes[routes.indexOf('/pages/users/user_sgin_list/index')+1],'/pages/user/signRecords');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'2ed1ca39a5abc1c3ebaa22bdd5a74aa78747545b044a2215af1fae0f6b953ea9');assert.equal(routes[routes.indexOf('/pages/users/user_integral_detail/index')+1],'/pages/user/integralLogs');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'b6a59e92ce1088a04dc812cea3d641087169bee64d957624a043dd2e93793a95');assert.equal(routes[routes.indexOf('/pages/annex/vip_paid_rights/index')+1],'/pages/user/vipRights');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'1e02fdcac61d29be2d32f7b7818c42ea3e72185bac900c1de5d0742dcc3277d8');assert.equal(routes[routes.indexOf('/pages/annex/record_list/index')+1],'/pages/user/spendingRecords');assert.equal(new Set(routes).size,181);assert.equal(routes[routes.indexOf(PAGE)+1],CANONICAL);
 assert.deepEqual(manifest.pages.find(p=>'/'+p.path===PAGE),{path:PAGE.slice(1),style:{navigationBarTitleText:'协议详情'}});
 assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!==PAGE&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'1bde66b4bb9a3da9fd3fc975b66cdc62ef208ad7db4607cf868b79eb7e5a46b2');
 assert.deepEqual(nav.LEGACY_ROUTE_RULES[PAGE],{target:CANONICAL,coverage:'partial_replacement'});
 const fab=fs.readFileSync(path.join(root,'../../workers-ts/src/services/content/FabRouteRegistry.ts'),'utf8');
 assert.match(fab,/"\/pages\/users\/privacy\/index": \{ target: "\/pages\/user\/legalContent", coverage: "partial_replacement" \}/u);
 assert.equal(nav.resolveRegisteredPageRoute(PAGE),CANONICAL);assert.equal(nav.resolveRegisteredPageRoute(CANONICAL),CANONICAL);
 for(const query of [...TYPES.map(t=>'type='+t),'type=user&type=privacy','type=%75ser','foo=x'])assert.equal(nav.resolveRegisteredPageRoute(PAGE,query),CANONICAL+'?'+query);
 assert.deepEqual(urls(r),[]);assert.deepEqual(r.io,[]);assert.deepEqual(r.writes,[]);
 }finally{r.finish();}
});
for(const platform of ['H5','MP-WEIXIN','APP-PLUS'])for(const authenticated of [false,true])test('actual '+platform+' '+(authenticated?'signed':'guest')+' typed legal entry explicitly opens each of five exact public viewer types without automatic action, login or read',async()=>{
 for(const [i,type] of TYPES.entries()){
  const r=mount({authenticated,platform,type});try{
   await r.start();assert.match(text(r.tree),publicState);assert.equal(login(r).length,0);assert.equal(open(r).length,1);assert.deepEqual(urls(r),[]);
   const n=open(r)[0],act=handler(n);assert.equal(text(n),'查看'+TITLES[i]);
   replay(act,native('foreign'));assert.deepEqual(urls(r),[]);
   if(platform==='H5')replay(act);else {replay(act);assert.deepEqual(urls(r),[]);tap(n);}
   tap(n);assert.deepEqual(urls(r),[url(type)]);assert.deepEqual(r.writes,[]);
  }finally{r.finish();}
 }
});
for(const platform of ['MP-WEIXIN','APP-PLUS'])test('native '+platform+' missing or malformed own typed query and inherited, extra, symbol or accessor properties fail closed; exact plain or null-prototype only',async()=>{
 const r=mount({platform});try {
 const accepted=[...TYPES.map(type=>({type})),Object.assign(Object.create(null),{type:'user'}),Object.freeze({type:'payVip'})];
 for(const o of accepted){r.hooks.onLoad(o);r.hooks.onShow();await tick();assert.equal(open(r).length,1);assert.deepEqual(urls(r),[]);}
 for(const o of [undefined,null,{},[],['privacy'],new Date(),Object.create({type:'privacy'}),Object.create({extra:true},{type:{value:'privacy',enumerable:true}}),
  '',1,{type:undefined},{type:null},{type:['privacy']},{type:1},{type:'1'},{type:''},{type:'Privacy'},{type:'payvip'},{type:'%70rivacy'},{type:'privacy '},{type:'privacy\n'},{type:'privacy#x'},
  {type:'constructor'},{type:'__proto__'},{type:'agent'},{type:'member'},{type:'0'},{type:'2'},{type:'unknown'},
  {type:'user',extra:undefined},{type:'user',uid:'11'},{type:'user','type[]':['privacy']},{Type:'user'},{type:'user',[Symbol('extra')]:true},
  Object.defineProperty({type:'user'},'extra',{value:'hidden'}),Object.defineProperty({},'type',{value:'user'}),{get type(){return 'user';}},new Proxy({type:'user'},{ownKeys(){throw Error('synthetic failed reflection');}})]){
   r.hooks.onLoad(o);r.hooks.onShow();await tick();denied(r);assert.match(text(r.tree),invalid);assert.deepEqual(urls(r),[]);
 }
 r.hooks.onLoad({type:'payVip'});await tick();tap(open(r)[0]);assert.deepEqual(urls(r),[url('payVip')]);assert.deepEqual(r.writes,[]);
 }finally{r.finish();}
});
test('exact H5 typed path rejects all missing, duplicate, encoded, extra, fragmented or contradictory raw queries despite matching normalized native type',async()=>{
 const r=mount();try{
 await r.start();const old=open(r)[0];
 for(const suffix of ['','?','?type','?type=','?type=user','?type=1','?type=unknown','?type=privacy&type=privacy','?type=user&type=privacy','?type=privacy&type=user',
 '?%74ype=privacy','?type=%70rivacy','?type=pri%76acy','?type=privacy%20','?type=privacy+','?Type=privacy','?type=privacy&','?&type=privacy','?type[]=privacy','?type=privacy;','?type=privacy#extra','?type=privacy#','?type=privacy\n',
 '?type=privacy&uid=11','?uid=11&type=privacy','?type=privacy&extra=','?type=privacy&extra=undefined','?type=privacy?x','?type=privacy&type','?type=privacy%00','?from=menu','?type=user%26type%3Dprivacy']){
   const raw='#'+PAGE+suffix;window.location.hash=raw;replay(handler(old));assert.deepEqual(urls(r),[]);r.dom.hash(raw);await tick();denied(r);assert.match(text(r.tree),invalid,raw);
 }
 r.dom.hash(hash());await tick();replay(handler(old));assert.deepEqual(urls(r),[]);tap(open(r)[0]);assert.deepEqual(urls(r),[url('privacy')]);
 }finally{r.finish();}
});
test('exact H5 raw privacy cannot substitute for missing, contradictory or noncanonical native query; no type or privacy default',async()=>{
 const r=mount({authenticated:false});try{
 await r.start({});denied(r);assert.match(text(r.tree),invalid);
 for(const o of [null,undefined,{type:'user'},{type:['privacy']},{type:'%70rivacy'},{type:'privacy',uid:'11'},Object.create({type:'privacy'}),{type:'privacy',[Symbol('extra')]:1}]){
  r.hooks.onLoad(o);await tick();denied(r);assert.match(text(r.tree),invalid);assert.deepEqual(urls(r),[]);
 }
 r.dom.hash('#/pages/user/finance');r.dom.hash(hash());await tick();denied(r);
 r.hooks.onLoad({type:'privacy'});await tick();tap(open(r)[0]);assert.deepEqual(urls(r),[url('privacy')]);assert.deepEqual(r.writes,[]);
 }finally{r.finish();}
});
test('H5 raw path must be the actual old physical path; empty, unrelated, canonical and altered path presentations deny stale taps',async()=>{
 const r=mount();try{await r.start();const old=open(r)[0];
 for(const raw of ['',PAGE+'?type=privacy','#'+url('privacy'),'#/pages/user/finance','#'+PAGE+'/extra?type=privacy','#/pages/users/%70rivacy/index?type=privacy','#'+PAGE+'#extra?type=privacy','#'+PAGE+'/?type=privacy']){
  window.location.hash=raw;replay(handler(old));assert.deepEqual(urls(r),[]);r.dom.hash(raw);await tick();denied(r);
 }
 r.dom.hash(hash());await tick();replay(handler(old));assert.deepEqual(urls(r),[]);tap(open(r)[0]);assert.deepEqual(urls(r),[url('privacy')]);
 }finally{r.finish();}
});
for(const platform of ['H5','MP-WEIXIN','APP-PLUS'])test('typed legal entry '+platform+' onShow before a valid native onLoad never grants navigation; fresh exact load only',async()=>{
 const r=mount({platform});try{
 r.hooks.onShow();await tick();denied(r);assert.deepEqual(urls(r),[]);
 r.hooks.onLoad({type:'privacy'});await tick();tap(open(r)[0]);assert.deepEqual(urls(r),[url('privacy')]);
 }finally{r.finish();}
});
test('H5 type switch requires matching fresh native load; raw/native disagreement and old actions across type ABA cannot navigate',async()=>{
 const r=mount({type:'user'});try{
 await r.start();const first=open(r)[0];
 window.location.hash=hash('cancel');replay(handler(first));assert.deepEqual(urls(r),[]);
 r.dom.hash(hash('cancel'));await tick();denied(r);assert.match(text(r.tree),invalid);
 r.hooks.onLoad({type:'cancel'});await tick();const cancel=open(r)[0];assert.equal(text(cancel),'查看注销协议');
 r.hooks.onLoad({type:'user'});await tick();denied(r);
 r.dom.hash(hash('user'));await tick();const current=open(r)[0];assert.equal(text(current),'查看用户协议');assert.notEqual(lease(first),lease(current));
 replay(handler(first));replay(handler(cancel),native(lease(cancel)));replay(handler(current),native(lease(first)));assert.deepEqual(urls(r),[]);
 tap(current);assert.deepEqual(urls(r),[url('user')]);
 }finally{r.finish();}
});
for(const platform of ['MP-WEIXIN','APP-PLUS'])test('native '+platform+' type ABA and recycled datasets require exact current lease; stale keyed closures and missing dataset are denied',async()=>{
 const r=mount({platform,type:'supplier'});try{
 await r.start();const first=open(r)[0];
 r.hooks.onLoad({type:'payVip'});await tick();const pay=open(r)[0];assert.equal(text(pay),'查看会员服务协议');
 r.hooks.onLoad({type:'supplier'});await tick();const current=open(r)[0];assert.notEqual(lease(first),lease(current));
 replay(handler(first),native(lease(first)));replay(handler(pay),native(lease(pay)));replay(handler(current),native(lease(first)));replay(handler(current));
 assert.deepEqual(urls(r),[]);tap(current);assert.deepEqual(urls(r),[url('supplier')]);
 }finally{r.finish();}
});
for(const edge of ['same-uid-reauth','different-uid','actor-ABA','logout-login-ABA','route-ABA','empty-hash-ABA','document-ABA','hide-show','persisted-ABA','persisted-event-ABA'])test('typed legal entry '+edge+' retires captured old action and rejects previous dataset; only current exact type remains',async()=>{
 const r=mount({type:'payVip'});try{
 await r.start();const old=open(r)[0];let uid=11,token='synthetic-local-token';
 if(edge==='same-uid-reauth'){token='replacement';r.auth.setLogin(token,uid);}else if(edge==='different-uid'){token='replacement';uid=12;r.auth.setLogin(token,uid);}
 else if(edge==='actor-ABA'){r.auth.setLogin('middle',12);r.auth.setLogin(token,uid);}else if(edge==='logout-login-ABA'){r.auth.clear();r.auth.setLogin(token,uid);}
 else if(edge==='route-ABA'){r.dom.hash('#/pages/user/finance');r.dom.hash(hash('payVip'));}
 else if(edge==='empty-hash-ABA'){r.dom.hash('');r.dom.hash(hash('payVip'));}
 else if(edge==='document-ABA'){r.dom.hide();r.dom.hide(false);}else if(edge==='hide-show'){r.hooks.onHide();r.hooks.onShow();}
 else if(edge==='persisted-ABA'){r.storage.set('uni_uid',12);r.dom.w.fire('storage');r.storage.set('uni_uid',11);r.dom.w.fire('storage');}
 else {r.storage.set('uni_uid',12);r.storage.set('uni_uid',11);r.dom.w.fire('storage',{key:'uni_uid',oldValue:'11',newValue:'12'});r.dom.w.fire('storage',{key:'uni_uid',oldValue:'12',newValue:'11'});}
 await tick();assert.equal(r.auth.uid,uid);assert.equal(r.auth.token,token);const current=open(r)[0];assert.notEqual(lease(current),lease(old));
 replay(handler(old));replay(handler(current),native(lease(old)));assert.deepEqual(urls(r),[]);const writes=r.writes.length;tap(current);assert.deepEqual(urls(r),[url('payVip')]);assert.equal(r.writes.length,writes);
 }finally{r.finish();}
});
test('signed or guest stored actor contradiction immediately before tap blocks public view; no login or fallback',async()=>{
 for(const authenticated of [false,true]) {
 const r=mount({authenticated,type:'cancel'});try{await r.start();const old=open(r)[0];r.storage.set('uni_uid',12);
 replay(handler(old));assert.deepEqual(urls(r),[]);r.dom.w.fire('storage');await tick();denied(r);assert.match(text(r.tree),blocked);
 for(const raw of ['011','11\n',-1,2147483648]){r.storage.set('uni_uid',raw);r.dom.w.fire('storage');await tick();denied(r);}
 if(authenticated)r.storage.set('uni_uid',11);else r.storage.delete('uni_uid');
 r.storage.set('uni_token','bad token');r.dom.w.fire('storage');await tick();denied(r);
 if(authenticated)r.storage.set('uni_token','synthetic-local-token');else r.storage.delete('uni_token');
 r.dom.w.fire('focus');await tick();replay(handler(old));assert.deepEqual(urls(r),[]);tap(open(r)[0]);assert.deepEqual(urls(r),[url('cancel')]);assert.deepEqual(r.writes,[]);
 }finally{r.finish();}
 }
});
test('H5 hidden document, native onHide and unload fence actions immediately and unload irreversibly retires the page instance',async()=>{
 for(const platform of ['H5','MP-WEIXIN','APP-PLUS']){
 const r=mount({platform,type:'supplier'});try{
 await r.start();let old=open(r)[0];if(r.dom){document.visibilityState='hidden';tap(old);assert.deepEqual(urls(r),[]);r.dom.hide();await tick();denied(r);r.dom.hide(false);await tick();old=open(r)[0];}
 r.hooks.onHide();tap(old);assert.deepEqual(urls(r),[]);r.hooks.onShow();await tick();const prior=open(r)[0];
 r.hooks.onUnload();tap(prior);r.hooks.onLoad({type:'supplier'});r.hooks.onShow();await tick();denied(r);assert.deepEqual(urls(r),[]);
 }finally{r.finish();}
 }
});
test('guest-to-signed and signed-to-guest legal entry retain identical public view and retire prior actions without login or automatic navigation',async()=>{
 const r=mount({authenticated:false,type:'user'});try{await r.start();const old=open(r)[0];
 r.auth.setLogin('new',11);await tick();replay(handler(old));assert.deepEqual(urls(r),[]);const signed=open(r)[0];assert.notEqual(lease(old),lease(signed));
 r.auth.clear();await tick();replay(handler(signed));assert.deepEqual(urls(r),[]);assert.equal(login(r).length,0);const current=open(r)[0];assert.notEqual(lease(current),lease(signed));replay(handler(current),native(lease(signed)));assert.deepEqual(urls(r),[]);
 const writes=r.writes.length;tap(current);assert.deepEqual(urls(r),[url('user')]);assert.equal(r.writes.length,writes);
 }finally{r.finish();}
});
for(const authenticated of [false,true])test('current '+(authenticated?'signed':'guest')+' typed legal navigation failure allows only explicit same-type retry with current ticket',async()=>{
 const r=mount({authenticated,type:'cancel'});try{
 await r.start();const target=url('cancel'),old=open(r)[0];tap(old);tap(old);r.nav[0].fail();await tick();assert.match(text(r.tree),/页面未打开，请重试/u);
 tap(old);assert.deepEqual(urls(r),[target]);const next=open(r)[0];tap(next);r.nav[0].fail();await tick();tap(open(r)[0]);assert.deepEqual(urls(r),[target,target]);assert.deepEqual(r.writes,[]);
 r.nav[1].fail();await tick();tap(open(r)[0]);assert.deepEqual(urls(r),[target,target,target]);
 }finally{r.finish();}
});
test('late typed legal navigation failure from retired actor/type/route cannot unlock or repaint a new exact-type attempt',async()=>{
 const r=mount({type:'user'});try{
 await r.start();tap(open(r)[0]);r.auth.setLogin('replacement',12);r.dom.hash('#/pages/user/finance');r.dom.hash(hash('payVip'));r.hooks.onLoad({type:'payVip'});await tick();
 tap(open(r)[0]);r.nav[0].fail();await tick();assert.doesNotMatch(text(r.tree),/页面未打开/u);tap(open(r)[0]);assert.deepEqual(urls(r),[url('user'),url('payVip')]);
 r.nav[1].fail();await tick();assert.match(text(r.tree),/页面未打开，请重试/u);tap(open(r)[0]);assert.deepEqual(urls(r),[url('user'),url('payVip'),url('payVip')]);
 }finally{r.finish();}
});
test('native synchronous navigation throw on typed legal entry exposes same-type explicit local retry only, no fallback or new request',async()=>{
 let fail=true;const r=mount({platform:'APP-PLUS',type:'privacy',nav:()=>{if(fail){fail=false;throw Error('synthetic local navigation');}}});try{
 await r.start();tap(open(r)[0]);await tick();assert.match(text(r.tree),/页面未打开，请重试/u);assert.deepEqual(urls(r),[url('privacy')]);tap(open(r)[0]);assert.deepEqual(urls(r),[url('privacy'),url('privacy')]);assert.deepEqual(r.writes,[]);
 }finally{r.finish();}
});
