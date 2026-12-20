import { createHash } from 'node:crypto';
import { and, asc, eq, getTableColumns, inArray, like, or, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container, DbClient } from '@/lib/di';
import { liveGoods as goods, liveRoom as room, liveRoomGoods as links, systemLog as log } from '@/models/schema';
import { getRoutineAccessToken } from '@/services/wechat/RoutineAccessTokenService';
import { confirmRemoteGoods, confirmRemoteRoom, sendLiveCatalogChange } from '@/services/wechat/WechatLiveReview';
import { ApiErrorCode, AuthException, HttpApiException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { adminReadSnapshot } from './AdminReadSnapshot';
import { intent, ack, dispatchTypes, outstanding, liveCredentials, pending, unavailable } from './AdminLiveDispatch';

type Target = {id:number; goods_id:number; audit_id:number};
export type CatalogChange =
  | { operation:'delete'; requestId:string; goods:[Target]; status:number }
  | { operation:'import'; requestId:string; goods:Target[]; id:number; room_id:number };

const conflict = () => new HttpApiException('微信直播目录或操作记录已变化，请刷新核对',409,409);
const same = (a: unknown,b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const version = sql<string>`xmin::text`;

async function selection(tx: DbClient, change: CatalogChange) {
  const incoming = change.operation === 'import';
  const [access] = await tx.execute(sql`select has_table_privilege(current_user,'public.live_room_goods',
    ${incoming?'INSERT':'DELETE'}::text) as allowed`);
  if (access?.allowed !== true) throw unavailable();
  const inventory = await tx.select({...getTableColumns(goods),version}).from(goods)
    .where(and(eq(goods.isDel,0),inArray(goods.goodsId,change.goods.map(x=>x.goods_id))))
    .orderBy(asc(goods.id)).limit(change.goods.length+1);
  if (inventory.length !== change.goods.length || change.goods.some(item=>{
    const row = inventory.find(x=>x.id===item.id);
    return !row || row.goodsId!==item.goods_id || row.auditId!==item.audit_id ||
      row.auditStatus!==(incoming ? 2 : change.status) || !row.name.trim() || !row.url.trim();
  })) throw conflict();
  if (!incoming) {
    const refs = await tx.select({...getTableColumns(links),version}).from(links)
      .where(eq(links.liveGoodsId,change.goods[0].id)).orderBy(asc(links.liveRoomId),asc(version)).limit(5001);
    if (refs.length > 5000) throw conflict();
    return {inventory,refs};
  }
  // The original key includes phone. A room id, or its WeChat id, can be ambiguous.
  const rows = await tx.select({id:room.id, roomId:room.roomId, name:room.name, version, startTime:room.startTime,
    endTime:room.endTime, liveStatus:room.liveStatus, closed:room.closeGoods, deleted:room.isDel}).from(room)
    .where(or(eq(room.id,change.id),eq(room.roomId,change.room_id))).limit(2);
  const target = rows[0];
  if (rows.length!==1 || target.id!==change.id || target.roomId!==change.room_id || !target.name.trim() ||
    target.deleted!==0 || target.closed!==0 || ![101,102].includes(target.liveStatus)) throw conflict();
  const refs = await tx.select({...getTableColumns(links),version}).from(links)
    .where(eq(links.liveRoomId,target.id)).orderBy(asc(links.liveGoodsId),asc(version)).limit(5001);
  if (refs.length>5000) throw conflict();
  return {inventory,refs,target};
}

type Selection = Awaited<ReturnType<typeof selection>>;

async function persist(tx: DbClient, change: CatalogChange, initial: Selection) {
  if (change.operation==='import') {
    const values = change.goods.map(item=>({liveRoomId:change.id,liveGoodsId:item.id}));
    const inserted = await tx.insert(links).values(values).returning();
    if (inserted.length!==values.length) throw conflict();
    return async()=>{
      const updated = await selection(tx,change);
      const added = updated.refs.filter(row=>values.some(x=>x.liveGoodsId===row.liveGoodsId));
      const rest = updated.refs.filter(row=>!added.includes(row));
      if (!same({...updated,refs:rest},initial) || added.length!==values.length ||
        values.some(x=>added.filter(row=>row.liveGoodsId===x.liveGoodsId).length!==1)) throw conflict();
    };
  }
  const row = initial.inventory[0];
  const deleted = await tx.delete(links).where(eq(links.liveGoodsId,row.id)).returning();
  if (deleted.length!==initial.refs.length) throw conflict();
  const [saved] = await tx.update(goods).set({isShow:0,isDel:1})
    .where(and(eq(goods.id,row.id),eq(goods.isDel,0),eq(goods.goodsId,row.goodsId),sql`xmin::text=${row.version}`))
    .returning({version});
  if (!saved) throw conflict();
  return async()=>{
    const rows = await tx.select({...getTableColumns(goods),version}).from(goods)
      .where(or(eq(goods.id,row.id),and(eq(goods.isDel,0),eq(goods.goodsId,row.goodsId)))).limit(2);
    const refs = await tx.select().from(links).where(eq(links.liveGoodsId,row.id)).limit(1);
    if (refs.length || !same(rows,[{...row,isShow:0,isDel:1,version:saved.version}])) throw conflict();
  };
}

// Each affected WeChat goods id gets a fence shared with the review service.
// Room imports also reserve the room, so two different batches cannot interleave.
function dispatch(change: CatalogChange, adminId: number) {
  const prefixes = change.goods.map(row=>'/adminapi/live/goods/'+row.goods_id+'/');
  if (change.operation==='import') prefixes.push('/adminapi/live/room/'+change.room_id+'/');
  const paths = prefixes.map(prefix=>prefix+change.requestId);
  const method = change.operation==='import'?'POST':'DELETE';
  const digest = (appId: string)=>createHash('sha256').update(JSON.stringify([appId,change])).digest('hex');
  const status = async (tx: DbClient, appId: string)=>{
    const rows = await tx.select({path:log.path,adminId:log.adminId,method:log.method,type:log.type,action:log.action})
      .from(log).where(and(dispatchTypes,like(log.path,'%/'+change.requestId))).orderBy(asc(log.id)).limit(paths.length*2+1);
    if (!rows.length) {
      if ((await outstanding(tx,prefixes)).length) throw pending();
      return 'new';
    }
    const hash = digest(appId);
    if (rows.some(row=>row.adminId!==adminId || row.method!==method || !paths.includes(row.path) || row.action!==hash))
      throw conflict();
    const stages = paths.map(path=>rows.filter(row=>row.path===path).map(row=>row.type));
    if (stages.every(types=>same(types,[intent,ack]))) return 'done';
    if (!stages.every(types=>same(types,[intent]))) throw pending();
    const open = await outstanding(tx,prefixes);
    if (open.length!==paths.length || paths.some(path=>!open.includes(path))) throw pending();
    return 'pending';
  };
  const record = async (tx: DbClient, appId:string, complete:boolean)=>{
    for (const path of paths) await recordLegacyMutation(tx,{adminId,path,method,
      type:complete?ack:intent, page:change.operation==='import'?'直播间导入商品':'删除微信直播商品',action:digest(appId)});
    if (await status(tx,appId)!==(complete?'done':'pending')) throw conflict();
  };
  return {status,record};
}

export async function changeLiveCatalog(container: Container, env: Env, actor: AdminAuthorityActor, change: CatalogChange) {
  const permission = change.operation==='delete'?'live_goods_delete.manage':'live_room_goods.manage';
  function authorize(live: AdminAuthorityLiveActor) {
    if (live.divisionId!==0 || (live.level!==0 && (!live.keys.has(permission) || !live.keys.has('live_broadcast.manage'))))
      throw new AuthException('无权修改微信直播目录',ApiErrorCode.ERR_AUTH);
  }
  const ledger = dispatch(change,actor.id);
  const ids = change.goods.map(item=>item.goods_id);
  const roomId = change.operation==='import'?change.room_id:undefined;
  const result = {request_id:change.requestId,operation:change.operation,goods:change.goods,
    ...(change.operation==='import'?{id:change.id,room_id:change.room_id}:{deleted:true})};
  const inspect = ()=>adminReadSnapshot(container,async ({db})=>{
    authorize(await loadAdminAuthorityReadActor(db,actor,permission));
    const pair = await liveCredentials(db,env);
    const stage = await ledger.status(db,pair.appId);
    if (stage==='pending') throw pending();
    const selected = stage==='done'?null:await selection(db,change);
    if (selected?.target && (selected.refs.length+change.goods.length>5000 ||
      selected.refs.some(row=>change.goods.some(x=>x.id===row.liveGoodsId)))) throw conflict();
    await assertAdminLegacyProductReadDeadline(db,actor);
    return {pair,selected};
  }).catch(adminAuthorityWriteError);

  const {pair,selected} = await inspect();
  if (!selected) return result;
  const token = await getRoutineAccessToken(container,env,pair).catch(()=>{throw unavailable();});
  const recheck = async()=>{
    const check = await inspect();
    if (check.pair.stamp!==pair.stamp || !same(check.selected,selected)) throw conflict();
  };
  await recheck();
  await confirmRemoteGoods(token,pair.appId,actor.expiresAt,selected.inventory).catch(()=>{throw unavailable();});
  if (selected.target) {
    await recheck();
    await confirmRemoteRoom(token,actor.expiresAt,selected.target,ids).catch(()=>{throw unavailable();});
  }
  const write = (complete:boolean)=>withAdminAuthorityWriteTx(container,actor,permission,async (tx,live)=>{
    authorize(live);
    const [gate] = await tx.execute(sql`select pg_try_advisory_xact_lock_shared(731666,0) as locked`);
    if (gate?.locked!==true || (await liveCredentials(tx,env)).stamp!==pair.stamp) throw conflict();
    // The binding table has no unique key. Prevent concurrent insertions and removals
    // during the short local decisions, never while waiting for the provider.
    await tx.execute(sql`lock table ${room}, ${goods}, ${links} in share row exclusive mode nowait`);
    if (await ledger.status(tx,pair.appId)!==(complete?'pending':'new') || !same(await selection(tx,change),selected))
      throw conflict();
    const verify = complete ? await persist(tx,change,selected) : async()=>{
      if (!same(await selection(tx,change),selected)) throw conflict();
    };
    await ledger.record(tx,pair.appId,complete);
    await verify();
    if ((await liveCredentials(tx,env)).stamp!==pair.stamp) throw conflict();
    authorize(await loadAdminAuthorityLiveActor(tx,actor,permission));
    await assertAdminLegacyProductReadDeadline(tx,actor);
  });

  await write(false);
  try {
    await sendLiveCatalogChange(token,actor.expiresAt,ids,roomId);
    await write(true);
    return result;
  } catch { throw pending(); }
}
