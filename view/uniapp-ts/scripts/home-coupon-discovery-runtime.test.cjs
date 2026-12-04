const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const path = require('node:path');
const { runtime, tick, deferred } = require('./uni-store-runtime.cjs');
const root = path.resolve(__dirname, '..');
const DAILY = '/api/v2/get_today_coupon', NEW = '/api/v2/new_coupon', AD = '/api/get_open_adv';
const day = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
const key = (kind, uid=11) => 'cinashop_home_coupon_presented_v1_'+kind+'_'+uid;
const payload = (id = 7, change = {}) => ({ id, coupon_title:'测试优惠券 '+id, coupon_type:1, coupon_price:5.5,
  use_min_price:10.25, coupon_time:7, start_time:0, end_time:0, ...change });
const discount = (id=8) => payload(id,{coupon_type:2,coupon_price:85.25,use_min_price:0,coupon_time:0,start_time:'2030-08-25',end_time:'2030-08-27'});
const daily = (...list) => ({data:{list,image:'ignored-unsafe-image'}});
const newcomer = (show,...list) => ({data:{list,image:'',show}});
const ad = {status:1,time:20,interval_time:24,type:'pic',value:[{id:0,gid:0,sort:0,status:1,img:'/static/logo.png',link:'/pages/user/couponCenter',comment:'',add_time:''}],video_link:''};
const disabledAd = {status:0,time:3,interval_time:24,type:'pic',value:[],video_link:''};
// Multiple independent page lifecycles own document/window listeners. Model
// native event registration without replacing another listener of the same type.
function eventHost(fields) {
  const handlers=new Map();
  const target={...fields,addEventListener(name,fn){let set=handlers.get(name);if(!set)handlers.set(name,set=new Set());set.add(fn);},
    removeEventListener(name,fn){const set=handlers.get(name);if(set){set.delete(fn);if(!set.size)handlers.delete(name);}}};
  return {target,handlers,dispatch(name){for(const fn of [...(handlers.get(name)??[])])fn({type:name});}};
}
const page = {title:'测试首页',is_show:1,value:[]};
const defaultReply = c => c.url===DAILY?daily(payload(),discount()):c.url===NEW?newcomer(1,payload(9)):c.url===AD?{data:disabledAd}:
  c.url.includes('/diy/diy_version/')?{data:{version:'home-1'}}:c.url.includes('/diy/get_diy/')?{data:page}:c.url.endsWith('/products')?{data:{list:[],count:0}}:{data:[]};
function mount(override=()=>undefined,options={}) {
  const wire=[];
  const r=runtime({component:'pages/index/index.vue',platform:'H5',send:c=>{wire.push(c);return override(c)??defaultReply(c);},...options});
  return {...r,wire,popup:()=>r.checkout.homeCouponDiscovery.presentation.value,
    discovery:()=>wire.filter(c=>[DAILY,NEW].includes(c.url)),ids:()=>r.checkout.homeCouponDiscovery.presentation.value?.cards.map(c=>c.id)??[]};
}
const noIssue = r => {
  assert.ok(r.discovery().every(c=>c.method==='GET'&&Object.keys(c.data).length===0));
  assert.equal(r.wire.filter(c=>c.method==='POST'||/coupon\/receive|claim|receipt/.test(c.url)).length,0);
};
function returnHome(r) { r.hooks.onHide(); r.hooks.onShow(); return tick(); }
test('actual registered H5 home logs in, presents exact cash/discount/day/date values and only browses the established centre',async()=>{
  const r=mount(()=>undefined,{authenticated:false});try{
    await r.start();assert.deepEqual(r.discovery(),[]);assert.equal(r.popup(),null);r.auth.setLogin('signed-a',11);await tick();
    assert.deepEqual(r.discovery().map(c=>[c.url,c.header['Authori-zation']]),[[DAILY,'Bearer signed-a']]);
    assert.equal(r.popup().kind,'daily');assert.equal(r.popup().count,2);
    assert.deepEqual(r.popup().cards,[{id:7,title:'测试优惠券 7',benefit:'¥5.50',threshold:'满 ¥10.25 可用',validity:'领取后 7 天内可用'},
      {id:8,title:'测试优惠券 8',benefit:'8.525折',threshold:'无门槛',validity:'发放期 2030-08-25 至 2030-08-27'}]);
    assert.equal(r.storage.get(key('daily')),day());assert.equal(r.storage.has(key('newcomer')),false);assert.equal(r.checkout.homePopupActive.value,true);
    r.checkout.homeCouponDiscovery.close();await tick();assert.equal(r.popup().kind,'newcomer');assert.deepEqual(r.ids(),[9]);assert.equal(r.storage.get(key('newcomer')),'shown');
    r.checkout.homeCouponDiscovery.browse();assert.equal(r.popup(),null);assert.deepEqual(r.navigations,['/pages/user/couponCenter']);await returnHome(r);
    assert.deepEqual(r.discovery().map(c=>c.url),[DAILY,NEW]);assert.equal(r.popup(),null);noIssue(r);
    assert.equal(r.storage.has('tagDate'),false);assert.equal(r.storage.has('oldUser'),false);
  }finally{r.stop();}
});
test('actual H5 home daily empty and same-day presentation use signed newcomer fallback; show=0 is not a suppression record',async()=>{
  let show=0;
  const r=mount(c=>c.url===DAILY?daily():c.url===NEW?newcomer(show,payload(12)):undefined);
  try{await r.start();assert.deepEqual(r.discovery().map(c=>c.url),[DAILY,NEW]);assert.equal(r.popup(),null);assert.equal(r.storage.has(key('daily')),false);assert.equal(r.storage.has(key('newcomer')),false);
    show=1;await returnHome(r);assert.equal(r.popup().kind,'newcomer');assert.deepEqual(r.ids(),[12]);r.checkout.homeCouponDiscovery.close();await returnHome(r);
    assert.deepEqual(r.discovery().map(c=>c.url),[DAILY,NEW,DAILY,NEW,DAILY]);assert.equal(r.popup(),null);noIssue(r);
  }finally{r.stop();}
  const same=mount(()=>undefined,{storage:new Map([[key('daily'),day()]])});try{await same.start();assert.deepEqual(same.discovery().map(c=>c.url),[NEW]);assert.equal(same.popup().kind,'newcomer');}
  finally{same.stop();}
});
test('daily browse never starts a newcomer read while leaving; account/day keys are isolated across logout, A→B and return',async()=>{
  const r=mount(c=>[DAILY,NEW].includes(c.url)?c.url===DAILY?daily(payload(c.header['Authori-zation']==='Bearer actor-b'?22:11)):newcomer(1,payload(33)):undefined);
  try{await r.start();assert.deepEqual(r.ids(),[11]);r.checkout.homeCouponDiscovery.browse();assert.deepEqual(r.discovery().map(c=>c.url),[DAILY]);assert.equal(r.storage.get(key('daily',11)),day());
    r.auth.setLogin('actor-b',22);await tick();assert.deepEqual(r.ids(),[22]);assert.equal(r.storage.get(key('daily',22)),day());assert.equal(r.storage.has(key('newcomer',11)),false);
    r.auth.clear();assert.equal(r.popup(),null);await tick();assert.equal(r.discovery().length,2);r.auth.setLogin('actor-a-again',11);await tick();assert.equal(r.popup().kind,'newcomer');
    assert.deepEqual(r.ids(),[33]);assert.equal(r.storage.get(key('newcomer',11)),'shown');assert.equal(r.storage.has(key('newcomer',22)),false);noIssue(r);
  }finally{r.stop();}
});
test('failed, malformed and expired-auth marketing replies neither forge cards nor log out/navigate; retry remains possible',async()=>{
  for(const failure of [{transport:'network'},{status:500},{status:410000},{data:{}},daily(payload(1,{coupon_price:'5.50'})),daily(payload(1),payload(1)),
    daily(payload(1,{coupon_title:'\u0000'})),daily(payload(1,{coupon_price:-4})),daily(payload(1,{coupon_type:2,coupon_price:120})),
    daily(payload(1,{coupon_time:-1})),daily(payload(1,{start_time:'2030-02-30'})),daily(...Array.from({length:11},(_,i)=>payload(i+1)))]) {
    let first=true;const r=mount(c=>c.url===DAILY&&first?(first=false,failure):undefined);
    try{await r.start();assert.equal(r.popup(),null,JSON.stringify(failure));assert.equal(r.storage.has(key('daily')),false);assert.equal(r.storage.has(key('newcomer')),false);
      assert.equal(r.auth.isLoggedIn,true);assert.deepEqual(r.navigations,[]);assert.deepEqual(r.discovery().map(c=>c.url),[DAILY]);await returnHome(r);assert.equal(r.popup().kind,'daily');noIssue(r);
    }finally{r.stop();}
  }
});
test('newcomer empty or malformed show cannot become a member suppression record; validated large list is visibly bounded',async()=>{
  for(const failure of [newcomer(1),newcomer('1',payload(1)),{data:{list:[payload(1)]}},newcomer(1,payload(1,{end_time:'2030-01-00'}))]){
    let once=true;const r=mount(c=>c.url===DAILY?daily():c.url===NEW&&once?(once=false,failure):undefined);
    try{await r.start();assert.equal(r.popup(),null);assert.equal(r.storage.has(key('newcomer')),false);await returnHome(r);assert.equal(r.popup().kind,'newcomer');noIssue(r);}
    finally{r.stop();}
  }
  const r=mount(c=>c.url===DAILY?daily():c.url===NEW?newcomer(1,...Array.from({length:15},(_,i)=>payload(i+1))):undefined);
  try{await r.start();assert.equal(r.popup().count,15);assert.equal(r.popup().cards.length,10);noIssue(r);}finally{r.stop();}
});
test('old account and old session daily responses cannot publish or suppress newer actor records, in either completion order',async()=>{
  for(const ending of ['account','session'])for(const old of [daily(payload(41)),{status:410000},{transport:'old offline'}]){
    const wait=deferred();let calls=0;
    const r=mount(c=>c.url===DAILY?(++calls===1?wait.promise:daily(payload(42))):undefined);
    try{await r.start();assert.equal(r.popup(),null);if(ending==='account')r.auth.setLogin('actor-b',22);else r.auth.setLogin('synthetic-local-token',11);
      await tick();assert.deepEqual(r.ids(),[42]);wait.resolve(old);await tick();assert.deepEqual(r.ids(),[42]);
      if(ending==='account')assert.equal(r.storage.has(key('daily',11)),false);assert.equal(r.auth.isLoggedIn,true);assert.deepEqual(r.navigations,[]);noIssue(r);
    }finally{wait.resolve(old);r.stop();}
  }
});
test('hide/unload reject old daily/newcomer success and never adopt old popup content',async()=>{
  for(const which of ['daily','newcomer'])for(const boundary of ['hide','logout','unload']){
    const wait=deferred(),r=mount(c=>c.url===DAILY?(which==='daily'?wait.promise:daily()):c.url===NEW&&which==='newcomer'?wait.promise:undefined);
    try{await r.start();assert.equal(r.popup(),null);if(boundary==='logout')r.auth.clear();else r.hooks[boundary==='hide'?'onHide':'onUnload']();
      wait.resolve(which==='daily'?daily(payload(50)):newcomer(1,payload(50)));await tick();assert.equal(r.popup(),null);assert.equal(r.storage.has(key(which)),false);
      if(boundary==='unload'){const before=r.discovery().length;r.hooks.onShow();await tick();assert.equal(r.discovery().length,before);}noIssue(r);
    }finally{wait.resolve(daily());r.stop();}
  }
});
test('H5 hash replacement clears old popup and discards old newcomer result without blocking normal route browsing',async()=>{
  const desc=Object.getOwnPropertyDescriptor(globalThis,'window'),events=eventHost({location:{hash:'#/pages/index/index'}}),handlers=events.handlers;
  Object.defineProperty(globalThis,'window',{configurable:true,value:events.target});
  const wait=deferred();let discoveries=0;const r=mount(c=>c.url===NEW&&++discoveries===1?wait.promise:undefined);
  try{await r.start();assert.equal(r.popup().kind,'daily');r.checkout.homeCouponDiscovery.close();await tick();
    window.location.hash='#/pages/user/index';events.dispatch('hashchange');assert.equal(r.popup(),null);wait.resolve(newcomer(1,payload(51)));await tick();assert.equal(r.storage.has(key('newcomer')),false);
    window.location.hash='#/pages/index/index';events.dispatch('hashchange');await tick();assert.equal(r.popup().kind,'newcomer');assert.deepEqual(r.ids(),[9]);noIssue(r);
  }finally{wait.resolve(newcomer(0));r.stop();assert.equal(handlers.size,0);if(desc)Object.defineProperty(globalThis,'window',desc);else delete globalThis.window;}
});
test('Shanghai midnight replaces a pending previous-day response with a fresh daily read',async()=>{
  const realNow=Date.now,realSet=setTimeout,realClear=clearTimeout;let now=Date.parse('2030-08-26T15:59:59Z'),next=1;const timers=new Map();
  Date.now=()=>now;global.setTimeout=(fn,delay,...args)=>{const id=next++;timers.set(id,{due:now+Number(delay||0),fn,args});return id;};global.clearTimeout=id=>timers.delete(id);
  const wait=deferred();let calls=0;const r=mount(c=>c.url===DAILY?(++calls===1?wait.promise:daily(payload(62))):undefined);
  try{await r.start();assert.equal(day(),'2030-08-26');assert.equal(r.popup(),null);now+=2000;for(const [id,t] of [...timers])if(t.due<=now&&timers.delete(id))t.fn(...t.args);
    await tick();assert.equal(day(),'2030-08-27');assert.deepEqual(r.ids(),[62]);wait.resolve(daily(payload(61)));await tick();assert.deepEqual(r.ids(),[62]);
    assert.equal(r.storage.get(key('daily')),'2030-08-27');assert.equal(calls,2);noIssue(r);
  }finally{wait.resolve(daily());r.stop();Date.now=realNow;global.setTimeout=realSet;global.clearTimeout=realClear;}
});
test('opening ad owns modal first; delayed ad/discovery never stacks over user interaction or blocks product reads',async()=>{
  const wait=deferred(),r=mount(c=>c.url===AD?wait.promise:undefined);
  try{await r.start();assert.equal(r.discovery().length,0);assert.ok(r.wire.some(c=>c.url.endsWith('/products')));assert.equal(r.checkout.diyPageActive.value,true);
    wait.resolve({data:ad});await tick();assert.equal(r.checkout.showOpenAdv.value,true);assert.equal(r.popup(),null);assert.equal(r.discovery().length,0);assert.equal(r.checkout.homePopupActive.value,true);
    r.checkout.closeOpenAdv();await tick();assert.equal(r.checkout.showOpenAdv.value,false);assert.equal(r.popup().kind,'daily');noIssue(r);
  }finally{wait.resolve({data:ad});r.stop();}
  const later=deferred();let once=true;const x=mount(c=>c.url===DAILY&&once?(once=false,later.promise):undefined);
  try{await x.start();x.checkout.markHomeInteraction();later.resolve(daily(payload(71)));await tick();assert.equal(x.popup(),null);assert.equal(x.storage.has(key('daily')),false);
    await returnHome(x);assert.equal(x.popup().kind,'daily');noIssue(x);
  }finally{later.resolve(daily());x.stop();}
});
test('verified empty DIY page may use fallback home; maintenance, disabled DIY, and opening-ad link do not produce an overlapping invitation',async()=>{
  for(const response of [{data:[]},{status:410010,msg:'维护'},{data:{...page,is_show:0}}]){
    const r=mount(c=>c.url.includes('/diy/get_diy/')?response:undefined);
    try{await r.start();if(Array.isArray(response.data)){assert.equal(r.checkout.diyPhase.value,'empty');assert.equal(r.popup().kind,'daily');}
      else{assert.equal(r.popup(),null);assert.equal(r.discovery().length,0);}noIssue(r);
    }finally{r.stop();}
  }
  const r=mount(c=>c.url===AD?{data:ad}:undefined);try{await r.start();assert.equal(r.checkout.showOpenAdv.value,true);r.checkout.followOpenAdv();await tick();
    assert.equal(r.popup(),null);assert.equal(r.discovery().length,0);assert.deepEqual(r.navigations,['/pages/user/couponCenter']);noIssue(r);
  }finally{r.stop();}
});
test('presentation suppression tolerates failed local storage without extending it to another account',async()=>{
  const r=mount();r.uni.setStorageSync=(k,v)=>{if(k.startsWith('cinashop_home_coupon_'))throw Error('quota');r.storage.set(k,v);};
  try{await r.start();assert.equal(r.popup().kind,'daily');r.checkout.homeCouponDiscovery.close();await tick();r.checkout.homeCouponDiscovery.close();await returnHome(r);assert.equal(r.popup(),null);
    r.auth.setLogin('other',22);await tick();assert.equal(r.popup().kind,'daily');assert.equal(r.storage.has(key('daily')),false);noIssue(r);
  }finally{r.stop();}
});
test('actual homepage and child presentation bind escaped text, one modal owner and explicit browse/dismiss only',()=>{
  const home=fs.readFileSync(path.join(root,'src/pages/index/index.vue'),'utf8'),child=fs.readFileSync(path.join(root,'src/components/HomeCouponDiscovery.vue'),'utf8');
  const manifest=JSON.parse(fs.readFileSync(path.join(root,'src/pages.json'),'utf8'));
  assert.ok(manifest.pages.some(p=>p.path==='pages/index/index'));assert.ok(manifest.pages.some(p=>p.path==='pages/user/couponCenter'));
  assert.match(home,/<HomeCouponDiscovery v-else-if="homeCouponPresentation".+@close="homeCouponDiscovery.close".+@browse="homeCouponDiscovery.browse"/);
  assert.match(home,/<DiyGlobalFooter[^>]+:modal="homePopupActive"/);assert.match(home,/@touchstart.capture="markHomeInteraction"/);
  assert.match(child,/\{\{ card\.title \}\}/);assert.match(child,/\{\{ card\.benefit \}\}/);assert.match(child,/\{\{ card\.validity \}\}/);
  assert.match(child,/前往领券中心/);assert.match(child,/稍后查看/);assert.doesNotMatch(child,/恭喜|领取成功|已领取|<rich-text|v-html|<image/);
});
test('old signed success arriving first cannot present while the replacement account is pending',async()=>{
  const a=deferred(),b=deferred();let calls=0;const r=mount(c=>c.url===DAILY?(++calls===1?a.promise:b.promise):undefined);
  try{await r.start();r.auth.setLogin('actor-b',22);await tick();a.resolve(daily(payload(81)));await tick();assert.equal(r.popup(),null);
    assert.equal(r.storage.has(key('daily',11)),false);b.resolve(daily(payload(82)));await tick();assert.deepEqual(r.ids(),[82]);noIssue(r);
  }finally{a.resolve(daily());b.resolve(daily());r.stop();}
});
test('hidden document and stale opening-ad generation cannot consume a future homepage popup',async()=>{
  const doc=Object.getOwnPropertyDescriptor(globalThis,'document'),events=eventHost({visibilityState:'visible',documentElement:{style:{setProperty(){},removeProperty(){}}}}),handlers=events.handlers;
  Object.defineProperty(globalThis,'document',{configurable:true,value:events.target});
  const wait=deferred();let once=true;const r=mount(c=>c.url===DAILY&&once?(once=false,wait.promise):undefined);
  try{await r.start();document.visibilityState='hidden';events.dispatch('visibilitychange');wait.resolve(daily(payload(91)));await tick();
    assert.equal(r.popup(),null);assert.equal(r.storage.has(key('daily')),false);document.visibilityState='visible';events.dispatch('visibilitychange');await tick();assert.deepEqual(r.ids(),[7,8]);noIssue(r);
  }finally{wait.resolve(daily());r.stop();assert.equal(handlers.size,0);if(doc)Object.defineProperty(globalThis,'document',doc);else delete globalThis.document;}
  const old=deferred(),fresh=deferred();let ads=0;const x=mount(c=>c.url===AD?(++ads===1?old.promise:fresh.promise):undefined);
  try{await x.start();x.hooks.onHide();x.hooks.onShow();await tick();old.resolve({data:ad});await tick();assert.equal(x.checkout.showOpenAdv.value,false);
    assert.equal(x.discovery().length,0);fresh.resolve({data:disabledAd});await tick();assert.equal(x.popup().kind,'daily');noIssue(x);
  }finally{old.resolve({data:ad});fresh.resolve({data:disabledAd});x.stop();}
});
