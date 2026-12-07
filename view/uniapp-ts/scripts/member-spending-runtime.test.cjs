// Actual mounted membership-level card and registered history SFC with real
// Vue, Pinia, native lifecycle and signed API decoder; synthetic transport only.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vue=require('vue'),pinia=require('pinia');
const {runtime,tick,deferred}=require('./uni-store-runtime.cjs');
const root=path.resolve(__dirname,'..'),route='/pages/user/spendingRecords',legacy='/pages/annex/record_list/index',apiPath='/api/v2/user/spending_records';
const copy=value=>JSON.parse(JSON.stringify(value));
const receipt=data=>({data});
const row=(id,type=1,price='10.01',add_time='2026/12/04 00:00')=>({id,type,price,day:add_time?add_time.slice(0,10).replaceAll('/','-'):'',add_time,title:type===1?'商城购物':'购买会员',type_name:type===1?'商城购物':'购买会员'});
const records=[row(116,1,'0.10'),row(115,7,'0.20'),row(114,1,'10.01','2026/12/03 23:59'),row(113,7,'0.00','2026/12/03 10:10'),
 ...Array.from({length:11},(_,i)=>row(112-i,i%2?7:1,'7.40',i<4?'2026/12/02 12:00':i<8?'2026/11/28 14:00':'2026/10/03 00:00')),
 row(101,1,'1.02','')];
const stamp=add_time=>add_time?Date.parse(add_time.slice(0,10).replaceAll('/','-')+'T'+add_time.slice(11)+':00+08:00')/1000:0;
function payload(owner,q,extra={}){
 const source=q.start?records.filter(v=>stamp(v.add_time)>=q.start&&stamp(v.add_time)<=q.stop):records;
 return{version:1,owner_uid:owner,page:q.page,limit:q.limit,start:q.start,stop:q.stop,list:source.slice((q.page-1)*q.limit,q.page*q.limit),count:source.length,...extra};
}
const overview=(uid,enabled=true)=>({actor_uid:uid,enabled,level_active:enabled,preview_only:false,current_level_id:enabled?101:0,current_grade:enabled?1:null,exp:'42.75',
 levels:enabled?[{id:101,name:'真实会员等级',grade:1,discount:'90.00',exp_num:100,lack_exp_num:'58',color:'#684314',icon:'',image:'',is_forever:1}]:[],
 task:{sign_count:0,sign:enabled?'10':'',order:enabled?'1.125':'',invite:enabled?'25':'',sign_enabled:enabled}});
function compile(file){
 const sfc=require('@vue/compiler-sfc'),dom=require('@vue/compiler-dom'),descriptor=sfc.parse(fs.readFileSync(file,'utf8'),{filename:file}).descriptor;
 return new Function('Vue',dom.compile(descriptor.template.content,{mode:'function',prefixIdentifiers:true,cacheHandlers:true,bindingMetadata:sfc.compileScript(descriptor,{id:'spending-mounted'}).bindings,
 isCustomElement:tag=>['view','text','image','picker','input','scroll-view','swiper','swiper-item','navigator'].includes(tag)}).code)(vue);
}
function nodes(tree,predicate){const result=[];function visit(n){if(predicate(n))result.push(n);for(const child of n.children??[])visit(child);}visit(tree);return result;}
const css=(r,name)=>nodes(r.tree,n=>String(n.props?.class??'').split(' ').includes(name));
const text=n=>n.tag==='#comment'?'':(n.text??'')+(n.children??[]).map(text).join('');
function handler(node,event='onTap'){const value=node?.props?.[event];assert.ok(value,`missing actual host ${event}`);return value;}
function replay(value,event={stopPropagation(){}}){for(const fn of Array.isArray(value)?value:[value])fn(event);}
function fire(node,event='onTap',value){replay(handler(node,event),{detail:{value},stopPropagation(){}});}
const ids=r=>r.c.rows.value.map(row=>row.id);
const readPaths=r=>r.io.filter(c=>c.url===apiPath);
const levelPaths=r=>r.io.filter(c=>c.url!==apiPath).map(c=>c.url);
function mount(options={}){
 const io=[],writes=[],sdk=[],preview=options.preview??false;
 const r=runtime({component:'components/diy/DiyLiveBroadcastCard.vue',platform:'H5',authenticated:options.authenticated??true,storage:options.storage,send:call=>{
  const c={url:call.url,method:call.method,header:copy(call.header??{}),data:copy(call.data??{}),withCredentials:call.withCredentials};io.push(c);
  if(options.send){const result=options.send(call,r);if(result!==undefined)return result;}
  if(call.url===apiPath)return receipt(payload(r.auth.uid,call.data));
  assert.ok(preview,'history cannot read levels');
  if(call.url==='/api/user/level/detection')return receipt(true);
  if(call.url==='/api/user/level/info')return receipt({overview:overview(r.auth.uid,options.enabled??true)});
  if(call.url==='/api/product/hot')return receipt({owner_uid:r.auth.uid,page:call.data.page,limit:10,list:[]});
  assert.fail('Unexpected request '+call.url);
 }});
 const set=r.uni.setStorageSync,remove=r.uni.removeStorageSync;
 r.uni.setStorageSync=(key,value)=>{writes.push({kind:'set',key,value});return set(key,value);};r.uni.removeStorageSync=key=>{writes.push({kind:'remove',key});return remove(key);};
 for(const name of['login','getProvider','requestSubscribeMessage','navigateToMiniProgram','share','requestPayment','showShareMenu','getLocation','makePhoneCall'])r.uni[name]=(...args)=>{sdk.push({name,args});assert.fail('Spending read must not call '+name);};
 const hook=r.load(path.join(root,'src/composables/useMemberSpending.ts')),original=hook.useMemberSpending;let c;
 hook.useMemberSpending=(...args)=>(c=original(...args));
 const page=path.join(root,'src/pages/user',preview?'level.vue':'spendingRecords.vue'),component=r.load(page).default;component.render=compile(page);
 const themeFile=path.join(root,'src/components/ThemePage.vue');r.load(themeFile).default.render=compile(themeFile);
 const node=tag=>({tag,props:{},children:[],parent:null,text:''});
 const renderer=vue.createRenderer({createElement:node,createText:value=>({...node('#text'),text:value}),createComment:value=>({...node('#comment'),text:value}),setText(n,value){n.text=value;},setElementText(n,value){n.text=value;for(const child of n.children)child.parent=null;n.children=[];},parentNode:n=>n?.parent??null,nextSibling(n){if(!n?.parent)return null;const siblings=n.parent.children;return siblings[siblings.indexOf(n)+1]??null;},patchProp:(n,key,_old,value)=>{n.props[key]=value;},insert(n,parent,anchor=null){if(n.parent)n.parent.children=n.parent.children.filter(c=>c!==n);const at=anchor?parent.children.indexOf(anchor):-1;n.parent=parent;if(at<0)parent.children.push(n);else parent.children.splice(at,0,n);},remove(n){if(n?.parent){n.parent.children=n.parent.children.filter(c=>c!==n);n.parent=null;}}});
 const app=renderer.createApp({render:()=>vue.h(component)}),warnings=[],errors=[];
 app.use(pinia.getActivePinia());app.component('DiySuspendedNavigation',vue.defineComponent({name:'AdjacentSuspendedNavigation',setup:()=>()=>vue.h('view',{'data-floating-nav':true})}));app.config.warnHandler=v=>warnings.push(v);app.config.errorHandler=v=>errors.push(v);
 const tree=node('root');app.mount(tree);let alive=true;
 function unmount(){if(alive){alive=false;r.hooks.onUnload?.();app.unmount();}}
 return{...r,tree,io,writes,sdk,get c(){return c;},async start(query={}){await r.start(query);},unmount,finish(){
  try{
   assert.deepEqual(warnings,[]);assert.deepEqual(errors.map(String),[]);assert.deepEqual(sdk,[]);
   assert.ok(writes.every(w=>['uni_token','uni_uid'].includes(w.key)), 'private history must never be persisted');
   assert.ok([...r.storage.keys()].every(key=>['uni_token','uni_uid'].includes(key)));
   for(const c of readPaths(this)){assert.equal(c.method,'GET');assert.match(c.header['Authori-zation'],/^Bearer /u);assert.equal(c.header['Form-type'],'h5');assert.notEqual(c.withCredentials,true);assert.deepEqual(Object.keys(c.data).sort(),['limit','page','start','stop']);assert.equal(c.data.limit,preview?5:15);assert.ok(Number.isSafeInteger(c.data.page)&&c.data.page>=1);assert.ok(c.data.start===0&&c.data.stop===0||c.data.start>0&&c.data.start%86400===57600&&c.data.stop%86400===57599);}
   if(!preview)assert.equal(io.length,readPaths(this).length);
  }finally{unmount();hook.useMemberSpending=original;r.stop();}
 }};
}
const preset=(r,label)=>css(r,'spending-period').find(n=>text(n)===label);
const actPreset=(r,label)=>fire(preset(r,label));
const dates=(r,start,stop)=>{
 fire(css(r,'spending-start-picker')[0],'onChange',start);fire(css(r,'spending-stop-picker')[0],'onChange',stop);fire(css(r,'spending-apply')[0]);
};

test('actual level spending card reads recent five independently while detection is pending, visible exact debit and more opens registered history',async()=>{
 const held=deferred(),r=mount({preview:true,send:c=>c.url.endsWith('/detection')?held.promise:undefined});
 try{await r.start({uid:999,page:7});assert.deepEqual(readPaths(r).map(c=>c.data),[{page:1,limit:5,start:0,stop:0}]);assert.deepEqual(levelPaths(r),['/api/user/level/detection']);assert.deepEqual(ids(r),records.slice(0,5).map(v=>v.id));
 assert.equal(css(r,'member-spending-row').length,5);assert.deepEqual(css(r,'member-spending-amount').slice(0,4).map(text),['-¥0.10','-¥0.20','-¥10.01','¥0.00']);assert.deepEqual(css(r,'member-spending-title').slice(0,4).map(text),['商城购物','购买会员','商城购物','购买会员']);assert.equal(text(css(r,'member-spending-day')[0]),'2026-12-04');assert.match(text(r.tree),/不包括退款或其他账单/);
 held.resolve(receipt(true));await tick();assert.deepEqual(levelPaths(r),['/api/user/level/detection','/api/user/level/info','/api/product/hot']);assert.equal(readPaths(r).length,1);assert.match(text(r.tree),/真实会员等级/);
 const registry=r.load(path.join(root,'src/config/navigation.ts'));assert.equal(registry.resolveRegisteredPageRoute(legacy),route);const pages=JSON.parse(fs.readFileSync(path.join(root,'src/pages.json'),'utf8')).pages.map(p=>'/'+p.path);assert.equal(pages.length,180);assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'))).digest('hex'),'b7e0e33d3cb011ab503f151e16648e2303d5fe3ac595b2341052926b36777cb7');assert.equal(pages[pages.indexOf('/pages/users/promoter_rank/index')+1],'/pages/user/promoterRank');assert.equal(pages[pages.indexOf('/pages/users/commission_rank/index')+1],'/pages/user/commissionRank');assert.equal(pages[pages.indexOf('/pages/users/user_return_list/index')+1],'/pages/order/refundList');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'))).digest('hex'),'086c5537aae33ba8c1bf8f1d9232ce1fafbc59643185cc9bd61f2b0df0854723');assert.equal(pages[pages.indexOf('/pages/users/user_spread_money/index')+1],'/pages/user/distributionLedgers');assert.equal(pages[pages.indexOf('/pages/users/promoter-list/index')+1],'/pages/user/promoterPeople');assert.equal(pages[pages.indexOf('/pages/users/promoter-order/index')+1],'/pages/user/promoterOrders');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'))).digest('hex'),'a9ad924a15e7eeec157776e059d805113242764085b03e8ad5b10dd1512d0596');assert.equal(pages[pages.indexOf('/pages/users/user_sgin_list/index')+1],'/pages/user/signRecords');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'))).digest('hex'),'2ed1ca39a5abc1c3ebaa22bdd5a74aa78747545b044a2215af1fae0f6b953ea9');assert.equal(pages[pages.indexOf('/pages/users/user_integral_detail/index')+1],'/pages/user/integralLogs');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'))).digest('hex'),'b6a59e92ce1088a04dc812cea3d641087169bee64d957624a043dd2e93793a95');assert.equal(pages[pages.indexOf('/pages/annex/vip_paid_rights/index')+1],'/pages/user/vipRights');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'))).digest('hex'),'1e02fdcac61d29be2d32f7b7818c42ea3e72185bac900c1de5d0742dcc3277d8');assert.equal(pages[pages.indexOf('/pages/annex/record_list/index')+1],'/pages/user/spendingRecords');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'))).digest('hex'),'1bde66b4bb9a3da9fd3fc975b66cdc62ef208ad7db4607cf868b79eb7e5a46b2');assert.equal(pages[pages.indexOf('/pages/users/privacy/index')+1],'/pages/user/legalContent');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'))).digest('hex'),'61e8c701e6b6ce5949b84209d4db2d655b41dea04ee9f1dfb71af6825d537497');assert.equal(pages[pages.indexOf('/pages/users/user_agreement_list/index')+1],'/pages/user/agreements');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'))).digest('hex'),'8f3d249e6f963d4b45619248d53711541eb297e97e177804e386d108be1d0306');assert.equal(pages[pages.indexOf('/pages/users/user_distribution_info/index')+1],'/pages/user/agentExplanation');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'))).digest('hex'),'159acf87633bbd58fac68d3ae6dd03ea7e33a8c48190d96fd25d4ad9178039af');assert.equal(pages[pages.indexOf('/pages/annex/vip_clause/index')+1],'/pages/user/memberClause');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/users/user_vip_areer/index'&&p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'))).digest('hex'),'38537f16975c306c9e0ce71b68f97b7c6bc74fedd710f44996f9ff95e39a7ac3');assert.equal(pages[pages.indexOf('/pages/users/user_vip_areer/index')+1],'/pages/user/growthRecords');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/users/user_bill/index'&&p!=='/pages/users/user_vip_areer/index'&&p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'))).digest('hex'),'a5c821886e97d0b76d57eeaf98c63d789102fc6153795b85a1c1ff41567dcd71');assert.equal(pages[pages.indexOf('/pages/users/user_bill/index')+1],'/pages/user/balanceLogs');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/goods/order_details/index'&&p!=='/pages/users/user_bill/index'&&p!=='/pages/users/user_vip_areer/index'&&p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'))).digest('hex'),'0dc885d1029ff537b280d88ccea5ba4fe5bf26351688549e35b1c5f56c6f712b');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/goods/order_after_details/index'&&p!=='/pages/goods/order_details/index'&&p!=='/pages/users/user_bill/index'&&p!=='/pages/users/user_vip_areer/index'&&p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'))).digest('hex'),'a472d6ff3299e89f3c332463e19f8373d7835463124d268ccb830a74b35a3d13');assert.equal(pages[pages.indexOf('/pages/user/profile')-1],'/pages/user/settings');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/user/settings'&&p!=='/pages/goods/order_after_details/index'&&p!=='/pages/goods/order_details/index'&&p!=='/pages/users/user_bill/index'&&p!=='/pages/users/user_vip_areer/index'&&p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'&&p!=='/pages/users/promoter_rank/index'&&p!=='/pages/users/commission_rank/index'&&p!=='/pages/users/user_return_list/index'))).digest('hex'),'512f522e6989001ad076ead069ccefb18bbf01171cc7288725fe4d5f6332fa6e');assert.ok(pages.includes(route));assert.ok(pages.includes('/pages/user/wallet'));assert.deepEqual([...registry.REGISTERED_PAGE_ROUTES].sort(),pages.sort());
 fire(css(r,'member-spending-more')[0]);fire(css(r,'member-spending-more')[0]);assert.deepEqual(r.navigations,[route]);assert.equal(readPaths(r).length,1);
 }finally{held.resolve(receipt(true));r.finish();}
});
test('disabled membership and failing level info cannot block independent owner spending preview or navigation',async()=>{
 for(const levelFail of[false,true]){
  const r=mount({preview:true,enabled:false,send:c=>levelFail&&c.url.endsWith('/level/info')?{transport:'level offline'}:undefined});
  try{await r.start();assert.equal(css(r,'member-spending-row').length,5);assert.equal(css(r,'recommendation-card').length,0);assert.equal(levelPaths(r).filter(p=>p==='/api/product/hot').length,0);assert.match(text(r.tree),levelFail?/level offline/:/会员等级暂未开放/);fire(css(r,'member-spending-more')[0]);assert.deepEqual(r.navigations,[route]);}finally{r.finish();}
 }
});
test('preview failure/empty states are honest and explicit retry reads only independent 5 row view',async()=>{
 let fail=true;const r=mount({preview:true,send:(c,r)=>c.url===apiPath?(fail?{transport:'offline'}:receipt(payload(r.auth.uid,c.data,{list:[],count:0}))):undefined});
 try{await r.start();assert.equal(css(r,'member-spending-amount').length,0);assert.match(text(r.tree),/消费记录读取失败/);assert.ok(!text(r.tree).includes('暂无消费记录'));const before=levelPaths(r);
 fail=false;fire(css(r,'member-spending-retry')[0]);await tick();assert.match(text(r.tree),/暂无消费记录/);assert.equal(css(r,'member-spending-amount').length,0);assert.deepEqual(levelPaths(r),before);assert.equal(readPaths(r).length,2);fire(css(r,'member-spending-more')[0]);assert.deepEqual(r.navigations,[route]);
 }finally{r.finish();}
});
test('guest membership card and full page never fetch private records; both retain explicit login affordance',async()=>{
 for(const preview of[true,false]){const r=mount({preview,authenticated:false});try{await r.start();assert.equal(r.io.length,0);assert.equal(css(r,preview?'member-spending-card':'spending-row').length,0);assert.equal(css(r,'spending-amount').length,0);assert.match(text(r.tree),/登录后查看/);
 const button=preview?nodes(r.tree,n=>n.tag==='button'&&text(n)==='去登录')[0]:css(r,'spending-login')[0];fire(button);assert.deepEqual(r.navigations,['/pages/auth/login']);}finally{r.finish();}}
});
test('full history presents stable 15+1 rows, preserves first row host, genuine zero and missing time, explicit more and repeatable end',async()=>{
 const r=mount();try{await r.start({uid:22,page:9});assert.equal(css(r,'theme-page').length,1);assert.equal(css(r,'spending-row').length,15);assert.equal(text(css(r,'spending-count')[0]),'共 16 条记录');assert.deepEqual(css(r,'spending-amount').slice(0,4).map(text),['-¥0.10','-¥0.20','-¥10.01','¥0.00']);assert.equal(text(css(r,'spending-date')[0]),'2026/12/04 00:00');
 const first=css(r,'spending-row')[0],old=handler(css(r,'spending-more')[0]);replay(old);replay(old);r.hooks.onReachBottom();await tick();assert.equal(css(r,'spending-row').length,16);assert.strictEqual(css(r,'spending-row')[0],first);assert.match(text(r.tree),/未记录时间/);assert.match(text(r.tree),/没有更多了/);assert.equal(css(r,'spending-more').length,0);
 replay(old);r.hooks.onReachBottom();await tick();assert.deepEqual(readPaths(r).map(c=>c.data),[{page:1,limit:15,start:0,stop:0},{page:2,limit:15,start:0,stop:0}]);assert.deepEqual(ids(r),records.map(v=>v.id));assert.deepEqual(r.navigations,[]);
 }finally{r.finish();}
});
test('Shanghai midnight presets and inclusive custom ranges use exact local day bounds, no request for malformed/reversed dates',async()=>{
 const original=Date.now;Date.now=()=>Date.parse('2026-12-03T16:00:01Z');const r=mount();
 try{await r.start();const day=Date.parse('2026-12-04T00:00:00+08:00')/1000;
 actPreset(r,'今日');await tick();assert.deepEqual(readPaths(r).at(-1).data,{page:1,limit:15,start:day,stop:day+86399});assert.deepEqual(ids(r),[116,115]);assert.match(text(r.tree),/2026-12-04 至 2026-12-04（上海时间，含首末日）/);assert.equal(preset(r,'今日').props['aria-selected'],true);
 actPreset(r,'昨日');await tick();assert.deepEqual(readPaths(r).at(-1).data,{page:1,limit:15,start:day-86400,stop:day-1});assert.deepEqual(ids(r),[114,113]);
 actPreset(r,'近7日');await tick();assert.deepEqual(readPaths(r).at(-1).data,{page:1,limit:15,start:day-6*86400,stop:day+86399});assert.equal(ids(r).includes(101),false);
 fire(css(r,'spending-custom')[0]);await tick();const before=readPaths(r).length,kept=ids(r);dates(r,'2026-12-04','2026-12-03');await tick();assert.match(text(r.tree),/开始日期不能晚于结束日期/);assert.deepEqual(ids(r),kept);assert.equal(readPaths(r).length,before);
 dates(r,'2026-02-30','2026-12-04');await tick();assert.match(text(r.tree),/请选择有效的上海日期/);assert.equal(readPaths(r).length,before);
 dates(r,'2026-12-03','2026-12-04');await tick();assert.equal(css(r,'spending-custom-range').length,0);assert.deepEqual(readPaths(r).at(-1).data,{page:1,limit:15,start:day-86400,stop:day+86399});assert.deepEqual(ids(r),[116,115,114,113]);assert.match(text(r.tree),/2026-12-03 至 2026-12-04/);
 actPreset(r,'全部');await tick();assert.deepEqual(readPaths(r).at(-1).data,{page:1,limit:15,start:0,stop:0});assert.equal(css(r,'spending-row').length,15);
 }finally{r.finish();Date.now=original;}
});
test('transport and malformed initial history never display fake zero, explicit retry distinguishes genuine empty',async()=>{
 let pass=false;const r=mount({send:(c,r)=>c.url===apiPath?(pass?receipt(payload(r.auth.uid,c.data,{list:[],count:0})):{transport:'network down'}):undefined});
 try{await r.start();assert.equal(css(r,'spending-amount').length,0);assert.equal(css(r,'spending-count').length,0);assert.equal(css(r,'spending-empty').length,0);assert.match(text(r.tree),/消费记录读取失败/);pass=true;fire(css(r,'spending-retry')[0]);await tick();assert.equal(text(css(r,'spending-count')[0]),'共 0 条记录');assert.match(text(r.tree),/当前日期范围暂无消费记录/);assert.equal(css(r,'spending-amount').length,0);
 }finally{r.finish();}
});
test('append transport failure retains explicit last accepted records; retry same page and scroll end does not duplicate',async()=>{
 let fail=true;const r=mount({send:c=>c.url===apiPath&&c.data.page===2&&fail?{transport:'offline'}:undefined});
 try{await r.start();r.hooks.onReachBottom();await tick();assert.equal(r.c.page.value,1);assert.equal(ids(r).length,15);assert.match(text(r.tree),/已显示上次读取/);r.hooks.onReachBottom();await tick();assert.equal(readPaths(r).length,2);fail=false;fire(css(r,'spending-retry')[0]);await tick();assert.equal(ids(r).length,16);assert.deepEqual(readPaths(r).map(c=>c.data.page),[1,2,2]);
 }finally{r.finish();}
});
for(const edge of['count','order'])test('cross-page '+edge+' changes require fresh page1 and cannot display mixed history',async()=>{
 let fail=true;const r=mount({send:(c,r)=>{if(c.url!==apiPath||!fail||c.data.page!==2)return;return receipt(payload(r.auth.uid,c.data,edge==='count'?{count:15,list:[]}:{list:[row(116)]}));}});
 try{await r.start();fire(css(r,'spending-more')[0]);await tick();assert.deepEqual(ids(r),[]);assert.equal(r.c.count.value,null);assert.match(text(r.tree),/消费记录已变化/);fail=false;fire(css(r,'spending-retry')[0]);await tick();assert.equal(ids(r).length,15);assert.deepEqual(readPaths(r).map(c=>c.data.page),[1,2,1]);
 }finally{r.finish();}
});
test('strict owner/version/window/count/row/type/date/exact amount checks reject all malformed and private legacy fields atomically',async()=>{
 const variants={
  owner:d=>d.owner_uid=22,version:d=>d.version=2,page:d=>d.page=2,limit:d=>d.limit=5,start:d=>d.start=1,stop:d=>d.stop=1,count:d=>d.count=1,
  global:d=>d.account=22,legacyId:d=>d.list[0].flow_id=77,phone:d=>d.list[0].phone='not-admitted',mark:d=>d.list[0].mark='not-admitted',order:d=>d.list[0].order_id='hidden',
  duplicate:d=>d.list[1].id=d.list[0].id,orderBy:d=>d.list.reverse(),sparse:d=>delete d.list[0],badType:d=>d.list[0].type=2,
  label:d=>d.list[0].title='余额充值',typeName:d=>d.list[0].type_name='退款',number:d=>d.list[0].price=0.1,negative:d=>d.list[0].price='-0.10',
  precision:d=>d.list[0].price='0.100',oversize:d=>d.list[0].price='10000000000.00',newline:d=>d.list[0].price='0.10\n',
  date:d=>d.list[0].day='2026-02-30',minute:d=>d.list[0].add_time='2026/12/04 24:00',partialDate:d=>d.list[0].add_time='',
 };
 let variant;const r=mount({send:(c,r)=>{if(c.url!==apiPath)return;const data=copy(payload(r.auth.uid,c.data));variants[variant]?.(data);return receipt(data);}});
 try{for(const name of Object.keys(variants)){variant=name;if(!r.io.length)await r.start();else fire(css(r,'spending-retry')[0]);await tick();assert.deepEqual(ids(r),[],name);assert.equal(r.c.count.value,null,name);assert.equal(r.c.loaded.value,false,name);assert.match(text(r.tree),/消费记录读取失败/,name);}
 variant=undefined;fire(css(r,'spending-retry')[0]);await tick();assert.equal(ids(r).length,15);assert.equal(css(r,'spending-count').length,1);
 }finally{r.finish();}
});
test('filtered time payload cannot include unrecorded or outside-window rows even with matching echo',async()=>{
 const original=Date.now;Date.now=()=>Date.parse('2026-12-04T03:00:01Z');let mode='zero';
 const r=mount({send:(c,r)=>c.url===apiPath&&c.data.start?receipt(payload(r.auth.uid,c.data,{count:1,list:[mode==='zero'?row(101,1,'1.00',''):row(101,1,'1.00','2026/12/03 23:59')]})):undefined});
 try{await r.start();actPreset(r,'今日');await tick();assert.deepEqual(ids(r),[]);assert.match(text(r.tree),/消费记录读取失败/);mode='outside';fire(css(r,'spending-retry')[0]);await tick();assert.deepEqual(ids(r),[]);assert.equal(r.c.loaded.value,false);}finally{r.finish();Date.now=original;}
});
test('reversed filter A→B→A replies, stale filter and old picker callbacks cannot replace newer page',async()=>{
 const original=Date.now;Date.now=()=>Date.parse('2026-12-04T03:00:01Z');
 const gates=[deferred(),deferred(),deferred()];let n=0;
 const r=mount({send:c=>c.url===apiPath?gates[n++]?.promise:undefined});
 try{await r.start();const oldAll=handler(preset(r,'全部'));actPreset(r,'今日');await tick();actPreset(r,'全部');await tick();assert.equal(n,3);assert.equal(r.c.loading.value,true);
 gates[0].resolve(receipt(payload(11,{page:1,limit:15,start:0,stop:0},{list:[row(999)],count:1})));gates[1].resolve({transport:'old query failed'});await tick();assert.equal(r.c.loading.value,true);assert.deepEqual(ids(r),[]);assert.equal(r.c.error.value,'');replay(oldAll);await tick();assert.equal(n,3);
 gates[2].resolve(receipt(payload(11,{page:1,limit:15,start:0,stop:0})));await tick();assert.equal(ids(r).length,15);assert.equal(r.c.loading.value,false);
 fire(css(r,'spending-custom')[0]);await tick();const oldPicker=handler(css(r,'spending-start-picker')[0],'onChange'),oldApply=handler(css(r,'spending-apply')[0]);actPreset(r,'今日');await tick();const before=readPaths(r).length,start=r.c.startDay.value;replay(oldPicker,{detail:{value:'1970-01-02'}});replay(oldApply);await tick();assert.equal(r.c.startDay.value,start);assert.equal(readPaths(r).length,before);
 }finally{for(const g of gates)g.resolve({transport:'retired'});r.finish();Date.now=original;}
});
for(const edge of ['hide','hide-show','unload','logout','owner','owner-ABA','renew'])test('late private records and cached controls retire across '+edge,async()=>{
 const held=deferred();let first=true;
 const r=mount({send:(c,r)=>c.url===apiPath&&c.data.page===2&&first?(first=false,held.promise):c.url===apiPath&&r.auth.uid===22?receipt(payload(22,c.data,{list:[row(221,7,'22.22')],count:1})):undefined});
 try{await r.start();const stale=[handler(preset(r,'今日')),handler(css(r,'spending-more')[0]),handler(css(r,'spending-refresh')[0])];fire(css(r,'spending-more')[0]);await tick();assert.equal(r.c.loading.value,true);
 if(edge==='hide')r.hooks.onHide();else if(edge==='hide-show'){r.hooks.onHide();r.hooks.onShow();}else if(edge==='unload')r.unmount();else if(edge==='logout')r.auth.clear();else if(edge==='owner')r.auth.setLogin('other',22);else if(edge==='owner-ABA'){r.auth.setLogin('other',22);await tick();r.auth.setLogin('synthetic-local-token',11);}else r.auth.setLogin(r.auth.token,11);
 await tick();const before=readPaths(r).length;held.resolve(receipt(payload(11,{page:2,limit:15,start:0,stop:0},{list:[row(999)],count:16})));await tick();for(const fn of stale)replay(fn);await tick();assert.equal(readPaths(r).length,before);assert.ok(!ids(r).includes(999));assert.deepEqual(r.navigations,[]);
 if(['hide','unload','logout'].includes(edge))assert.deepEqual(ids(r),[]);else if(edge==='owner'){assert.deepEqual(ids(r),[221]);assert.equal(readPaths(r).at(-1).header['Authori-zation'],'Bearer other');}else assert.equal(ids(r).length,15);
 }finally{held.resolve({transport:'retired'});r.finish();}
});
test('preview cached more and late read retire on account/hide and no old navigation; asynchronous navigation failure releases current CTA',async()=>{
 const held=deferred();let first=true;const r=mount({preview:true,send:c=>c.url===apiPath&&first?(first=false,held.promise):undefined});
 try{await r.start();const action=handler(css(r,'member-spending-more')[0]);let fail;
 r.uni.navigateTo=opts=>{r.navigations.push(opts.url);fail=opts.fail;};replay(action);assert.equal(r.c.navigating.value,true);held.resolve(receipt(payload(11,{page:1,limit:5,start:0,stop:0})));await tick();fail();assert.equal(r.c.navigating.value,false);assert.match(r.toasts.at(-1).title,/页面打开失败/);r.navigations.length=0;
 const old=handler(css(r,'member-spending-more')[0]);r.auth.setLogin('other',22);await tick();replay(old);assert.equal(r.navigations.length,0);assert.equal(readPaths(r).at(-1).header['Authori-zation'],'Bearer other');
 const current=handler(css(r,'member-spending-more')[0]);r.hooks.onHide();replay(current);assert.equal(r.navigations.length,0);assert.deepEqual(ids(r),[]);
 }finally{held.resolve({transport:'retired'});r.finish();}
});
test('H5 hash/document visibility and persisted actor changes clear private history without stale event effects or listeners',async()=>{
 const saved={window:global.window,document:global.document},listeners=new Map(),docListeners=new Map();
 global.window={location:{hash:'#'+route},addEventListener:(n,fn)=>listeners.set(n,fn),removeEventListener:(n,fn)=>{if(listeners.get(n)===fn)listeners.delete(n)}};
 global.document={visibilityState:'visible',documentElement:{style:{setProperty(){}}},addEventListener:(n,fn)=>docListeners.set(n,fn),removeEventListener:(n,fn)=>{if(docListeners.get(n)===fn)docListeners.delete(n)}};
 const r=mount();try{await r.start();const old=handler(css(r,'spending-more')[0]);global.window.location.hash='#/x';listeners.get('hashchange')();await tick();assert.deepEqual(ids(r),[]);replay(old);assert.equal(readPaths(r).length,1);
 global.window.location.hash='#'+legacy+'?uid=999';listeners.get('hashchange')();await tick();assert.equal(ids(r).length,15);assert.equal(readPaths(r).length,2);
 global.document.visibilityState='hidden';docListeners.get('visibilitychange')();await tick();assert.deepEqual(ids(r),[]);global.document.visibilityState='visible';docListeners.get('visibilitychange')();await tick();assert.equal(readPaths(r).length,3);
 r.storage.set('uni_token','other');r.storage.set('uni_uid',22);listeners.get('storage')();await tick();assert.equal(r.auth.uid,22);assert.equal(readPaths(r).at(-1).header['Authori-zation'],'Bearer other');assert.equal(readPaths(r).at(-1).data.page,1);
 r.hooks.onHide();assert.equal(listeners.size,0);assert.equal(docListeners.size,0);
 }finally{r.finish();if(saved.window===undefined)delete global.window;else global.window=saved.window;if(saved.document===undefined)delete global.document;else global.document=saved.document;}
});
