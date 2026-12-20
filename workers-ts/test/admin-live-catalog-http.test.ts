import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { liveGoods, liveRoom, liveRoomGoods, systemConfig, systemAdmin, systemRole, systemMenus, systemLog } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission, assertDelegablePermissions } from '@/services/admin/AdminPermissionService';
import { livePanel } from './helpers/adminLivePanel';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const {open} = vi.hoisted(()=>({open:vi.fn()}));
vi.mock('@/lib/di',async original=>({...await original<typeof import('@/lib/di')>(),createAdminDatabaseSession:open}));
const manage='live_broadcast.manage', remove='live_goods_delete.manage', add='live_room_goods.manage';
const deletion=manage+','+remove, importer=manage+','+add, reviewer=manage+',live_goods_review.manage';
const division=importer+','+remove, numeric=manage+',1900051111,1900051112';
const roles=[deletion,importer,division,reviewer,numeric,manage,remove,add];
const appId='wx-room-fixture';
const room={id:41,roomId:601,name:'合成房间',startTime:160,endTime:800,liveStatus:102};
const items=[11,12,13].map((id,i)=>({id,goodsId:801+i,auditId:51+i,auditStatus:2,name:'直播商品'+id,url:'pages/item?id='+id}));
const goods=items.slice(0,2).map(row=>({id:row.id,goods_id:row.goodsId,audit_id:row.auditId}));
const batch={id:41,room_id:601,goods};
const binding={liveRoomId:41,liveGoodsId:13};
const provider=vi.fn<typeof fetch>();
const post='/adminapi/live/room/add_goods', del='/adminapi/live/goods/del/11';
const importHeader='live-import:41:601:11/801/51:12/802/52', deleteHeader='live-delete:11:801:51:2:all-rooms';
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
const logs=()=>f.db.select().from(systemLog).orderBy(systemLog.id);
const bindings=()=>f.db.select().from(liveRoomGoods).orderBy(liveRoomGoods.liveRoomId,liveRoomGoods.liveGoodsId);
const inventory=()=>f.db.select().from(liveGoods).orderBy(liveGoods.id);
const writes=()=>provider.mock.calls.filter(([url])=>String(url).includes('/wxaapi/broadcast/'));
let read:()=>Promise<void>, send:()=>Promise<Response>, remoteRoom:Record<string,unknown>;
let remoteItems:Record<string,unknown>[];
beforeAll(async()=>{
  vi.stubGlobal('fetch',provider);
  f=await adminLegacyHttp([liveGoods,liveRoom,liveRoomGoods,systemConfig,systemLog],roles);
  open.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({divisionId:1}).where(eq(systemAdmin.id,8102));
  await f.db.insert(systemMenus).values([remove,add].map((grant,i)=>({id:1900051111+i,type:1,access:1,authType:2,
    methods:i?'POST':'DELETE',apiUrl:i?'live/room/add_goods':'live/goods/del/:id',uniqueAuth:grant})));
},30000);
beforeEach(async()=>{
  Object.assign(f.env,{LIVE_GOODS_REVIEW_APP_ID:appId});
  await f.exec('TRUNCATE live_room,live_goods,live_room_goods,system_config,system_log RESTART IDENTITY');
  await f.db.update(systemRole).set({rules:deletion}).where(eq(systemRole.id,8100));
  await f.db.insert(systemConfig).values([{menuName:'routine_appId',value:JSON.stringify(appId)},
    {menuName:'routine_appsecret',value:JSON.stringify('PRIVATE-secret')}]);
  await f.db.insert(liveRoom).values(room);
  await f.db.insert(liveGoods).values(items);
  await f.db.insert(liveRoomGoods).values(binding);
  remoteRoom={roomid:601,name:room.name,start_time:160,end_time:800,live_status:102,close_goods:0,goods:[{goods_id:803}]};
  remoteItems=items.map(row=>({goods_id:row.goodsId,audit_status:2,name:row.name,url:row.url,thirdPartyAppid:''}));
  read=async()=>{};
  send=async()=>Response.json({errcode:0,errmsg:'ok'});
  provider.mockReset().mockImplementation(async (input,init)=>{
    const url=new URL(String(input));
    if (url.hostname!=='api.weixin.qq.com') throw Error('unexpected host');
    if (url.pathname==='/cgi-bin/token') return Response.json({access_token:'PRIVATE-token',expires_in:7200});
    if (url.searchParams.get('access_token')!=='PRIVATE-token' || init?.method!=='POST' || init.redirect!=='error')
      throw Error('unexpected provider request');
    if (url.pathname==='/wxa/business/getgoodswarehouse') {
      const {goods_ids}=JSON.parse(String(init.body));
      await read();
      return Response.json({errcode:0,goods:remoteItems.filter(row=>goods_ids.includes(row.goods_id)).reverse()});
    }
    if (url.pathname==='/wxa/business/getliveinfo') return Response.json({errcode:0,room_info:[remoteRoom]});
    return send();
  });
});
afterAll(async()=>{vi.unstubAllGlobals();await f?.close();});

async function call(path:string, options:{who?:string|null;key?:string;body?:string;extra?:Record<string,string>;suffix?:string}={}) {
  const key=options.key??crypto.randomUUID(), adding=path===post;
  const who=options.who===undefined?(adding?importer:deletion):options.who;
  const res=await f.request(path+(options.suffix??''),who,adding?'POST':'DELETE',options.body??(adding?JSON.stringify(batch):undefined),
    {'Idempotency-Key':key,'X-Admin-Confirmed':(adding?importHeader:deleteHeader)+':'+key,...options.extra});
  expect(res.headers.get('cache-control')).toContain('no-store');
  const raw=await res.text();
  expect(raw).not.toMatch(/PRIVATE-|api.weixin|live_room_goods|system_log|SELECT |wx-room-fixture/i);
  return JSON.parse(raw);
}

it('requires distinct explicit platform grants without aliasing old numeric menus',async()=>{
  const keys=await new AdminPermissionService(f.session.container).resolveRulePermissionKeys('1900051111,1900051112');
  for (const [path,method,grant,allowed] of [[post,'POST',add,importer],[del,'DELETE',remove,deletion]]) {
    expect(requiredAdminPermission(method,path)).toBe(grant);
    expect(keys).not.toContain(grant);
    expect(()=>assertDelegablePermissions(new Set([manage]),[grant])).toThrow();
    for(const verb of ['GET','HEAD','PUT','POST','DELETE','PATCH'].filter(x=>x!==method))
      expect(requiredAdminPermission(verb,path)).toBeNull();
    for(const who of [...roles.filter(x=>x!==allowed),'customer',null]) expect((await call(path,{who})).status).not.toBe(200);
    const rejected:Record<string,string>[]=[{Origin:'https://elsewhere.example'},{'X-Admin-Confirmed':'yes'},{'X-Store-Id':'1'},
      {'X-HTTP-Method-Override':'GET'},{Purpose:'prefetch'},{'Idempotency-Key':'bad'}];
    for(const extra of rejected) expect((await call(path,{extra})).status).toBe(400);
    expect((await call(path,{suffix:'?id=11'})).status).toBe(400);
  }
  expect((await call(del,{body:'{}'})).status).toBe(400);
  expect(provider).not.toHaveBeenCalled();
  expect(await logs()).toHaveLength(0);
});
it('rejects duplicate JSON, ambiguous ids, foreign keys and unconfirmed substitutions',async()=>{
  for(const body of ['{"id":41,'+JSON.stringify(batch).slice(1),JSON.stringify({...batch,extra:1}),
    ...[[],[goods[1],goods[0]],[goods[0],goods[0]],[goods[0],{...goods[1],goods_id:801}],
      [{...goods[0],id:'11'}],[{...goods[0],audit_id:-1}],Array(21).fill(goods[0])].map(goods=>JSON.stringify({...batch,goods}))])
    expect((await call(post,{body})).status).toBe(400);
  expect(provider).not.toHaveBeenCalled();
});
it('imports approved goods once, retains prior links and replays without provider IO',async()=>{
  const key=crypto.randomUUID(), before=await inventory();
  let seen:string[]=[];
  send=async()=>{seen=(await logs()).map(row=>row.type);return Response.json({errcode:0});};
  const first=await call(post,{key});
  expect(first).toMatchObject({status:200,data:{...batch,operation:'import',request_id:key}});
  expect(seen).toEqual(Array(3).fill('live_review_intent'));
  expect((await call(post,{key})).data).toEqual(first.data);
  expect((await call(post)).status).toBe(409);
  expect((await call(del,{key})).status).toBe(409);
  expect(await bindings()).toEqual([11,12,13].map(liveGoodsId=>({liveRoomId:41,liveGoodsId})));
  expect(await inventory()).toEqual(before);
  expect((await logs()).map(row=>row.type)).toEqual([...seen,...Array(3).fill('live_review_ack')]);
  expect(provider.mock.calls.filter(([url])=>!String(url).includes('/cgi-bin/')).map(([url,init])=>
    [new URL(String(url)).pathname,JSON.parse(String(init?.body))])).toEqual([
    ['/wxa/business/getgoodswarehouse',{goods_ids:[801,802]}],['/wxa/business/getliveinfo',{start:0,limit:20}],
    ['/wxaapi/broadcast/room/addgoods',{ids:[801,802],roomId:601}]]);
});
it('deletes the remote goods, detaches duplicate and orphan room links and preserves unrelated rows',async()=>{
  await f.db.insert(liveRoomGoods).values([41,41,91].map(liveRoomId=>({liveRoomId,liveGoodsId:11})));
  const key=crypto.randomUUID(), before=await inventory();
  const first=await call(del,{key});
  expect(first).toMatchObject({status:200,data:{request_id:key,operation:'delete',deleted:true,goods:[goods[0]]}});
  expect((await call(del,{key})).data).toEqual(first.data);
  expect((await call(del)).status).toBe(409);
  expect(await bindings()).toEqual([binding]);
  expect(await inventory()).toEqual([{...before[0],isShow:0,isDel:1},...before.slice(1)]);
  expect(writes()).toHaveLength(1);
  expect(new URL(String(writes()[0][0])).pathname).toBe('/wxaapi/broadcast/goods/delete');
  expect(JSON.parse(String(writes()[0][1]?.body))).toEqual({goodsId:801});
  expect(JSON.stringify(await logs())).not.toMatch(/PRIVATE-|wx-room-fixture|直播商品11/);
});
it.each(['deleted','unapproved','room-duplicate','room-alias','goods-alias','closed','ended','binding','app'])
('refuses unsafe selection before obtaining a token %s',async kind=>{
  if (kind==='app') Object.assign(f.env,{LIVE_GOODS_REVIEW_APP_ID:'foreign'});
  if (kind==='deleted') await f.db.update(liveGoods).set({isDel:1});
  if (kind==='unapproved') await f.db.update(liveGoods).set({auditStatus:1});
  if (kind==='room-duplicate') await f.db.insert(liveRoom).values({...room,phone:'two',roomId:602});
  if (kind==='room-alias') await f.db.insert(liveRoom).values({...room,id:42});
  if (kind==='goods-alias') await f.db.insert(liveGoods).values({...items[0],id:42});
  if (kind==='closed') await f.db.update(liveRoom).set({closeGoods:1});
  if (kind==='ended') await f.db.update(liveRoom).set({liveStatus:103});
  if (kind==='binding') await f.db.insert(liveRoomGoods).values({liveRoomId:41,liveGoodsId:11});
  expect((await call(post)).status).not.toBe(200);
  expect(provider).not.toHaveBeenCalled();
});
it.each(['foreign','changed','missing','wrong-room','ended','duplicate','unbound','stale'])
('refuses wrong remote data and a stale selection %s',async kind=>{
  if (kind==='foreign') remoteItems[0].thirdPartyAppid='other';
  if (kind==='changed') remoteItems[0].name='wrong';
  if (kind==='missing') remoteItems.shift();
  if (kind==='wrong-room') remoteRoom.roomid=911;
  if (kind==='ended') remoteRoom.live_status=103;
  if (kind==='duplicate') remoteRoom.goods=[{goods_id:802}];
  if (kind==='unbound') remoteRoom.name='other';
  if (kind==='stale') read=async()=>{await f.exec('UPDATE live_room SET name=name');};
  expect((await call(post)).status).not.toBe(200);
  expect(writes()).toHaveLength(0);
  expect(await logs()).toHaveLength(0);
});
it.each(['delivery','error','corrupt','rotated','changed','revoked','ack','new-link'])
('blocks retries and cross-operation reuse after %s and keeps prior data',async kind=>{
  const key=crypto.randomUUID(), before=await inventory();
  if (kind==='ack') await f.exec("ALTER TABLE system_log ADD CONSTRAINT no_ack CHECK(type <> 'live_review_ack')");
  send=async()=>{
    if (kind==='delivery') throw Error('PRIVATE-delivery');
    if (kind==='error') return Response.json({errcode:40001,errmsg:'PRIVATE-token'});
    if (kind==='corrupt') return new Response('{"errcode":1,"errcode":0}');
    if (kind==='rotated') await f.exec('UPDATE system_config SET value=value');
    if (kind==='changed') await f.exec('UPDATE live_goods SET price=price');
    if (kind==='revoked') await f.exec("UPDATE system_role SET rules='live_broadcast.manage' WHERE id=8100");
    if (kind==='new-link') await f.db.insert(liveRoomGoods).values({liveRoomId:41,liveGoodsId:11});
    return Response.json({errcode:0});
  };
  try {
    expect((await call(del,{key})).status).toBe(409);
    await f.db.update(systemRole).set({rules:deletion}).where(eq(systemRole.id,8100));
    for(const path of [del,post]) {
      expect((await call(path,{key})).status).toBe(409);
      expect((await call(path)).status).toBe(409);
    }
    expect(await inventory()).toEqual(before);
    expect((await logs()).map(row=>row.type)).toEqual(['live_review_intent']);
    expect(writes()).toHaveLength(1);
  } finally {if(kind==='ack') await f.exec('ALTER TABLE system_log DROP CONSTRAINT no_ack');}
});
it('fences concurrent deletion during import, then rolls back a partial local batch',async()=>{
  let other=0;
  await f.exec('ALTER TABLE live_room_goods ADD CONSTRAINT fail_second CHECK(live_goods_id<>12)');
  send=async()=>{other=(await call(del)).status;return Response.json({errcode:0});};
  try {
    expect((await call(post)).status).toBe(409);
    expect(other).toBe(409);
    expect((await call(del)).status).toBe(409);
    expect((await call(post)).status).toBe(409);
    expect(await bindings()).toEqual([binding]);
    expect(writes()).toHaveLength(1);
    expect((await logs()).map(row=>row.type)).toEqual(Array(3).fill('live_review_intent'));
  } finally {await f.exec('ALTER TABLE live_room_goods DROP CONSTRAINT fail_second');}
});

it('blocks deletion and import while a review receipt is missing, including an unrelated orphan acknowledgement',async()=>{
  await f.db.insert(systemLog).values([
    {path:'/adminapi/live/goods/801/'+crypto.randomUUID(),type:'live_review_intent',adminId:8100,action:'pending'},
    {path:'/adminapi/live/goods/801/'+crypto.randomUUID(),type:'live_review_ack',adminId:8100,action:'orphan'},
  ]);
  for(const path of [post,del]) expect((await call(path)).status).toBe(409);
  expect(provider).not.toHaveBeenCalled();
});

it.each(['digest','method','suffix','review-limit','review-empty'])('blocks a new key after a mismatched %s receipt',async kind=>{
  const path='/adminapi/live/goods/801/'+crypto.randomUUID();
  const method=kind.startsWith('review')?'GET':'POST';
  const entry={path,method,adminId:8100,action:'a'.repeat(64)};
  const suffix=kind==='review-limit'?':2147483648':kind==='suffix'?':3':'';
  await f.db.insert(systemLog).values([
    {...entry,type:'live_review_intent'},
    {...entry,type:'live_review_ack',method:kind==='method'?'DELETE':method,
      action:kind==='digest'?'b'.repeat(64):entry.action+suffix},
  ]);
  for(const route of [post,del]) expect((await call(route)).status).toBe(409);
  expect(provider).not.toHaveBeenCalled();
});

it('uses Vue selection, cancellation, signed-in session and actual Axios requests for both mounted actions',async()=>{
  const {http,confirm,success,error,auth,sessionToken,mount,close}=await livePanel([manage,remove,add]);
  const urls:string[]=[];
  try {
    http.defaults.adapter=async config=>{
      const url=http.getUri(config);
      if (url.includes('/live/goods/list?') && url.includes('status=1')) {
        const list=goods.map((row,i)=>({...row,name:items[i].name,audit_status:2}));
        return {config,data:{status:200,data:{list,count:2}},status:200,headers:{}};
      }
      if (url!==post && url!==del) return {config,data:{status:200,data:{list:[],count:0}},status:200,headers:{}};
      urls.push(url);
      expect(config.headers['Authori-zation']).toBe('Bearer '+sessionToken.value);
      const res=await f.request(url,url===post?importer:deletion,config.method.toUpperCase(),config.data,{
        'X-Admin-Confirmed':config.headers['X-Admin-Confirmed'],'Idempotency-Key':config.headers['Idempotency-Key'],
      });
      return {config,data:await res.json(),status:res.status,headers:{}};
    };
    const panel=mount();
    panel.roomDialog.value=true;
    panel.roomDetail.value={id:41,room_id:601,live_status:102,closeGoods:0,name:room.name};
    await panel.searchGoods('直播');
    expect(panel.choices.value.map(x=>x.goods_id)).toEqual([801,802]);
    panel.picked.value=panel.choices.value;
    auth.uniqueAuth=[manage];
    await panel.confirmCatalog(true);
    expect(confirm).not.toHaveBeenCalled();
    auth.uniqueAuth=[manage,remove,add];
    confirm.mockRejectedValueOnce('cancel');
    await panel.confirmCatalog(true);
    confirm.mockImplementationOnce(async()=>{sessionToken.value='changed';return 'confirm';});
    await panel.confirmCatalog(true);
    expect(urls).toEqual([]);
    sessionToken.value='local-test-session';
    await panel.confirmCatalog(true);
    expect(panel.picked.value).toEqual([]);
    expect(panel.roomDialog.value).toBe(false);
    expect(await bindings()).toHaveLength(3);
    panel.goodsDialog.value=true;
    panel.goodsDetail.value=panel.choices.value[0];
    await panel.confirmCatalog(false);
    expect(confirm).toHaveBeenLastCalledWith(expect.stringContaining('所有直播间'),expect.any(String),expect.any(Object));
    expect(panel.goodsDialog.value).toBe(false);
    expect(urls).toEqual([post,del]);
    expect(await bindings()).toHaveLength(2);
    expect(success).toHaveBeenCalledTimes(2);
    expect(error).not.toHaveBeenCalled();
  } finally {close();vi.unstubAllGlobals();}
});
