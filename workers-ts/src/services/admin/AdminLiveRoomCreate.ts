import { and, asc, eq, gt, inArray, lt, or, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container, DbClient } from '@/lib/di';
import { liveAnchor as anchor, liveRoom as room, systemAttachment as asset } from '@/models/schema';
import { publicProductPictures } from '@/services/activity/ProductAssetPolicy';
import { getRoutineAccessToken } from '@/services/wechat/RoutineAccessTokenService';
import { sendLiveRoom, uploadLiveImage, verifyLiveAnchor } from '@/services/wechat/WechatLiveReview';
import { ApiErrorCode, AuthException, HttpApiException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { adminReadSnapshot } from './AdminReadSnapshot';
import { prepareLiveCover } from './AdminLiveCover';
import { liveCredentials, pending, unavailable } from './AdminLiveDispatch';
import { liveHash, liveJournal } from './AdminLiveJournal';

const permission='live_room_create.manage';
const invalid=()=>new ValidateException('请核对直播间名称、主播、排期和三个平台图片编号');
const conflict=()=>new HttpApiException('主播、排期或图片已变化，请核对后再创建',409,409);
const positive=(n:unknown):n is number=>typeof n==='number' && Number.isSafeInteger(n) && n>0 && n<=2147483647;

function label(value:unknown,min:number,max:number) {
  if(typeof value!=='string' || value!==value.trim().normalize('NFC') ||
    /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(value)) throw invalid();
  const units=Array.from(value).reduce((sum,c)=>sum+(c.codePointAt(0)!<128?1:2),0);
  if(units<min || units>max || Array.from(value).length>32) throw invalid();
  return value;
}

export function roomInput(raw:Record<string,unknown>) {
  const {anchor_id,anchor_wechat,start_time,end_time,cover_id,share_id,feeds_id}=raw;
  if(Object.keys(raw).length!==9 || !positive(anchor_id) || !positive(start_time) || !positive(end_time) ||
     end_time-start_time<1800 || end_time-start_time>86400 ||
     typeof anchor_wechat!=='string' || !/^[A-Za-z][A-Za-z0-9_-]{5,31}$/.test(anchor_wechat) ||
     !positive(cover_id) || !positive(share_id) || !positive(feeds_id)) throw invalid();
  return {name:label(raw.name,6,34),anchor_id,anchor_name:label(raw.anchor_name,4,30),anchor_wechat,
    start_time,end_time,cover_id,share_id,feeds_id};
}
type Input=ReturnType<typeof roomInput>;
type Result={id:number;room_id:number};
export const roomDigest=(input:Input)=>liveHash(input);

function authorize(actor:AdminAuthorityLiveActor) {
  if(actor.divisionId!==0 || (actor.level!==0 && ![permission,'live_broadcast.manage','attachment.manage']
    .every(key=>actor.keys.has(key)))) throw new AuthException('无权创建直播间',ApiErrorCode.ERR_AUTH);
}

async function sources(db:DbClient,input:Input) {
  const {anchor_id,anchor_name,anchor_wechat,cover_id,share_id,feeds_id}=input;
  const rows=await db.select({id:anchor.id,name:anchor.name,show:anchor.isShow,version:sql<string>`xmin::text`})
    .from(anchor).where(and(eq(anchor.isDel,0),eq(anchor.wechat,anchor_wechat))).limit(2);
  if(rows.length!==1 || rows[0].id!==anchor_id || rows[0].name!==anchor_name || rows[0].show!==1) throw conflict();
  const ids=[cover_id,share_id,feeds_id];
  const refs=ids.map(id=>'/api/assets/'+id);
  const media=await publicProductPictures(db,refs.map(image=>({image,type:0,relationId:0})));
  if(refs.some((ref,i)=>ref!==media[i])) throw conflict();
  const files=await db.select({id:asset.attId,key:asset.name,version:sql<string>`xmin::text`})
    .from(asset).where(inArray(asset.attId,ids)).orderBy(asc(asset.attId));
  const keys=ids.map(id=>files.find(row=>row.id===id)?.key);
  if(!keys.every((key):key is string=>!!key)) throw conflict();
  return {keys,stamp:liveHash([rows,files])};
}

// Local deletion only hides a room. It does not free the remote time slot.
function overlaps(input:Input) {
  return and(eq(room.anchorWechat,input.anchor_wechat),lt(room.startTime,input.end_time),gt(room.endTime,input.start_time));
}
async function available(db:DbClient,input:Input) {
  const delay=input.start_time-Date.now()/1000;
  if(delay<=600 || delay>180*86400 || (await db.select({id:room.id}).from(room).where(overlaps(input)).limit(1)).length)
    throw conflict();
}

export async function createLiveRoom(container:Container,env:Env,actor:AdminAuthorityActor,input:Input,requestId:string) {
  const ledger=liveJournal<Result>({request:{input,requestId},requestId,adminId:actor.id,conflict,
    prefixes:['/adminapi/live/room/host/'+liveHash(input.anchor_wechat).slice(0,32)+'/'],
    page:'创建微信直播间',outcome:'live_room_result',encode:value=>[value.id,value.room_id],
    decode:([id,room_id])=>{
      if(!positive(id) || !positive(room_id)) throw pending();
      return {id,room_id};
    }});
  const answer=(result:Result)=>({...result,request_id:requestId});
  const read=(admitted=false)=>adminReadSnapshot(container,async({db})=>{
    authorize(await loadAdminAuthorityReadActor(db,actor,permission));
    const pair=await liveCredentials(db,env);
    const state=await ledger.state(db,pair.appId);
    if(state==='pending' && !admitted) throw pending();
    const selected=typeof state==='string'?await sources(db,input):null;
    if(selected) await available(db,input);
    await assertAdminLegacyProductReadDeadline(db,actor);
    return {pair,state,selected};
  }).catch(adminAuthorityWriteError);
  const {pair,state,selected}=await read();
  if(typeof state!=='string') return answer(state);
  if(!selected || state!=='new') throw pending();
  const recheck=async(admitted=false)=>{
    const fresh=await read(admitted);
    if(fresh.state!==(admitted?'pending':'new') || fresh.pair.stamp!==pair.stamp ||
      fresh.selected?.stamp!==selected.stamp) throw conflict();
  };
  const write=(roomId?:number)=>withAdminAuthorityWriteTx(container,actor,permission,async(tx,live)=>{
    authorize(live);
    const [gate]=await tx.execute(sql`select pg_try_advisory_xact_lock_shared(731666,0) as locked`);
    if(gate?.locked!==true || (await liveCredentials(tx,env)).stamp!==pair.stamp) throw conflict();
    await tx.execute(sql`lock table ${room}, ${anchor} in share row exclusive mode nowait`);
    if(await ledger.state(tx,pair.appId)!==(roomId?'pending':'new') ||
      (await sources(tx,input)).stamp!==selected.stamp) throw conflict();
    if(!roomId) await available(tx,input);
    let result:Result|undefined;
    if(roomId) {
      // Never commandeer a row inserted by a concurrent directory sync.
      const fields={roomId,name:input.name,anchorName:input.anchor_name,anchorWechat:input.anchor_wechat,
        startTime:input.start_time,endTime:input.end_time,coverImg:'/api/assets/'+input.cover_id,
        shareImg:'/api/assets/'+input.share_id,phone:'',type:0,screenType:1,closeLike:0,closeGoods:0,
        closeComment:0,errorMsg:'',status:0,liveStatus:102,mark:'',replayStatus:0,sort:0,isShow:1,isDel:0,
        addTime:Math.floor(Date.now()/1000)};
      const [saved]=await tx.insert(room).values(fields).returning({id:room.id});
      if(!positive(saved?.id)) throw conflict();
      result={id:saved.id,room_id:roomId};
      await ledger.record(tx,pair.appId,result);
      const verify=await tx.select().from(room).where(or(eq(room.id,saved.id),eq(room.roomId,roomId),overlaps(input))).limit(2);
      const expected={...fields,id:saved.id};
      if(verify.length!==1 || Object.entries(verify[0]).some(([k,v])=>expected[k as keyof typeof expected]!==v)) throw conflict();
    } else await ledger.record(tx,pair.appId);
    if((await sources(tx,input)).stamp!==selected.stamp || (await liveCredentials(tx,env)).stamp!==pair.stamp) throw conflict();
    authorize(await loadAdminAuthorityLiveActor(tx,actor,permission));
    await assertAdminLegacyProductReadDeadline(tx,actor);
    return result;
  });
  const files:Blob[]=[];
  for(const kind of ['background','share','feeds'] as const)
    files.push(await prepareLiveCover(env,selected.keys[files.length],actor.expiresAt,kind));
  await recheck();
  const token=await getRoutineAccessToken(container,env,pair).catch(()=>{throw unavailable();});
  await recheck();
  await verifyLiveAnchor(token,actor.expiresAt,input.anchor_wechat).catch(()=>{throw unavailable();});
  await write();
  try {
    const media:string[]=[];
    for(const file of files) {
      await recheck(true);
      media.push(await uploadLiveImage(token,actor.expiresAt,file));
    }
    await recheck(true);
    await verifyLiveAnchor(token,actor.expiresAt,input.anchor_wechat);
    await recheck(true);
    const id=await sendLiveRoom(token,actor.expiresAt,{name:input.name,anchorName:input.anchor_name,
      anchorWechat:input.anchor_wechat,startTime:input.start_time,endTime:input.end_time,
      coverImg:media[0],shareImg:media[1],feedsImg:media[2]});
    const result=await write(id);
    if(!result) throw pending();
    return answer(result);
  } catch { throw pending(); }
}
