import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { storeProduct as product, storeProductAttrValue as sku, systemAttachment as asset, systemConfig,
  systemAdmin, systemRole, systemMenus, liveGoods, systemLog } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';
import { livePanel } from './helpers/adminLivePanel';

const {open}=vi.hoisted(()=>({open:vi.fn()}));
vi.mock('@/lib/di',async original=>({...await original<typeof import('@/lib/di')>(),createAdminDatabaseSession:open}));
const publish='live_goods_publish.manage',author='live_goods_author.manage',manage='live_broadcast.manage',view='product.view';
const full=[manage,author,publish,view],allowed=full.join(','),draftRole=[manage,author,view].join(',');
const roles=[allowed,...full.map(value=>full.filter(k=>k!==value).join(',')),draftRole+',701',allowed+',order.view'];
const create='/adminapi/live/goods/create',save='/adminapi/live/goods/add';
const appId='wx-live-fixture',key='attachments/admin/1/2026/01/'+crypto.randomUUID()+'.png';
const cover='/api/assets/71',url='pages/goods_details/index?id=11';
const existing={id:35,productId:11,goodsId:800,auditId:300,name:'旧标题',url,coverImg:'/api/assets/65',
  price:'22.00',priceType:1,auditStatus:0,isShow:0,sort:5,costPrice:'1.79'};
const original=new Uint8Array([137,80,78,71,13,10,26,10,...Array(80).fill(9)]);
const jpeg=new Uint8Array([255,216,255,...Array(50).fill(3),255,217]);
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
const logs=()=>f.db.select().from(systemLog).orderBy(systemLog.id);
const inventory=()=>f.db.select().from(liveGoods).orderBy(liveGoods.id);
const provider=vi.fn<typeof fetch>();
const get=vi.fn(),head=vi.fn(),info=vi.fn(),transform=vi.fn();
const paths=()=>provider.mock.calls.map(([u])=>new URL(String(u)).pathname);
let upload:()=>Promise<Response>,dispatch:()=>Promise<Response>,remote:Record<string,unknown>;
let seen:unknown[];

beforeAll(async()=>{
  vi.stubGlobal('fetch',provider);
  f=await adminLegacyHttp([product,sku,asset,liveGoods,systemConfig,systemLog],roles);
  open.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values({id:701,uniqueAuth:publish,methods:'POST',apiUrl:'live/goods/add',access:1,type:1,authType:2});
  await f.db.update(systemAdmin).set({divisionId:9}).where(eq(systemAdmin.id,8106));
},30000);
afterAll(async()=>{vi.unstubAllGlobals();await f?.close();});
beforeEach(async()=>{
  await f.exec('TRUNCATE store_product,store_product_attr_value,system_attachment,live_goods,system_log,system_config RESTART IDENTITY');
  await f.db.update(systemRole).set({rules:allowed}).where(eq(systemRole.id,8100));
  await f.db.insert(systemConfig).values([{menuName:'routine_appId',value:JSON.stringify(appId)},
    {menuName:'routine_appsecret',value:JSON.stringify('PRIVATE-secret')}]);
  await f.db.insert(asset).values({attId:71,imageType:8,name:key,attType:'image/png',attDir:cover});
  await f.db.insert(product).values({id:11,isVerify:1,isShow:1,stock:9,price:'9.99',cost:'1.79',image:cover,storeName:'直播茶杯'});
  await f.db.insert(sku).values({productId:11,unique:'LIVE0011',suk:'默认',price:'9.99',otPrice:'19.89',stock:9});
  get.mockReset().mockImplementation(async()=>({key,etag:'same',size:original.length,
    httpMetadata:{contentType:'image/png'},body:new Blob([original]).stream()}));
  head.mockReset().mockResolvedValue({etag:'same'});
  info.mockReset().mockResolvedValueOnce({width:480,height:320}).mockResolvedValue({width:300,height:200});
  transform.mockReset().mockReturnValue({output:async()=>({response:()=>new Response(jpeg,{headers:{'Content-Type':'image/jpeg'}})})});
  Object.assign(f.env,{LIVE_GOODS_REVIEW_APP_ID:appId,ASSETS_BUCKET:{get,head},IMAGES:{info,input:()=>({transform})}});
  remote={goods_id:800,audit_id:300,name:existing.name,url,price:22,price2:0,price_type:1,audit_status:0,third_party_tag:1};
  seen=[];
  upload=async()=>Response.json({errcode:0,type:'image',media_id:'PRIVATE-media',created_at:Math.floor(Date.now()/1000)});
  dispatch=async()=>Response.json({errcode:0,goodsId:801,auditId:301});
  provider.mockReset().mockImplementation(async(input,init)=>{
    const u=new URL(String(input));
    if(u.origin!=='https://api.weixin.qq.com') throw Error('Unexpected host');
    if(u.pathname==='/cgi-bin/token') return Response.json({access_token:'PRIVATE-token',expires_in:7200});
    if(u.searchParams.get('access_token')!=='PRIVATE-token'||init?.method!=='POST'||init.redirect!=='error') throw Error('Unknown call');
    if(u.pathname==='/wxa/business/getgoodswarehouse') return Response.json({errcode:0,goods:[remote]});
    seen.push((await logs()).map(item=>item.type));
    if(u.pathname==='/cgi-bin/media/upload') return upload();
    return dispatch();
  });
});

async function draft() {
  const response=await f.request(create,allowed,'POST','{"product_ids":[11]}',{'X-Admin-Confirmed':'live-draft:11'});
  const data=await response.json() as any;
  expect(data.status).toBe(200);
  const {revision,current}=data.data.list[0];
  const target=current&&{id:current.id,goods_id:current.goods_id,audit_id:current.audit_id,audit_status:current.audit_status};
  const requestId=crypto.randomUUID(),scope=target?[target.id,target.goods_id,target.audit_id,target.audit_status].join('/'):'submit';
  const body=JSON.stringify({product_id:11,revision,target});
  const headers={'X-Admin-Confirmed':['live-save',11,scope,revision,requestId].join(':'),'Idempotency-Key':requestId};
  return {requestId,body,headers};
}
async function submit(input:Awaited<ReturnType<typeof draft>>,role:string|null=allowed,extra:Record<string,string>={},suffix='') {
  const res=await f.request(save+suffix,role,'POST',input.body,{...input.headers,...extra});
  expect(res.headers.get('cache-control')).toContain('no-store');
  const raw=await res.text();
  expect(raw).not.toMatch(/PRIVATE|attachments\/admin|1\.79|wx-live-fixture|system_log|SELECT |live_goods_id_seq/);
  return JSON.parse(raw);
}

it('confirms an owned resized image and a single exact add, preserves both ids and replays without IO',async()=>{
  const request=await draft();
  const first=await submit(request);
  expect(first).toMatchObject({status:200,data:{id:1,goods_id:801,audit_id:301,audit_status:1,product_id:11,request_id:request.requestId}});
  expect(await submit(request)).toEqual(first);
  expect((await submit(await draft())).status).not.toBe(200);
  expect(get).toHaveBeenCalledExactlyOnceWith(key);
  expect(transform).toHaveBeenCalledWith({width:300,height:300,fit:'scale-down'});
  expect(paths()).toEqual(['/cgi-bin/token','/cgi-bin/media/upload','/wxaapi/broadcast/goods/add']);
  const [media,add]=provider.mock.calls.slice(1);
  expect(new URL(String(media[0])).searchParams.get('type')).toBe('image');
  const file=(media[1]?.body as FormData).get('media') as File;
  expect(file.name).toBe('cover.jpg');
  expect(new Uint8Array(await file.arrayBuffer())).toEqual(jpeg);
  expect(JSON.parse(String(add[1]?.body))).toEqual({goodsInfo:{coverImgUrl:'PRIVATE-media',name:'直播茶杯',url,thirdPartyAppid:'',
    priceType:3,price:19.89,price2:9.99}});
  expect(seen).toEqual([['live_review_intent'],['live_review_intent']]);
  expect(await inventory()).toMatchObject([{id:1,goodsId:801,auditId:301,productId:11,auditStatus:1,name:'直播茶杯',url,
    priceType:3,price:'19.89',price2:'9.99',coverImg:cover,isShow:0,isDel:0,costPrice:'0.00'}]);
  expect((await logs()).map(row=>row.type)).toEqual(['live_review_intent','live_goods_result','live_review_ack']);
  expect(JSON.stringify(await logs())).not.toMatch(/PRIVATE|茶杯|attachments|assets/);
  await f.db.update(systemLog).set({action:'damaged'}).where(eq(systemLog.type,'live_goods_result'));
  expect((await submit(request)).status).toBe(409);
  expect(provider).toHaveBeenCalledTimes(3);
});

it('publishes a range using the current in-stock SKU bounds in yuan',async()=>{
  await f.db.update(product).set({specType:1});
  await f.db.insert(sku).values({productId:11,unique:'LIVE0022',suk:'特大',price:'100.01',stock:3});
  expect((await submit(await draft())).status).toBe(200);
  expect(JSON.parse(String(provider.mock.calls.at(-1)?.[1]?.body)).goodsInfo)
    .toMatchObject({priceType:2,price:9.99,price2:100.01});
  expect(await inventory()).toMatchObject([{priceType:2,price:'9.99',price2:'100.01'}]);
});

it.each([0,2])('updates status %i without replacing its ids, approved items change prices only',async status=>{
  const current={...existing,auditStatus:status,isShow:status?1:0};
  await f.db.insert(liveGoods).values(current);
  remote.audit_status=status;
  await f.db.update(sku).set({otPrice:'0.00'});
  dispatch=async()=>Response.json({errcode:0});
  const request=await draft(),result=await submit(request);
  expect(result).toMatchObject({status:200,data:{id:35,goods_id:800,audit_id:300,audit_status:status}});
  expect(await submit(request)).toEqual(result);
  expect(paths()).toEqual(['/cgi-bin/token','/wxa/business/getgoodswarehouse',...(status?[]:['/cgi-bin/media/upload','/wxa/business/getgoodswarehouse']),
    '/wxaapi/broadcast/goods/update']);
  expect(get).toHaveBeenCalledTimes(status?0:1);
  expect(JSON.parse(String(provider.mock.calls.at(-1)?.[1]?.body))).toEqual({goodsInfo:{goodsId:800,priceType:1,price:9.99,
    ...status?{}:{coverImgUrl:'PRIVATE-media',name:'直播茶杯',url,thirdPartyAppid:''}}});
  expect(await inventory()).toMatchObject([{...current,...status?{}:{coverImg:cover,name:'直播茶杯'},priceType:1,price:'9.99',price2:'0.00'}]);
});

it('requires explicit author, publish, catalogue and product grants and a matching confirmed target',async()=>{
  const request=await draft();
  expect(requiredAdminPermission('POST',save)).toBe(publish);
  expect(requiredAdminPermission('GET',save)).toBeNull();
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys('701')).not.toContain(publish);
  for(const role of [...roles.slice(1),'customer',null]) expect((await submit(request,role)).status).not.toBe(200);
  for(const [name,value] of [['X-Admin-Confirmed','yes'],['Idempotency-Key',crypto.randomUUID()],['Origin','https://elsewhere.example'],
    ['X-Supplier-Id','2'],['X-HTTP-Method-Override','PUT']]) expect((await submit(request,allowed,{[name]:value})).status).toBe(400);
  for(const body of ['{"product_id":11,'+request.body.slice(1),'{"price":1,'+request.body.slice(1),
    request.body.replace('null','{}'),request.body.replace('11,','12,'),' '.repeat(1024)+'{}'])
    expect((await submit({...request,body})).status).not.toBe(200);
  expect((await submit(request,allowed,{},'?x=1')).status).toBe(400);
  expect(get).not.toHaveBeenCalled();
  expect(provider).not.toHaveBeenCalled();
});

it.each(['stale','cover','missing','large','changed','invalid','app','duplicate','deleted-duplicate','hidden','review'])
('fails before dispatch on %s',async kind=>{
  if(['duplicate','deleted-duplicate','review'].includes(kind)) await f.db.insert(liveGoods).values(existing);
  const request=await draft();
  if(kind==='stale') await f.db.update(sku).set({price:'10.00'});
  if(kind==='cover') await f.db.update(asset).set({relationId:2});
  if(kind==='missing') get.mockResolvedValue(null);
  if(kind==='large') info.mockReset().mockResolvedValue({width:301,height:200});
  if(kind==='changed') head.mockResolvedValue({etag:'different'});
  if(kind==='invalid') transform.mockImplementation(()=>{throw Error('PRIVATE-transform');});
  if(kind==='app') Object.assign(f.env,{LIVE_GOODS_REVIEW_APP_ID:'other'});
  if(kind.endsWith('duplicate')) await f.db.insert(liveGoods).values({...existing,id:36,productId:15,isDel:kind==='duplicate'?0:1});
  if(kind==='hidden') await f.db.update(product).set({isShow:0});
  if(kind==='review') await f.db.insert(systemLog).values({path:'/adminapi/live/goods/800/'+crypto.randomUUID(),
    type:'live_review_intent',method:'GET',action:'pending',adminId:8100});
  expect((await submit(request)).status).not.toBe(200);
  expect(provider).not.toHaveBeenCalled();
  expect((await logs()).length).toBe(kind==='review'?1:0);
});

it.each([{price:23},{price_type:3},{audit_id:301},{third_party_tag:0},{thirdPartyAppid:'other'},{url:'elsewhere'}])
('does not overwrite conflicting WeChat facts %j',async patch=>{
  await f.db.insert(liveGoods).values(existing);
  Object.assign(remote,patch);
  expect((await submit(await draft())).status).toBe(503);
  expect(paths()).toEqual(['/cgi-bin/token','/wxa/business/getgoodswarehouse']);
  expect(await logs()).toEqual([]);
});

it.each(['media','rotate','denied','timeout','invalid-id','duplicate','stale','revoked','ack','collision'])
('retains a durable intent after %s and refuses new and repeated keys',async kind=>{
  const request=await draft();
  if(kind==='ack') await f.exec("ALTER TABLE system_log ADD CONSTRAINT reject_ack CHECK(type<>'live_review_ack')");
  if(kind==='media') upload=async()=>Response.json({type:'image',media_id:'invalid?',created_at:1});
  if(kind==='rotate') upload=async()=>{
    await f.db.update(systemConfig).set({value:'"PRIVATE-rotated"'}).where(eq(systemConfig.menuName,'routine_appsecret'));
    return Response.json({type:'image',media_id:'blob',created_at:Math.floor(Date.now()/1000)});
  };
  dispatch=async()=>{
    if(kind==='denied') return Response.json({errcode:1,errmsg:'PRIVATE-raw'});
    if(kind==='timeout') throw Error('PRIVATE-token');
    if(kind==='invalid-id') return Response.json({errcode:0,goodsId:0,auditId:300});
    if(kind==='duplicate') return new Response('{"errcode":0,"goodsId":22,"goodsId":44,"auditId":300}');
    if(kind==='revoked') await f.db.update(systemRole).set({rules:manage}).where(eq(systemRole.id,8100));
    if(kind==='stale') await f.db.update(sku).set({stock:0});
    if(kind==='collision') await f.db.insert(liveGoods).values({...existing,productId:12,goodsId:801});
    return Response.json({errcode:0,goodsId:801,auditId:301});
  };
  try {
    expect((await submit(request)).status).toBe(409);
    await f.db.update(systemRole).set({rules:allowed}).where(eq(systemRole.id,8100));
    expect((await submit(request)).status).toBe(409);
    const replay=crypto.randomUUID();
    expect((await submit(request,allowed,{'Idempotency-Key':replay,'X-Admin-Confirmed':
      request.headers['X-Admin-Confirmed'].replace(request.requestId,replay)})).status).toBe(409);
    expect(paths()).toHaveLength(['rotate','media'].includes(kind)?2:3);
    expect((await logs()).map(row=>row.type)).toEqual(['live_review_intent']);
    expect(await inventory()).toHaveLength(kind==='collision'?1:0);
  } finally {if(kind==='ack') await f.exec('ALTER TABLE system_log DROP CONSTRAINT reject_ack');}
});

it.each(['price','role','remote','cover'])('stops before changing the warehouse on %s drift during upload',async kind=>{
  await f.db.insert(liveGoods).values(existing);
  const before=await inventory(),request=await draft();
  upload=async()=>{
    if(kind==='role') await f.db.update(systemRole).set({rules:draftRole}).where(eq(systemRole.id,8100));
    if(kind==='price') await f.db.update(sku).set({price:'10.50'});
    if(kind==='remote') remote.audit_status=2;
    if(kind==='cover') await f.db.update(asset).set({name:'attachments/admin/1/different.png'});
    return Response.json({type:'image',media_id:'PRIVATE-media',created_at:Math.floor(Date.now()/1000)});
  };
  expect((await submit(request)).status).toBe(409);
  expect(paths()).toEqual(['/cgi-bin/token','/wxa/business/getgoodswarehouse','/cgi-bin/media/upload',
    ...(kind==='remote'?['/wxa/business/getgoodswarehouse']:[])]);
  expect(await inventory()).toEqual(before);
  expect((await logs()).map(row=>row.type)).toEqual(['live_review_intent']);
});

it('blocks a second request while a confirmed upload is in flight',async()=>{
  const request=await draft(),second=await draft();
  let nested=0;
  dispatch=async()=>{nested=(await submit(second)).status;return Response.json({errcode:0,goodsId:801,auditId:301});};
  expect((await submit(request)).status).toBe(200);
  expect(nested).toBe(409);
  expect(paths()).toHaveLength(3);
});

it('uses Vue confirmation and the mounted POST, cancelling stale or unconfirmed drafts',async()=>{
  const {mount,http,close,sessionToken,auth,confirm,success}=await livePanel(full);
  let calls=0;
  try {
    http.defaults.adapter=async config=>{
      const uri=http.getUri(config);
      if (uri!==create && uri!==save) return {config,data:{status:200,data:{list:[],count:0}},status:200,headers:{}};
      if(uri===save) calls++;
      expect(config.headers['Authori-zation']).toBe('Bearer '+sessionToken.value);
      const response=await f.request(uri,allowed,config.method.toUpperCase(),config.data,{
        'X-Admin-Confirmed':config.headers['X-Admin-Confirmed'],
        ...(uri===save?{'Idempotency-Key':config.headers['Idempotency-Key']}:{}),
      });
      return {config,data:await response.json(),status:response.status,headers:{}};
    };
    const panel=mount();
    panel.draftOpen.value=true;
    panel.draftInput.value='11';
    await panel.generateDrafts();
    confirm.mockRejectedValueOnce('cancel');
    await panel.confirmPublish(panel.drafts.value[0]);
    expect(confirm.mock.calls[0]).toContain('添加并提审');
    confirm.mockImplementationOnce(async()=>{auth.uniqueAuth=[manage];return 'confirm';});
    await panel.confirmPublish(panel.drafts.value[0]);
    auth.uniqueAuth=full;
    confirm.mockImplementationOnce(async()=>{sessionToken.value='changed';return 'confirm';});
    await panel.confirmPublish(panel.drafts.value[0]);
    expect(calls).toBe(0);
    sessionToken.value='local-test-session';
    await panel.generateDrafts();
    await panel.confirmPublish(panel.drafts.value[0]);
    expect(calls).toBe(1);
    expect(panel.drafts.value).toEqual([]);
    expect(success).toHaveBeenCalledWith(expect.stringContaining('301'));
    expect(await inventory()).toHaveLength(1);
  } finally {close();}
});
