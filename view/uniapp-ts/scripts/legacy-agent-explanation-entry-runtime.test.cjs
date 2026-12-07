// Actual physical raw agent explanation entry SFC, Vue keyed closures, real Pinia and Uni
// lifecycle. All identities/options/navigation synthetic; no remote transport.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),vue=require('vue'),pinia=require('pinia');
const {runtime,tick}=require('./uni-store-runtime.cjs');
const root=path.resolve(__dirname,'..'),PAGE='/pages/users/user_distribution_info/index',CANONICAL='/pages/user/agentExplanation';
const hash=()=> '#'+PAGE;
function compile(file){
 const sfc=require('@vue/compiler-sfc'),dom=require('@vue/compiler-dom'),descriptor=sfc.parse(fs.readFileSync(file,'utf8'),{filename:file}).descriptor;
 return new Function('Vue',dom.compile(descriptor.template.content,{mode:'function',prefixIdentifiers:true,cacheHandlers:true,bindingMetadata:sfc.compileScript(descriptor,{id:'agent-explanation-entry-mounted'}).bindings,
 isCustomElement:tag=>['view','text','image','picker','input','scroll-view','swiper','swiper-item','navigator'].includes(tag)}).code)(vue);
}
function nodes(n,predicate){const result=[];function visit(v){if(predicate(v))result.push(v);for(const c of v.children??[])visit(c);}visit(n);return result;}
const css=(r,cls)=>nodes(r.tree,n=>String(n.props?.class??'').split(' ').includes(cls)),text=n=>n?.tag==='#comment'?'':(n?.text??'')+(n?.children??[]).map(text).join('');
const login=r=>css(r,'agent-explanation-entry-login'),open=r=>css(r,'agent-explanation-entry-view'),lease=n=>n.props['data-agent-explanation-lease'];
function handler(n){assert.ok(n?.props?.onTap,'missing actual host tap');return n.props.onTap;}
function replay(h,e={stopPropagation(){}}){for(const fn of Array.isArray(h)?h:[h])fn(e);}
const tap=n=>replay(handler(n)),native=key=>({currentTarget:{dataset:{agentExplanationLease:key}},stopPropagation(){}});
const urls=r=>r.nav.map(n=>n.url),denied=r=>{assert.deepEqual(login(r),[]);assert.deepEqual(open(r),[]);};
const invalid=/分销说明入口无效/u,blocked=/登录状态待核对，请重新进入/u,publicState=/访客也可查看。此入口不申请成为分销员，不涉及付款或提现/u;
function browser(value=hash()){
 const desc={window:Object.getOwnPropertyDescriptor(globalThis,'window'),document:Object.getOwnPropertyDescriptor(globalThis,'document')};
 const listeners=()=>{const m=new Map();return{m,add:(n,fn)=>{if(!m.has(n))m.set(n,new Set());m.get(n).add(fn);},remove:(n,fn)=>{const g=m.get(n);g?.delete(fn);if(!g?.size)m.delete(n);},fire:(n,...args)=>{for(const fn of [...(m.get(n)??[])])fn(...args);}}};
 const w=listeners(),d=listeners();Object.defineProperty(globalThis,'window',{configurable:true,value:{location:{hash:value},addEventListener:w.add,removeEventListener:w.remove}});
 Object.defineProperty(globalThis,'document',{configurable:true,value:{visibilityState:'visible',documentElement:{style:{setProperty(){}}},addEventListener:d.add,removeEventListener:d.remove}});
 return{w,d,hash(value){window.location.hash=value;w.fire('hashchange');},hide(value=true){document.visibilityState=value?'hidden':'visible';d.fire('visibilitychange');},
 restore(){for(const [k,v] of Object.entries(desc)){if(v)Object.defineProperty(globalThis,k,v);else delete globalThis[k];}}};
}
function mount(options={}){
 const platform=options.platform??'H5',storage=options.storage??new Map(),dom=platform==='H5'?browser(options.rawHash??hash()):null;
 const io=[],writes=[],providers=[],nav=[],toasts=[];
 const r=runtime({component:'components/diy/DiyLiveBroadcastCard.vue',platform,authenticated:options.authenticated??true,storage,send:()=>{assert.fail('No network in agent-explanation launcher');}});
 const set=r.uni.setStorageSync,remove=r.uni.removeStorageSync;r.uni.setStorageSync=(k,v)=>{writes.push({k,v});return set(k,v);};r.uni.removeStorageSync=k=>{writes.push({k});return remove(k);};
 r.uni.request=call=>{io.push(call);assert.fail('Agent explanation entry must not call any private or public transport');};
 for(const name of ['requestPayment','getProvider','login','getLocation','requestSubscribeMessage','navigateToMiniProgram','share','openSetting','getUserInfo','setClipboardData','previewImage','chooseImage','openLocation','saveImageToPhotosAlbum','uploadFile','showModal','makePhoneCall','createVideoContext','createInnerAudioContext','openDocument','reLaunch','redirectTo','switchTab'])r.uni[name]=(...args)=>{providers.push({name,args});assert.fail('Agent explanation entry must not call '+name);};
 r.uni.navigateTo=opts=>{nav.push(opts);options.nav?.(opts,r);};r.uni.showToast=o=>toasts.push(o);
 const componentFile=path.join(root,'src/pages/users/user_distribution_info/index.vue'),theme=path.join(root,'src/components/ThemePage.vue');r.load(theme).default.render=compile(theme);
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
  for(const n of nav){assert.equal(n.url,CANONICAL);assert.deepEqual(Object.keys(n).sort(),['fail','url']);}
  assert.ok(writes.every(w=>['uni_token','uni_uid'].includes(w.k)),JSON.stringify(writes));assert.ok([...storage.keys()].every(k=>['uni_token','uni_uid'].includes(k)));
 }finally{unmount();r.stop();if(dom){assert.equal(dom.w.m.size,0);assert.equal(dom.d.m.size,0);dom.restore();}}}
 };
}
test('actual legacy agent explanation raw registration adds only one physical route before canonical preserving prior167 and managed canonical public target',()=>{
 const r=mount({authenticated:false});try{
 const manifest=JSON.parse(fs.readFileSync(path.join(root,'src/pages.json'),'utf8')),routes=manifest.pages.map(p=>'/'+p.path),nav=r.load(path.join(root,'src/config/navigation.ts'));
 assert.equal(routes.length,181);assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/extension/news_list/index'))).digest('hex'),'eccc14374294f9e732deece10433ff48c96f4b2edc91eef29e7b96f74de18f20');assert.equal(routes[routes.indexOf('/pages/extension/news_list/index')+1],'/pages/article/list');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'b7e0e33d3cb011ab503f151e16648e2303d5fe3ac595b2341052926b36777cb7');assert.equal(routes[routes.indexOf('/pages/users/promoter_rank/index')+1],'/pages/user/promoterRank');assert.equal(routes[routes.indexOf('/pages/users/commission_rank/index')+1],'/pages/user/commissionRank');assert.equal(routes[routes.indexOf('/pages/users/user_return_list/index')+1],'/pages/order/refundList');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'086c5537aae33ba8c1bf8f1d9232ce1fafbc59643185cc9bd61f2b0df0854723');assert.equal(routes[routes.indexOf('/pages/users/user_spread_money/index')+1],'/pages/user/distributionLedgers');assert.equal(routes[routes.indexOf('/pages/users/promoter-list/index')+1],'/pages/user/promoterPeople');assert.equal(routes[routes.indexOf('/pages/users/promoter-order/index')+1],'/pages/user/promoterOrders');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'a9ad924a15e7eeec157776e059d805113242764085b03e8ad5b10dd1512d0596');assert.equal(routes[routes.indexOf('/pages/users/user_sgin_list/index')+1],'/pages/user/signRecords');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'2ed1ca39a5abc1c3ebaa22bdd5a74aa78747545b044a2215af1fae0f6b953ea9');assert.equal(routes[routes.indexOf('/pages/users/user_integral_detail/index')+1],'/pages/user/integralLogs');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'b6a59e92ce1088a04dc812cea3d641087169bee64d957624a043dd2e93793a95');assert.equal(routes[routes.indexOf('/pages/annex/vip_paid_rights/index')+1],'/pages/user/vipRights');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'1e02fdcac61d29be2d32f7b7818c42ea3e72185bac900c1de5d0742dcc3277d8');assert.equal(routes[routes.indexOf('/pages/annex/record_list/index')+1],'/pages/user/spendingRecords');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'1bde66b4bb9a3da9fd3fc975b66cdc62ef208ad7db4607cf868b79eb7e5a46b2');assert.equal(routes[routes.indexOf('/pages/users/privacy/index')+1],'/pages/user/legalContent');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'61e8c701e6b6ce5949b84209d4db2d655b41dea04ee9f1dfb71af6825d537497');assert.equal(routes[routes.indexOf('/pages/users/user_agreement_list/index')+1],'/pages/user/agreements');assert.equal(new Set(routes).size,181);assert.equal(routes[routes.indexOf(PAGE)+1],CANONICAL);assert.equal(manifest.pages.find(p=>'/'+p.path===PAGE).style.navigationBarTitleText,'分销说明');
 assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!==PAGE&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'8f3d249e6f963d4b45619248d53711541eb297e97e177804e386d108be1d0306');
 assert.deepEqual(nav.LEGACY_ROUTE_RULES[PAGE],{target:CANONICAL,coverage:'candidate_covered'});
 assert.equal(nav.resolveRegisteredPageRoute(PAGE),CANONICAL);assert.equal(nav.resolveRegisteredPageRoute(CANONICAL),CANONICAL);assert.equal(nav.resolveRegisteredPageRoute(PAGE,'from=menu'),CANONICAL+'?from=menu');
 assert.deepEqual(urls(r),[]);assert.deepEqual(r.io,[]);
 }finally{r.finish();}
});
for(const platform of ['H5','MP-WEIXIN','APP-PLUS'])test('guest '+platform+' raw agent explanation entry shows only explicit public view, no login, data read or automatic navigation',async()=>{
 const r=mount({authenticated:false,platform});try{await r.start();assert.match(text(r.tree),publicState);assert.equal(login(r).length,0);assert.equal(open(r).length,1);assert.deepEqual(urls(r),[]);
 const n=open(r)[0];assert.match(text(n),/查看分销说明/u);replay(handler(n),native('foreign'));assert.deepEqual(urls(r),[]);tap(n);tap(n);assert.deepEqual(urls(r),[CANONICAL]);assert.deepEqual(r.writes,[]);}finally{r.finish();}
});
for(const platform of ['H5','MP-WEIXIN','APP-PLUS'])test('actual '+platform+' signed raw agent explanation entry only explicit current canonical navigation, no promotion application, payment, payout or media operation',async()=>{
 const r=mount({platform});try{await r.start();assert.match(text(r.tree),publicState);assert.equal(open(r).length,1);assert.equal(login(r).length,0);assert.deepEqual(urls(r),[]);
 const n=open(r)[0];assert.match(text(n),/查看分销说明/u);replay(handler(n),native(lease(n)));tap(n);assert.deepEqual(urls(r),[CANONICAL]);assert.deepEqual(r.writes,[]);}finally{r.finish();}
});
test('native absent/null/empty no-query accepted, malformed or extra own options fail closed',async()=>{
 const r=mount({platform:'MP-WEIXIN'});try{
  for(const o of [undefined,null,{},Object.create(null)]){r.hooks.onLoad(o);r.hooks.onShow();await tick();assert.equal(open(r).length,1);assert.deepEqual(urls(r),[]);}
  for(const o of [{uid:11},{from:'menu'},{clause:'1'},{type:'0'},{id:'11'},{page:'1'},{limit:'20'},{returnUrl:CANONICAL},{'uid[]':['11']},{a:undefined},[],new Date(),{[Symbol('extra')]:true},Object.create({uid:11}),'',1]){
   r.hooks.onLoad(o);r.hooks.onShow();await tick();denied(r);assert.match(text(r.tree),invalid);assert.deepEqual(urls(r),[]);
  }
  r.hooks.onLoad({});await tick();tap(open(r)[0]);assert.deepEqual(urls(r),[CANONICAL]);
 }finally{r.finish();}
});
test('every H5 raw query including dangling question mark fails closed even if native parser reports empty options',async()=>{
 const r=mount();try{await r.start();const old=handler(open(r)[0]);
 for(const raw of ['','from=menu','clause=1','uid=11','id=11','page=1','limit=20','type=0','uid=11&uid=12','uid[]=11','%75id=11','x=%00','x=','redirect='+CANONICAL,'#extra','x=\n']){
  window.location.hash='#'+PAGE+'?'+raw;replay(old);assert.deepEqual(urls(r),[]);r.dom.hash(window.location.hash);await tick();denied(r);assert.match(text(r.tree),invalid,raw);
 }
 r.dom.hash(hash());await tick();replay(old);assert.deepEqual(urls(r),[]);tap(open(r)[0]);assert.deepEqual(urls(r),[CANONICAL]);
 }finally{r.finish();}
});
test('raw no-query H5 and contradictory native options fail closed through route ABA until fresh valid native onLoad',async()=>{
 const r=mount();try{await r.start({uid:'11'});denied(r);assert.match(text(r.tree),invalid);
 r.dom.hash('#/pages/user/finance');r.dom.hash(hash());await tick();denied(r);assert.match(text(r.tree),invalid);
 r.hooks.onLoad({});await tick();tap(open(r)[0]);assert.deepEqual(urls(r),[CANONICAL]);
 }finally{r.finish();}
});
test('guest invalid raw query cannot route to login or canonical fallback',async()=>{
 const r=mount({authenticated:false,rawHash:'#'+PAGE+'?uid=11'});try{await r.start();denied(r);assert.match(text(r.tree),invalid);assert.deepEqual(urls(r),[]);
 r.dom.hash(hash());await tick();assert.equal(login(r).length,0);assert.equal(open(r).length,1);tap(open(r)[0]);assert.deepEqual(urls(r),[CANONICAL]);}finally{r.finish();}
});
test('H5 raw route must be actual old physical path: empty/unrelated/canonical/encoded path inactive and stale action denied',async()=>{
 const r=mount();try{await r.start();const old=handler(open(r)[0]);
 for(const raw of ['','#'+CANONICAL,'#/pages/user/finance','#'+PAGE+'/extra','#/pages/users/%75ser_distribution_info/index']){window.location.hash=raw;replay(old);assert.deepEqual(urls(r),[]);r.dom.hash(raw);await tick();denied(r);}
 r.dom.hash(hash());await tick();replay(old);assert.deepEqual(urls(r),[]);tap(open(r)[0]);assert.deepEqual(urls(r),[CANONICAL]);}finally{r.finish();}
});
for(const platform of ['H5','MP-WEIXIN'])test('agent explanation '+platform+' onShow before valid native onLoad cannot navigate; fresh exact load only',async()=>{
 const r=mount({platform});try{r.hooks.onShow();await tick();denied(r);assert.deepEqual(urls(r),[]);r.hooks.onLoad({});await tick();tap(open(r)[0]);assert.deepEqual(urls(r),[CANONICAL]);}finally{r.finish();}
});
test('agent explanation raw no-query ABA denies old no-dataset action and current native recycled dataset',async()=>{
 const r=mount();try{await r.start();const old=open(r)[0];r.dom.hash('#'+PAGE+'?uid=11');r.dom.hash(hash());await tick();const current=open(r)[0];assert.notEqual(lease(old),lease(current));replay(handler(old));replay(handler(current),native(lease(old)));assert.deepEqual(urls(r),[]);replay(handler(current),native(lease(current)));assert.deepEqual(urls(r),[CANONICAL]);}finally{r.finish();}
});
for(const edge of ['same-uid-reauth','different-uid','actor-ABA','logout-login-ABA','route-ABA','empty-hash-ABA','document-ABA','hide-show','persisted-ABA'])test('legacy agent explanation '+edge+' retires captured old action without dataset and admits only fresh current action',async()=>{
 const r=mount();try{await r.start();const old=open(r)[0];let uid=11,token='synthetic-local-token';
 if(edge==='same-uid-reauth'){token='replacement';r.auth.setLogin(token,uid);}else if(edge==='different-uid'){token='replacement';uid=12;r.auth.setLogin(token,uid);}
 else if(edge==='actor-ABA'){r.auth.setLogin('middle',12);r.auth.setLogin(token,uid);}else if(edge==='logout-login-ABA'){r.auth.clear();r.auth.setLogin(token,uid);}
 else if(edge==='route-ABA'){r.dom.hash('#/pages/user/finance');r.dom.hash(hash());}
 else if(edge==='empty-hash-ABA'){r.dom.hash('');r.dom.hash(hash());}
 else if(edge==='document-ABA'){r.dom.hide();r.dom.hide(false);}else if(edge==='hide-show'){r.hooks.onHide();r.hooks.onShow();}
 else {r.storage.set('uni_uid',12);r.dom.w.fire('storage');r.storage.set('uni_uid',11);r.dom.w.fire('storage');}
 await tick();assert.equal(r.auth.uid,uid);assert.equal(r.auth.token,token);const current=open(r)[0];assert.notEqual(lease(current),lease(old));replay(handler(old));replay(handler(current),native(lease(old)));assert.deepEqual(urls(r),[]);tap(current);assert.deepEqual(urls(r),[CANONICAL]);
 }finally{r.finish();}
});
test('agent explanation stored actor contradiction immediately before tap blocks signed action rather than using guest public view fallback',async()=>{
 const r=mount();try{await r.start();const old=handler(open(r)[0]);r.storage.set('uni_uid',12);replay(old);assert.deepEqual(urls(r),[]);r.dom.w.fire('storage');await tick();denied(r);assert.match(text(r.tree),blocked);
 for(const raw of ['011','11\n',-1,2147483648]){r.storage.set('uni_uid',raw);r.dom.w.fire('storage');await tick();denied(r);}
 r.storage.set('uni_uid',11);r.storage.set('uni_token','bad token');r.dom.w.fire('storage');await tick();denied(r);
 r.storage.set('uni_token','synthetic-local-token');r.dom.w.fire('storage');await tick();replay(old);assert.deepEqual(urls(r),[]);tap(open(r)[0]);assert.deepEqual(urls(r),[CANONICAL]);}finally{r.finish();}
});
test('agent explanation document hidden or onHide blocks queued action immediately; unload irreversibly retires this page instance',async()=>{
 const r=mount();try{await r.start();let old=handler(open(r)[0]);document.visibilityState='hidden';replay(old);assert.deepEqual(urls(r),[]);r.dom.hide();await tick();denied(r);r.dom.hide(false);await tick();old=handler(open(r)[0]);
 r.hooks.onHide();replay(old);assert.deepEqual(urls(r),[]);r.hooks.onShow();await tick();const prior=handler(open(r)[0]);r.hooks.onUnload();replay(prior);r.hooks.onShow();await tick();denied(r);assert.deepEqual(urls(r),[]);}finally{r.finish();}
});
test('guest-to-signed and signed-to-guest agent explanation same public view still retires old action without auto login or navigation',async()=>{
 const r=mount({authenticated:false});try{await r.start();const old=open(r)[0];r.auth.setLogin('new',11);await tick();replay(handler(old));assert.deepEqual(urls(r),[]);const signed=open(r)[0];assert.notEqual(lease(old),lease(signed));
 r.auth.clear();await tick();replay(handler(signed));assert.deepEqual(urls(r),[]);assert.equal(login(r).length,0);const current=open(r)[0];assert.notEqual(lease(current),lease(signed));replay(handler(current),native(lease(signed)));assert.deepEqual(urls(r),[]);tap(current);assert.deepEqual(urls(r),[CANONICAL]);}finally{r.finish();}
});
for(const authenticated of [false,true])test('current '+(authenticated?'signed':'guest')+' agent explanation entry navigation failure allows explicit same context retry only',async()=>{
 const r=mount({authenticated});try{await r.start();const items=()=>open(r),target=CANONICAL,old=handler(items()[0]);replay(old);r.nav[0].fail();await tick();assert.match(text(r.tree),/页面未打开，请重试/u);replay(old);assert.deepEqual(urls(r),[target]);tap(items()[0]);r.nav[0].fail();await tick();tap(items()[0]);assert.deepEqual(urls(r),[target,target]);}finally{r.finish();}
});
test('late agent explanation navigation failure from retired actor or route cannot unlock or repaint fresh attempt',async()=>{
 const r=mount();try{await r.start();tap(open(r)[0]);r.auth.setLogin('replacement',12);r.dom.hash('#/pages/user/finance');r.dom.hash(hash());await tick();tap(open(r)[0]);r.nav[0].fail();await tick();assert.doesNotMatch(text(r.tree),/页面未打开/u);tap(open(r)[0]);assert.deepEqual(urls(r),[CANONICAL,CANONICAL]);}finally{r.finish();}
});
test('native throw in explicit agent explanation navigation is local retry only, no auto fallback or data request',async()=>{
 let fail=true;const r=mount({nav:()=>{if(fail){fail=false;throw Error('synthetic local navigation');}}});try{await r.start();tap(open(r)[0]);await tick();assert.match(text(r.tree),/页面未打开，请重试/u);assert.deepEqual(urls(r),[CANONICAL]);tap(open(r)[0]);assert.deepEqual(urls(r),[CANONICAL,CANONICAL]);}finally{r.finish();}
});

test('public agent explanation nevertheless blocks contradictory guest persisted tuple until exact coherent guest return',async()=>{
 const r=mount({authenticated:false});try{await r.start();const old=open(r)[0];r.storage.set('uni_uid',11);replay(handler(old));assert.deepEqual(urls(r),[]);r.dom.w.fire('storage');await tick();denied(r);assert.match(text(r.tree),blocked);
 r.storage.delete('uni_uid');r.dom.w.fire('storage');await tick();const current=open(r)[0];assert.notEqual(lease(current),lease(old));replay(handler(old));assert.deepEqual(urls(r),[]);tap(current);assert.deepEqual(urls(r),[CANONICAL]);
 }finally{r.finish();}
});
