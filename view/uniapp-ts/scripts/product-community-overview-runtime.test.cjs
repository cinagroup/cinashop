// Actual registered product-specific community page, real Vue SFC and
// anonymous request runtime; only synthetic media, routes, actors and clock.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vue=require('vue'),pinia=require('pinia');
const {runtime,tick,deferred}=require('./uni-store-runtime.cjs');
const root=path.resolve(__dirname,'..'),PAGE='/pages/goods/productCommunity',OLD='/pages/goods/goodsDiscover/index',BASE='https://cinashop-api.cinagroup.workers.dev';
const at=Date.parse('2031-01-01T08:00:00Z'),copy=x=>JSON.parse(JSON.stringify(x));
const header=(id,extra={})=>({id,title:'商品 '+id,image_source:'/static/product.png',image:'/static/product.png',...extra});
const post=(id,extra={})=>({id,title:'晒单 '+id,content_type:1,image_source:'/static/post.png',image:'/static/post.png',...extra});
const rows=[92,10,88,14,200,53,31,9,81,72,2].map(id=>post(id));
const page=(id,n,list=rows,extra={})=>({version:2,product_id:id,page:n,limit:10,product:header(id),list:list.slice((n-1)*10,n*10),count:list.length,...extra});
const receipt=data=>({data});
const imageTicket=(id,expires=at/1000+20)=>'/api/assets/'+id+'?expires='+expires+'&signature='+'A'.repeat(43);
function compile(file){
 const sfc=require('@vue/compiler-sfc'),dom=require('@vue/compiler-dom'),descriptor=sfc.parse(fs.readFileSync(file,'utf8'),{filename:file}).descriptor;
 return new Function('Vue',dom.compile(descriptor.template.content,{mode:'function',prefixIdentifiers:true,cacheHandlers:true,bindingMetadata:sfc.compileScript(descriptor,{id:'product-community-mounted'}).bindings,
 isCustomElement:tag=>['view','text','image','picker','input','scroll-view','swiper','swiper-item','navigator'].includes(tag)}).code)(vue);
}
function nodes(n,predicate){const result=[];function visit(v){if(predicate(v))result.push(v);for(const c of v.children??[])visit(c);}visit(n);return result;}
const css=(r,cls)=>nodes(r.tree,n=>String(n.props?.class??'').split(' ').includes(cls));
const text=n=>n?.tag==='#comment'?'':(n?.text??'')+(n?.children??[]).map(text).join('');
function handler(n,e='onTap'){const h=n?.props?.[e];assert.ok(h,'missing actual host '+e);return h;}
function replay(h,e={stopPropagation(){}}){for(const fn of Array.isArray(h)?h:[h])fn(e);}
const tap=n=>replay(handler(n)),lease=n=>n.props['data-community-lease'];
const native=key=>({currentTarget:{dataset:{communityLease:key}},stopPropagation(){}});
const title=r=>css(r,'product-community-title').map(text),titles=r=>css(r,'product-community-post-title').map(text);
const headerPicture=r=>css(r,'product-community-header-image'),postPictures=r=>css(r,'product-community-post-image');
const requests=r=>r.publicIO.map(c=>[c.id,c.data.page,c.data.limit]);
const refresh=r=>tap(css(r,'product-community-refresh')[0]),retry=r=>tap(css(r,'product-community-retry')[0]),more=r=>tap(css(r,'product-community-more')[0]);
function clock(start=at){
 const real={now:Date.now,set:global.setTimeout,clear:global.clearTimeout};let now=start,id=0;const timers=new Map();
 Date.now=()=>now;global.setTimeout=(fn,delay=0,...args)=>{const key=++id;timers.set(key,{fn,due:now+Number(delay),args});return key;};global.clearTimeout=key=>timers.delete(key);
 return{timers,jump(ms){now+=ms;for(const [key,t] of [...timers])if(t.due<=now&&timers.delete(key))t.fn(...t.args);},restore(){Date.now=real.now;global.setTimeout=real.set;global.clearTimeout=real.clear;}};
}
function browser(hash='#'+PAGE+'?productId=70'){
 const desc={window:Object.getOwnPropertyDescriptor(globalThis,'window'),document:Object.getOwnPropertyDescriptor(globalThis,'document')};
 const listeners=()=>{const m=new Map();return{m,add:(n,fn)=>{if(!m.has(n))m.set(n,new Set());m.get(n).add(fn);},remove:(n,fn)=>{const g=m.get(n);g?.delete(fn);if(!g?.size)m.delete(n);},fire:(n,...args)=>{for(const fn of [...(m.get(n)??[])])fn(...args);}}};
 const w=listeners(),d=listeners();Object.defineProperty(globalThis,'window',{configurable:true,value:{location:{hash},addEventListener:w.add,removeEventListener:w.remove}});
 Object.defineProperty(globalThis,'document',{configurable:true,value:{visibilityState:'visible',documentElement:{style:{setProperty(){}}},addEventListener:d.add,removeEventListener:d.remove}});
 return{w,d,hash(value){window.location.hash=value;w.fire('hashchange');},hide(value=true){document.visibilityState=value?'hidden':'visible';d.fire('visibilitychange');},
 restore(){for(const [k,v] of Object.entries(desc)){if(v)Object.defineProperty(globalThis,k,v);else delete globalThis[k];}}};
}
function mount(options={}){
 const publicIO=[],legacyIO=[],writes=[],providers=[],nav=[],toasts=[],platform=options.platform??'H5',storage=options.storage??new Map();
 const r=runtime({component:'components/diy/DiyLiveBroadcastCard.vue',platform,authenticated:options.authenticated??true,storage,send:call=>{
  const c={url:call.url,method:call.method,data:copy(call.data??{}),header:copy(call.header??{}),withCredentials:call.withCredentials};
  const current=/\/api\/v2\/product\/([1-9]\d*)\/community_overview$/u.exec(call.url);
  if(current){c.id=Number(current[1]);publicIO.push(c);return options.public?.(c,r)??receipt(page(c.id,c.data.page,options.posts??rows));}
  const legacy=/\/api\/product\/([1-9]\d*)\/community$/u.exec(call.url);
  if(legacy){c.id=Number(legacy[1]);legacyIO.push(c);return receipt({list:[{id:61,title:'旧晒单',image:'/static/post.png',content_type:1}],count:1});}
  assert.fail('Product community has no other endpoint: '+call.url);
 }});
 const set=r.uni.setStorageSync,remove=r.uni.removeStorageSync;r.uni.setStorageSync=(k,v)=>{writes.push({k,v});return set(k,v);};r.uni.removeStorageSync=k=>{writes.push({k});return remove(k);};
 for(const name of ['requestPayment','getProvider','login','getLocation','requestSubscribeMessage','navigateToMiniProgram','share','openSetting','getUserInfo','addToCart','setClipboardData','previewImage','chooseImage','openLocation','saveImageToPhotosAlbum','uploadFile'])r.uni[name]=(...args)=>{providers.push({name,args});assert.fail('Product community must not call '+name);};
 const oldNavigate=r.uni.navigateTo;r.uni.navigateTo=opts=>{nav.push(opts);if(options.nav)options.nav(opts,r);else oldNavigate(opts);};
 r.uni.showToast=o=>toasts.push(o);
 const componentFile=path.join(root,'src/pages/goods/productCommunity.vue');
 const theme=path.join(root,'src/components/ThemePage.vue');r.load(theme).default.render=compile(theme);
 const component=r.load(componentFile).default;component.render=compile(componentFile);
 const node=tag=>({tag,props:{},children:[],parent:null,text:''});
 const renderer=vue.createRenderer({
  createElement:node,createText:value=>({...node('#text'),text:value}),createComment:value=>({...node('#comment'),text:value}),setText(n,v){n.text=v;},
  setElementText(n,v){n.text=v;for(const c of n.children)c.parent=null;n.children=[];},parentNode:n=>n?.parent??null,
  nextSibling(n){if(!n?.parent)return null;return n.parent.children[n.parent.children.indexOf(n)+1]??null;},
  patchProp:(n,k,_old,v)=>{n.props[k]=v;},insert(n,p,anchor=null){if(n.parent)n.parent.children=n.parent.children.filter(c=>c!==n);n.parent=p;const i=anchor?p.children.indexOf(anchor):-1;if(i<0)p.children.push(n);else p.children.splice(i,0,n);},
  remove(n){if(n?.parent){n.parent.children=n.parent.children.filter(c=>c!==n);n.parent=null;}}
 });
 const app=renderer.createApp({render:()=>vue.h(component)}),warnings=[],errors=[];app.use(pinia.getActivePinia());
 app.component('DiySuspendedNavigation',vue.defineComponent({name:'AdjacentSuspendedNavigation',setup:()=>()=>vue.h('view',{'data-floating-nav':true})}));
 app.config.warnHandler=m=>warnings.push(m);app.config.errorHandler=e=>errors.push(e);
 const tree=node('root');app.mount(tree);let alive=true;
 function unmount(){if(alive){alive=false;r.hooks.onUnload?.();app.unmount();}}
 return{...r,tree,publicIO,legacyIO,writes,providers,nav,toasts,unmount,async start(query={productId:'70'}){await r.start(query);},
  finish(){try{
   assert.deepEqual(warnings,[]);assert.deepEqual(errors.map(String),[]);assert.deepEqual(providers,[]);
   assert.equal(r.calls.length,publicIO.length+legacyIO.length,'no unadmitted social, enrichment or mutation endpoint');
   for(const c of publicIO){assert.equal(c.url,(platform==='H5'?'':BASE)+'/api/v2/product/'+c.id+'/community_overview');assert.equal(c.method,'GET');assert.deepEqual(Object.keys(c.data).sort(),['limit','page']);assert.equal(c.data.limit,10);
    assert.ok(Number.isSafeInteger(c.id)&&c.id>=1&&c.id<=2147483647);assert.ok(Number.isSafeInteger(c.data.page)&&c.data.page>=1&&c.data.page<=1001);assert.equal(c.header['Authori-zation'],undefined);assert.equal(c.header.Authorization,undefined);
    assert.equal(c.header['Form-type'],platform==='H5'?'h5':platform==='MP-WEIXIN'?'routine':'app');assert.notEqual(c.withCredentials,true);}
   assert.equal(legacyIO.length,options.allowLegacy?1:0,'no fallback to old or global feed');
   for(const c of legacyIO){assert.equal(c.url,(platform==='H5'?'':BASE)+'/api/product/'+c.id+'/community');assert.equal(c.method,'GET');assert.deepEqual(c.data,{page:1,limit:10});}
   assert.ok(writes.every(w=>['uni_token','uni_uid'].includes(w.k)),JSON.stringify(writes));assert.ok([...r.storage.keys()].every(k=>['uni_token','uni_uid'].includes(k)));
  }finally{unmount();r.stop();}}
 };
}

test('registered old product community id strictly maps to physical product scope, never global discovery or ambiguous query',async()=>{
 const r=mount({authenticated:false});
 try{const nav=r.load(path.join(root,'src/config/navigation.ts')),resolve=nav.resolveRegisteredPageRoute;
  assert.equal(resolve(OLD,'id=70'),PAGE+'?productId=70');assert.equal(resolve(PAGE,'productId=2147483647'),PAGE+'?productId=2147483647');
  for(const [p,q] of [[OLD,''],[OLD,'productId=70'],[OLD,'id=01'],[OLD,'id=0'],[OLD,'id=2147483648'],[OLD,'id=70\n'],[OLD,'id=70&id=71'],[OLD,'id=70&spid=11'],[OLD,'id=%37%30'],[OLD,'%69d=70'],[PAGE,'id=70'],[PAGE,'productId=70&productId=71'],[PAGE,'productId=70&unknown=1'],[PAGE,'productId=-1'],[PAGE,'productId=1e2']])assert.equal(resolve(p,q),'',p+'?'+q);
  const manifests=JSON.parse(fs.readFileSync(path.join(root,'src/pages.json'),'utf8'));assert.ok(manifests.pages.some(v=>v.path==='pages/goods/productCommunity'));assert.ok(!manifests.pages.some(v=>v.path==='pages/goods/goodsDiscover/index'));
  assert.equal(nav.LEGACY_ROUTE_RULES[OLD].coverage,'partial_replacement');assert.deepEqual(r.publicIO,[]);
 }finally{r.finish();}
});
test('actual anonymous v2 guest page renders exact product title/image and only associated typed post title/media, no author/price or social action',async()=>{
 const rows=[post(1,{title:'<b>真实图文</b>'}),post(2,{title:'',content_type:2,image_source:'',image:''})],r=mount({authenticated:false,public:c=>receipt(page(c.id,c.data.page,rows,{product:header(c.id,{title:'<b>真实商品</b>'})}))});
 try{await r.start({productId:'70'});assert.deepEqual(requests(r),[[70,1,10]]);assert.deepEqual(title(r),['<b>真实商品</b>']);assert.deepEqual(titles(r),['<b>真实图文</b>','商品晒单']);
  assert.equal(headerPicture(r)[0].props.src,'/static/product.png');assert.equal(postPictures(r)[0].props.src,'/static/post.png');assert.equal(css(r,'product-community-post-placeholder').length,1);
  assert.equal(nodes(r.tree,n=>['b','a','rich-text'].includes(n.tag)).length,0);assert.equal(css(r,'product-community-open').length,2);
  assert.doesNotMatch(text(r.tree),/点赞|关注|评论|价格|会员|购买/u);assert.deepEqual(r.navigations,[]);assert.equal(headerPicture(r)[0].props.onTap,undefined);
  tap(css(r,'product-community-open')[0]);assert.deepEqual(r.navigations,['/pages/discover/workspace?id=1']);assert.equal(r.publicIO.length,1);
 }finally{r.finish();}
});
test('actual signed product community remains identical anonymous read and explicit video destination only',async()=>{
 const r=mount({posts:[post(61,{content_type:2})]});
 try{await r.start({productId:'70'});assert.equal(r.auth.uid,11);assert.deepEqual(requests(r),[[70,1,10]]);assert.deepEqual(title(r),['商品 70']);tap(css(r,'product-community-open')[0]);tap(css(r,'product-community-open')[0]);
  assert.deepEqual(r.navigations,['/pages/discover/discoverVideo/index?id=61']);assert.equal(r.publicIO.length,1);
 }finally{r.finish();}
});
test('nullable independent product header does not hide existing admitted related posts or invent a product identity',async()=>{
 const r=mount({authenticated:false,public:c=>receipt(page(c.id,c.data.page,[post(61)],{product:null}))});
 try{await r.start();assert.deepEqual(title(r),[]);assert.deepEqual(headerPicture(r),[]);assert.match(text(r.tree),/商品公开资料暂不可用/u);assert.deepEqual(titles(r),['晒单 61']);assert.equal(css(r,'product-community-open').length,1);assert.deepEqual(requests(r),[[70,1,10]]);
  tap(css(r,'product-community-open')[0]);assert.deepEqual(r.navigations,['/pages/discover/workspace?id=61']);
 }finally{r.finish();}
});
test('exact empty product community read keeps legitimate header and honest zero, no phantom more or global fallback',async()=>{
 const r=mount({authenticated:false,posts:[]});
 try{await r.start();assert.deepEqual(title(r),['商品 70']);assert.match(text(r.tree),/当前商品暂无晒单/u);assert.match(text(r.tree),/0 \/ 0/u);assert.equal(css(r,'product-community-more').length,0);r.hooks.onReachBottom();await tick();assert.deepEqual(requests(r),[[70,1,10]]);
 }finally{r.finish();}
});
test('native malformed query never issues product or broad community read',async()=>{
 const r=mount({platform:'MP-WEIXIN',authenticated:false});
 try{for(const query of [{},{id:'70'},{productId:'70',id:'71'},{productId:'70',uid:'11'},{productId:'01'},{productId:'0'},{productId:'2147483648'},{productId:'7\n'},{productId:'7.0'},{productId:['70','71']},{productId:70},{productId:'%37%30'}]){
   r.hooks.onLoad(query);r.hooks.onShow();await tick();assert.match(text(r.tree),/商品晒单链接无效/u,JSON.stringify(query));assert.deepEqual(title(r),[]);assert.deepEqual(r.publicIO,[]);}
  r.hooks.onLoad({productId:'70'});await tick();assert.deepEqual(requests(r),[[70,1,10]]);assert.deepEqual(title(r),['商品 70']);
 }finally{r.finish();}
});
test('raw H5 canonical and legacy hash map exact current product; malformed duplicate/unknown hash denies even valid native query',async()=>{
 const dom=browser('#'+OLD+'?id=70'),r=mount({authenticated:false});
 try{await r.start({productId:'70'});assert.deepEqual(requests(r),[[70,1,10]]);dom.hash('#'+PAGE+'?productId=71');await tick();assert.deepEqual(title(r),['商品 71']);
  for(const q of ['productId=71&uid=11','productId=71&productId=72','productId=%37%31','productId=01','productId=71\n','id=71']){dom.hash('#'+PAGE+'?'+q);await tick();assert.match(text(r.tree),/商品晒单链接无效/u);assert.deepEqual(titles(r),[]);}
  assert.deepEqual(requests(r),[[70,1,10],[71,1,10]]);dom.hash('#/pages/discover/index?id=71');await tick();assert.deepEqual(title(r),[]);assert.deepEqual(titles(r),[]);assert.equal(r.publicIO.length,2);
  dom.hash('#'+OLD+'?id=72');await tick();assert.deepEqual(title(r),['商品 72']);assert.deepEqual(requests(r),[[70,1,10],[71,1,10],[72,1,10]]);
 }finally{r.finish();assert.equal(dom.w.m.size,0);assert.equal(dom.d.m.size,0);dom.restore();}
});
test('strict v2 echo/version/count/exact fields, product id/title and unique typed post rows fail closed then explicit retry',async()=>{
 const variants={
  version:d=>d.version=1,productId:d=>d.product_id=71,productString:d=>d.product_id='70',page:d=>d.page=2,limit:d=>d.limit=15,count:d=>d.count=-1,countText:d=>d.count='2',countOver:d=>d.count=2147483648,short:d=>d.list.pop(),sparse:d=>delete d.list[0],extra:d=>d.owner_uid=11,missingProduct:d=>delete d.product,
  headerId:d=>d.product.id=71,headerEmpty:d=>d.product.title='',headerLong:d=>d.product.title='😀'.repeat(257),headerTrim:d=>d.product.title=' x ',headerControl:d=>d.product.title='x\u0085y',
  headerBidi:d=>d.product.title='x\u202ey',headerInvisible:d=>d.product.title='\u200d\ufe0f',headerImage:d=>d.product.image_source=7,headerSourceLong:d=>d.product.image_source='😀'.repeat(257),headerPreviewLong:d=>d.product.image='x'.repeat(8193),headerPrice:d=>d.product.price='1.00',
  postId:d=>d.list[0].id=0,postOverflow:d=>d.list[0].id=2147483648,postDuplicate:d=>d.list[1].id=d.list[0].id,postType:d=>d.list[0].content_type=0,postTypeText:d=>d.list[0].content_type='2',
  postTitle:d=>d.list[0].title=42,postLong:d=>d.list[0].title='😀'.repeat(256),postTrim:d=>d.list[0].title='x\n',postSurrogate:d=>d.list[0].title='x\ud800',postFormat:d=>d.list[0].title='x\u200cy',postInvisible:d=>d.list[0].title='\u0301',
  postSourceLong:d=>d.list[0].image_source='😀'.repeat(256),postPreview:d=>d.list[0].image=null,postAuthor:d=>d.list[0].uid=22,postLike:d=>d.list[0].like_num=1,postBody:d=>d.list[0].content='body',
 };
 let variant;const r=mount({public:c=>{const d=page(c.id,c.data.page,[post(1),post(2)]);variants[variant]?.(d);return receipt(d);}});
 try{for(const name of Object.keys(variants)){variant=name;if(!r.publicIO.length)await r.start();else retry(r);await tick();assert.deepEqual(title(r),[],name);assert.deepEqual(titles(r),[],name);assert.match(text(r.tree),/商品晒单读取失败/u,name);}
  variant=undefined;retry(r);await tick();assert.deepEqual(title(r),['商品 70']);assert.deepEqual(titles(r),['晒单 1','晒单 2']);assert.equal(r.publicIO.length,Object.keys(variants).length+1);assert.deepEqual(r.navigations,[]);
 }finally{r.finish();}
});
test('bounded denied media pair locally omits image only, exact safe conventional and signed paired media render',async()=>{
 const time=clock(),bad=[post(1,{image_source:'/api/assets/1',image:imageTicket(2)}),post(2,{image_source:'/api/admin/file.png',image:'/api/admin/file.png'}),
  post(3,{image_source:'/uploads/a.png',image:'/uploads/b.png'}),post(4,{image_source:'/api/assets/4',image:''}),post(5,{image_source:'/api/assets/5',image:imageTicket(5,at/1000)}),
  post(6,{image_source:'/api/assets/6',image:imageTicket(6)}),post(7,{image_source:'/uploads/post.png',image:'/uploads/post.png'})];
 const r=mount({authenticated:false,public:c=>receipt(page(c.id,c.data.page,bad,{product:header(c.id,{image_source:'/api/assets/70',image:imageTicket(70)})}))});
 try{await r.start();assert.deepEqual(title(r),['商品 70']);assert.deepEqual(titles(r),bad.map(v=>v.title));assert.equal(headerPicture(r)[0].props.src,imageTicket(70));
  assert.deepEqual(postPictures(r).map(n=>n.props.src),[imageTicket(6),'/uploads/post.png']);assert.equal(css(r,'product-community-post-placeholder').length,5);assert.equal(css(r,'product-community-open').length,7);assert.equal(r.publicIO.length,1);
 }finally{r.finish();time.restore();}
});
test('exact Unicode title bounds and canonical maximum page preserve original title and no unauthorized request',async()=>{
 const headerName='👩‍💻'+'😀'.repeat(253),postName='👩‍💻'+'😀'.repeat(252),r=mount({authenticated:false,public:c=>receipt(page(c.id,c.data.page,[post(1,{title:postName})],{product:header(c.id,{title:headerName})}))});
 try{await r.start();assert.deepEqual(title(r),[headerName]);assert.deepEqual(titles(r),[postName]);const api=r.load(path.join(root,'src/api/productCommunityOverview.ts'));
  const v=page(2147483647,1001,[],{count:10001,list:[post(1)],product:null});assert.equal(api.decodeProductCommunityOverview(v,2147483647,1001).page,1001);
  await assert.rejects(api.apiProductCommunityOverview(0,1),/响应无效/u);await assert.rejects(api.apiProductCommunityOverview(70,1002),/响应无效/u);assert.equal(r.publicIO.length,1);
 }finally{r.finish();}
});
test('old v1 product community exporter and mounted new v2 remain distinct exact requests and prior detail preview unchanged',async()=>{
 const r=mount({allowLegacy:true});
 try{await r.start();const prior=r.load(path.join(root,'src/api/productDetailDesign.ts')),current=r.load(path.join(root,'src/api/productCommunityOverview.ts'));
  assert.equal(r.legacyIO.length,0);const result=await prior.apiProductCommunity(70,1,10);assert.deepEqual(result,{list:[{id:61,title:'旧晒单',image:'/static/post.png',contentType:1}],count:1});
  assert.throws(()=>current.decodeProductCommunityOverview({list:[post(61)],count:1},70,1),/响应无效/u);
  assert.equal(r.publicIO.length,1);assert.equal(r.legacyIO.length,1);assert.deepEqual(title(r),['商品 70']);
 }finally{r.finish();}
});
test('actual stable 10+1 append retains first product and post host, no duplicate in-flight or exhausted reads',async()=>{
 const r=mount({authenticated:false});
 try{await r.start();const first=css(r,'post')[0],product=css(r,'product-community-header')[0],control=handler(css(r,'product-community-more')[0]);assert.equal(css(r,'post').length,10);
  replay(control);replay(control);r.hooks.onReachBottom();await tick();assert.deepEqual(titles(r),rows.map(v=>v.title));assert.strictEqual(css(r,'post')[0],first);assert.strictEqual(css(r,'product-community-header')[0],product);
  assert.equal(css(r,'product-community-more').length,0);assert.match(text(r.tree),/没有更多晒单了/u);replay(control);r.hooks.onReachBottom();await tick();assert.deepEqual(requests(r),[[70,1,10],[70,2,10]]);
 }finally{r.finish();}
});
test('native reach-bottom alone loads exact next page and exact count stops after full final page',async()=>{
 const r=mount({posts:Array.from({length:20},(_,i)=>post(200-i)),platform:'MP-WEIXIN',authenticated:false});
 try{await r.start();r.hooks.onReachBottom();r.hooks.onReachBottom();await tick();assert.equal(css(r,'post').length,20);assert.equal(css(r,'product-community-more').length,0);r.hooks.onReachBottom();await tick();assert.deepEqual(requests(r),[[70,1,10],[70,2,10]]);
 }finally{r.finish();}
});
test('append transport and malformed page retain admitted header/posts, explicit next-page retry only',async()=>{
 let mode='transport';const r=mount({public:c=>c.data.page===2&&mode!=='ok'?mode==='transport'?{transport:'offline'}:receipt(page(c.id,2,rows,{page:1})):undefined});
 try{await r.start();const first=css(r,'post')[0],head=css(r,'product-community-header')[0];more(r);await tick();assert.match(text(r.tree),/已显示上次读取的晒单/u);assert.strictEqual(css(r,'post')[0],first);assert.strictEqual(css(r,'product-community-header')[0],head);
  r.hooks.onReachBottom();await tick();assert.equal(r.publicIO.length,2);mode='malformed';retry(r);await tick();assert.equal(css(r,'post').length,10);mode='ok';const stale=handler(css(r,'product-community-retry')[0]);replay(stale);replay(stale);await tick();
  assert.equal(css(r,'post').length,11);assert.strictEqual(css(r,'post')[0],first);assert.deepEqual(requests(r),[[70,1,10],[70,2,10],[70,2,10],[70,2,10]]);
 }finally{r.finish();}
});
for(const edge of ['count','duplicate','header-title','header-null','header-reference'])test('changed product community '+edge+' across pages retires previous snapshot, explicit page1 retry only',async()=>{
 let bad=true;const r=mount({public:c=>bad&&c.data.page===2?receipt(edge==='count'?page(c.id,2,rows,{count:10,list:[]}):edge==='duplicate'?page(c.id,2,rows,{list:[post(rows[0].id)]}):edge==='header-title'?page(c.id,2,rows,{product:header(c.id,{title:'变更标题'})}):edge==='header-null'?page(c.id,2,rows,{product:null}):page(c.id,2,rows,{product:header(c.id,{image_source:'/static/other.png',image:'/static/other.png'})})):undefined});
 try{await r.start();const stale=handler(css(r,'product-community-open')[0]);more(r);await tick();assert.deepEqual(title(r),[]);assert.deepEqual(titles(r),[]);assert.match(text(r.tree),/商品晒单已变化/u);replay(stale);r.hooks.onReachBottom();await tick();assert.deepEqual(r.navigations,[]);assert.equal(r.publicIO.length,2);
  bad=false;retry(r);await tick();assert.deepEqual(title(r),['商品 70']);assert.equal(css(r,'post').length,10);assert.deepEqual(requests(r).map(v=>v[1]),[1,2,1]);
 }finally{r.finish();}
});
test('new signed header capability for same stable reference on next page does not replace old accepted media host or renew automatically',async()=>{
 const time=clock(),r=mount({public:c=>receipt(page(c.id,c.data.page,rows,{product:header(c.id,{image_source:'/api/assets/70',image:imageTicket(70,at/1000+(c.data.page===1?1:30))})}))});
 try{await r.start();const old=headerPicture(r)[0];more(r);await tick();assert.strictEqual(headerPicture(r)[0],old);assert.equal(old.props.src,imageTicket(70,at/1000+1));time.jump(1000);await tick();
  assert.deepEqual(title(r),['商品 70']);assert.equal(headerPicture(r).length,0);assert.equal(css(r,'product-community-header-placeholder').length,1);assert.equal(css(r,'post').length,11);assert.equal(r.publicIO.length,2);
 }finally{r.finish();time.restore();}
});
test('same media URL across header and posts has separate current leases; per-slot image errors do not remove title or action',async()=>{
 const r=mount({posts:[post(70,{image_source:'/static/product.png',image:'/static/product.png'}),post(2,{image_source:'/static/product.png',image:'/static/product.png'})]});
 try{await r.start();const h=headerPicture(r)[0],[a,b]=postPictures(r);assert.notEqual(lease(h),lease(a));assert.notEqual(lease(a),lease(b));
  replay(handler(a,'onError'),native(lease(a)));await tick();assert.deepEqual(headerPicture(r),[h]);assert.deepEqual(postPictures(r),[b]);assert.equal(css(r,'post').length,2);assert.deepEqual(title(r),['商品 70']);
  replay(handler(h,'onError'),native(lease(h)));await tick();assert.equal(headerPicture(r).length,0);assert.deepEqual(postPictures(r),[b]);assert.equal(css(r,'product-community-open').length,2);assert.equal(r.publicIO.length,1);
 }finally{r.finish();}
});
test('header/post media capabilities expire on nearest absolute local timers with no refresh, no title or navigation loss',async()=>{
 const time=clock(),r=mount({public:c=>receipt(page(c.id,c.data.page,[post(1,{image_source:'/api/assets/1',image:imageTicket(1,at/1000+2)}),post(2,{content_type:2,image_source:'/api/assets/2',image:imageTicket(2,at/1000+3)})],{product:header(c.id,{image_source:'/api/assets/70',image:imageTicket(70,at/1000+1)})}))});
 try{await r.start();assert.equal(headerPicture(r).length,1);assert.equal(postPictures(r).length,2);time.jump(999);await tick();assert.equal(headerPicture(r).length,1);time.jump(1);await tick();assert.equal(headerPicture(r).length,0);assert.equal(postPictures(r).length,2);
  time.jump(1000);await tick();assert.equal(postPictures(r).length,1);time.jump(1000);await tick();assert.equal(postPictures(r).length,0);assert.deepEqual(title(r),['商品 70']);assert.equal(css(r,'product-community-open').length,2);tap(css(r,'product-community-open')[1]);assert.deepEqual(r.navigations,['/pages/discover/discoverVideo/index?id=2']);assert.equal(r.publicIO.length,1);
 }finally{r.finish();time.restore();}
});
test('same-ID refresh retires old header/post image and action callback, recycled native dataset and timer cannot mutate current view',async()=>{
 const time=clock();let calls=0;const r=mount({public:c=>{const expire=at/1000+(++calls===1?1:20);return receipt(page(c.id,c.data.page,[post(71,{image_source:'/api/assets/71',image:imageTicket(71,expire)})],{product:header(c.id,{image_source:'/api/assets/70',image:imageTicket(70,expire)})}));}});
 try{await r.start();const h=headerPicture(r)[0],p=postPictures(r)[0],act=handler(css(r,'product-community-open')[0]),oldTimer=[...time.timers.values()].find(t=>t.due===at+1000);refresh(r);await tick();const freshH=headerPicture(r)[0],freshP=postPictures(r)[0];
  assert.notEqual(lease(h),lease(freshH));assert.notEqual(lease(p),lease(freshP));replay(handler(h,'onError'),native(lease(h)));replay(handler(p,'onError'),native(lease(p)));replay(handler(freshH,'onError'),native(lease(h)));replay(handler(freshP,'onError'),native(lease(p)));replay(act);oldTimer.fn(...oldTimer.args);time.jump(1000);await tick();
  assert.deepEqual(headerPicture(r),[freshH]);assert.deepEqual(postPictures(r),[freshP]);assert.deepEqual(r.navigations,[]);assert.equal(r.publicIO.length,2);
 }finally{r.finish();time.restore();}
});
test('raw H5 route away before native hide or hash event fences held response and cached post action immediately',async()=>{
 const dom=browser(),a=deferred();let count=0;const r=mount({public:c=>++count===1?a.promise:receipt(page(c.id,c.data.page,[post(62)]))});
 try{await r.start();window.location.hash='#/pages/discover/index?id=70';a.resolve(receipt(page(70,1,[post(61)])));await tick();assert.deepEqual(title(r),[]);assert.deepEqual(titles(r),[]);
  dom.hash('#'+PAGE+'?productId=71');await tick();assert.deepEqual(title(r),['商品 71']);assert.deepEqual(titles(r),['晒单 62']);const cached=handler(css(r,'product-community-open')[0]);window.location.hash='#/pages/user/index';replay(cached);assert.deepEqual(r.navigations,[]);
  dom.w.fire('hashchange');await tick();assert.deepEqual(title(r),[]);assert.deepEqual(titles(r),[]);assert.deepEqual(requests(r),[[70,1,10],[71,1,10]]);
 }finally{a.resolve({transport:'retired'});r.finish();dom.restore();}
});
test('raw H5 product change and late old reply cannot attach header/post media even when post ID matches new product',async()=>{
 const dom=browser(),a=deferred(),b=deferred(),r=mount({public:c=>c.id===70?a.promise:b.promise});
 try{await r.start();dom.hash('#'+PAGE+'?productId=71');await tick();b.resolve(receipt(page(71,1,[post(61,{title:'新晒单'})])));await tick();assert.deepEqual(title(r),['商品 71']);assert.deepEqual(titles(r),['新晒单']);
  a.resolve(receipt(page(70,1,[post(61,{title:'旧晒单'})])));await tick();assert.deepEqual(title(r),['商品 71']);assert.deepEqual(titles(r),['新晒单']);assert.deepEqual(requests(r),[[70,1,10],[71,1,10]]);
 }finally{a.resolve({transport:'retired'});b.resolve({transport:'retired'});r.finish();dom.restore();}
});
for(const edge of ['actor','renew','hide','hash-ABA','document-ABA','unload'])test('retired v2 response and same-product scope never publish across '+edge,async()=>{
 const dom=browser(),a=deferred(),b=deferred();let calls=0;const r=mount({public:()=>++calls===1?a.promise:b.promise});
 try{await r.start();if(edge==='actor')r.auth.setLogin('new-community-synthetic',22);else if(edge==='renew')r.auth.setLogin(r.auth.token,11);else if(edge==='hide'){r.hooks.onHide();r.hooks.onShow();}
  else if(edge==='hash-ABA'){window.location.hash='#/pages/discover/index';window.location.hash='#'+PAGE+'?productId=70';dom.w.fire('hashchange');}
  else if(edge==='document-ABA'){document.visibilityState='hidden';document.visibilityState='visible';dom.d.fire('visibilitychange');}else r.unmount();
  await tick();if(edge!=='unload'){b.resolve(receipt(page(70,1,[post(61,{title:'新'})])));await tick();assert.deepEqual(titles(r),['新']);}
  a.resolve(receipt(page(70,1,[post(61,{title:'旧'})])));await tick();assert.deepEqual(titles(r),edge==='unload'?[]:['新']);assert.equal(r.publicIO.length,edge==='unload'?1:2);assert.deepEqual(r.navigations,[]);
 }finally{a.resolve({transport:'retired'});b.resolve({transport:'retired'});r.finish();assert.equal(dom.w.m.size,0);assert.equal(dom.d.m.size,0);dom.restore();}
});
test('bounded read timeout allows explicit unchanged-product retry; late old success cannot replace new counted page',async()=>{
 const time=clock(),a=deferred(),b=deferred();let calls=0;const r=mount({public:()=>++calls===1?a.promise:b.promise});
 try{await r.start();time.jump(12000);await tick();assert.match(text(r.tree),/商品晒单读取超时/u);retry(r);await tick();b.resolve(receipt(page(70,1,[post(61,{title:'新'})])));await tick();a.resolve(receipt(page(70,1,[post(61,{title:'旧'})])));await tick();
  assert.deepEqual(titles(r),['新']);assert.deepEqual(requests(r),[[70,1,10],[70,1,10]]);
 }finally{a.resolve({transport:'retired'});b.resolve({transport:'retired'});r.finish();time.restore();}
});
test('current navigation failure is explicit local retry while old native failure cannot unlock or toast newer scope',async()=>{
 const r=mount({nav:()=>{}});
 try{await r.start();const first=css(r,'product-community-open')[0];tap(first);tap(first);assert.equal(r.nav.length,1);r.nav[0].fail();await tick();assert.equal(r.toasts.length,1);tap(css(r,'product-community-open')[0]);assert.equal(r.nav.length,2);
  const stale=r.nav[1].fail;r.hooks.onHide();r.hooks.onShow();await tick();tap(css(r,'product-community-open')[0]);assert.equal(r.nav.length,3);stale();await tick();assert.equal(r.toasts.length,1);assert.equal(css(r,'product-community-open')[0].props.disabled,true);r.nav[2].fail();await tick();assert.equal(r.toasts.length,2);assert.equal(css(r,'product-community-open')[0].props.disabled,false);
 }finally{r.finish();}
});
for(const platform of ['MP-WEIXIN','APP-PLUS'])test('actual '+platform+' native product community validates paired media without global URL and recycled header/post/action dataset',async()=>{
 const time=clock(),r=mount({platform,authenticated:false,public:c=>receipt(page(c.id,c.data.page,[post(70,{content_type:2,image_source:'/api/assets/70',image:imageTicket(70)})],{product:header(c.id,{image_source:'/uploads/product.png',image:'/uploads/product.png'})}))}),saved=global.URL;
 try{global.URL=undefined;await r.start();const h=headerPicture(r)[0],p=postPictures(r)[0],act=css(r,'product-community-open')[0];assert.equal(h.props.src,BASE+'/uploads/product.png');assert.equal(p.props.src,BASE+imageTicket(70));
  replay(handler(h,'onError'),native(lease(p)));replay(handler(p,'onError'),native(lease(h)));replay(handler(act),native(lease(h)));await tick();assert.deepEqual(headerPicture(r),[h]);assert.deepEqual(postPictures(r),[p]);assert.deepEqual(r.navigations,[]);
  replay(handler(act),native(lease(act)));assert.deepEqual(r.navigations,['/pages/discover/discoverVideo/index?id=70']);assert.deepEqual(requests(r),[[70,1,10]]);
 }finally{global.URL=saved;r.finish();time.restore();}
});
test('raw persisted actor mismatch before storage event fences cached post and media actions; exact storage sync rereads current product once',async()=>{
 const dom=browser(),r=mount({posts:[post(61)]});
 try{await r.start();const old=handler(css(r,'product-community-open')[0]),picture=postPictures(r)[0],oldLease=lease(picture);
  r.storage.set('uni_token','external-community-synthetic');r.storage.set('uni_uid',33);replay(old);replay(handler(picture,'onError'),native(oldLease));assert.deepEqual(r.navigations,[]);assert.equal(postPictures(r).length,1);
  dom.w.fire('storage');await tick();assert.equal(r.auth.uid,11);assert.deepEqual(requests(r),[[70,1,10],[70,1,10]]);assert.notEqual(lease(postPictures(r)[0]),oldLease);replay(old);assert.deepEqual(r.navigations,[]);
  dom.w.fire('focus');await tick();assert.equal(r.publicIO.length,2);
 }finally{r.finish();assert.equal(dom.w.m.size,0);assert.equal(dom.d.m.size,0);dom.restore();}
});
test('raw document hide before native event rejects held response and current callback, visible same route obtains fresh counted snapshot',async()=>{
 const dom=browser(),a=deferred();let calls=0;const r=mount({public:c=>++calls===1?a.promise:receipt(page(c.id,c.data.page,[post(62)]))});
 try{await r.start();document.visibilityState='hidden';a.resolve(receipt(page(70,1,[post(61)])));await tick();assert.deepEqual(title(r),[]);assert.deepEqual(titles(r),[]);
  dom.d.fire('visibilitychange');await tick();assert.equal(r.publicIO.length,1);dom.hide(false);await tick();assert.deepEqual(titles(r),['晒单 62']);const old=handler(css(r,'product-community-open')[0]);
  document.visibilityState='hidden';replay(old);assert.deepEqual(r.navigations,[]);dom.d.fire('visibilitychange');await tick();assert.deepEqual(title(r),[]);assert.deepEqual(titles(r),[]);assert.equal(r.publicIO.length,2);
 }finally{a.resolve({transport:'retired'});r.finish();dom.restore();}
});
test('late H5 header image error without native dataset retains its exact old item binding across same-ID refresh and route ABA',async()=>{
 const dom=browser(),r=mount({posts:[post(61)]});
 try{await r.start();const first=headerPicture(r)[0],old=handler(first,'onError');refresh(r);await tick();const second=headerPicture(r)[0];assert.notEqual(lease(second),lease(first));
  replay(old,{});await tick();assert.deepEqual(headerPicture(r),[second]);assert.deepEqual(title(r),['商品 70']);
  const beforeABA=handler(second,'onError');window.location.hash='#/pages/discover/index';window.location.hash='#'+PAGE+'?productId=70';dom.w.fire('hashchange');await tick();const third=headerPicture(r)[0];assert.notEqual(lease(third),lease(second));
  replay(old,{});replay(beforeABA,{});await tick();assert.deepEqual(headerPicture(r),[third]);assert.deepEqual(title(r),['商品 70']);assert.equal(postPictures(r).length,1);assert.equal(r.publicIO.length,3);
  replay(handler(third,'onError'),{});await tick();assert.equal(headerPicture(r).length,0);assert.equal(css(r,'product-community-header-placeholder').length,1);assert.deepEqual(title(r),['商品 70']);assert.equal(postPictures(r).length,1);
 }finally{r.finish();assert.equal(dom.w.m.size,0);assert.equal(dom.d.m.size,0);dom.restore();}
});
