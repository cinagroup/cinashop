import { createHash } from 'node:crypto';
import { and, asc, eq, getTableColumns, inArray, like, or, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container, DbClient } from '@/lib/di';
import { liveGoods as goods, systemAttachment as attachment, systemLog as log } from '@/models/schema';
import { parseCanonicalAttachmentId } from '@/services/system/AttachmentService';
import { getRoutineAccessToken } from '@/services/wechat/RoutineAccessTokenService';
import { confirmRemoteGoods, sendLiveGoods, uploadLiveImage } from '@/services/wechat/WechatLiveReview';
import { ApiErrorCode, AuthException, HttpApiException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { adminReadSnapshot } from './AdminReadSnapshot';
import { intent, ack, outstanding, liveCredentials, pending, unavailable } from './AdminLiveDispatch';
import { liveDraftTargets } from './AdminLiveGoodsDraft';
import { prepareLiveCover } from './AdminLiveCover';

export type PublishRequest = {
  requestId:string; productId:number; revision:string;
  target:null|{id:number; goodsId:number; auditId:number; auditStatus:number};
};
type Result = {id:number; goods_id:number; audit_id:number; audit_status:number};
const permission='live_goods_publish.manage', outcome='live_goods_result';
const version=sql<string>`xmin::text`;
const conflict=()=>new HttpApiException('直播商品或商城报价已变化，请重新生成后核对',409,409);
const hash=(data:unknown)=>createHash('sha256').update(JSON.stringify(data)).digest('hex');
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);

function authorize(actor:AdminAuthorityLiveActor) {
  if(actor.divisionId!==0 || (actor.level!==0 && (!actor.keys.has(permission) ||
    !actor.keys.has('live_goods_author.manage') || !actor.keys.has('live_broadcast.manage') ||
    (!actor.keys.has('product.view') && !actor.keys.has('product.manage')))))
    throw new AuthException('无权保存直播商品',ApiErrorCode.ERR_AUTH);
}

// Before WeChat assigns an id, reserve the source product. Edits instead
// share the remote-id fence with withdrawal, resubmission, import and removal.
function journal(request:PublishRequest,adminId:number) {
  const {target,productId,requestId}=request;
  const product='/adminapi/live/product/'+productId+'/';
  const prefix=target?'/adminapi/live/goods/'+target.goodsId+'/':product;
  const prefixes=target?[prefix,product]:[product];
  const path=prefix+requestId;
  const digest=(appId:string)=>hash([appId,request,adminId]);
  const state=async(db:DbClient,appId:string)=>{
    const rows=await db.select({path:log.path,admin:log.adminId,method:log.method,type:log.type,action:log.action})
      .from(log).where(and(inArray(log.type,[intent,ack,outcome]),like(log.path,'%/'+requestId)))
      .orderBy(asc(log.id)).limit(4);
    if(!rows.length){
      if((await outstanding(db,prefixes)).length) throw pending();
      return 'new' as const;
    }
    const key=digest(appId);
    if(rows.some(row=>row.path!==path || row.admin!==adminId || row.method!=='POST') ||
       rows[0].type!==intent || rows[0].action!==key) throw conflict();
    if(rows.length===1) {
      const open=await outstanding(db,prefixes);
      if(open.length!==1 || open[0]!==path) throw pending();
      return 'pending' as const;
    }
    if(rows.length!==3 || rows[1].type!==outcome || rows[2].type!==ack || rows[2].action!==key) throw pending();
    const parts=rows[1].action.split(':');
    const [id,goods_id,audit_id,audit_status]=parts.slice(0,4).map(Number);
    const value={id,goods_id,audit_id,audit_status};
    if(![id,goods_id,audit_id].every(n=>Number.isSafeInteger(n) && n>=1 && n<=2147483647) ||
      (target ? id!==target.id || goods_id!==target.goodsId || audit_id!==target.auditId || audit_status!==target.auditStatus
        : audit_status!==1) || rows[1].action!==receipt(key,value)) throw pending();
    return value;
  };
  const receipt=(key:string,value:Result)=>[value.id,value.goods_id,value.audit_id,value.audit_status,hash([key,value])].join(':');
  const record=async(db:DbClient,appId:string,result?:Result)=>{
    const entry={path,adminId,method:'POST',page:target?'修改微信直播商品':'添加并提审微信直播商品'};
    const key=digest(appId);
    if(result) await recordLegacyMutation(db,{...entry,type:outcome,action:receipt(key,result)});
    await recordLegacyMutation(db,{...entry,type:result?ack:intent,action:key});
    if(!same(await state(db,appId),result??'pending')) throw conflict();
  };
  return {state,record};
}

async function select(db:DbClient,request:PublishRequest) {
  const {productId,target}=request;
  const [draft]=await liveDraftTargets(db,[productId]);
  if(draft.revision!==request.revision || (target ? draft.current?.id!==target.id : !!draft.current)) throw conflict();
  const pricing={priceType:draft.price_type,price:draft.price,price2:draft.price2??'0.00'};
  const fields=target?.auditStatus===2 ? pricing : {...pricing,name:draft.name,url:draft.url,coverImg:draft.cover_img};
  if(!target) {
    const [row]=await db.execute(sql`select has_table_privilege(current_user,'public.live_goods','INSERT') and
      has_sequence_privilege(current_user,pg_get_serial_sequence('public.live_goods','id'),'USAGE') as allowed`);
    if(row?.allowed!==true) throw unavailable();
  }
  const matches=target ? await db.select({...getTableColumns(goods),version}).from(goods)
    .where(eq(goods.goodsId,target.goodsId)).limit(2) : [];
  const current=matches[0];
  if(target && (matches.length!==1 || current.isDel!==0 || current.id!==target.id || current.productId!==productId ||
    current.auditStatus!==target.auditStatus || current.auditId!==target.auditId || ![0,2].includes(current.auditStatus) ||
    ![1,2].includes(current.thirdPartTag) || current.url!==draft.url || !current.name.trim() ||
    (current.auditStatus===2 && same(pricing,{priceType:current.priceType,price:current.price,price2:current.price2})))) throw conflict();
  const [asset]=target?.auditStatus===2 ? [] : await db.select({key:attachment.name}).from(attachment)
    .where(eq(attachment.attId,parseCanonicalAttachmentId(draft.cover_img)!));
  if(target?.auditStatus!==2 && !asset?.key) throw conflict();
  return {draft,current,fields,key:asset?.key};
}

type Selected=Awaited<ReturnType<typeof select>>;
type Remote=Awaited<ReturnType<typeof sendLiveGoods>>;

async function commitGoods(tx:DbClient, selected:Selected, remote:Remote) {
  const {current,fields,draft}=selected;
  const update=current ? {...current,...fields} : {
    productId:draft.product_id, name:draft.name, url:draft.url, coverImg:draft.cover_img,
    ...fields,goodsId:remote.goodsId,auditId:remote.auditId,auditStatus:1,thirdPartTag:1,
    costPrice:'0.00',sort:0,isShow:0,isDel:0,addTime:Math.floor(Date.now()/1000),
  };
  const returning={id:goods.id,version};
  const [saved]=current ? await tx.update(goods).set(fields)
    .where(and(eq(goods.id,current.id),sql`xmin::text=${current.version}`)).returning(returning)
    : await tx.insert(goods).values(update).returning(returning);
  if(!saved || saved.id<1) throw conflict();
  const result={id:saved.id,goods_id:remote.goodsId,audit_id:remote.auditId,audit_status:remote.auditStatus};
  const verify=async()=>{
    const rows=await tx.select({...getTableColumns(goods),version}).from(goods)
      .where(or(eq(goods.goodsId,remote.goodsId),and(eq(goods.productId,draft.product_id),eq(goods.isDel,0)))).limit(2);
    const expected={...update,...saved};
    if(rows.length!==1 || Object.entries(rows[0]).some(([key,value])=>value!==expected[key as keyof typeof expected]))
      throw conflict();
  };
  return {result,verify};
}

export async function publishLiveGoods(container:Container,env:Env,actor:AdminAuthorityActor,request:PublishRequest) {
  const ledger=journal(request,actor.id);
  const response=(result:Result)=>({...result,product_id:request.productId,request_id:request.requestId});
  async function check(db:DbClient,admitted:boolean) {
    authorize(await loadAdminAuthorityReadActor(db,actor,permission));
    const pair=await liveCredentials(db,env);
    const state=await ledger.state(db,pair.appId);
    if(state==='pending' && !admitted) throw pending();
    const selected=typeof state==='string'?await select(db,request):null;
    await assertAdminLegacyProductReadDeadline(db,actor);
    return {pair,state,selected};
  }
  const read=(admitted=false)=>adminReadSnapshot(container,({db})=>check(db,admitted)).catch(adminAuthorityWriteError);
  const {pair,selected,state}=await read();
  if(typeof state!=='string') return response(state);
  if(state!=='new' || !selected) throw pending();
  const recheck=async(expected:'new'|'pending')=>{
    const fresh=await read(expected==='pending');
    if(fresh.state!==expected || fresh.pair.stamp!==pair.stamp || !same(fresh.selected,selected)) throw conflict();
  };
  const cover=selected.key?await prepareLiveCover(env,selected.key,actor.expiresAt):undefined;
  await recheck('new');
  const token=await getRoutineAccessToken(container,env,pair).catch(()=>{throw unavailable();});
  const current=selected.current;
  if(current) {
    await recheck('new');
    await confirmRemoteGoods(token,pair.appId,actor.expiresAt,{...current,offer:current}).catch(()=>{throw unavailable();});
  }
  const write=(remote?:Remote)=>withAdminAuthorityWriteTx(container,actor,permission,async(tx,live)=>{
    authorize(live);
    const [gate]=await tx.execute(sql`select pg_try_advisory_xact_lock_shared(731666,0) as locked`);
    if(gate?.locked!==true || (await liveCredentials(tx,env)).stamp!==pair.stamp) throw conflict();
    await tx.execute(sql`lock table ${goods} in share row exclusive mode nowait`);
    if(await ledger.state(tx,pair.appId)!==(remote?'pending':'new') || !same(await select(tx,request),selected)) throw conflict();
    const saved=remote?await commitGoods(tx,selected,remote):null;
    await ledger.record(tx,pair.appId,saved?.result);
    if(saved) await saved.verify();
    else if(!same(await select(tx,request),selected)) throw conflict();
    if((await liveCredentials(tx,env)).stamp!==pair.stamp) throw conflict();
    authorize(await loadAdminAuthorityLiveActor(tx,actor,permission));
    await assertAdminLegacyProductReadDeadline(tx,actor);
    return saved?.result;
  });
  await write();
  try {
    const media=cover?await uploadLiveImage(token,actor.expiresAt,cover):undefined;
    if(cover) {
      await recheck('pending');
      // The warehouse can change during upload. Never replace title or cover
      // based on an obsolete unreviewed status.
      if(current) {
        await confirmRemoteGoods(token,pair.appId,actor.expiresAt,{...current,offer:current});
        await recheck('pending');
      }
    }
    const remote=await sendLiveGoods(token,actor.expiresAt,selected.draft,media,current);
    const result=await write(remote);
    if(!result) throw pending();
    return response(result);
  } catch { throw pending(); }
}
