const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { runtime, tick, deferred } = require('./uni-store-runtime.cjs');
const invoice = require('../../common/test/buyerInvoiceFixture.cjs');
const root = path.resolve(__dirname, '..');
const item = {id:1,productId:70,unique:'synthetic-sku',cartNum:2,type:0,isNew:1,isValid:true,
  productInfo:{price:'10.00',storeName:'测试商品',image:'',stock:5,otPrice:'',suk:'红色',systemFormId:0,productType:0},sumPrice:'20.00'};
const store = (id,latitude,longitude,change={}) => ({id,name:'测试门店 '+id,introduction:'',phone:'00000000000',address:'测试区域',detailed_address:'测试门牌 '+id,
  image:'',latitude,longitude,valid_time:'08:00-20:00',day_time:'周一至周日',...change});
const admitted = [store(1,'0','0.009'),store(2,'0','0'),store(3,'0','-0.00899'),store(4,'0.01169','0'),store(5,'bad','0'),store(6,'-0.009','0')];
const ranked = [ {...admitted[1],distance:0,range:'0m'}, {...admitted[2],distance:999,range:'999m'},
  {...admitted[0],distance:1000,range:'1.0km'}, {...admitted[5],distance:1000,range:'1.0km'}, {...admitted[3],distance:1299,range:'1.2km'}, admitted[4] ];
const isStores = c => c.url.endsWith('/api/store/list');
const isNearby = c => isStores(c) && Object.prototype.hasOwnProperty.call(c.data ?? {},'latitude');
const isQuote = c => c.url.endsWith('/api/order/confirm') || c.url.includes('/api/order/computed/');
const fixture = (c,cartItem=item,stores=admitted) => {
  if(c.url.endsWith('/api/invoice')) return {data:invoice.page({kind:'titles',cursor:c.data.cursor??null,limit:c.data.limit??20})};
  if(c.url.endsWith('/api/cart/list'))return{data:[cartItem]};
  if(c.url.endsWith('/api/address/list'))return{data:[{id:21,real_name:'测试收货人',phone:'00000000000',is_default:1}]};
  if(isStores(c))return{data:isNearby(c)?ranked:stores};
  if(c.url.includes('/api/coupons/order/'))return{data:[],headers:{}};
  if(c.url.endsWith('/api/order/check_shipping'))return{data:{kind:'bargain',cartIds:[cartItem.id],activityId:40,methods:[2],shippingTypes:[2],requiresAddress:true,stores:[stores[0]]}};
  if(isQuote(c))return{data:{orderKey:'checkout_key1',quoteToken:'a'.repeat(32),addressInfo:c.data.addressId?{id:c.data.addressId}:null,
    cartInfo:[{...cartItem,truePrice:'9.00',sumPrice:'20.00'}],priceGroup:{sumPrice:'20.00',totalPrice:'18.00',pay_price:c.data.shippingType===2?'18.00':'21.00',
      total_postage:'6.00',storePostageDiscount:'3.00',pay_postage:'3.00',vipPrice:'2.00',levelPrice:'0.00',memberPrice:'2.00',couponPrice:'0.00',deduction_price:'0.00',
      firstOrderPrice:'0.00',usedIntegral:0,SurplusIntegral:100,pay_integral:0}}};
  if(c.url.includes('/api/order/create/'))return{transport:'synthetic unknown result'};
  throw Error('No synthetic route '+c.url);
};
function mount(override=()=>undefined,{cartItem=item,stores=admitted,...options}={}) {
  const wire=[];
  const r=runtime({component:'pages/order/confirm.vue',platform:'H5',send:c=>{wire.push(c);return override(c)??fixture(c,cartItem,stores);},...options});
  return {...r,wire,nearby:()=>wire.filter(isNearby),quotes:()=>wire.filter(isQuote),discovery:r.checkout.pickupDiscovery,
    ids:()=>r.checkout.pickupDiscovery.displayStores.value.map(s=>s.id)};
}
function browser() {
  const old=new Map(['navigator','window','location'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)])),positions=[],maps=[],handlers=new Map();
  const location={hash:'#/pages/order/confirm?mode=buy&cartId=1'};
  const navigator={geolocation:{getCurrentPosition:(success,fail,options)=>positions.push({success,fail,options})}};
  for(const [k,v] of Object.entries({navigator,location,window:{location,addEventListener:(n,f)=>handlers.set(n,f),removeEventListener:n=>handlers.delete(n),
    open:(...args)=>{const handle={opener:'fixture'};maps.push({args,handle});return handle;}}}))Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:v});
  return {positions,maps,handlers,location,navigator,restore(){for(const [k,d] of old){if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k];}}};
}
const locate=(b,latitude=0,longitude=0,index=b.positions.length-1)=>b.positions[index].success({coords:{latitude,longitude}});
function noWrites(r){assert.equal(r.wire.filter(c=>c.url.includes('/create/')||c.url.includes('/pay')).length,0);}
async function pickup(r){await r.start();r.checkout.setShipping(2);await tick();assert.equal(r.checkout.ready.value,true);}
test('actual H5 ordinary checkout starts with authoritative manual stores and asks browser location only on explicit click',async()=>{
  const b=browser(),r=mount();try{await pickup(r);
    assert.deepEqual(r.ids(),[1,2,3,4,5,6]);assert.equal(b.positions.length,0);assert.equal(r.nearby().length,0);
    assert.deepEqual(r.calls.find(isStores).data,{});assert.equal(r.checkout.stores.value[0].phone,admitted[0].phone);
    for(const row of admitted)assert.equal(r.discovery.rangeFor(row.id),null);
    r.checkout.selectPickupStore(4);await tick();assert.equal(r.quotes().at(-1).data.storeId,4);
    const quoteCount=r.quotes().length,quote=r.checkout.quote.value.result,contact={...r.checkout.contact.value};
    r.discovery.findNearby();r.discovery.findNearby();assert.equal(b.positions.length,1);assert.equal(r.nearby().length,0);
    assert.deepEqual(b.positions[0].options,{enableHighAccuracy:false,timeout:8000,maximumAge:0});
    locate(b);await tick();assert.equal(r.nearby().length,1);const read=r.nearby()[0];
    assert.equal(read.method,'GET');assert.deepEqual(read.data,{latitude:'0.00000000',longitude:'0.00000000'});assert.equal(read.header['Authori-zation'],undefined);
    assert.equal(read.header['Cache-Control'],'no-store');assert.deepEqual(r.ids(),[2,3,1,6,4,5]);
    assert.equal(r.discovery.rangeFor(2),'0m');assert.equal(r.discovery.rangeFor(3),'999m');assert.equal(r.discovery.rangeFor(1),'1.0km');
    assert.equal(r.discovery.rangeFor(6),'1.0km');assert.equal(r.discovery.rangeFor(4),'1.2km');assert.equal(r.discovery.rangeFor(5),null);
    assert.equal(r.checkout.storeId.value,4);assert.equal(r.quotes().length,quoteCount);assert.equal(r.checkout.quote.value.result,quote);assert.deepEqual(r.checkout.contact.value,contact);
    assert.deepEqual(r.checkout.stores.value.map(s=>s.id),[1,2,3,4,5,6]);assert.equal(r.discovery.nearest.value,2);
    assert.equal(r.checkout.ready.value,true);assert.ok([...r.storage.keys()].every(k=>!/location|latitude|longitude|distance/i.test(k)));
    r.discovery.selectNearest();await tick();assert.equal(r.checkout.storeId.value,2);assert.equal(r.quotes().at(-1).data.storeId,2);
    r.checkout.selectPickupStore(999);assert.equal(r.checkout.storeId.value,2);noWrites(r);
  }finally{r.stop();assert.equal(b.handlers.size,0);b.restore();}
});
test('H5 denial, missing geolocation, malformed browser positions and transport error retain manual store and quote without remote fallback',async()=>{
  for(const failure of ['denied','missing',null,{latitude:'0',longitude:0},{latitude:NaN,longitude:0},{latitude:91,longitude:0},{latitude:0,longitude:-181},'transport']){
    const b=browser(),r=mount(c=>isNearby(c)&&failure==='transport'?{transport:'synthetic offline'}:undefined);
    try{await pickup(r);r.checkout.selectPickupStore(3);await tick();const count=r.quotes().length;
      if(failure==='missing')delete b.navigator.geolocation;
      r.discovery.findNearby();
      if(failure==='denied')b.positions[0].fail({code:1});else if(failure==='transport')locate(b);else if(failure!=='missing')b.positions[0].success({coords:failure});
      await tick();assert.deepEqual(r.ids(),[1,2,3,4,5,6]);assert.equal(r.checkout.storeId.value,3);assert.equal(r.quotes().length,count);
      assert.equal(r.discovery.busy.value,false);assert.match(r.discovery.notice.value,/手动选择/);assert.equal(r.discovery.rangeFor(2),null);
      assert.equal(r.nearby().length,failure==='transport'?1:0);assert.equal(b.maps.length,0);noWrites(r);
    }finally{r.stop();b.restore();}
  }
});
test('no locatable rows remains a usable manual catalogue; malformed ranges, order, missing/foreign IDs and changed destinations fail closed',async()=>{
  const allBad=[store(1,'','0'),store(2,'bad','0')],b=browser(),r=mount(c=>isNearby(c)?{data:allBad}:undefined,{stores:allBad});
  try{await pickup(r);r.discovery.findNearby();locate(b);await tick();assert.deepEqual(r.ids(),[1,2]);assert.match(r.discovery.notice.value,/暂无可定位/);assert.equal(r.discovery.rangeFor(1),null);noWrites(r);}
  finally{r.stop();b.restore();}
  for(const reply of [
    ranked.slice(0,-1),[...ranked.slice(0,-1),store(99,'bad','0')],[...ranked.slice(0,-1),ranked[0]],
    [ranked[1],ranked[0],...ranked.slice(2)],[{...ranked[0],range:'1km'},...ranked.slice(1)],
    [{...ranked[0],distance:-1},...ranked.slice(1)],[{...ranked[0],latitude:'1'},...ranked.slice(1)],
    [...ranked.slice(0,-1),{...ranked.at(-1),distance:0,range:'0m'}],
  ]) {
    const q=browser(),x=mount(c=>isNearby(c)?{data:reply}:undefined);try{await pickup(x);x.discovery.findNearby();locate(q);await tick();
      assert.deepEqual(x.ids(),[1,2,3,4,5,6]);assert.match(x.discovery.notice.value,/手动选择/);assert.equal(x.checkout.storeId.value,1);assert.equal(x.discovery.rangeFor(1),null);assert.equal(x.checkout.ready.value,true);noWrites(x);
    }finally{x.stop();q.restore();}
  }
});
test('H5 map click uses only current selected admitted destination, never buyer origin or an invalid persisted pair',async()=>{
  const b=browser(),r=mount();try{await pickup(r);assert.equal(b.maps.length,0);
    r.checkout.selectPickupStore(5);await tick();assert.equal(r.discovery.selectedDestination.value,null);r.discovery.openSelectedMap();assert.equal(b.maps.length,0);
    r.checkout.selectPickupStore(3);await tick();r.discovery.openSelectedMap();assert.equal(b.maps.length,1);
    const call=b.maps[0],url=new URL(call.args[0]);assert.equal(url.origin,'https://uri.amap.com');assert.equal(url.pathname,'/marker');
    assert.equal(url.searchParams.get('position'),'-0.00899,0');assert.equal(url.searchParams.get('name'),admitted[2].name+' · '+admitted[2].address+' '+admitted[2].detailed_address);
    assert.equal(call.args[1],'_blank');assert.equal(call.args[2],'noopener,noreferrer');assert.equal(call.handle.opener,null);assert.equal(b.positions.length,0);
    assert.equal(r.nearby().length,0);r.checkout.setShipping(1);r.discovery.openSelectedMap();assert.equal(b.maps.length,1);noWrites(r);
  }finally{r.stop();b.restore();}
});
test('persisted control-padded coordinate remains manual and gets neither synthetic distance nor map',async()=>{
  const stores=[store(1,'0\n','0'),store(2,' 0 ','0 '),store(3,'0','0\r'),store(4,'\t0','0')];
  const near=[{...stores[1],distance:0,range:'0m'},stores[0],stores[2],stores[3]];
  const b=browser(),r=mount(c=>isNearby(c)?{data:near}:undefined,{stores});
  try{await pickup(r);const helper=r.load(path.join(root,'src/api/checkoutPickupDiscovery.ts'));
    for(const bad of ['0\n','0\r','0\t','\t0','0\u00a0'])assert.equal(helper.pickupStoreCoordinates(store(1,bad,'0')),null);
    assert.deepEqual(helper.pickupStoreCoordinates(stores[1]),{latitude:0,longitude:0});
    assert.equal(r.discovery.selectedDestination.value,null);r.discovery.openSelectedMap();assert.equal(b.maps.length,0);
    r.discovery.findNearby();locate(b);await tick();assert.deepEqual(r.ids(),[2,1,3,4]);
    assert.equal(r.checkout.storeId.value,1);assert.equal(r.discovery.rangeFor(1),null);assert.equal(r.discovery.rangeFor(3),null);assert.equal(r.discovery.rangeFor(4),null);
    assert.equal(r.discovery.rangeFor(2),'0m');r.checkout.selectPickupStore(2);await tick();assert.equal(r.discovery.selectedDestination.value.latitude,0);
    r.discovery.openSelectedMap();assert.equal(b.maps.length,1);noWrites(r);
  }finally{r.stop();b.restore();}
});
test('H5 tiny positive and signed browser coordinates stay decimal, transform is local and zero is valid',async()=>{
  const b=browser(),r=mount();try{await pickup(r);const helper=r.load(path.join(root,'src/api/checkoutPickupDiscovery.ts'));
    assert.deepEqual(helper.browserPickupCoordinates({latitude:0,longitude:0}),{latitude:0,longitude:0});
    const transformed=helper.browserPickupCoordinates({latitude:30,longitude:110});
    assert.ok(Math.abs(transformed.latitude-30)<.02&&Math.abs(transformed.longitude-110)<.02);assert.notDeepEqual(transformed,{latitude:30,longitude:110});
    r.discovery.findNearby();locate(b,0.00000001,-0.00000002);await tick();
    assert.deepEqual(r.nearby()[0].data,{latitude:'0.00000001',longitude:'-0.00000002'});noWrites(r);
  }finally{r.stop();b.restore();}
});
test('late position and rank responses cannot cross new checkout, route, identity, hide, unload or shipping context',async()=>{
  for(const stage of ['position','rank'])for(const boundary of ['account','hide','unload','route','shipping','reload']){
    const b=browser(),wait=deferred();let slow=true;const r=mount(c=>isNearby(c)&&slow?wait.promise:undefined);
    try{await pickup(r);r.discovery.findNearby();if(stage==='rank'){locate(b);await tick();assert.equal(r.nearby().length,1);}
      const before=r.nearby().length;
      if(boundary==='account'){r.auth.setLogin('new-buyer',22);await tick();}
      else if(boundary==='hide')r.hooks.onHide();else if(boundary==='unload')r.hooks.onUnload();
      else if(boundary==='route'){b.location.hash='#/pages/order/confirm?mode=buy&cartId=2';b.handlers.get('hashchange')();}
      else if(boundary==='shipping')r.checkout.setShipping(1);
      else await r.checkout.load();
      await tick();const currentIds=r.ids(),currentId=r.checkout.storeId.value,currentQuote=r.checkout.quote.value.result,currentContact={...r.checkout.contact.value};
      if(stage==='position')locate(b);else wait.resolve({data:ranked});
      await tick();
      if(boundary==='hide'||boundary==='unload'||boundary==='route') {
        const positionCount=b.positions.length; r.discovery.findNearby();r.discovery.selectNearest();r.discovery.openSelectedMap();
        assert.equal(b.positions.length,positionCount);assert.equal(b.maps.length,0);
      }
      assert.equal(r.nearby().length,before);assert.deepEqual(r.ids(),currentIds);assert.equal(r.checkout.storeId.value,currentId);
      assert.equal(r.checkout.quote.value.result,currentQuote);assert.deepEqual(r.checkout.contact.value,currentContact);assert.equal(r.discovery.rangeFor(2),null);
      assert.equal(r.discovery.busy.value,false);noWrites(r);
    }finally{slow=false;wait.resolve({data:ranked});r.stop();b.restore();}
  }
});
test('delayed ranking never silently overrides a deliberate newer store selection or its ready quote',async()=>{
  const b=browser(),wait=deferred(),r=mount(c=>isNearby(c)?wait.promise:undefined);
  try{await pickup(r);r.discovery.findNearby();locate(b);await tick();r.checkout.selectPickupStore(6);await tick();
    const before=r.quotes().length,quote=r.checkout.quote.value.result,contact={...r.checkout.contact.value};wait.resolve({data:ranked});await tick();
    assert.deepEqual(r.ids(),[2,3,1,6,4,5]);assert.equal(r.checkout.storeId.value,6);assert.equal(r.quotes().length,before);assert.equal(r.checkout.quote.value.result,quote);
    assert.equal(r.quotes().at(-1).data.storeId,6);assert.deepEqual(r.checkout.contact.value,contact);noWrites(r);
  }finally{wait.resolve({data:ranked});r.stop();b.restore();}
});
test('locked or pending order cancels discovery and preserves the exact original intent; no buyer coordinates in storage or quote',async()=>{
  const b=browser(),wait=deferred(),r=mount(c=>isNearby(c)?wait.promise:undefined);
  try{await pickup(r);r.checkout.selectPickupStore(4);await tick();r.discovery.findNearby();locate(b);await tick();
    await r.checkout.submit();assert.ok(r.checkout.pending.value);const create=r.wire.find(c=>c.url.includes('/api/order/create/'));
    assert.equal(create.data.storeId,4);assert.equal('latitude' in create.data,false);assert.equal('longitude' in create.data,false);
    const saved=r.storage.get('cinashop_checkout_pending_v1_11');assert.ok(saved);assert.doesNotMatch(saved,/latitude|longitude|distance/);
    wait.resolve({data:ranked});await tick();r.discovery.findNearby();r.discovery.selectNearest();r.discovery.openSelectedMap();
    assert.equal(r.nearby().length,1);assert.equal(b.positions.length,1);assert.equal(b.maps.length,0);assert.equal(r.discovery.rangeFor(1),null);
    assert.equal(r.checkout.pending.value.payload.storeId,4);
  }finally{wait.resolve({data:ranked});r.stop();b.restore();}
});
test('bargain and other special checkout admission cannot be widened by location or map action',async()=>{
  for(const type of [2,6,4]) {
    const b=browser(),r=mount(()=>undefined,{cartItem:{...item,type},stores:admitted});
    try{await r.start();if(type!==2){r.checkout.setShipping(2);await tick();}
      r.discovery.findNearby();r.discovery.selectNearest();r.discovery.openSelectedMap();assert.equal(b.positions.length,0);assert.equal(b.maps.length,0);assert.equal(r.nearby().length,0);
      if(type===2){assert.equal(r.wire.some(isStores),false);assert.deepEqual(r.ids(),[1]);r.checkout.selectPickupStore(2);assert.equal(r.checkout.storeId.value,1);}
      noWrites(r);
    }finally{r.stop();b.restore();}
  }
});
test('H5 location and near-read timeouts fall back to manual choice; late callbacks cannot restart them',async()=>{
  const now=Date.now,set=global.setTimeout,clear=global.clearTimeout;let time=1000,next=1;const timers=new Map();
  Date.now=()=>time;global.setTimeout=(fn,ms,...args)=>{const id=next++;timers.set(id,{at:time+ms,fn,args});return id;};global.clearTimeout=id=>timers.delete(id);
  const advance=async ms=>{time+=ms;for(const [id,t] of [...timers])if(t.at<=time&&timers.delete(id))t.fn(...t.args);await tick();};
  const b=browser(),wait=deferred(),r=mount(c=>isNearby(c)?wait.promise:undefined);
  try{await pickup(r);r.discovery.findNearby();await advance(10001);assert.equal(r.discovery.busy.value,false);locate(b);await tick();assert.equal(r.nearby().length,0);
    r.discovery.findNearby();locate(b);await tick();assert.equal(r.nearby().length,1);await advance(11001);assert.equal(r.discovery.busy.value,false);assert.match(r.discovery.notice.value,/超时/);
    wait.resolve({data:ranked});await tick();assert.deepEqual(r.ids(),[1,2,3,4,5,6]);assert.equal(r.discovery.rangeFor(2),null);noWrites(r);
  }finally{wait.resolve({data:ranked});r.stop();b.restore();Date.now=now;global.setTimeout=set;global.clearTimeout=clear;}
});
test('actual checkout template binds only explicit discovery/map controls and registered ordinary surface',()=>{
  const source=fs.readFileSync(path.join(root,'src/pages/order/confirm.vue'),'utf8'),manifest=JSON.parse(fs.readFileSync(path.join(root,'src/pages.json'),'utf8'));
  assert.ok(manifest.pages.some(p=>p.path==='pages/order/confirm'));assert.match(source,/activity.type === 0 && stores.length/);
  assert.match(source,/@tap="pickupDiscovery.findNearby"/);assert.match(source,/@tap="pickupDiscovery.openSelectedMap"/);
  assert.match(source,/v-for="store in displayPickupStores"/);assert.match(source,/@tap="selectPickupStore\(store.id\)"/);
  assert.match(source,/距离 \{\{ pickupDiscovery.rangeFor\(store.id\) \}\}/);assert.match(source,/门店电话：\{\{ store.phone \}\}/);
});
