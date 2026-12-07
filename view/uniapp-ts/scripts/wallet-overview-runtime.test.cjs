// Actual mounted wallet / balance-bill SFCs, installed Vue and Pinia, and
// the production signed API decoder. Only synthetic transport/native host.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vue=require('vue'),pinia=require('pinia');
const {runtime,tick,deferred}=require('./uni-store-runtime.cjs');
const root=path.resolve(__dirname,'..'),wallet='/pages/user/wallet',bill='/pages/user/balanceLogs',oldWallet='/pages/users/user_money/index',oldBill='/pages/users/user_bill/index';
const overviewApi='/api/v2/user/wallet_overview',historyApi='/api/v2/user/wallet_history',recommendationsApi='/api/v2/user/wallet_recommendations/v5';
const copy=value=>JSON.parse(JSON.stringify(value)),receipt=data=>({data});
const totals=(uid,extra={})=>({version:1,owner_uid:uid,now_money:'10.01',credited_total:'100.20',debited_total:'12.34',balance_enabled:true,recharge_enabled:true,...extra});
const row=(id,pm=0,number='7.40',add_time='2026/12/01 00:00',extra={})=>({id,pm,title:'钱包记录'+id,number,month:add_time?add_time.slice(0,7).replace('/','-'):'',day:add_time?add_time.slice(0,10).replaceAll('/','-'):'',add_time,posted:true,...extra});
const records=[row(116,0,'0.10'),row(115,1,'0.20'),row(114,0,'10.01','2026/12/01 00:01',{posted:false}),row(113,1,'0.00'),
 row(112,1,'2.02','',{title:''}),...Array.from({length:11},(_,i)=>row(111-i,i%2?0:1,'7.40',i<3?'2026/12/01 00:00':'2026/11/30 23:59'))];
function payload(owner,q,extra={}) {
 const source=records.filter(v=>q.type===0||v.pm===(q.type===1?0:1));
 return{version:1,owner_uid:owner,type:q.type,page:q.page,limit:q.limit,list:source.slice((q.page-1)*q.limit,q.page*q.limit),count:source.length,...extra};
}
function compile(file){
 const sfc=require('@vue/compiler-sfc'),dom=require('@vue/compiler-dom'),descriptor=sfc.parse(fs.readFileSync(file,'utf8'),{filename:file}).descriptor;
 return new Function('Vue',dom.compile(descriptor.template.content,{mode:'function',prefixIdentifiers:true,cacheHandlers:true,bindingMetadata:sfc.compileScript(descriptor,{id:'wallet-mounted'}).bindings,
 isCustomElement:tag=>['view','text','image','picker','input','scroll-view','swiper','swiper-item','navigator'].includes(tag)}).code)(vue);
}
function nodes(tree,predicate){const result=[];function visit(n){if(predicate(n))result.push(n);for(const child of n.children??[])visit(child);}visit(tree);return result;}
const css=(r,name)=>nodes(r.tree,n=>String(n.props?.class??'').split(' ').includes(name));
const text=n=>n.tag==='#comment'?'':(n.text??'')+(n.children??[]).map(text).join('');
function handler(node,event='onTap'){const value=node?.props?.[event];assert.ok(value,`missing actual host ${event}`);return value;}
function replay(value,event={stopPropagation(){}}){for(const fn of Array.isArray(value)?value:[value])fn(event);}
function fire(node,event='onTap',value){replay(handler(node,event),{detail:{value},stopPropagation(){}});}
const ids=r=>r.c.rows.value.map(row=>row.id),readPaths=r=>r.io.map(c=>c.data),choose=(r,n)=>fire(css(r,'bill-tab')[n]);
function mount(options={}){
 const io=[],publicIO=[],writes=[],sdk=[],isOverview=options.overview??false;
 function verifyPublic(c){
  assert.equal(isOverview,true,'the independent catalogue belongs only to the overview');
  assert.equal(c.url,recommendationsApi);assert.equal(c.method,'GET');assert.equal(c.header['Authori-zation'],undefined);assert.equal(c.header.Authorization,undefined);
  assert.equal(c.header['Form-type'],'h5');assert.notEqual(c.withCredentials,true);
  assert.deepEqual(Object.keys(c.data).sort(),['limit','page']);assert.equal(c.data.limit,10);assert.ok(Number.isSafeInteger(c.data.page)&&c.data.page>=1);
 }
 const r=runtime({component:'components/diy/DiyLiveBroadcastCard.vue',platform:'H5',authenticated:options.authenticated??true,storage:options.storage,send:call=>{
  const c={url:call.url,method:call.method,header:copy(call.header??{}),data:copy(call.data??{}),withCredentials:call.withCredentials};
  // The restored public feed is independent of all legacy private-wallet
  // assertions. Model only its exact empty anonymous response here; its real
  // nonempty/error/lifecycle contracts are exercised by the dedicated suite.
  if(c.url===recommendationsApi){
   publicIO.push(c);verifyPublic(c);return receipt({version:5,page:c.data.page,limit:10,count:0,list:[]});
  }
  io.push(c);assert.equal(call.url,isOverview?overviewApi:historyApi);
  if(options.send){const result=options.send(call,r);if(result!==undefined)return result;}
  return receipt(isOverview?totals(r.auth.uid):payload(r.auth.uid,call.data));
 }});
 const set=r.uni.setStorageSync,remove=r.uni.removeStorageSync;
 r.uni.setStorageSync=(key,value)=>{writes.push({kind:'set',key,value});return set(key,value);};r.uni.removeStorageSync=key=>{writes.push({kind:'remove',key});return remove(key);};
 for(const name of['login','getProvider','requestSubscribeMessage','navigateToMiniProgram','share','requestPayment','showShareMenu','getLocation','makePhoneCall','getUserInfo'])r.uni[name]=(...args)=>{sdk.push({name,args});assert.fail('Wallet read must not call '+name);};
 const hook=r.load(path.join(root,'src/composables/useWalletRead.ts')),original=hook.useWalletRead;let c;
 hook.useWalletRead=(...args)=>(c=original(...args));
 const page=path.join(root,'src/pages/user',isOverview?'wallet.vue':'balanceLogs.vue'),component=r.load(page).default;component.render=compile(page);
 const themeFile=path.join(root,'src/components/ThemePage.vue');r.load(themeFile).default.render=compile(themeFile);
 if(isOverview){const feedFile=path.join(root,'src/components/WalletRecommendations.vue');r.load(feedFile).default.render=compile(feedFile);}
 const node=tag=>({tag,props:{},children:[],parent:null,text:''});
 const renderer=vue.createRenderer({createElement:node,createText:value=>({...node('#text'),text:value}),createComment:value=>({...node('#comment'),text:value}),setText(n,value){n.text=value;},setElementText(n,value){n.text=value;for(const child of n.children)child.parent=null;n.children=[];},parentNode:n=>n?.parent??null,nextSibling(n){if(!n?.parent)return null;const siblings=n.parent.children;return siblings[siblings.indexOf(n)+1]??null;},patchProp:(n,key,_old,value)=>{n.props[key]=value;},insert(n,parent,anchor=null){if(n.parent)n.parent.children=n.parent.children.filter(c=>c!==n);const at=anchor?parent.children.indexOf(anchor):-1;n.parent=parent;if(at<0)parent.children.push(n);else parent.children.splice(at,0,n);},remove(n){if(n?.parent){n.parent.children=n.parent.children.filter(c=>c!==n);n.parent=null;}}});
 const app=renderer.createApp({render:()=>vue.h(component)}),warnings=[],errors=[];
 app.use(pinia.getActivePinia());app.component('DiySuspendedNavigation',vue.defineComponent({name:'AdjacentSuspendedNavigation',setup:()=>()=>vue.h('view',{'data-floating-nav':true})}));app.config.warnHandler=v=>warnings.push(v);app.config.errorHandler=v=>errors.push(v);
 const tree=node('root');app.mount(tree);let alive=true;
 function unmount(){if(alive){alive=false;r.hooks.onUnload?.();app.unmount();}}
 return{...r,tree,io,publicIO,writes,sdk,get c(){return c;},async start(query={}){await r.start(query);},unmount,finish(){
  try{
   assert.deepEqual(warnings,[]);assert.deepEqual(errors.map(String),[]);assert.deepEqual(sdk,[]);
   assert.ok(writes.every(w=>['uni_token','uni_uid'].includes(w.key)), 'private wallet must never persist finance records');
   assert.ok([...r.storage.keys()].every(key=>['uni_token','uni_uid'].includes(key)));
   if(!isOverview)assert.equal(publicIO.length,0);for(const c of publicIO)verifyPublic(c);
   for(const c of io){assert.equal(c.url,isOverview?overviewApi:historyApi);assert.equal(c.method,'GET');assert.match(c.header['Authori-zation'],/^Bearer /u);assert.equal(c.header['Form-type'],'h5');assert.notEqual(c.withCredentials,true);
    if(isOverview)assert.deepEqual(c.data,{});else{assert.deepEqual(Object.keys(c.data).sort(),['limit','page','type']);assert.equal(c.data.limit,15);assert.ok(Number.isSafeInteger(c.data.page)&&c.data.page>=1);assert.ok([0,1,2].includes(c.data.type));}}
  }finally{unmount();hook.useWalletRead=original;r.stop();}
 }};
}

test('actual wallet overview reads only signed own exact balance/credited/debited cents, honest labels and explicit recharge never auto-pay',async()=>{
 const r=mount({overview:true,send:(c,r)=>receipt(totals(r.auth.uid,{now_money:'-0.01',credited_total:'123456789012.34',debited_total:'-12.34'}))});
 try{await r.start({uid:999});assert.equal(css(r,'theme-page').length,1);assert.equal(text(css(r,'wallet-balance-amount')[0]),'-¥0.01');assert.equal(text(css(r,'wallet-credit-total')[0]),'¥123456789012.34');assert.equal(text(css(r,'wallet-debit-total')[0]),'-¥12.34');
 assert.match(text(r.tree),/不仅是实付充值/);assert.match(text(r.tree),/不是外部资金消费或退款净额/);assert.deepEqual(readPaths(r),[{}]);assert.deepEqual(r.navigations,[]);
 fire(css(r,'wallet-recharge')[0]);fire(css(r,'wallet-recharge')[0]);assert.deepEqual(r.navigations,['/pages/user/recharge']);assert.equal(r.io.length,1);
 }finally{r.finish();}
});
for(const [name,cls,target] of [['debit','wallet-debit',bill+'?type=1'],['credit','wallet-credit',bill+'?type=2'],['all','wallet-all',bill]])test('actual wallet '+name+' shortcut opens exact existing bill route without reading history or changing money',async()=>{
 const r=mount({overview:true});try{await r.start();fire(css(r,cls)[0]);assert.deepEqual(r.navigations,[target]);assert.equal(r.io.length,1);}finally{r.finish();}
});
test('disabled recharge/balance configuration shows no finance CTA but preserves own historical read shortcuts',async()=>{
 for(const flags of [{balance_enabled:true,recharge_enabled:false},{balance_enabled:false,recharge_enabled:false}]){
  const r=mount({overview:true,send:(c,r)=>receipt(totals(r.auth.uid,flags))});try{await r.start();assert.equal(css(r,'wallet-recharge').length,0);assert.match(text(r.tree),flags.balance_enabled?/当前充值未开放/:/余额功能未开放/);assert.equal(text(css(r,'wallet-balance-amount')[0]),'¥10.01');fire(css(r,'wallet-credit')[0]);assert.deepEqual(r.navigations,[bill+'?type=2']);}finally{r.finish();}
 }
});
test('wallet three legacy activity affordances open only actually registered selected tabs, no additional recommender or provider call',async()=>{
 for(const [index,type] of ['combination','seckill','bargain'].entries()){
  const r=mount({overview:true});try{await r.start();const priorPublic=r.publicIO.length;assert.equal(priorPublic,1);fire(css(r,'wallet-activity')[index]);assert.deepEqual(r.navigations,['/pages/activity/index?type='+type]);assert.equal(r.io.length,1);assert.equal(r.publicIO.length,priorPublic);}finally{r.finish();}
  const target=runtime({component:'pages/activity/index.vue',send:()=>assert.fail('tab selection alone cannot read')});
  try{target.hooks.onLoad({type});assert.equal(target.checkout.active.value,type);assert.equal(target.calls.length,0);}finally{target.stop();}
 }
});
test('overview error never fabricates zero or recharge; retry own narrow read and true zero distinct from unavailable',async()=>{
 let ok=false;const r=mount({overview:true,send:(c,r)=>ok?receipt(totals(r.auth.uid,{now_money:'0.00',credited_total:'0.00',debited_total:'0.00'})):{transport:'offline'}});
 try{await r.start();assert.equal(css(r,'wallet-balance-amount').length,0);assert.equal(css(r,'wallet-credit-total').length,0);assert.equal(css(r,'wallet-recharge').length,0);assert.match(text(r.tree),/账户余额读取失败/);
 ok=true;fire(css(r,'wallet-retry')[0]);await tick();assert.deepEqual([text(css(r,'wallet-balance-amount')[0]),text(css(r,'wallet-credit-total')[0]),text(css(r,'wallet-debit-total')[0])],Array(3).fill('¥0.00'));assert.equal(r.io.length,2);assert.equal(css(r,'wallet-recharge').length,1);
 }finally{r.finish();}
});
test('malformed overview actor/flags/amount/global fields fail closed without private totals or recharge',async()=>{
 const variants={owner:d=>d.owner_uid=22,version:d=>d.version=2,float:d=>d.now_money=0.1,precision:d=>d.now_money='1.001',negativeZero:d=>d.now_money='-0.00',leading:d=>d.credited_total='01.00',overflow:d=>d.debited_total='1000000000000.00',newline:d=>d.now_money='1.00\n',flags:d=>d.recharge_enabled='1',conflict:d=>d.balance_enabled=false,extra:d=>d.phone='not-admitted'};
 let variant;const r=mount({overview:true,send:(c,r)=>{const d=totals(r.auth.uid);variants[variant]?.(d);return receipt(d);}});
 try{for(const key of Object.keys(variants)){variant=key;if(!r.io.length)await r.start();else fire(css(r,'wallet-retry')[0]);await tick();assert.equal(r.c.summary.value,null,key);assert.equal(css(r,'wallet-balance-amount').length,0,key);assert.equal(css(r,'wallet-recharge').length,0,key);}variant=undefined;fire(css(r,'wallet-retry')[0]);await tick();assert.equal(r.c.summary.value.owner_uid,11);}finally{r.finish();}
});
test('guest wallet and bill pages issue no private reads or automatic navigation; explicit login only',async()=>{
 for(const overview of [true,false]){const r=mount({overview,authenticated:false});try{await r.start();assert.deepEqual(r.io,[]);assert.equal(r.publicIO.length,overview?1:0);assert.match(text(r.tree),/登录后查看/);assert.equal(css(r,overview?'wallet-recharge':'bill-tab').length,0);fire(css(r,overview?'wallet-login':'bill-login')[0]);assert.deepEqual(r.navigations,['/pages/auth/login']);}finally{r.finish();}}
});
test('both legacy/current bill aliases enforce canonical type and wallet registration 161; malformed query never widens',()=>{
 const r=mount({overview:true});try{const registry=r.load(path.join(root,'src/config/navigation.ts'));assert.equal(registry.resolveRegisteredPageRoute(oldWallet),wallet);assert.equal(registry.LEGACY_ROUTE_RULES[oldWallet].coverage,'partial_replacement');
 for(const p of [oldBill,bill]){assert.equal(registry.resolveRegisteredPageRoute(p),bill);for(const n of [0,1,2])assert.equal(registry.resolveRegisteredPageRoute(p,'type='+n),bill+'?type='+n);
 for(const q of ['type=1&type=2','type=1&uid=11','type=','type=01','type=-1','type=3','type[]=1','type=%31','type=1\n','unknown=x'])assert.equal(registry.resolveRegisteredPageRoute(p,q),'',p+' '+q);}
 const pages=JSON.parse(fs.readFileSync(path.join(root,'src/pages.json'),'utf8')).pages.map(p=>'/'+p.path);assert.equal(pages.length,177);assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'))).digest('hex'),'086c5537aae33ba8c1bf8f1d9232ce1fafbc59643185cc9bd61f2b0df0854723');assert.equal(pages[pages.indexOf('/pages/users/user_spread_money/index')+1],'/pages/user/distributionLedgers');assert.equal(pages[pages.indexOf('/pages/users/promoter-list/index')+1],'/pages/user/promoterPeople');assert.equal(pages[pages.indexOf('/pages/users/promoter-order/index')+1],'/pages/user/promoterOrders');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'))).digest('hex'),'a9ad924a15e7eeec157776e059d805113242764085b03e8ad5b10dd1512d0596');assert.equal(pages[pages.indexOf('/pages/users/user_sgin_list/index')+1],'/pages/user/signRecords');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'))).digest('hex'),'2ed1ca39a5abc1c3ebaa22bdd5a74aa78747545b044a2215af1fae0f6b953ea9');assert.equal(pages[pages.indexOf('/pages/users/user_integral_detail/index')+1],'/pages/user/integralLogs');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'))).digest('hex'),'b6a59e92ce1088a04dc812cea3d641087169bee64d957624a043dd2e93793a95');assert.equal(pages[pages.indexOf('/pages/annex/vip_paid_rights/index')+1],'/pages/user/vipRights');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'))).digest('hex'),'1e02fdcac61d29be2d32f7b7818c42ea3e72185bac900c1de5d0742dcc3277d8');assert.equal(pages[pages.indexOf('/pages/annex/record_list/index')+1],'/pages/user/spendingRecords');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'))).digest('hex'),'1bde66b4bb9a3da9fd3fc975b66cdc62ef208ad7db4607cf868b79eb7e5a46b2');assert.equal(pages[pages.indexOf('/pages/users/privacy/index')+1],'/pages/user/legalContent');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'))).digest('hex'),'61e8c701e6b6ce5949b84209d4db2d655b41dea04ee9f1dfb71af6825d537497');assert.equal(pages[pages.indexOf('/pages/users/user_agreement_list/index')+1],'/pages/user/agreements');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'))).digest('hex'),'8f3d249e6f963d4b45619248d53711541eb297e97e177804e386d108be1d0306');assert.equal(pages[pages.indexOf('/pages/users/user_distribution_info/index')+1],'/pages/user/agentExplanation');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'))).digest('hex'),'159acf87633bbd58fac68d3ae6dd03ea7e33a8c48190d96fd25d4ad9178039af');assert.equal(pages[pages.indexOf('/pages/annex/vip_clause/index')+1],'/pages/user/memberClause');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/users/user_vip_areer/index'&&p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'))).digest('hex'),'38537f16975c306c9e0ce71b68f97b7c6bc74fedd710f44996f9ff95e39a7ac3');assert.equal(pages[pages.indexOf('/pages/users/user_vip_areer/index')+1],'/pages/user/growthRecords');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/users/user_bill/index'&&p!=='/pages/users/user_vip_areer/index'&&p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'))).digest('hex'),'a5c821886e97d0b76d57eeaf98c63d789102fc6153795b85a1c1ff41567dcd71');assert.equal(pages[pages.indexOf('/pages/users/user_bill/index')+1],'/pages/user/balanceLogs');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/goods/order_details/index'&&p!=='/pages/users/user_bill/index'&&p!=='/pages/users/user_vip_areer/index'&&p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'))).digest('hex'),'0dc885d1029ff537b280d88ccea5ba4fe5bf26351688549e35b1c5f56c6f712b');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/goods/order_after_details/index'&&p!=='/pages/goods/order_details/index'&&p!=='/pages/users/user_bill/index'&&p!=='/pages/users/user_vip_areer/index'&&p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'))).digest('hex'),'a472d6ff3299e89f3c332463e19f8373d7835463124d268ccb830a74b35a3d13');assert.equal(pages[pages.indexOf('/pages/user/profile')-1],'/pages/user/settings');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/user/settings'&&p!=='/pages/goods/order_after_details/index'&&p!=='/pages/goods/order_details/index'&&p!=='/pages/users/user_bill/index'&&p!=='/pages/users/user_vip_areer/index'&&p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'))).digest('hex'),'512f522e6989001ad076ead069ccefb18bbf01171cc7288725fe4d5f6332fa6e');assert.equal(pages[pages.indexOf(bill)-1],'/pages/users/user_bill/index');assert.equal(pages.filter(p=>p!=='/pages/users/user_bill/index'&&p!=='/pages/users/user_vip_areer/index'&&p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index')[pages.filter(p=>p!=='/pages/users/user_bill/index'&&p!=='/pages/users/user_vip_areer/index'&&p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index').indexOf(bill)-1],wallet);assert.deepEqual([...registry.REGISTERED_PAGE_ROUTES].sort(),pages.sort());
 }finally{r.finish();}
});
for(const initial of [0,1,2])test('actual bill native onLoad type '+initial+' selects exact first signed direction and explicit tabs, no summary request',async()=>{
 const r=mount();try{await r.start({type:String(initial)});assert.deepEqual(readPaths(r),[{type:initial,page:1,limit:15}]);assert.equal(css(r,'bill-tab')[initial].props['aria-selected'],true);
 assert.ok(r.c.rows.value.every(v=>initial===0||v.pm===(initial===1?0:1)));assert.equal(css(r,'wallet-balance-amount').length,0);
 const other=(initial+1)%3;choose(r,other);await tick();assert.equal(r.c.selected.value,other);assert.deepEqual(readPaths(r).at(-1),{type:other,page:1,limit:15});
 fire(css(r,'bill-back')[0]);assert.deepEqual(r.navigations,[wallet]);
 }finally{r.finish();}
});
test('invalid onLoad type, duplicate-array, extra or malformed native options stop all private IO; explicit account return remains',async()=>{
 for(const options of [{type:'01'},{type:'3'},{type:''},{type:['1','2']},{type:'1',uid:'22'},{'type[]':'1'},{unrecognized:'x'},['1']]){
  const r=mount();try{await r.start(options);assert.deepEqual(r.io,[]);assert.match(text(r.tree),/余额明细入口无效/);assert.equal(css(r,'bill-tab').length,0);assert.equal(css(r,'bill-row').length,0);fire(css(r,'bill-back')[0]);assert.deepEqual(r.navigations,[wallet]);}finally{r.finish();}
 }
});
test('direct bill route stable 15+1 ID rows, month group append and honest pending/zero/unrecorded fields without marks',async()=>{
 const r=mount();try{await r.start();assert.deepEqual(readPaths(r),[{type:0,page:1,limit:15}]);assert.equal(css(r,'bill-row').length,15);assert.equal(text(css(r,'bill-count')[0]),'共 16 条记录');assert.deepEqual(css(r,'bill-amount').slice(0,4).map(text),['-¥0.10','+¥0.20','-¥10.01','¥0.00']);assert.equal(css(r,'bill-unposted').length,1);assert.match(text(r.tree),/未记账/);assert.match(text(r.tree),/未记录时间/);assert.match(text(r.tree),/未记录标题/);
 const groups=css(r,'bill-month-group'),nov=groups.find(n=>text(n).includes('2026-11'));const first=css(r,'bill-row')[0],old=handler(css(r,'bill-more')[0]);replay(old);replay(old);r.hooks.onReachBottom();await tick();assert.equal(css(r,'bill-row').length,16);assert.strictEqual(css(r,'bill-row')[0],first);assert.strictEqual(css(r,'bill-month-group').find(n=>text(n).includes('2026-11')),nov);assert.deepEqual(css(r,'bill-month').map(text),['2026-12','未记录月份','2026-11']);assert.equal(css(r,'bill-more').length,0);assert.match(text(r.tree),/没有更多了/);
 replay(old);r.hooks.onReachBottom();await tick();assert.deepEqual(readPaths(r),[{type:0,page:1,limit:15},{type:0,page:2,limit:15}]);assert.deepEqual(ids(r),records.map(v=>v.id));assert.equal(css(r,'log-mark').length,0);
 }finally{r.finish();}
});
test('bill initial failure distinct from real empty; append failure retains last accepted page and retries exact next once',async()=>{
 let fail='first';const r=mount({send:(c,r)=>fail==='first'||fail==='append'&&c.data.page===2?{transport:'offline'}:fail==='empty'?receipt(payload(r.auth.uid,c.data,{list:[],count:0})):undefined});
 try{await r.start();assert.equal(css(r,'bill-count').length,0);assert.equal(css(r,'bill-empty').length,0);assert.match(text(r.tree),/余额明细读取失败/);fail='empty';fire(css(r,'bill-retry')[0]);await tick();assert.match(text(r.tree),/暂无余额明细/);assert.equal(text(css(r,'bill-count')[0]),'共 0 条记录');
 fail='append';fire(css(r,'bill-refresh')[0]);await tick();fire(css(r,'bill-more')[0]);await tick();assert.equal(ids(r).length,15);assert.match(text(r.tree),/已显示上次读取/);r.hooks.onReachBottom();await tick();const before=r.io.length;fail='ok';fire(css(r,'bill-retry')[0]);await tick();assert.equal(r.io.length,before+1);assert.deepEqual(readPaths(r).slice(-2),[{type:0,page:2,limit:15},{type:0,page:2,limit:15}]);assert.equal(ids(r).length,16);
 }finally{r.finish();}
});
for(const edge of ['count','order'])test('changed balance history '+edge+' across pages restarts explicitly and cannot publish mixed rows',async()=>{
 let fail=true;const r=mount({send:(c,r)=>fail&&c.data.page===2?receipt(payload(r.auth.uid,c.data,edge==='count'?{count:15,list:[]}:{list:[row(116)]})):undefined});
 try{await r.start();fire(css(r,'bill-more')[0]);await tick();assert.deepEqual(ids(r),[]);assert.equal(r.c.count.value,null);assert.match(text(r.tree),/余额记录已变化/);fail=false;fire(css(r,'bill-retry')[0]);await tick();assert.deepEqual(readPaths(r).map(v=>v.page),[1,2,1]);assert.equal(ids(r).length,15);}
 finally{r.finish();}
});
test('strict bill owner/version/direction/date/cent/count/privacy fields reject malformed and legacy extra row fields',async()=>{
 const variants={owner:d=>d.owner_uid=22,version:d=>d.version=2,page:d=>d.page=2,limit:d=>d.limit=20,type:d=>d.type=2,count:d=>d.count=1,global:d=>d.other='not-admitted',
  mark:d=>d.list[0].mark='hidden',link:d=>d.list[0].link_id='hidden',phone:d=>d.list[0].phone='hidden',uid:d=>d.list[0].uid=11,provider:d=>d.list[0].provider='hidden',
  duplicate:d=>d.list[1].id=d.list[0].id,order:d=>d.list.reverse(),sparse:d=>delete d.list[0],pm:d=>d.list[0].pm=2,posted:d=>d.list[0].posted=1,title:d=>d.list[0].title='x\n',
  amount:d=>d.list[0].number=0.1,negative:d=>d.list[0].number='-0.10',precision:d=>d.list[0].number='0.100',overflow:d=>d.list[0].number='10000000000.00',newline:d=>d.list[0].number='0.10\n',
  month:d=>d.list[0].month='2026-11',day:d=>d.list[0].day='2026-02-30',minute:d=>d.list[0].add_time='2026/12/01 24:00',partial:d=>d.list[0].day=''};
 let variant;const r=mount({send:(c,r)=>{const d=copy(payload(r.auth.uid,c.data));variants[variant]?.(d);return receipt(d);}});
 try{for(const key of Object.keys(variants)){variant=key;if(!r.io.length)await r.start();else fire(css(r,'bill-retry')[0]);await tick();assert.deepEqual(ids(r),[],key);assert.equal(r.c.count.value,null,key);assert.equal(css(r,'bill-amount').length,0,key);assert.match(text(r.tree),/余额明细读取失败/,key);}variant=undefined;fire(css(r,'bill-retry')[0]);await tick();assert.equal(ids(r).length,15);}
 finally{r.finish();}
});
test('credit and debit tabs reject rows of opposite direction even with correctly echoed type',async()=>{
 for(const type of [1,2]){const r=mount({send:(c,r)=>receipt(payload(r.auth.uid,c.data,{count:1,list:[row(99,type===1?1:0)]}))});try{await r.start({type});assert.deepEqual(ids(r),[]);assert.match(text(r.tree),/余额明细读取失败/);}finally{r.finish();}}
});
test('bill filter ABA and stale tab/load controls cannot release current spinner or replace new direction',async()=>{
 const gates=[deferred(),deferred(),deferred()];let n=0;const r=mount({send:()=>gates[n++]?.promise});
 try{await r.start();const old=handler(css(r,'bill-tab')[2]);choose(r,1);await tick();choose(r,0);await tick();assert.equal(n,3);
 gates[0].resolve(receipt(payload(11,{type:0,page:1,limit:15},{count:1,list:[row(999)]})));gates[1].resolve({transport:'old direction failed'});await tick();assert.equal(r.c.loading.value,true);assert.deepEqual(ids(r),[]);assert.equal(r.c.error.value,'');replay(old);await tick();assert.equal(n,3);
 gates[2].resolve(receipt(payload(11,{type:0,page:1,limit:15})));await tick();assert.equal(ids(r).length,15);assert.equal(r.c.loading.value,false);
 }finally{for(const gate of gates)gate.resolve({transport:'retired'});r.finish();}
});
for(const edge of ['hide','hide-show','unload','logout','owner','owner-ABA','renew'])test('late private bill and cached callbacks retire across '+edge,async()=>{
 const held=deferred();let first=true;const r=mount({send:(c,r)=>c.data.page===2&&first?(first=false,held.promise):r.auth.uid===22?receipt(payload(22,c.data,{list:[row(221,c.data.type===2?1:0,'22.22')],count:1})):undefined});
 try{await r.start();const stale=[handler(css(r,'bill-tab')[1]),handler(css(r,'bill-more')[0]),handler(css(r,'bill-back')[0]),handler(css(r,'bill-refresh')[0])];fire(css(r,'bill-more')[0]);await tick();assert.equal(r.c.loading.value,true);
 if(edge==='hide')r.hooks.onHide();else if(edge==='hide-show'){r.hooks.onHide();r.hooks.onShow();}else if(edge==='unload')r.unmount();else if(edge==='logout')r.auth.clear();else if(edge==='owner')r.auth.setLogin('other',22);else if(edge==='owner-ABA'){r.auth.setLogin('other',22);await tick();r.auth.setLogin('synthetic-local-token',11);}else r.auth.setLogin(r.auth.token,11);
 await tick();const before=r.io.length;held.resolve(receipt(payload(11,{type:0,page:2,limit:15},{list:[row(999)]})));await tick();for(const fn of stale)replay(fn);await tick();assert.equal(r.io.length,before);assert.deepEqual(r.navigations,[]);assert.ok(!ids(r).includes(999));
 if(['hide','unload','logout'].includes(edge))assert.deepEqual(ids(r),[]);else if(edge==='owner'){assert.deepEqual(ids(r),[221]);assert.equal(r.io.at(-1).header['Authori-zation'],'Bearer other');}else assert.equal(ids(r).length,15);
 }finally{held.resolve({transport:'retired'});r.finish();}
});
for(const edge of ['owner','renew','hide','logout','unload'])test('overview stale totals, recharge authority and bill shortcuts retire across '+edge,async()=>{
 const held=deferred();let block=false;const r=mount({overview:true,send:(c,r)=>block?(block=false,held.promise):receipt(totals(r.auth.uid,{now_money:r.auth.uid===22?'22.22':'10.01',recharge_enabled:r.auth.uid!==22}))});
 try{await r.start();const old=[handler(css(r,'wallet-recharge')[0]),handler(css(r,'wallet-debit')[0]),handler(css(r,'wallet-credit')[0]),handler(css(r,'wallet-refresh')[0])];block=true;fire(css(r,'wallet-refresh')[0]);await tick();assert.equal(r.c.summary.value,null);
 if(edge==='owner')r.auth.setLogin('other',22);else if(edge==='renew')r.auth.setLogin(r.auth.token,11);else if(edge==='hide')r.hooks.onHide();else if(edge==='logout')r.auth.clear();else r.unmount();await tick();
 const before=r.io.length;held.resolve(receipt(totals(11,{now_money:'999.99',recharge_enabled:true})));await tick();for(const fn of old)replay(fn);await tick();assert.equal(r.io.length,before);assert.deepEqual(r.navigations,[]);
 if(edge==='owner'){assert.equal(r.c.summary.value.now_money,'22.22');assert.equal(css(r,'wallet-recharge').length,0);assert.equal(r.io.at(-1).header['Authori-zation'],'Bearer other');}else if(edge==='renew')assert.equal(r.c.summary.value.now_money,'10.01');else assert.equal(r.c.summary.value,null);
 }finally{held.resolve({transport:'retired'});r.finish();}
});
test('H5 duplicate raw hash cannot be widened by collapsed options, route/direction/visibility/persisted actor changes retire old reads and callbacks',async()=>{
 const saved={window:global.window,document:global.document},listeners=new Map(),docListeners=new Map();
 global.window={location:{hash:'#'+oldBill+'?type=1&type=2'},addEventListener:(n,fn)=>listeners.set(n,fn),removeEventListener:(n,fn)=>{if(listeners.get(n)===fn)listeners.delete(n)}};
 global.document={visibilityState:'visible',documentElement:{style:{setProperty(){}}},addEventListener:(n,fn)=>docListeners.set(n,fn),removeEventListener:(n,fn)=>{if(docListeners.get(n)===fn)docListeners.delete(n)}};
 const r=mount();try{await r.start({type:'2'});assert.deepEqual(r.io,[]);assert.match(text(r.tree),/余额明细入口无效/);
 global.window.location.hash='#'+bill+'?type=1';listeners.get('hashchange')();await tick();assert.deepEqual(readPaths(r),[{type:1,page:1,limit:15}]);const old=handler(css(r,'bill-tab')[0]);
 global.window.location.hash='#'+bill+'?type=2';listeners.get('hashchange')();await tick();assert.equal(r.c.selected.value,2);assert.deepEqual(readPaths(r).at(-1),{type:2,page:1,limit:15});const before=r.io.length;replay(old);await tick();assert.equal(r.io.length,before);
 global.document.visibilityState='hidden';docListeners.get('visibilitychange')();await tick();assert.deepEqual(ids(r),[]);global.document.visibilityState='visible';docListeners.get('visibilitychange')();await tick();assert.equal(r.c.selected.value,2);assert.equal(r.io.length,before+1);
 r.storage.set('uni_token','other');r.storage.set('uni_uid',22);listeners.get('storage')();await tick();assert.equal(r.auth.uid,22);assert.equal(r.io.at(-1).header['Authori-zation'],'Bearer other');assert.equal(r.io.at(-1).data.type,2);
 global.window.location.hash='#/other';listeners.get('hashchange')();await tick();assert.deepEqual(ids(r),[]);r.hooks.onHide();assert.equal(listeners.size,0);assert.equal(docListeners.size,0);
 }finally{r.finish();if(saved.window===undefined)delete global.window;else global.window=saved.window;if(saved.document===undefined)delete global.document;else global.document=saved.document;}
});
test('actual user-center balance property and capability route through new wallet while disabled tile cannot navigate',async()=>{
 const {runtime:userRuntime,render}=require('./user-center-runtime.cjs'),revision='a'.repeat(64),consistency='c'.repeat(64);
 const caps={balance:true,member:true,paid_member:true,promotion:false,video:true,merchant:false,writeoff:false,deliveryWorkBench:false,invoice:true,promoter_application:false,agent_application:false,agent_records:true};
 const menu=(enabled)=>({actor_uid:11,consistency_key:consistency,diy_data:{member:{style:1,property:[0],per_show_type:1},order:{style:1},orderStatic:{style:1,is_show:0},poster:{is_show:0,list:[]},menu:{title:'账户服务',is_show:0,style:1,list:[]},merMenu:{title:'门店工作',is_show:0,style:1,list:[]}},user_center_design_state:{revision,configured:true,issues:[]},
 profile:{uid:11,nickname:'合成会员',phone:'',avatar:'',now_money:'123.45',integral:0,couponCount:0,collectProductCount:0,collectVideoCount:0,visit_num:0,level_name:'',vip_discount:'',is_promoter:0,pay_vip_status:false,service_num:0,commissionCount:'0.00',brokerage_price:'0.00',spread_user_count:0,spread_order_count:0},capabilities:{...caps,balance:enabled},orderStatusNum:{order_count:0,unpaid_count:0,unshipped_count:0,received_count:0,evaluated_count:0,refund_count:0},operator_profile:null,routine_contact_type:0});
 const stats={actor_uid:11,consistency_key:consistency,design_revision:revision,commission:[],order:{user_order:false},not_pay_order:null};
 for(const enabled of [true,false]){const r=userRuntime({send:c=>receipt(c.url.endsWith('/menu/user')?menu(enabled):stats)});try{await r.start();assert.ok(r.page.snapshot.value);await render(r,'components/ThemePage.vue');await render(r,'components/userCenter/UserCenterMenus.vue');const html=await render(r,'pages/user/index.vue',r.page);if(enabled){assert.match(html,/aria-label="余额"/);assert.match(html,/123.45/);assert.equal(r.page.properties.value[0].target.url,wallet);}else{assert.doesNotMatch(html,/aria-label="余额"/);}
 r.page.openProperty(0);assert.deepEqual(r.navigations,enabled?[wallet]:[]);assert.ok(r.calls.every(c=>c.method==='GET'));}finally{r.stop();}}
});
test('reused native bill onLoad retires cached old direction and rows before next show',async()=>{
 const r=mount();try{await r.start({type:'1'});assert.ok(ids(r).length);const old=handler(css(r,'bill-tab')[0]);r.hooks.onLoad({type:'2'});assert.deepEqual(ids(r),[]);replay(old);await tick();assert.deepEqual(readPaths(r),[{type:1,page:1,limit:15}]);r.hooks.onShow();await tick();assert.equal(r.c.selected.value,2);assert.deepEqual(readPaths(r).at(-1),{type:2,page:1,limit:15});assert.ok(r.c.rows.value.every(row=>row.pm===1));}finally{r.finish();}
});
test('an explicit wallet history navigation failure during pending overview releases only current action after read completion',async()=>{
 const held=deferred(),r=mount({overview:true,send:()=>held.promise});try{await r.start();let fail;r.uni.navigateTo=opts=>{r.navigations.push(opts.url);fail=opts.fail;};fire(css(r,'wallet-debit')[0]);assert.equal(r.c.navigating.value,true);held.resolve(receipt(totals(11)));await tick();fail();assert.equal(r.c.navigating.value,false);assert.match(r.toasts.at(-1).title,/页面打开失败/);fire(css(r,'wallet-credit')[0]);assert.deepEqual(r.navigations,[bill+'?type=1',bill+'?type=2']);assert.equal(r.io.length,1);}finally{held.resolve({transport:'retired'});r.finish();}
});

// Real independent public wallet recommendation cases share the mandatory widget gate.
require('./wallet-recommendations-runtime.test.cjs');
