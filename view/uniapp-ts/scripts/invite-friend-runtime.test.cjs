// Real installed Vue render trees, real signed API decoder and page lifecycle;
// only native transport/navigation and synthetic data are substituted.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vue=require('vue'),pinia=require('pinia');
const {runtime,tick,deferred}=require('./uni-store-runtime.cjs');
const root=path.resolve(__dirname,'..'),route='/pages/user/inviteFriend',legacy='/pages/extension/invite_friend/index';
const apiPath='/api/v2/agent/invite_dashboard',pageFile='pages/user/inviteFriend.vue',hookFile='composables/useInviteFriend.ts';
const copy=value=>JSON.parse(JSON.stringify(value));
const signed=(id=81,expires=1999999999,signature='p'.repeat(43))=>'/api/assets/'+id+'?expires='+expires+'&signature='+signature;
const person=(uid,extra={})=>({uid,nickname:'测试好友'+uid,avatar:'/static/invite.png',spread_time:'2026.12.01 10:20',...extra});
const rows=(ids)=>ids.map(uid=>person(uid));
const all=[88,87,86,85,84,83,82,81],paid=[88,85,83];
function payload(owner,query,overrides={}){
 const ids=query.tab===0?all:paid;
 return{version:1,owner_uid:owner,tab:query.tab,page:query.page,limit:query.limit,price:'125.70',agreement:'<p>真实规则 <strong>请阅读</strong></p><ol><li>直接邀请</li><li>尊重意愿 &amp; 规则</li></ol>',list:rows(ids.slice((query.page-1)*5,query.page*5)),count:ids.length,...overrides};
}
const receipt=data=>({data});
function compile(file){
 const sfc=require('@vue/compiler-sfc'),dom=require('@vue/compiler-dom'),descriptor=sfc.parse(fs.readFileSync(file,'utf8'),{filename:file}).descriptor;
 return new Function('Vue',dom.compile(descriptor.template.content,{mode:'function',prefixIdentifiers:true,cacheHandlers:true,bindingMetadata:sfc.compileScript(descriptor,{id:'invite-mounted'}).bindings,
 isCustomElement:tag=>['view','text','image','picker','input','scroll-view','swiper','swiper-item'].includes(tag)}).code)(vue);
}
function nodes(tree,predicate){const result=[];function visit(n){if(predicate(n))result.push(n);for(const child of n.children??[])visit(child);}visit(tree);return result;}
const css=(r,name)=>nodes(r.tree,n=>String(n.props?.class??'').split(' ').includes(name));
const text=n=>n.tag==='#comment'?'':(n.text??'')+(n.children??[]).map(text).join('');
function handler(node,event='onTap'){const value=node?.props?.[event];assert.ok(value,`missing actual host ${event}`);return value;}
function replay(value,event={stopPropagation(){}}){for(const fn of Array.isArray(value)?value:[value])fn(event);}
function fire(node,event='onTap'){replay(handler(node,event));}
const ids=r=>r.c.rows.value.map(row=>row.uid);
function mount(options={}){
 const io=[],writes=[],sdk=[];
 // Instantiate actual target SFC exactly once, in a real Vue render host.
 const r=runtime({component:'components/diy/DiyLiveBroadcastCard.vue',platform:options.platform??'H5',authenticated:options.authenticated??true,storage:options.storage,send:call=>{
  const captured={url:call.url,method:call.method,header:copy(call.header??{}),data:copy(call.data??{}),withCredentials:call.withCredentials};
  io.push(captured);
  if(options.send){const result=options.send(call,r);if(result!==undefined)return result;}
  assert.equal(call.url,apiPath);return receipt(payload(r.auth.uid,call.data));
 }});
 const set=r.uni.setStorageSync,remove=r.uni.removeStorageSync;
 r.uni.setStorageSync=(key,value)=>{writes.push({kind:'set',key,value});return set(key,value);};r.uni.removeStorageSync=key=>{writes.push({kind:'remove',key});return remove(key);};
 for(const name of['login','getProvider','requestSubscribeMessage','navigateToMiniProgram','share','requestPayment','showShareMenu','getLocation','makePhoneCall'])r.uni[name]=(...args)=>{sdk.push({name,args});assert.fail('Invite dashboard must not call '+name);};
 const hook=r.load(path.join(root,'src',options.hookFile??hookFile)),hookName=options.hookName??'useInviteFriend',original=hook[hookName];let c;
 hook[hookName]=(...args)=>(c=original(...args));
 const file=path.join(root,'src',options.pageFile??pageFile),component=r.load(file).default;component.render=compile(file);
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
   assert.ok(writes.every(w=>['uni_token','uni_uid'].includes(w.key)), 'Invite personal data must never be stored');
   assert.ok([...r.storage.keys()].every(key=>['uni_token','uni_uid'].includes(key)));
   if(!options.pageFile)for(const call of io){assert.equal(call.url,apiPath);assert.equal(call.method,'GET');assert.match(call.header['Authori-zation'],/^Bearer /u);assert.equal(call.header['Form-type'],'h5');assert.notEqual(call.withCredentials,true);assert.deepEqual(Object.keys(call.data).sort(),['limit','page','tab']);assert.equal(call.data.limit,5);assert.ok([0,1].includes(call.data.tab));assert.ok(Number.isSafeInteger(call.data.page)&&call.data.page>=1);}
  }finally{unmount();hook[hookName]=original;r.stop();}
 }};
}
const tapTab=(r,n)=>fire(css(r,'invite-tab')[n]);
test('actual invited and paid dashboard shows own exact cumulative amount, safe rules, stable 5+3 pages and explicit poster only',async()=>{
 const r=mount();try{await r.start({uid:999,tab:1,page:9});assert.equal(css(r,'theme-page').length,1);assert.deepEqual(ids(r),all.slice(0,5));assert.equal(css(r,'invite-amount')[0].text,'¥125.70');
 assert.match(text(r.tree),/不代表可提现余额，也不保证未来收益/);assert.match(text(r.tree),/共 8 位/);assert.match(text(r.tree),/真实规则 请阅读/);assert.match(text(r.tree),/• 直接邀请/);assert.match(text(r.tree),/尊重意愿 & 规则/);
 assert.equal(css(r,'invite-tab')[0].props['aria-selected'],true);assert.equal(css(r,'invite-tab')[1].props['aria-selected'],false);assert.equal(css(r,'invite-time')[0].text,'邀请时间：2026.12.01 10:20');
 const first=css(r,'invite-result')[0],oldMore=handler(css(r,'invite-more')[0]);replay(oldMore);replay(oldMore);await tick();assert.deepEqual(ids(r),all);assert.strictEqual(css(r,'invite-result')[0],first);assert.equal(css(r,'invite-more').length,0);assert.match(text(r.tree),/没有更多了/);
 replay(oldMore);await tick();assert.equal(r.io.length,2);tapTab(r,1);await tick();assert.deepEqual(ids(r),paid);assert.equal(css(r,'invite-tab')[1].props['aria-selected'],true);assert.match(text(r.tree),/支付记录/);assert.match(text(r.tree),/共 3 位/);assert.deepEqual(r.io.map(c=>c.data),[{tab:0,page:1,limit:5},{tab:0,page:2,limit:5},{tab:1,page:1,limit:5}]);
 assert.deepEqual(r.navigations,[]);fire(css(r,'invite-poster')[0]);fire(css(r,'invite-poster')[0]);assert.deepEqual(r.navigations,['/pages/user/spread']);assert.equal(r.io.length,3);
 }finally{r.finish();}
});
test('guest only sees explicit login and never sends private dashboard or share calls',async()=>{
 const r=mount({authenticated:false});try{await r.start({uid:11});assert.equal(r.io.length,0);assert.equal(css(r,'invite-amount').length,0);assert.equal(css(r,'invite-tab').length,0);assert.equal(css(r,'invite-poster').length,0);assert.match(text(r.tree),/登录后查看/);fire(css(r,'invite-login')[0]);fire(css(r,'invite-login')[0]);assert.deepEqual(r.navigations,['/pages/auth/login']);}finally{r.finish();}
});
test('initial read failure is not zero earnings or empty list; explicit retry succeeds; absent rules/zero/empty and missing historic time honest',async()=>{
 let fail=true;const r=mount({send:(c,r)=>fail?{transport:'unavailable'}:receipt(payload(r.auth.uid,c.data,{price:'0.00',agreement:'',list:c.data.tab===0?[]:[person(88,{spread_time:''})],count:c.data.tab===0?0:1}))});
 try{await r.start();assert.equal(css(r,'invite-amount').length,0);assert.equal(css(r,'invite-empty').length,0);assert.equal(css(r,'invite-rule-text').length,0);assert.match(text(r.tree),/规则尚未读取/);assert.match(text(r.tree),/读取失败/);assert.equal(r.c.price.value,null);
 fail=false;fire(css(r,'invite-retry')[0]);await tick();assert.equal(css(r,'invite-amount')[0].text,'¥0.00');assert.match(text(r.tree),/暂无直接邀请好友/);assert.match(text(r.tree),/商家尚未配置活动规则/);tapTab(r,1);await tick();assert.match(text(r.tree),/邀请时间：未记录/);
 }finally{r.finish();}
});
test('load-more failure preserves last accepted rows/income labelled explicitly; retries exact next page, no implicit read',async()=>{
 let fail=true;const r=mount({send:c=>c.data.page===2&&fail?{transport:'offline'}:undefined});try{await r.start();fire(css(r,'invite-more')[0]);await tick();assert.deepEqual(ids(r),all.slice(0,5));assert.equal(r.c.page.value,1);assert.match(text(r.tree),/已显示上次读取/);assert.equal(css(r,'invite-more').length,0);assert.equal(r.io.length,2);
 fail=false;fire(css(r,'invite-retry')[0]);await tick();assert.deepEqual(ids(r),all);assert.equal(r.c.page.value,2);assert.deepEqual(r.io.map(c=>c.data.page),[1,2,2]);
 }finally{r.finish();}
});
for(const edge of['count','order','income','rules'])test('changing '+edge+' cross-page view must be explicitly refreshed, never silently combined',async()=>{
 let fail=true;const r=mount({send:(c,r)=>{
  if(!fail||c.data.page!==2)return;
  const data=payload(r.auth.uid,c.data);
  if(edge==='count'){data.count=7;data.list=data.list.slice(0,2);}if(edge==='order')data.list=[person(87),person(82),person(81)];if(edge==='income')data.price='126.10';if(edge==='rules')data.agreement='<p>规则已替换</p>';
  return receipt(data);
 }});try{await r.start();fire(css(r,'invite-more')[0]);await tick();assert.equal(r.c.price.value,null);assert.deepEqual(ids(r),[]);assert.match(text(r.tree),/记录已变化/);assert.equal(css(r,'invite-more').length,0);
 fail=false;fire(css(r,'invite-retry')[0]);await tick();assert.deepEqual(r.io.map(c=>c.data.page),[1,2,1]);assert.deepEqual(ids(r),all.slice(0,5));
 }finally{r.finish();}
});
test('malformed records and identity/page/count/money/unknown global fields reject complete response',async()=>{
 const variants={
  owner:d=>d.owner_uid=22,version:d=>d.version=2,tab:d=>d.tab=1,page:d=>d.page=2,limit:d=>d.limit=20,
  count:d=>d.count=0,negative:d=>d.count=-1,decimal:d=>d.price=0.1,negativeMoney:d=>d.price='-1.00',moneySuffix:d=>d.price='3.00\n',
  global:d=>d.carousel=[{nickname:'另一个账号',price:'99.99'}],rowExtra:d=>d.list[0].phone='not-admitted',sparse:d=>delete d.list[0],
  self:d=>d.list[4].uid=11,duplicate:d=>d.list[1].uid=d.list[0].uid,outOfOrder:d=>d.list.reverse(),futureMonth:d=>d.list[0].spread_time='2026.13.01 10:20',
  invalidDate:d=>d.list[0].spread_time='2026.02.30 10:20',controlName:d=>d.list[0].nickname='bad\u0000name',idString:d=>d.list[0].uid='88',
 };
 let variant;const r=mount({send:(c,r)=>{const d=payload(r.auth.uid,c.data);variants[variant]?.(d);return receipt(d);}});
 try{for(const label of Object.keys(variants)){variant=label;if(!r.io.length)await r.start();else fire(css(r,'invite-retry')[0]);await tick();assert.deepEqual(ids(r),[],label);assert.equal(r.c.price.value,null,label);assert.equal(r.c.loaded.value,false,label);assert.match(text(r.tree),/读取失败/,label);assert.ok(!text(r.tree).includes('另一个账号'));}variant=undefined;fire(css(r,'invite-retry')[0]);await tick();assert.equal(r.c.price.value,'125.70');}finally{r.finish();}
});
test('rules remain plain safe text; avatar owner-admitted preview only, foreign/malformed/bare and expired capability fallback',async t=>{
 const date=Date.now();t.mock.timers.enable({apis:['setTimeout','Date'],now:date});
 const future=signed(81,Math.floor(date/1000)+2),expired=signed(82,Math.floor(date/1000)-1);
 let fresh=future;
 const r=mount({send:(c,r)=>receipt(payload(r.auth.uid,c.data,{agreement:'<p>安全文字<script>LEAK_SCRIPT</script><a href="https://example.invalid">可读链接名称</a></p><img src="https://example.invalid/media" onerror="LEAK_EVENT"><img src="x"><p>&lt;img&gt; 文本</p>',list:[
  person(88,{avatar:fresh,nickname:'<img src=x> 好友'}),person(87,{avatar:'https://foreign.invalid'+future}),person(86,{avatar:'/api/assets/86'}),person(85,{avatar:expired}),person(84,{avatar:'https://cdn.example.test/valid.png'}),],count:5}))});
 try{await r.start();assert.equal(css(r,'invite-avatar').filter(n=>n.tag==='image').length,2);assert.equal(css(r,'invite-avatar').filter(n=>n.tag==='image')[0].props.src,future);assert.match(text(r.tree),/<img src=x> 好友/);assert.match(text(r.tree),/<img> 文本/);assert.match(text(r.tree),/可读链接名称/);assert.ok(!text(r.tree).includes('LEAK_SCRIPT'));assert.ok(!text(r.tree).includes('LEAK_EVENT'));assert.ok(!nodes(r.tree,n=>n.tag==='a'||n.tag==='rich-text').length);assert.match(text(r.tree),/部分头像预览已过期/);
 const oldError=handler(css(r,'invite-avatar').find(n=>n.tag==='image'),'onError');fresh=signed(81,Math.floor(date/1000)+10,'q'.repeat(43));fire(css(r,'invite-refresh')[0]);await tick();replay(oldError);await tick();assert.equal(css(r,'invite-avatar').find(n=>n.tag==='image').props.src,fresh);
 t.mock.timers.tick(11000);await tick();assert.equal(css(r,'invite-avatar').filter(n=>n.tag==='image').length,1);assert.equal(r.io.length,2);
 }finally{r.finish();t.mock.timers.reset();}
});
test('tab ABA, older response and old actionable controls cannot replace newer selection or start new read',async()=>{
 const gates=[deferred(),deferred(),deferred()];let n=0;
 const r=mount({send:()=>gates[n++].promise});try{await r.start();const firstPaid=handler(css(r,'invite-tab')[1]);tapTab(r,1);await tick();tapTab(r,0);await tick();assert.equal(r.c.loading.value,true);assert.equal(n,3);
 gates[0].resolve(receipt(payload(11,{tab:0,page:1,limit:5},{price:'99.99'})));gates[1].resolve({transport:'old paid error'});await tick();assert.equal(r.c.loading.value,true);assert.equal(r.c.price.value,null);assert.equal(r.c.error.value,'');replay(firstPaid);await tick();assert.equal(n,3);
 gates[2].resolve(receipt(payload(11,{tab:0,page:1,limit:5})));await tick();assert.equal(r.c.price.value,'125.70');assert.deepEqual(ids(r),all.slice(0,5));assert.equal(r.c.loading.value,false);
 }finally{for(const gate of gates)gate.resolve({transport:'retired'});r.finish();}
});
for(const edge of ['hide','hide-show','unload','logout','owner','owner-ABA','renew'])test('late private reads and cached tab/poster/media callback retire across '+edge,async()=>{
 const held=deferred();let gate=true;
 const r=mount({send:(c,r)=>c.data.page===2&&gate?(gate=false,held.promise):receipt(payload(r.auth.uid,c.data,{price:r.auth.uid===22?'22.22':'125.70'}))});
 try{await r.start();const stale=[handler(css(r,'invite-tab')[1]),handler(css(r,'invite-poster')[0]),handler(css(r,'invite-avatar').find(n=>n.tag==='image'),'onError')];
 fire(css(r,'invite-more')[0]);await tick();assert.equal(r.c.loading.value,true);
 if(edge==='hide')r.hooks.onHide();else if(edge==='hide-show'){r.hooks.onHide();r.hooks.onShow();}else if(edge==='unload')r.unmount();else if(edge==='logout')r.auth.clear();else if(edge==='owner')r.auth.setLogin('second',22);else if(edge==='owner-ABA'){r.auth.setLogin('second',22);await tick();r.auth.setLogin('synthetic-local-token',11);}else r.auth.setLogin(r.auth.token,11);
 await tick();const before=r.io.length,images=css(r,'invite-avatar').filter(n=>n.tag==='image').length;
 held.resolve(receipt(payload(11,{tab:0,page:2,limit:5},{list:[person(999),person(998),person(997)]})));await tick();
 for(const fn of stale)replay(fn);await tick();assert.equal(r.io.length,before);assert.deepEqual(r.navigations,[]);assert.ok(!ids(r).includes(999));assert.equal(css(r,'invite-avatar').filter(n=>n.tag==='image').length,images);
 if(['hide','unload','logout'].includes(edge)){assert.equal(r.c.price.value,null);assert.deepEqual(ids(r),[]);}else if(edge==='owner'){assert.equal(r.c.price.value,'22.22');assert.equal(r.io.at(-1).header['Authori-zation'],'Bearer second');}else{assert.equal(r.c.price.value,'125.70');}
 }finally{held.resolve({transport:'retired'});r.finish();}
});
test('H5 hash/visibility retire reads and action callbacks, resume current route only, remove listeners; storage mismatch fences owner',async()=>{
 const saved={window:global.window,document:global.document},listeners=new Map(),docListeners=new Map();
 global.window={location:{hash:'#'+route},addEventListener:(n,fn)=>listeners.set(n,fn),removeEventListener:(n,fn)=>{if(listeners.get(n)===fn)listeners.delete(n)}};
 global.document={visibilityState:'visible',documentElement:{style:{setProperty(){}}},addEventListener:(n,fn)=>docListeners.set(n,fn),removeEventListener:(n,fn)=>{if(docListeners.get(n)===fn)docListeners.delete(n)}};
 const r=mount();try{await r.start();const old=handler(css(r,'invite-poster')[0]);global.window.location.hash='#/x';listeners.get('hashchange')();await tick();assert.equal(r.c.price.value,null);replay(old);assert.deepEqual(r.navigations,[]);
 global.window.location.hash='#'+route+'?uid=22';listeners.get('hashchange')();await tick();assert.equal(r.c.price.value,'125.70');assert.equal(r.io.length,2);
 global.document.visibilityState='hidden';docListeners.get('visibilitychange')();await tick();assert.equal(r.c.price.value,null);global.document.visibilityState='visible';docListeners.get('visibilitychange')();await tick();assert.equal(r.io.length,3);
 r.storage.set('uni_token','other');r.storage.set('uni_uid',22);listeners.get('storage')();await tick();assert.equal(r.auth.uid,22);assert.equal(r.io.at(-1).header['Authori-zation'],'Bearer other');assert.equal(r.io.at(-1).data.page,1);
 r.hooks.onHide();assert.equal(listeners.size,0);assert.equal(docListeners.size,0);
 }finally{r.finish();if(saved.window===undefined)delete global.window;else global.window=saved.window;if(saved.document===undefined)delete global.document;else global.document=saved.document;}
});
test('registered alias and actual distributor task render: unfinished type1 goes to dashboard, unrelated tasks unchanged, old row tap retired',async()=>{
 const level=id=>({id,name:'等级'+id,grade:id,image:'',color:'#345',one_brokerage:10,two_brokerage:5,status:1,sum_task:6});
 const task=(id,extra={})=>({id,level_id:2,name:'任务'+id,type:id,number:5,desc:'任务说明',sort:id,status:1,is_must:1,finish:0,task_type_title:'还需3',speed:40,new_number:2,image:'',...extra});
 const r=mount({pageFile:'pages/users/user_distribution_level/index.vue',hookFile:'composables/useDistributorLevels.ts',hookName:'useDistributorLevels',send:(c,r)=>{
  if(c.url.endsWith('/level_list'))return receipt({user:{uid:r.auth.uid,nickname:'当前账号',avatar:'',brokerage_price:'2.00',agent_level:1,spread_count:2},level_list:[level(1),level(2)],level_info:level(1),current_grade:1,next_level:level(2)});
  if(c.url.endsWith('/level_task_list'))return receipt({list:[task(1),task(2),task(3),task(4),task(5),task(6,{type:1,finish:1})],speedAll:40});
  if(c.url.endsWith('/product/hot'))return receipt({owner_uid:r.auth.uid,page:c.data.page,limit:10,list:[]});assert.fail(c.url);
 }});
 try{await r.start();const registry=r.load(path.join(root,'src/config/navigation.ts'));assert.equal(registry.resolveRegisteredPageRoute(legacy),route);assert.equal(registry.resolveRegisteredPageRoute('/pages/users/user_spread_code/index'),'/pages/user/spread');
 const pages=JSON.parse(fs.readFileSync(path.join(root,'src/pages.json'),'utf8')).pages.map(p=>'/'+p.path);assert.equal(pages.length,177);assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'))).digest('hex'),'086c5537aae33ba8c1bf8f1d9232ce1fafbc59643185cc9bd61f2b0df0854723');assert.equal(pages[pages.indexOf('/pages/users/user_spread_money/index')+1],'/pages/user/distributionLedgers');assert.equal(pages[pages.indexOf('/pages/users/promoter-list/index')+1],'/pages/user/promoterPeople');assert.equal(pages[pages.indexOf('/pages/users/promoter-order/index')+1],'/pages/user/promoterOrders');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'))).digest('hex'),'a9ad924a15e7eeec157776e059d805113242764085b03e8ad5b10dd1512d0596');assert.equal(pages[pages.indexOf('/pages/users/user_sgin_list/index')+1],'/pages/user/signRecords');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'))).digest('hex'),'2ed1ca39a5abc1c3ebaa22bdd5a74aa78747545b044a2215af1fae0f6b953ea9');assert.equal(pages[pages.indexOf('/pages/users/user_integral_detail/index')+1],'/pages/user/integralLogs');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'))).digest('hex'),'b6a59e92ce1088a04dc812cea3d641087169bee64d957624a043dd2e93793a95');assert.equal(pages[pages.indexOf('/pages/annex/vip_paid_rights/index')+1],'/pages/user/vipRights');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'))).digest('hex'),'1e02fdcac61d29be2d32f7b7818c42ea3e72185bac900c1de5d0742dcc3277d8');assert.equal(pages[pages.indexOf('/pages/annex/record_list/index')+1],'/pages/user/spendingRecords');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'))).digest('hex'),'1bde66b4bb9a3da9fd3fc975b66cdc62ef208ad7db4607cf868b79eb7e5a46b2');assert.equal(pages[pages.indexOf('/pages/users/privacy/index')+1],'/pages/user/legalContent');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'))).digest('hex'),'61e8c701e6b6ce5949b84209d4db2d655b41dea04ee9f1dfb71af6825d537497');assert.equal(pages[pages.indexOf('/pages/users/user_agreement_list/index')+1],'/pages/user/agreements');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'))).digest('hex'),'8f3d249e6f963d4b45619248d53711541eb297e97e177804e386d108be1d0306');assert.equal(pages[pages.indexOf('/pages/users/user_distribution_info/index')+1],'/pages/user/agentExplanation');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'))).digest('hex'),'159acf87633bbd58fac68d3ae6dd03ea7e33a8c48190d96fd25d4ad9178039af');assert.equal(pages[pages.indexOf('/pages/annex/vip_clause/index')+1],'/pages/user/memberClause');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/users/user_vip_areer/index'&&p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'))).digest('hex'),'38537f16975c306c9e0ce71b68f97b7c6bc74fedd710f44996f9ff95e39a7ac3');assert.equal(pages[pages.indexOf('/pages/users/user_vip_areer/index')+1],'/pages/user/growthRecords');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/users/user_bill/index'&&p!=='/pages/users/user_vip_areer/index'&&p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'))).digest('hex'),'a5c821886e97d0b76d57eeaf98c63d789102fc6153795b85a1c1ff41567dcd71');assert.equal(pages[pages.indexOf('/pages/users/user_bill/index')+1],'/pages/user/balanceLogs');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/goods/order_details/index'&&p!=='/pages/users/user_bill/index'&&p!=='/pages/users/user_vip_areer/index'&&p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'))).digest('hex'),'0dc885d1029ff537b280d88ccea5ba4fe5bf26351688549e35b1c5f56c6f712b');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/goods/order_after_details/index'&&p!=='/pages/goods/order_details/index'&&p!=='/pages/users/user_bill/index'&&p!=='/pages/users/user_vip_areer/index'&&p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'))).digest('hex'),'a472d6ff3299e89f3c332463e19f8373d7835463124d268ccb830a74b35a3d13');assert.equal(pages[pages.indexOf('/pages/user/profile')-1],'/pages/user/settings');assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(pages.filter(p=>p!=='/pages/user/settings'&&p!=='/pages/goods/order_after_details/index'&&p!=='/pages/goods/order_details/index'&&p!=='/pages/users/user_bill/index'&&p!=='/pages/users/user_vip_areer/index'&&p!=='/pages/annex/vip_clause/index'&&p!=='/pages/users/user_distribution_info/index'&&p!=='/pages/users/user_agreement_list/index'&&p!=='/pages/users/privacy/index'&&p!=='/pages/annex/record_list/index'&&p!=='/pages/annex/vip_paid_rights/index'&&p!=='/pages/users/user_integral_detail/index'&&p!=='/pages/users/user_sgin_list/index'&&p!=='/pages/users/user_spread_money/index'&&p!=='/pages/users/promoter-list/index'&&p!=='/pages/users/promoter-order/index'))).digest('hex'),'512f522e6989001ad076ead069ccefb18bbf01171cc7288725fe4d5f6332fa6e');assert.ok(pages.includes(route));assert.ok(pages.includes('/pages/user/spendingRecords'));assert.ok(pages.includes('/pages/user/wallet'));assert.deepEqual([...registry.REGISTERED_PAGE_ROUTES].sort(),pages.sort());
 const buttons=css(r,'task-button');assert.deepEqual(buttons.map(text),['去邀请','去逛逛','去逛逛','去邀请','去邀请','已完成']);const old=handler(buttons[0]);
 for(const button of buttons.slice(0,5))fire(button);assert.deepEqual(r.navigations,[route,'/pages/goods/list','/pages/goods/list','/pages/user/spread','/pages/user/spread']);assert.equal(buttons[5].props.onTap,undefined);
 r.auth.setLogin('other',22);await tick();replay(old);assert.equal(r.navigations.length,5);fire(css(r,'task-button')[0]);assert.equal(r.navigations.at(-1),route);assert.equal(r.navigations.length,6);assert.ok(r.io.every(c=>c.method==='GET'&&!c.url.includes('invite_dashboard')));
 }finally{r.finish();}
});
