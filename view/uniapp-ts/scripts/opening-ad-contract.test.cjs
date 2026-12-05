// Pure opening-ad boundary with the actual registered navigation resolver.
// No provider, network, browser globals, account or database fixture.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const root=path.resolve(__dirname,'..'),cache=new Map();
function load(file){
  file=path.resolve(file);
  if(cache.has(file))return cache.get(file);
  const exports={};cache.set(file,exports);
  const output=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
  new Function('require','exports',output)(id=>{
    const target=id.startsWith('@/')?path.resolve(root,'src',id.slice(2)):id.startsWith('.')?path.resolve(path.dirname(file),id):null;
    assert.ok(target,'unexpected module '+id);
    return load(target.endsWith('.ts')?target:target+'.ts');
  },exports);
  return exports;
}
const {decodeOpenAdv,openingAdMedia,openingAdTarget,openingAdTabTarget}=load(path.join(root,'src/utils/openingAd.ts'));
const card=(img='/static/ad.png',link='',extra={})=>({id:0,gid:0,img,link,sort:0,status:1,comment:'',add_time:'',...extra});
const config=(cards=[card()],extra={})=>({status:1,time:3,interval_time:24,type:'pic',value:cards,video_link:'',...extra});

test('retains the exact Worker array order and positional identity even for zero/duplicate IDs, fractional timing, disabled and inert rows',()=>{
  const input=config([
    card('/static/a.png','pages/goods_details/index?id=17',{id:0,sort:-80}),
    card('/static/disabled.png','/pages/user/index',{id:0,sort:100,status:0}),
    card('/uploads/system/b.jpg','https://outside.example.test/campaign',{id:0,sort:990,gid:9,add_time:1.5}),
    card('/api/assets/33?expires=22&signature=x','/pages/user/index',{id:7}),
    card('/static/a.png','/pages/activity/index?type=seckill',{id:0,sort:-99}),
  ],{time:1.25,interval_time:12.5});
  assert.deepEqual(decodeOpenAdv(input,'https://api.example.test'),{
    durationMs:1250,intervalMs:45000000,kind:'pic',
    cards:[
      {position:0,source:'/static/a.png',target:'/pages/goods/detail?id=17'},
      {position:2,source:'https://api.example.test/uploads/system/b.jpg',target:''},
      {position:4,source:'/static/a.png',target:'/pages/activity/index?type=seckill'},
    ],
  });
  const five=decodeOpenAdv(config(Array.from({length:5},()=>card('/static/same.png','/pages/user/index'))));
  assert.deepEqual(five.cards.map(v=>v.position),[0,1,2,3,4]);
  assert.equal(new Set(five.cards.map(v=>v.source)).size,1);
  assert.equal(decodeOpenAdv(config([card()],{time:60,interval_time:720})).intervalMs,2592000000);
  assert.equal(decodeOpenAdv(config([card()],{time:1,interval_time:0})).durationMs,1000);
});

test('strictly validates normalized outer and full row wire, without coercing or truncating corrupt configuration',()=>{
  for(const x of [
    null,{},[],config([card()],{status:'1'}),config([card()],{status:2}),config([card()],{type:'image'}),
    config([card()],{time:'3'}),config([card()],{time:0}),config([card()],{time:60.0001}),
    config([card()],{time:NaN}),config([card()],{time:Infinity}),config([card()],{interval_time:'12.5'}),
    config([card()],{interval_time:-1}),config([card()],{interval_time:720.1}),config([card()],{interval_time:Infinity}),
    config([card()],{value:{}}),config([card()],{video_link:1}),config([card()],{extra:1}),config(Array(6).fill(card())),
    config([card(),null]),config([card('/static/a.jpg','',{id:-1})]),config([card('/static/a.jpg','',{id:'0'})]),
    config([card('/static/a.jpg','',{id:2147483648})]),config([card('/static/a.jpg','',{gid:1.5})]),
    config([card('/static/a.jpg','',{sort:1000001})]),config([card('/static/a.jpg','',{sort:1.2})]),
    config([card('/static/a.jpg','',{status:true})]),config([card('/static/a.jpg','',{comment:'x'.repeat(501)})]),
    config([card('/static/a.jpg','',{add_time:null})]),config([card('/static/a.jpg','',{add_time:Infinity})]),
    config([card('/static/a.jpg','',{add_time:'x'.repeat(65)})]),config([card('/static/a.jpg','',{extra:1})]),
    config([{img:'/static/a.jpg',link:'',status:1,comment:''}]),
  ])assert.equal(decodeOpenAdv(x),null,JSON.stringify(x));
  assert.equal(decodeOpenAdv(config([card()],{status:0})),null);
  assert.equal(decodeOpenAdv(config([])),null);
  assert.equal(decodeOpenAdv(config([card('/static/a.jpg','',{status:0})])),null);
  assert.equal(decodeOpenAdv(config([card('/api/assets/1')])),null);
  assert.deepEqual(decodeOpenAdv(config([card('/static/a.jpg','invalid')])).cards,[{position:0,source:'/static/a.jpg',target:''}]);
});

test('admits safe conventional picture/video sources and documented public roots with a trusted native origin',()=>{
  assert.equal(openingAdMedia('/static/a.png','pic','https://api.example.test'),'/static/a.png');
  assert.equal(openingAdMedia('/statics/images/banner.jpg','pic','https://api.example.test'),'https://api.example.test/statics/images/banner.jpg');
  assert.equal(openingAdMedia('/uploads/system/banner.webp','pic','https://api.example.test'),'https://api.example.test/uploads/system/banner.webp');
  assert.equal(openingAdMedia('/uploads/system/banner.webp','pic'),'/uploads/system/banner.webp');
  assert.equal(openingAdMedia('https://cdn.example.test/banner.jpg?v=2&w=300','pic'),'https://cdn.example.test/banner.jpg?v=2&w=300');
  assert.equal(openingAdMedia('https://cdn.example.test:443/%E6%B5%B7%E6%8A%A5.jpg','pic'),'https://cdn.example.test:443/%E6%B5%B7%E6%8A%A5.jpg');
  assert.equal(openingAdMedia('https://cdn.example.test/media/banner','pic'),'https://cdn.example.test/media/banner');
  assert.equal(openingAdMedia('https://cdn.example.test/video/a.mp4','video'),'https://cdn.example.test/video/a.mp4');
  assert.equal(openingAdMedia('/uploads/video/guide.mp4','video','https://api.example.test'),'https://api.example.test/uploads/video/guide.mp4');
  assert.deepEqual(decodeOpenAdv(config([card('/api/assets/1')],{type:'video',time:3.5,interval_time:0.125,video_link:'https://cdn.example.test/guide.mp4'})),
    {durationMs:3500,intervalMs:450000,kind:'video',source:'https://cdn.example.test/guide.mp4'});
  assert.equal(decodeOpenAdv(config([card()],{type:'video',video_link:''})),null);
});

test('rejects unauthorized/private and ambiguous media references, cached capabilities and unexpected root paths',()=>{
  const denied=[
    'http://cdn.example.test/a.jpg','//cdn.example.test/a.jpg','data:image/png;base64,a','javascript:foo','uploads/a.jpg','/assets/a.jpg',
    '/upload/a.jpg','/pages/goods/detail','/api/assets/11','/kefuapi/assets/11','/api/uploads/a.jpg','/adminapi/media/a.jpg',
    'https://cdn.example.test/api/assets/11','https://cdn.example.test/kefuapi/assets/11',
    'https://cdn.example.test/API/assets/11','https://cdn.example.test/%61pi/assets/11',
    'https://cdn.example.test/api/assets/11?expires=111&signature=abc','https://cdn.example.test/a.jpg?expires=111&signature=abc',
    'https://cdn.example.test/a.jpg?token=abc','https://cdn.example.test/a.jpg?X-Amz-Signature=x','https://cdn.example.test/a.jpg?url=https',
    'https://cdn.example.test/a.jpg?v=1&V=2','https://cdn.example.test/a.jpg?v=','https://cdn.example.test/a.jpg?v=a%26b',
    'https://user@cdn.example.test/a.jpg','https://user:secret@cdn.example.test/a.jpg','https://cdn.example.test:8443/a.jpg',
    'https://127.0.0.1/a.jpg','https://[::1]/a.jpg','https://cdn.internal/a.jpg','https://localhost/a.jpg',
    'https://cdn.example.test','https://cdn.example.test/','https://cdn.example.test/a.jpg#frag',
    '/static/../a.jpg','/uploads/../api/assets/11','/static/./a.jpg','/static//a.jpg',
    '/static/%2e%2e/a.jpg','/static/a%2fb.jpg','/static/a%5Cb.jpg','/static/a%252Fb.jpg','/static/a%00b.jpg',
    '/static/a%3Fb.jpg','/static/a%23b.jpg','/static/a%.jpg','/static/a%20b.jpg','/static/a\\b.jpg',
    ' /static/a.jpg','/static/a.jpg\n','/static/a.svg','https://cdn.example.test/a.html',
  ];
  for(const x of denied)assert.equal(openingAdMedia(x,'pic'),'',x);
  assert.equal(openingAdMedia('/uploads/a.jpg','pic','https://user@example.test'),'');
  assert.equal(openingAdMedia('/static/a.mp4','pic'),'');
  assert.equal(openingAdMedia('/static/a.jpg','video'),'');
  assert.equal(openingAdMedia('https://cdn.example.test/list.m3u8','video'),'');
  assert.equal(decodeOpenAdv(config([card()],{type:'video',video_link:'/kefuapi/assets/5'})),null);
});

test('uses the actual route registry and exact canonical local navigation with safe tabs and admitted buyer query contracts',()=>{
  const allowed=new Map([
    ['/pages/index/index','/pages/index/index'],
    ['pages/goods_cate/goods_cate','/pages/goods/cate'],
    ['/pages/users/user_coupon/index','/pages/user/coupon'],
    ['/pages/activity/coupon/index','/pages/user/couponCenter'],
    ['/pages/user/couponProducts?couponId=19','/pages/user/couponProducts?couponId=19'],
    ['/pages/users/user_money/index','/pages/user/wallet'],
    ['/pages/users/user_bill/index?type=2','/pages/user/balanceLogs?type=2'],
    ['/pages/users/privacy/index?type=privacy','/pages/user/legalContent?type=privacy'],
    ['/pages/users/user_spread_money/index?type=4','/pages/user/distributionLedgers?type=4'],
    ['/pages/goods/detail?id=9','/pages/goods/detail?id=9'],
    ['pages/goods_details/index?id=17','/pages/goods/detail?id=17'],
    ['/pages/goods/goods_list/index?cid=2&keyword=%E7%A4%BC%E7%89%A9','/pages/goods/list?cid=2&keyword=%E7%A4%BC%E7%89%A9'],
    ['/pages/goods/list?ids=1,2&brand_id=8','/pages/goods/list?ids=1%2C2&brand_id=8'],
    ['/pages/goods/goods_search/index?searchVal=hello%20world','/pages/goods/search?keyword=hello%20world'],
    ['/pages/activity/goods_details/index?id=8&type=1','/pages/activity/seckillDetail?id=8'],
    ['/pages/activity/goods_details/index?id=9&type=3&pink_id=10','/pages/activity/detail?id=9&pinkId=10'],
    ['/pages/activity/goods_details/index?id=10&type=4','/pages/activity/integralDetail?id=10'],
    ['/pages/activity/index?type=combination','/pages/activity/index?type=combination'],
    ['/pages/extension/news_details/index?id=5','/pages/article/detail?id=5'],
    ['/pages/annex/special/index?id=6','/pages/diy/detail?id=6'],
    ['/pages/goods/goods_comment_list/index?id=12','/pages/goods/commentList?productId=12'],
    ['/pages/columnGoods/rank/index?type=3','/pages/columnGoods/rank/index?type=3'],
  ]);
  for(const [source,target] of allowed)assert.equal(openingAdTarget(source),target,source);
  assert.equal(openingAdTabTarget('/pages/index/index'),true);
  assert.equal(openingAdTabTarget('/pages/goods/cate'),true);
  assert.equal(openingAdTabTarget('/pages/goods/cate?cid=2'),false);
  assert.equal(openingAdTabTarget('/pages/goods/detail?id=2'),false);
});

test('unknown, external, malformed, duplicate, credential and role destinations stay inert, including tab queries',()=>{
  const denied=[
    '', 'https://cdn.example.test/pages/goods/detail?id=1','//cdn.example.test/pages/user/index','javascript:foo',
    '/pages/goods/list@APPID=wx1234567890abcdef','/pages/goods/detail?id=1#route',
    '/pages/goods/detail?id=1?id=2','/pages/goods/detail?id=1&','/pages/goods/detail?id=1&id=1',
    '/pages/goods/detail?id=01','/pages/goods/detail?id=0','/pages/goods/detail?id=2147483648','/pages/goods/detail',
    '/pages/goods/detail?id=2&uid=5','/pages/goods/detail?id=2&spid=5','/pages/goods/detail?id=2&token=abc',
    '/pages/goods/detail?%69d=1','/pages/goods/detail?id=1%26uid%3D2','/pages/goods/detail?id=1%2526uid',
    '/pages/goods/detail?id=1%0A','/pages/goods/list?keyword=abc%2Fdef','/pages/goods/list?ids=1&productId=1',
    '/pages/goods/list?brandId=1&brand_id=1','/pages/goods/list?unknown=1','/pages/goods/list?keyword=a+b',
    '/pages/goods/cate?cid=2','/pages/user/index?uid=5','/pages/index/index?type=1',
    '/pages/activity/index?type=wrong','/pages/activity/goods_details/index?id=1&type=2',
    '/pages/activity/goods_details/index?id=1&type=1&keyword=foo','/pages/activity/goods_details/index?id=1&type=3&pink_id=2&pinkId=2',
    '/pages/activity/goods_details/index?id=1&type=4&spid=2','/pages/users/user_bill/index?type=3',
    '/pages/unknown/index','/pages/admin/order/index','/pages/customer-work/index','/pages/common/fabWebView',
    '/pages/common/fabWebView?url=https%3A%2F%2Fexample.test','/pages/order/confirm','/pages/share/landing',
    '/pages/discover/discoverCreate/index','/pages/goods/../goods/detail?id=1','/pages//goods/detail?id=1','/pages/%67oods/detail?id=1',
  ];
  for(const source of denied)assert.equal(openingAdTarget(source),'',source);
});

test('actual pure decoder and admitted resolver work with URL and URLSearchParams absent, as in native runtimes',()=>{
  const before={URL:global.URL,URLSearchParams:global.URLSearchParams};
  try{
    global.URL=undefined;global.URLSearchParams=undefined;
    assert.deepEqual(decodeOpenAdv(config([card('/uploads/system/a.jpg','pages/goods_details/index?id=3'),card('https://img.example.test/a.png','/pages/goods/list?ids=1,2')]),'https://api.example.test'),{
      durationMs:3000,intervalMs:86400000,kind:'pic',cards:[
        {position:0,source:'https://api.example.test/uploads/system/a.jpg',target:'/pages/goods/detail?id=3'},
        {position:1,source:'https://img.example.test/a.png',target:'/pages/goods/list?ids=1%2C2'},
      ],
    });
    assert.equal(openingAdTarget('/pages/activity/goods_details/index?id=8&type=4'),'/pages/activity/integralDetail?id=8');
    assert.equal(openingAdTarget('/pages/common/fabWebView?url=bad'),'');
    assert.equal(openingAdMedia('https://img.example.test/%61pi/assets/9','pic'),'');
  }finally{Object.assign(global,before);}
});
