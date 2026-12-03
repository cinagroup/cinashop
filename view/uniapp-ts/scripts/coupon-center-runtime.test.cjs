const { test } = require('node:test');
const assert = require('node:assert/strict');
const { runtime,tick,deferred } = require('./uni-store-runtime.cjs');
const vue=require('vue'),path=require('node:path'),fs=require('node:fs');
const centerKey=uid=>'cinashop-center-coupon-claim-v1-'+uid, productKey=uid=>'cinashop-product-coupon-claim-v1-'+uid;
const issue=(id,extra={})=>({id,title:'领券中心券'+id,scopeType:id%4,benefitType:id%2?1:2,benefitValue:id%2?'18.50':'85.00',minimum:id%2?'0.00':'20.00',
  validity:id%2?{kind:'relative',days:7,startTime:null,endTime:null}:{kind:'fixed',days:0,startTime:1770000000,endTime:1999999999},
  receivedCount:0,receiveLimit:1,claimable:true,claimReason:'',isMember:false,
  sample:{id:61,title:'实际商品',image:'/static/demo.png'},rule:'<p>完整用券规则<strong>不可折现</strong></p>',...extra});
function setup(options={}){
  let r,seq=5000;const records=options.records??new Map(),traces=[],issues=options.issues??Array.from({length:43},(_,i)=>issue(130001+i));
  r=runtime({component:'pages/user/couponCenter.vue',authenticated:options.authenticated??true,platform:'H5',storage:options.storage??new Map(),send:call=>{
    const url=call.url.replace(/^https?:\/\/[^/]+/u,''),uid=call.header['Authori-zation']==='Bearer new-owner-22'?22:call.header['Authori-zation']?11:0;
    traces.push({url,method:call.method,data:structuredClone(call.data),uid});
    if(url==='/api/v2/coupons/center'){
      assert.equal(call.method,'GET');assert.deepEqual(Object.keys(call.data).sort(),['limit','page','sort','type']);assert.equal(call.data.limit,20);
      const {page,type,sort,limit}=call.data;
      let filtered=issues.filter(row=>type==='all'||type==='-1'&&row.id%2===0||Number(type)===row.scopeType);
      if(sort.endsWith('-desc'))filtered=filtered.slice().reverse();
      const items=filtered.slice((page-1)*limit,page*limit).map(row=>{
        const record=records.get(uid+':'+row.id);
        return {...structuredClone(row),...(record?{receivedCount:record.count,claimable:false,claimReason:'已领取'}:uid?{}:{claimable:false,claimReason:'登录后领取'})};
      });
      const data={version:1,uid,filter:type,sort,page,limit,total:filtered.length,items};
      return options.list?.(call,data)??{data};
    }
    if(/^\/api\/v2\/coupons\/center\/\d+\/receipt$/u.test(url)){
      const couponId=Number(url.split('/').at(-2)),record=records.get(uid+':'+couponId);
      assert.deepEqual(call.data,{});assert.equal(call.method,'GET');
      const data={version:1,uid,couponId,receivedCount:record?.count??0,latestCouponUserId:record?.id??null};
      return options.receipt?.(call,data)??{data};
    }
    if(url==='/api/coupon/receive'){
      assert.equal(call.method,'POST');assert.deepEqual(Object.keys(call.data),['id']);
      assert.equal(JSON.parse(r.storage.get(centerKey(uid))).couponId,call.data.id,'journal exists before dispatch');
      assert.equal(r.storage.get(productKey(uid)),undefined);
      const commit=()=>{const id=++seq;records.set(uid+':'+call.data.id,{id,count:1});return{data:{couponUserId:id}};};
      return options.claim?.(call,commit)??commit();
    }
    throw Error('Unexpected coupon centre I/O '+call.method+' '+url);
  }});
  return {...r,traces,records,get s(){return r.checkout.s;}};
}
const writes=r=>r.traces.filter(row=>row.method==='POST'),reads=r=>r.traces.filter(row=>row.url==='/api/v2/coupons/center'),receipts=r=>r.traces.filter(row=>row.url.endsWith('/receipt'));
async function render(r) {
  const sfc=require('@vue/compiler-sfc'),compiler=require('@vue/compiler-dom'),dir=path.resolve(__dirname,'../src');
  function compile(rel){
    const file=path.join(dir,rel),d=sfc.parse(fs.readFileSync(file,'utf8'),{filename:file}).descriptor;
    const bindings=sfc.compileScript(d,{id:'center-runtime'}).bindings;
    return new Function('Vue',compiler.compile(d.template.content,{mode:'function',prefixIdentifiers:true,bindingMetadata:bindings,isCustomElement:tag=>['view','text','image','scroll-view'].includes(tag)}).code)(vue);
  }
  r.load(path.join(dir,'components/ThemePage.vue')).default.render=compile('components/ThemePage.vue');
  const app=vue.createSSRApp({setup:()=>r.checkout,render:compile('pages/user/couponCenter.vue')});
  app.component('DiySuspendedNavigation',{render:()=>null});
  const nodeView=node=>node.type==='text'?node.text:vue.h(node.name,node.attrs,node.children.map(nodeView));
  app.component('rich-text',{props:['nodes'],setup:props=>()=>{assert.ok(Array.isArray(props.nodes));return vue.h('section',{},props.nodes.map(nodeView));}});
  app.use(require('pinia').getActivePinia());
  return require('@vue/server-renderer').renderToString(app);
}
test('mounted real centre pages 20/20/3, exact scoped GET and independent sort cycles',async()=>{
  const r=setup();try{
    await r.start({});assert.equal(r.s.state.rows.length,20);assert.equal(r.s.state.total,43);
    let html=await render(r);for(const value of ['领券中心','默认排序','最新','价值','全部','快过期','通用券','品类券','商品券','品牌券','8.5 折','¥18.50','无门槛券','领取后 7 天内可用','2033-05-18','/static/demo.png','加载更多优惠券'])assert.ok(html.includes(value),value);
    await r.s.load(true);await r.s.load(true);await r.s.load(true);assert.equal(r.s.state.rows.length,43);assert.equal(r.s.hasMore,false);
    assert.deepEqual(reads(r).map(v=>v.data.page),[1,2,3]);r.s.toggleRule(130001);html=await render(r);assert.match(html,/不可折现/u);
    r.s.select('2');await tick();assert.equal(r.s.state.rows.every(v=>v.scopeType===2),true);assert.equal(r.s.state.page,1);
    for(const [arg,sort] of [['latest','latest-asc'],['latest','latest-desc'],['latest','default'],['value','value-asc'],['value','value-desc'],['default','default']]){
      r.s.changeSort(arg);await tick();assert.equal(r.s.state.sort,sort);assert.equal(reads(r).at(-1).data.type,'2');assert.equal(reads(r).at(-1).data.sort,sort);
    }
    assert.equal(writes(r).length,0);
  }finally{r.stop();}
});
test('guest receives owner-zero public directory, explicit login only, never a grant or receipt',async()=>{
  const r=setup({authenticated:false});try{await r.start({});assert.equal(reads(r)[0].uid,0);await r.s.claim(130001);await r.s.check();r.s.login();assert.deepEqual(r.navigations,['/pages/auth/login']);assert.equal(writes(r).length+receipts(r).length,0);assert.match(await render(r),/登录领取/u);}finally{r.stop();}
});
test('known grant persists intent before exactly one write and refreshes authoritative directory',async()=>{
  const r=setup();try{await r.start({});await r.s.claim(130001);assert.equal(writes(r).length,1);assert.equal(r.storage.get(centerKey(11)),undefined);assert.equal(r.s.state.rows[0].receivedCount,1);assert.equal(r.s.received(r.s.state.rows[0]),true);await r.s.claim(130001);assert.equal(writes(r).length,1);assert.match(await render(r),/已领取/u);r.s.wallet();assert.deepEqual(r.navigations,['/pages/user/coupon']);}finally{r.stop();}
});
test('lost grant remains journaled across page hide/show and is confirmed by its own receipt, not replay',async()=>{
  const r=setup({claim:(_call,commit)=>{commit();return{transport:'lost'};}});try{await r.start({});await r.s.claim(130001);assert.equal(r.s.state.pending.couponId,130001);assert.equal(writes(r).length,1);r.hooks.onHide();r.hooks.onShow();await tick();await r.s.claim(130002);assert.equal(writes(r).length,1);await r.s.check();assert.equal(receipts(r).length,1);assert.equal(r.storage.get(centerKey(11)),undefined);assert.match(r.s.state.notice,/已领取/u);}finally{r.stop();}
});
test('zero readback and malformed owner receipt never clear unresolved original or dispatch another issue',async()=>{
  const r=setup({claim:()=>({transport:'unknown'}),receipt:(_call,data)=>({data:receipts(r).length===1?data:{...data,uid:22}})});try{await r.start({});await r.s.claim(130001);const key=r.storage.get(centerKey(11));await r.s.check();assert.match(r.s.state.notice,/仍可能处理中/u);await r.s.check();assert.match(r.s.state.actionError,/不完整/u);await r.s.claim(130002);assert.equal(writes(r).length,1);assert.equal(r.storage.get(centerKey(11)),key);}finally{r.stop();}
});
test('other ordinary product surface unresolved journal blocks direct centre grants',async()=>{
  const storage=new Map([[productKey(11),'original product grant']]),r=setup({storage});
  try{await r.start({});assert.equal(r.s.state.journalBlocked,true);await r.s.claim(130001);assert.equal(writes(r).length,0);assert.match(r.s.state.actionError,/商品优惠券/u);}finally{r.stop();}
});
test('new filter and account both fence delayed previous list data and old recovery',async()=>{
  const first=deferred(),old=deferred();let calls=0;
  const storage=new Map([[centerKey(11),JSON.stringify({version:1,uid:11,couponId:130001,title:'旧账号原券',attempt:'1770000000000:1'})]]);
  const r=setup({storage,list:(_call,data)=>++calls===1?first.promise.then(()=>({data})):calls===2?old.promise.then(()=>({data})):({data})});
  try{await r.start({});r.s.select('2');await tick();first.resolve();await tick();assert.equal(r.s.state.rows.length,0);r.auth.setLogin('new-owner-22',22);await tick();assert.equal(reads(r).at(-1).uid,22);assert.equal(r.s.state.pending,null);old.resolve();await tick();assert.ok(r.s.state.rows.length>0);assert.equal(r.s.state.rows.every(row=>row.scopeType===2),true);assert.equal(r.storage.get(centerKey(11))!==undefined,true);assert.equal(writes(r).length,0);}finally{first.resolve();old.resolve();r.stop();}
});
test('duplicate pagination fails closed and refreshes page one, malformed scope cannot become claimable',async()=>{
  const r=setup({list:(_call,data)=>({data:data.page===2?{...data,items:data.items.map((row,i)=>i===0?issue(130001):row)}:data})});
  try{await r.start({});await r.s.load(true);assert.equal(r.s.state.invalidPagination,true);assert.equal(r.s.state.rows.length,20);await r.s.claim(130001);assert.equal(writes(r).length,0);r.s.retry();await tick();assert.equal(r.s.state.page,1);assert.equal(r.s.state.error,'');}finally{r.stop();}
});
test('known HTTP business refusal clears original but other transport outcomes never do',async()=>{
  const r=setup({claim:()=>({status:400,msg:'已领完'})});
  try{await r.start({});await r.s.claim(130001);assert.equal(r.storage.get(centerKey(11)),undefined);assert.match(r.s.state.actionError,/已领完/u);assert.equal(writes(r).length,1);}finally{r.stop();}
});
test('sample media requires public reference or live private signature and rule nodes reject active content',async()=>{
  const r=setup({issues:[issue(130001,{sample:{id:61,title:'未签名私有',image:'/api/assets/3'},rule:'<p>安全文本<img src="/static/demo.png" onerror="alert(1)"><script>never</script></p>'}),issue(130002,{sample:{id:61,title:'公开',image:'/static/demo.png'}})]});
  try{await r.start({});assert.equal(r.s.state.rows[0].sample.image,'');r.s.toggleRule(130001);const html=await render(r);assert.match(html,/安全文本/u);assert.doesNotMatch(html,/onerror|<script>/u);assert.match(html,/暂无商品/u);}finally{r.stop();}
});
