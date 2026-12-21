import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAttachment as asset, systemConfig, systemAdmin, systemRole, systemMenus,
  liveAnchor, liveRoom, systemLog } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';
import { livePanel } from './helpers/adminLivePanel';

const {open}=vi.hoisted(()=>({open:vi.fn()}));
vi.mock('@/lib/di',async original=>({...await original<typeof import('@/lib/di')>(),createAdminDatabaseSession:open}));
const permission='live_room_create.manage',manage='live_broadcast.manage',attachment='attachment.manage';
const full=[permission,manage,attachment],allowed=full.join(',');
const roles=[allowed,...full.map(k=>full.filter(v=>v!==k).join(',')),manage+','+attachment+',709',allowed+',order.view'];
const path='/adminapi/live/room/add',appId='wx-room-fixture';
const host={id:45,name:'小河',wechat:'Test_host',isShow:1};
const start=Math.floor(Date.now()/1000)+3600;
const plan={name:'茶具直播',anchor_id:45,anchor_name:host.name,anchor_wechat:host.wechat,
  start_time:start,end_time:start+3600,cover_id:71,share_id:72,feeds_id:73};
const key=(id:number)=>'attachments/admin/1/2026/01/room'+id+'.png';
const original=new Uint8Array([137,80,78,71,13,10,26,10,...Array(80).fill(9)]);
const jpeg=new Uint8Array([255,216,255,...Array(50).fill(3),255,217]);
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
const logs=()=>f.db.select().from(systemLog).orderBy(systemLog.id);
const rooms=()=>f.db.select().from(liveRoom).orderBy(liveRoom.id);
const provider=vi.fn<typeof fetch>();
const get=vi.fn(),info=vi.fn(),transform=vi.fn();
const paths=()=>provider.mock.calls.map(([u])=>new URL(String(u)).pathname);
let dispatch:()=>Promise<Response>,onUpload:()=>Promise<void>,role:string;
const upload='/cgi-bin/media/upload',check='/wxaapi/broadcast/role/getrolelist',create='/wxaapi/broadcast/room/create';

beforeAll(async()=>{
  vi.stubGlobal('fetch',provider);
  f=await adminLegacyHttp([asset,liveAnchor,liveRoom,systemConfig,systemLog],roles);
  open.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values({id:709,uniqueAuth:permission,methods:'POST',apiUrl:'live/room/add',access:1,type:1,authType:2});
  await f.db.update(systemAdmin).set({divisionId:9}).where(eq(systemAdmin.id,8105));
},30000);
afterAll(async()=>{vi.unstubAllGlobals();await f?.close();});
beforeEach(async()=>{
  await f.exec('TRUNCATE system_attachment,live_anchor,live_room,system_log,system_config RESTART IDENTITY');
  await f.db.update(systemRole).set({rules:allowed}).where(eq(systemRole.id,8100));
  await f.db.insert(systemConfig).values([{menuName:'routine_appId',value:JSON.stringify(appId)},
    {menuName:'routine_appsecret',value:JSON.stringify('PRIVATE-secret')}]);
  await f.db.insert(asset).values([71,72,73].map(attId=>({attId,imageType:8,name:key(attId),attType:'image/png',attDir:'/api/assets/'+attId})));
  await f.db.insert(liveAnchor).values(host);
  get.mockReset().mockImplementation(async(name:string)=>({key:name,etag:'same',size:original.length,
    httpMetadata:{contentType:'image/png'},body:new Blob([original]).stream()}));
  info.mockReset();
  for(const [width,height] of [[1080,1920],[800,640],[800,800]]) info.mockResolvedValueOnce({width:1400,height:1200})
    .mockResolvedValueOnce({width,height});
  transform.mockReset().mockReturnValue({output:async()=>({response:()=>new Response(jpeg,{headers:{'Content-Type':'image/jpeg'}})})});
  Object.assign(f.env,{LIVE_GOODS_REVIEW_APP_ID:appId,ASSETS_BUCKET:{get,head:async()=>({etag:'same'})},IMAGES:{info,input:()=>({transform})}});
  dispatch=async()=>Response.json({errcode:0,roomId:801});
  role=host.wechat;
  onUpload=async()=>{};
  let n=0;
  provider.mockReset().mockImplementation(async(input,init)=>{
    const u=new URL(String(input));
    if(u.origin!=='https://api.weixin.qq.com') throw Error('Unexpected host');
    if(u.pathname==='/cgi-bin/token') return Response.json({access_token:'PRIVATE-token',expires_in:7200});
    if(u.searchParams.get('access_token')!=='PRIVATE-token'||init?.redirect!=='error') throw Error('Unknown call');
    if(u.pathname===check && init.method==='GET' && u.searchParams.get('keyword')===host.wechat &&
      u.searchParams.get('role')==='2') return Response.json({errcode:0,list:[{username:role}]});
    if(init.method!=='POST' || (await logs())[0]?.type!=='live_review_intent') throw Error('Missing intent');
    if(u.pathname===upload && init.body instanceof FormData && u.searchParams.get('type')==='image') {
      await onUpload();
      return Response.json({type:'image',media_id:'PRIVATE-'+(++n),created_at:Math.floor(Date.now()/1000)});
    }
    if(u.pathname===create) return dispatch();
    throw Error('Unexpected path');
  });
});

function request(change:Record<string,unknown>={}) {
  const requestId=crypto.randomUUID();
  const body=JSON.stringify({...plan,...change});
  const digest=createHash('sha256').update(body).digest('hex');
  return {body,requestId,headers:{'Idempotency-Key':requestId,'X-Admin-Confirmed':'live-room:'+digest+':'+requestId}};
}
async function submit(input=request(),rules:string|null=allowed,extra:Record<string,string>={},suffix='') {
  const res=await f.request(path+suffix,rules,'POST',input.body,{...input.headers,...extra});
  expect(res.headers.get('cache-control')).toContain('no-store');
  const raw=await res.text();
  expect(raw).not.toMatch(/PRIVATE|attachments\/admin|wx-room-fixture|system_log|SELECT |Test_host/);
  return JSON.parse(raw);
}

it('binds all three media, checks role twice and replays only the exact confirmed creation',async()=>{
  const input=request();
  const first=await submit(input);
  expect(first).toMatchObject({status:200,data:{id:1,room_id:801,request_id:input.requestId}});
  expect(await submit(input)).toEqual(first);
  expect((await submit(request())).status).toBe(409);
  expect(paths()).toEqual(['/cgi-bin/token',check,upload,upload,upload,check,create]);
  expect(transform.mock.calls.map(c=>c[0])).toEqual([{width:1080,height:1920,fit:'cover'},
    {width:800,height:640,fit:'cover'},{width:800,height:800,fit:'cover'}]);
  expect(JSON.parse(String(provider.mock.calls.at(-1)?.[1]?.body))).toEqual({name:plan.name,
    anchorName:host.name,anchorWechat:host.wechat,startTime:start,endTime:start+3600,
    coverImg:'PRIVATE-1',shareImg:'PRIVATE-2',feedsImg:'PRIVATE-3',type:0,isFeedsPublic:0,
    closeGoods:0,closeComment:0,closeLike:0,closeReplay:1,closeShare:0,closeKf:1});
  expect(await rooms()).toMatchObject([{id:1,roomId:801,liveStatus:102,anchorWechat:host.wechat,phone:'',
    isShow:1,coverImg:'/api/assets/71',shareImg:'/api/assets/72',name:plan.name,startTime:start,endTime:start+3600}]);
  expect((await logs()).map(r=>r.type)).toEqual(['live_review_intent','live_room_result','live_review_ack']);
  expect(JSON.stringify(await logs())).not.toMatch(/PRIVATE|Test_host|茶具/);
});

it('requires explicit platform grants, ignores numeric menu and denies ambiguous confirmation',async()=>{
  expect(requiredAdminPermission('POST',path)).toBe(permission);
  expect(requiredAdminPermission('GET',path)).toBeNull();
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys('709')).not.toContain(permission);
  for(const value of [...roles.slice(1),'customer',null]) expect((await submit(request(),value)).status).not.toBe(200);
  const input=request();
  const headers:Record<string,string>[]=[{'X-Admin-Confirmed':'yes'},{'Idempotency-Key':crypto.randomUUID()},
    {Origin:'https://other.test'},{'X-Store-Id':'1'}];
  for(const extra of headers) expect((await submit(input,allowed,extra)).status).not.toBe(200);
  expect((await submit(input,allowed,{},'?id=1')).status).not.toBe(200);
  expect((await submit({...input,body:input.body.replace('茶具','手机')})).status).not.toBe(200);
  expect((await submit({...input,body:input.body.replace('{','{"anchor_id":45,')})).status).not.toBe(200);
  expect(get).not.toHaveBeenCalled();
  expect(paths()).toEqual([]);
});

it.each([{name:'短'},{name:'A'.repeat(33)},{name:'茶具\u200b直播'},{anchor_name:'小明'},{anchor_wechat:'fakeid'},
  {start_time:start-3590,end_time:start},{start_time:start+181*86400,end_time:start+181*86400+1800},
  {end_time:start+1799},{end_time:start+86401},{cover_id:'71'},{share_id:90},{feeds_id:-1},
  {room_id:801},{coverImg:'https://other.test/img'}])('refuses invalid or unowned plan %j',async change=>{
  expect((await submit(request(change))).status).not.toBe(200);
  expect(get).not.toHaveBeenCalled();
  expect(paths()).toEqual([]);
});

it.each(['hidden','duplicate','deletedRoom','supplier','app','oversize','role'])('fails before publishing with %s',async kind=>{
  if(kind==='hidden') await f.db.update(liveAnchor).set({isShow:0});
  if(kind==='duplicate') await f.db.insert(liveAnchor).values({...host,id:46});
  if(kind==='deletedRoom') await f.db.insert(liveRoom).values({anchorWechat:host.wechat,startTime:start-30,endTime:start+30,isDel:1});
  if(kind==='supplier') await f.db.update(asset).set({type:2,relationId:4}).where(eq(asset.attId,73));
  if(kind==='app') Object.assign(f.env,{LIVE_GOODS_REVIEW_APP_ID:'other'});
  if(kind==='oversize') transform.mockImplementation(({height}:{height:number})=>({output:async()=>({response:()=>
    new Response(height===800?new Uint8Array([...jpeg,...new Uint8Array(102401)]):jpeg,
      {headers:{'Content-Type':'image/jpeg'}})})}));
  if(kind==='role') role='other_host';
  expect((await submit()).status).not.toBe(200);
  if(kind==='oversize') expect(get).toHaveBeenCalledTimes(3);
  expect(paths()).toEqual(kind==='role'?['/cgi-bin/token',check]:[]);
  expect(await logs()).toEqual([]);
});

it.each(['revoked','anchor','media','role'])('stops before publishing if %s changes during upload',async kind=>{
  onUpload=async()=>{
    if(kind==='revoked') await f.db.update(systemRole).set({rules:manage}).where(eq(systemRole.id,8100));
    if(kind==='anchor') await f.db.update(liveAnchor).set({isShow:0});
    if(kind==='media') await f.db.update(asset).set({attType:'image/gif'});
    if(kind==='role') role='other_host';
  };
  expect((await submit()).status).toBe(409);
  expect(paths()).not.toContain(create);
  expect((await logs()).map(r=>r.type)).toEqual(['live_review_intent']);
});

it('serializes competing schedules across distinct keys for the same host',async()=>{
  let blocked=0;
  dispatch=async()=>{
    const other=request({start_time:start+9000,end_time:start+10800});
    blocked=(await submit(other)).status;
    return Response.json({errcode:0,roomId:801});
  };
  expect((await submit()).status).toBe(200);
  expect(blocked).toBe(409);
  expect(paths().filter(p=>p===create)).toHaveLength(1);
});

it.each(['lost','invalid','unverified','sync','duplicateId','readback','ack'])('fences %s without reissuing creation',async kind=>{
  const input=request();
  if(kind==='readback') await f.exec("CREATE FUNCTION corrupt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.is_show=0; RETURN NEW; END $$; CREATE TRIGGER change BEFORE INSERT ON live_room FOR EACH ROW EXECUTE FUNCTION corrupt()");
  if(kind==='ack') await f.exec("ALTER TABLE system_log ADD CONSTRAINT no_ack CHECK (type<>'live_review_ack')");
  dispatch=async()=>{
    if(kind==='lost') throw Error('PRIVATE');
    if(kind==='invalid') return Response.json({errcode:0,roomId:'801'});
    if(kind==='unverified') return Response.json({errcode:0,roomId:801,qrcode_url:'https://other.test/PRIVATE'});
    if(kind==='sync') await f.db.insert(liveRoom).values({roomId:801,id:30,name:'同步'});
    if(kind==='duplicateId') await f.db.insert(liveRoom).values({roomId:802,id:1,phone:'other'});
    return Response.json({errcode:0,roomId:801});
  };
  try {
    expect((await submit(input)).status).toBe(409);
    expect((await submit(input)).status).toBe(409);
    expect((await submit()).status).toBe(409);
    expect(paths().filter(p=>p===create)).toHaveLength(1);
    expect((await logs()).map(r=>r.type)).toEqual(['live_review_intent']);
    expect((await rooms()).map(row=>row.name)).toEqual(kind==='sync'?['同步']:kind==='duplicateId'?['']:[]);
  } finally {
    if(kind==='readback') await f.exec('DROP TRIGGER change ON live_room; DROP FUNCTION corrupt()');
    if(kind==='ack') await f.exec('ALTER TABLE system_log DROP CONSTRAINT no_ack');
  }
});

it('uses the mounted Vue confirmation, declines stale sessions and submits only once',async()=>{
  const {mount,http,close,sessionToken,confirm,success}=await livePanel(full);
  let calls=0;
  try {
    http.defaults.adapter=async config=>{
      const uri=http.getUri(config);
      if(uri!==path) return {config,data:{status:200,data:{list:[],count:0}},status:200,headers:{}};
      calls++;
      expect(config.headers['Authori-zation']).toBe('Bearer '+sessionToken.value);
      const res=await f.request(uri,allowed,'POST',config.data,{'X-Admin-Confirmed':config.headers['X-Admin-Confirmed'],
        'Idempotency-Key':config.headers['Idempotency-Key']});
      return {config,data:await res.json(),status:res.status,headers:{}};
    };
    const panel=mount();
    panel.schedule({...host,is_show:1});
    Object.assign(panel.plan,{name:plan.name,times:[new Date(start*1000),new Date((start+3600)*1000)],images:['71','72','73']});
    confirm.mockRejectedValueOnce('cancel');
    await panel.confirmRoom();
    expect(confirm.mock.calls[0]).toContain('确认创建微信直播间');
    confirm.mockImplementationOnce(async()=>{sessionToken.value='other';return 'confirm';});
    await panel.confirmRoom();
    expect(calls).toBe(0);
    sessionToken.value='local-test-session';
    await Promise.all([panel.confirmRoom(),panel.confirmRoom()]);
    expect(panel.scheduleError.value).toBe('');
    expect(panel.scheduleOpen.value).toBe(false);
    expect(success).toHaveBeenCalledWith('微信直播间 #801 已创建');
    expect(calls).toBe(1);
  } finally {close();}
});
