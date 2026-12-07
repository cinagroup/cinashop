// Actual physical raw bill-entry SFC, Vue keyed closures, real Pinia and Uni
// lifecycle. All identities/options/navigation synthetic; no remote transport.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),vue=require('vue'),pinia=require('pinia');
const {runtime,tick}=require('./uni-store-runtime.cjs');
const root=path.resolve(__dirname,'..'),PAGE='/pages/users/user_bill/index',HISTORY='/pages/user/balanceLogs',LOGIN='/pages/auth/login';
const query=(direction='2')=>direction===''?{}:{type:direction};
const hash=(direction='2')=>'#'+PAGE+(direction===''?'':'?type='+direction);
const destination=direction=>HISTORY+(direction===''?'':'?type='+direction);
function compile(file){
 const sfc=require('@vue/compiler-sfc'),dom=require('@vue/compiler-dom'),descriptor=sfc.parse(fs.readFileSync(file,'utf8'),{filename:file}).descriptor;
 return new Function('Vue',dom.compile(descriptor.template.content,{mode:'function',prefixIdentifiers:true,cacheHandlers:true,bindingMetadata:sfc.compileScript(descriptor,{id:'wallet-bill-entry-mounted'}).bindings,
 isCustomElement:tag=>['view','text','image','picker','input','scroll-view','swiper','swiper-item','navigator'].includes(tag)}).code)(vue);
}
function nodes(n,predicate){const result=[];function visit(v){if(predicate(v))result.push(v);for(const c of v.children??[])visit(c);}visit(n);return result;}
const css=(r,cls)=>nodes(r.tree,n=>String(n.props?.class??'').split(' ').includes(cls)),text=n=>n?.tag==='#comment'?'':(n?.text??'')+(n?.children??[]).map(text).join('');
const login=r=>css(r,'wallet-bill-entry-login'),open=r=>css(r,'wallet-bill-entry-view'),lease=n=>n.props['data-wallet-bill-lease'];
function handler(n){assert.ok(n?.props?.onTap,'missing actual host tap');return n.props.onTap;}
function replay(h,e={stopPropagation(){}}){for(const fn of Array.isArray(h)?h:[h])fn(e);}
const tap=n=>replay(handler(n)),native=key=>({currentTarget:{dataset:{walletBillLease:key}},stopPropagation(){}});
const urls=r=>r.nav.map(n=>n.url),denied=r=>{assert.deepEqual(login(r),[]);assert.deepEqual(open(r),[]);};
const invalid=/余额明细入口无效/u,blocked=/登录状态待核对，请重新进入/u,signed=/不是单笔实付充值或退款详情/u;
function browser(value=hash()){
 const desc={window:Object.getOwnPropertyDescriptor(globalThis,'window'),document:Object.getOwnPropertyDescriptor(globalThis,'document')};
 const listeners=()=>{const m=new Map();return{m,add:(n,fn)=>{if(!m.has(n))m.set(n,new Set());m.get(n).add(fn);},remove:(n,fn)=>{const g=m.get(n);g?.delete(fn);if(!g?.size)m.delete(n);},fire:(n,...args)=>{for(const fn of [...(m.get(n)??[])])fn(...args);}}};
 const w=listeners(),d=listeners();Object.defineProperty(globalThis,'window',{configurable:true,value:{location:{hash:value},addEventListener:w.add,removeEventListener:w.remove}});
 Object.defineProperty(globalThis,'document',{configurable:true,value:{visibilityState:'visible',documentElement:{style:{setProperty(){}}},addEventListener:d.add,removeEventListener:d.remove}});
 return{w,d,hash(value){window.location.hash=value;w.fire('hashchange');},hide(value=true){document.visibilityState=value?'hidden':'visible';d.fire('visibilitychange');},
 restore(){for(const [k,v] of Object.entries(desc)){if(v)Object.defineProperty(globalThis,k,v);else delete globalThis[k];}}};
}
function mount(options={}){
 const platform=options.platform??'H5',storage=options.storage??new Map(),dom=platform==='H5'?browser(options.rawHash??hash(options.direction)):null;
 const io=[],writes=[],providers=[],nav=[],toasts=[];
 const r=runtime({component:'components/diy/DiyLiveBroadcastCard.vue',platform,authenticated:options.authenticated??true,storage,send:()=>{assert.fail('No network in bill notice launcher');}});
 const set=r.uni.setStorageSync,remove=r.uni.removeStorageSync;r.uni.setStorageSync=(k,v)=>{writes.push({k,v});return set(k,v);};r.uni.removeStorageSync=k=>{writes.push({k});return remove(k);};
 r.uni.request=call=>{io.push(call);assert.fail('Bill entry must not call any private or public transport');};
 for(const name of ['requestPayment','getProvider','login','getLocation','requestSubscribeMessage','navigateToMiniProgram','share','openSetting','getUserInfo','setClipboardData','previewImage','chooseImage','openLocation','saveImageToPhotosAlbum','uploadFile','showModal','reLaunch','redirectTo','switchTab'])r.uni[name]=(...args)=>{providers.push({name,args});assert.fail('Bill entry must not call '+name);};
 r.uni.navigateTo=opts=>{nav.push(opts);options.nav?.(opts,r);};r.uni.showToast=o=>toasts.push(o);
 const componentFile=path.join(root,'src/pages/users/user_bill/index.vue'),theme=path.join(root,'src/components/ThemePage.vue');r.load(theme).default.render=compile(theme);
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
 return{...r,tree,dom,io,writes,providers,nav,toasts,unmount,async start(optionsValue=query(options.direction)){await r.start(optionsValue);},
 finish(){try{
  assert.deepEqual(warnings,[]);assert.deepEqual(errors.map(String),[]);assert.deepEqual(providers,[]);assert.deepEqual(toasts,[]);assert.deepEqual(r.calls,[]);assert.deepEqual(io,[]);
  for(const n of nav){assert.ok([LOGIN,HISTORY,...['0','1','2'].map(destination)].includes(n.url),n.url);assert.deepEqual(Object.keys(n).sort(),['fail','url']);}
  assert.ok(writes.every(w=>['uni_token','uni_uid'].includes(w.k)),JSON.stringify(writes));assert.ok([...storage.keys()].every(k=>['uni_token','uni_uid'].includes(k)));
 }finally{unmount();r.stop();if(dom){assert.equal(dom.w.m.size,0);assert.equal(dom.d.m.size,0);dom.restore();}}}
 };
}
test('actual legacy bill raw registration adds exactly one physical route before canonical, preserving prior164 and existing managed canonical alias',()=>{
 const r=mount({authenticated:false});try{
 const manifest=JSON.parse(fs.readFileSync(path.join(root,'src/pages.json'),'utf8')),routes=manifest.pages.map(p=>'/'+p.path),nav=r.load(path.join(root,'src/config/navigation.ts'));
 assert.equal(routes.length,181);assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/extension/news_list/index'))).digest('hex'),'eccc14374294f9e732deece10433ff48c96f4b2edc91eef29e7b96f74de18f20');assert.equal(routes[routes.indexOf('/pages/extension/news_list/index')+1],'/pages/article/list');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'b7e0e33d3cb011ab503f151e16648e2303d5fe3ac595b2341052926b36777cb7');assert.equal(routes[routes.indexOf('/pages/users/promoter_rank/index')+1],'/pages/user/promoterRank');assert.equal(routes[routes.indexOf('/pages/users/commission_rank/index')+1],'/pages/user/commissionRank');assert.equal(routes[routes.indexOf('/pages/users/user_return_list/index')+1],'/pages/order/refundList');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'086c5537aae33ba8c1bf8f1d9232ce1fafbc59643185cc9bd61f2b0df0854723');assert.equal(routes[routes.indexOf('/pages/users/user_spread_money/index')+1],'/pages/user/distributionLedgers');assert.equal(routes[routes.indexOf('/pages/users/promoter-list/index')+1],'/pages/user/promoterPeople');assert.equal(routes[routes.indexOf('/pages/users/promoter-order/index')+1],'/pages/user/promoterOrders');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'a9ad924a15e7eeec157776e059d805113242764085b03e8ad5b10dd1512d0596');assert.equal(routes[routes.indexOf('/pages/users/user_sgin_list/index')+1],'/pages/user/signRecords');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'2ed1ca39a5abc1c3ebaa22bdd5a74aa78747545b044a2215af1fae0f6b953ea9');assert.equal(routes[routes.indexOf('/pages/users/user_integral_detail/index')+1],'/pages/user/integralLogs');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'b6a59e92ce1088a04dc812cea3d641087169bee64d957624a043dd2e93793a95');assert.equal(routes[routes.indexOf('/pages/annex/vip_paid_rights/index')+1],'/pages/user/vipRights');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'1e02fdcac61d29be2d32f7b7818c42ea3e72185bac900c1de5d0742dcc3277d8');assert.equal(routes[routes.indexOf('/pages/annex/record_list/index')+1],'/pages/user/spendingRecords');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'1bde66b4bb9a3da9fd3fc975b66cdc62ef208ad7db4607cf868b79eb7e5a46b2');assert.equal(routes[routes.indexOf('/pages/users/privacy/index')+1],'/pages/user/legalContent');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'61e8c701e6b6ce5949b84209d4db2d655b41dea04ee9f1dfb71af6825d537497');assert.equal(routes[routes.indexOf('/pages/users/user_agreement_list/index')+1],'/pages/user/agreements');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'8f3d249e6f963d4b45619248d53711541eb297e97e177804e386d108be1d0306');assert.equal(routes[routes.indexOf('/pages/users/user_distribution_info/index')+1],'/pages/user/agentExplanation');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'159acf87633bbd58fac68d3ae6dd03ea7e33a8c48190d96fd25d4ad9178039af');assert.equal(routes[routes.indexOf('/pages/annex/vip_clause/index')+1],'/pages/user/memberClause');assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!=='/pages/users/user_vip_areer/index'&&p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'38537f16975c306c9e0ce71b68f97b7c6bc74fedd710f44996f9ff95e39a7ac3');assert.equal(routes[routes.indexOf('/pages/users/user_vip_areer/index')+1],'/pages/user/growthRecords');assert.equal(new Set(routes).size,181);assert.equal(routes[routes.indexOf(PAGE)+1],HISTORY);assert.equal(manifest.pages.find(p=>'/'+p.path===PAGE).style.navigationBarTitleText,'余额明细');
 assert.equal(crypto.createHash('sha256').update(JSON.stringify(routes.filter(p=>p!==PAGE&&p!=='/pages/users/user_vip_areer/index'&&p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'&&p!=='/pages/extension/news_list/index'))).digest('hex'),'a5c821886e97d0b76d57eeaf98c63d789102fc6153795b85a1c1ff41567dcd71');
 assert.deepEqual(nav.LEGACY_ROUTE_RULES[PAGE],{target:HISTORY,coverage:'candidate_covered'});
 for(const route of [PAGE,HISTORY]){
  assert.equal(nav.resolveRegisteredPageRoute(route),HISTORY);
  for(const direction of ['0','1','2'])assert.equal(nav.resolveRegisteredPageRoute(route,'type='+direction),destination(direction));
  for(const q of ['type=','type=01','type=2&uid=11','type=2&type=1','type[]=2','type=%32','type=2\n','type=3','Type=2','uid=11'])assert.equal(nav.resolveRegisteredPageRoute(route,q),'',q);
 }
 assert.deepEqual(r.io,[]);assert.deepEqual(urls(r),[]);
 }finally{r.finish();}
});
test('guest raw recharge notice shows only explicit login and never reads or automatically opens a ledger',async()=>{
 const r=mount({authenticated:false});try{await r.start();assert.match(text(r.tree),/登录后查看本人的余额明细/u);assert.equal(login(r).length,1);assert.equal(open(r).length,0);assert.deepEqual(urls(r),[]);
 const n=login(r)[0];replay(handler(n),native('foreign'));assert.deepEqual(urls(r),[]);tap(n);tap(n);assert.deepEqual(urls(r),[LOGIN]);assert.deepEqual(r.writes,[]);}finally{r.finish();}
});
for(const direction of ['','0','1','2'])test('actual signed H5 raw bill '+(direction===''?'no query':'type='+direction)+' only explicit canonical same direction, no data read or single receipt',async()=>{
 const r=mount({direction});try{await r.start();assert.match(text(r.tree),signed);assert.equal(open(r).length,1);assert.equal(login(r).length,0);assert.deepEqual(urls(r),[]);
 const n=open(r)[0];assert.match(text(n),new RegExp(direction==='2'?'查看充值/入账明细':direction==='1'?'查看消费/支出明细':'查看全部余额明细','u'));replay(handler(n),native(lease(n)));tap(n);assert.deepEqual(urls(r),[destination(direction)]);assert.deepEqual(r.writes,[]);}finally{r.finish();}
});
for(const platform of ['MP-WEIXIN','APP-PLUS'])for(const direction of ['','0','1','2'])test('actual '+platform+' native bill '+(direction===''?'no query':'type='+direction)+' preserves explicit current same direction without transport',async()=>{
 const r=mount({platform,direction});try{await r.start();assert.match(text(r.tree),signed);assert.deepEqual(urls(r),[]);tap(open(r)[0]);assert.deepEqual(urls(r),[destination(direction)]);assert.deepEqual(r.writes,[]);}finally{r.finish();}
});
test('native absent/null/empty valid no query; rejects every malformed extra, numerical or array direction',async()=>{
 const r=mount({platform:'MP-WEIXIN',direction:''});try{
  for(const o of [undefined,null,{},Object.create(null)]){r.hooks.onLoad(o);r.hooks.onShow();await tick();assert.equal(open(r).length,1);assert.deepEqual(urls(r),[]);}
  for(const o of [{type:2},{type:0},{type:null},{type:''},{type:'02'},{type:'3'},{type:['2']},{type:'2',uid:'11'},{'type[]':'2'},{type:'%32'},{type:'2\n'},[],new Date(),{[Symbol('extra')]:true}]){
   r.hooks.onLoad(o);r.hooks.onShow();await tick();denied(r);assert.match(text(r.tree),invalid);assert.deepEqual(urls(r),[]);
  }
  r.hooks.onLoad(query('2'));await tick();tap(open(r)[0]);assert.deepEqual(urls(r),[destination('2')]);
 }finally{r.finish();}
});
test('raw H5 malformed query and contradictory native options fail closed, including dangling question mark',async()=>{
 const r=mount();try{
  await r.start(query('1'));denied(r);assert.match(text(r.tree),invalid);
  for(const raw of ['','type=','type=02','type=3','type=2&uid=11','type=2&type=2','type=2&type=1','type[]=2','type=%32','type=2\n','Type=2','uid=11','type=2#extra']){
   r.dom.hash('#'+PAGE+'?'+raw);await tick();denied(r);assert.match(text(r.tree),invalid,raw);assert.deepEqual(urls(r),[]);
  }
  r.dom.hash(hash());await tick();denied(r);r.hooks.onLoad(query());await tick();tap(open(r)[0]);assert.deepEqual(urls(r),[destination('2')]);
 }finally{r.finish();}
});
test('H5 raw no-query and explicit type0 are different exact scopes; contradictory options never silently override',async()=>{
 const r=mount({direction:''});try{await r.start(query('0'));denied(r);assert.match(text(r.tree),invalid);r.hooks.onLoad({});await tick();const old=handler(open(r)[0]);r.dom.hash(hash('0'));await tick();replay(old);assert.deepEqual(urls(r),[]);tap(open(r)[0]);assert.deepEqual(urls(r),[destination('0')]);}finally{r.finish();}
});
test('H5 raw route must be actual old physical path; empty/unrelated or canonical hash inactive before native action',async()=>{
 const r=mount();try{await r.start();const old=handler(open(r)[0]);
 for(const raw of ['','#'+HISTORY+'?type=2','#/pages/user/wallet','#'+PAGE+'/extra?type=2']){window.location.hash=raw;replay(old);assert.deepEqual(urls(r),[]);r.dom.hash(raw);await tick();denied(r);}
 r.dom.hash(hash());await tick();const current=open(r)[0];assert.equal(open(r).length,1);replay(old);assert.deepEqual(urls(r),[]);tap(current);assert.deepEqual(urls(r),[destination('2')]);}finally{r.finish();}
});
test('onShow before validated native onLoad remains inactive and cannot navigate',async()=>{
 const r=mount({platform:'MP-WEIXIN'});try{r.hooks.onShow();await tick();denied(r);assert.deepEqual(urls(r),[]);r.hooks.onLoad(query('2'));await tick();tap(open(r)[0]);assert.deepEqual(urls(r),[destination('2')]);}finally{r.finish();}
});
test('old raw direction A to B and A-B-A retires no-dataset callback and recycled dataset; only current exact direction opens',async()=>{
 const r=mount();try{await r.start();const a=open(r)[0];r.dom.hash(hash('1'));await tick();const b=open(r)[0];replay(handler(a));replay(handler(b),native(lease(a)));assert.deepEqual(urls(r),[]);
 r.dom.hash(hash());await tick();const current=open(r)[0];assert.notEqual(lease(a),lease(current));replay(handler(a));replay(handler(b));replay(handler(current),native(lease(b)));assert.deepEqual(urls(r),[]);replay(handler(current),native(lease(current)));assert.deepEqual(urls(r),[destination('2')]);}finally{r.finish();}
});
for(const edge of ['same-uid-reauth','different-uid','actor-ABA','logout-login-ABA','route-ABA','empty-hash-ABA','document-ABA','hide-show','persisted-ABA'])test('legacy wallet bill '+edge+' retires old exact native action even without dataset and admits only fresh current action',async()=>{
 const r=mount();try{await r.start();const old=open(r)[0];let uid=11,token='synthetic-local-token';
 if(edge==='same-uid-reauth'){token='replacement';r.auth.setLogin(token,uid);}else if(edge==='different-uid'){token='replacement';uid=12;r.auth.setLogin(token,uid);}
 else if(edge==='actor-ABA'){r.auth.setLogin('middle',12);r.auth.setLogin(token,uid);}else if(edge==='logout-login-ABA'){r.auth.clear();r.auth.setLogin(token,uid);}
 else if(edge==='route-ABA'){r.dom.hash('#/pages/user/wallet');r.dom.hash(hash());}
 else if(edge==='empty-hash-ABA'){r.dom.hash('');r.dom.hash(hash());}
 else if(edge==='document-ABA'){r.dom.hide();r.dom.hide(false);}else if(edge==='hide-show'){r.hooks.onHide();r.hooks.onShow();}
 else {r.storage.set('uni_uid',12);r.dom.w.fire('storage');r.storage.set('uni_uid',11);r.dom.w.fire('storage');}
 await tick();assert.equal(r.auth.uid,uid);assert.equal(r.auth.token,token);const current=open(r)[0];assert.notEqual(lease(current),lease(old));replay(handler(old));replay(handler(current),native(lease(old)));assert.deepEqual(urls(r),[]);tap(current);assert.deepEqual(urls(r),[destination('2')]);
 }finally{r.finish();}
});
test('persisted contradiction immediately before tap blocks prior signed action and blocked mode offers no login fallback',async()=>{
 const r=mount();try{await r.start();const old=handler(open(r)[0]);r.storage.set('uni_uid',12);replay(old);assert.deepEqual(urls(r),[]);r.dom.w.fire('storage');await tick();denied(r);assert.match(text(r.tree),blocked);
 for(const raw of ['011','11\n',-1,2147483648]){r.storage.set('uni_uid',raw);r.dom.w.fire('storage');await tick();denied(r);}
 r.storage.set('uni_uid',11);r.dom.w.fire('storage');await tick();replay(old);assert.deepEqual(urls(r),[]);tap(open(r)[0]);assert.deepEqual(urls(r),[destination('2')]);}finally{r.finish();}
});
test('document hidden or native onHide blocks queued action immediately; unload retires forever',async()=>{
 const r=mount();try{await r.start();let old=handler(open(r)[0]);document.visibilityState='hidden';replay(old);assert.deepEqual(urls(r),[]);r.dom.hide();await tick();denied(r);r.dom.hide(false);await tick();old=handler(open(r)[0]);
 r.hooks.onHide();replay(old);assert.deepEqual(urls(r),[]);r.hooks.onShow();await tick();const prior=handler(open(r)[0]);r.hooks.onUnload();replay(prior);r.hooks.onShow();await tick();denied(r);assert.deepEqual(urls(r),[]);}finally{r.finish();}
});
test('guest-to-signed and signed-to-guest only publish fresh mode-specific explicit action, never auto navigation',async()=>{
 const r=mount({authenticated:false});try{await r.start();const old=handler(login(r)[0]);r.auth.setLogin('new',11);await tick();replay(old);assert.deepEqual(urls(r),[]);const admitted=handler(open(r)[0]);
 r.auth.clear();await tick();replay(admitted);assert.deepEqual(urls(r),[]);assert.equal(login(r).length,1);tap(login(r)[0]);assert.deepEqual(urls(r),[LOGIN]);}finally{r.finish();}
});
for(const authenticated of [false,true])test('current '+(authenticated?'signed':'guest')+' bill navigation failure permits explicit same-context retry only; stale attempts do nothing',async()=>{
 const r=mount({authenticated});try{await r.start();const items=()=>authenticated?open(r):login(r),target=authenticated?destination('2'):LOGIN,old=handler(items()[0]);replay(old);r.nav[0].fail();await tick();assert.match(text(r.tree),/页面未打开，请重试/u);replay(old);assert.deepEqual(urls(r),[target]);tap(items()[0]);r.nav[0].fail();await tick();tap(items()[0]);assert.deepEqual(urls(r),[target,target]);}finally{r.finish();}
});
test('late navigation failure after actor or direction changes cannot unlock or repaint current attempt',async()=>{
 const r=mount();try{await r.start();tap(open(r)[0]);r.auth.setLogin('replacement',12);r.dom.hash(hash('1'));await tick();tap(open(r)[0]);r.nav[0].fail();await tick();assert.doesNotMatch(text(r.tree),/页面未打开/u);tap(open(r)[0]);assert.deepEqual(urls(r),[destination('2'),destination('1')]);}finally{r.finish();}
});
test('native throw during explicit navigation is local retry only; no automatic fallback or transport',async()=>{
 let fail=true;const r=mount({nav:()=>{if(fail){fail=false;throw Error('synthetic local navigation');}}});try{await r.start();tap(open(r)[0]);await tick();assert.match(text(r.tree),/页面未打开，请重试/u);assert.deepEqual(urls(r),[destination('2')]);tap(open(r)[0]);assert.deepEqual(urls(r),[destination('2'),destination('2')]);}finally{r.finish();}
});
