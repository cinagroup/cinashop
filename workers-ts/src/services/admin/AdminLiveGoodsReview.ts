import { createHash } from 'node:crypto';
import { and, asc, eq, getTableColumns, inArray, like, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container, DbClient } from '@/lib/di';
import { liveGoods as goods, systemLog as log } from '@/models/schema';
import { getRoutineAccessToken } from '@/services/wechat/RoutineAccessTokenService';
import { readRoutineCredentialsInTx } from '@/services/wechat/RoutineRuntimeConfig';
import { confirmRemoteGoods, sendLiveReview, type LiveReview } from '@/services/wechat/WechatLiveReview';
import { ApiErrorCode, AuthException, HttpApiException, ServiceUnavailableException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { adminReadSnapshot } from './AdminReadSnapshot';

const permission = 'live_goods_review.manage';
const conflict = () => new HttpApiException('直播商品、配置或请求已变化，请核对后刷新',409,409);
const unknown = () => new HttpApiException('直播商品审核结果待核对，请勿重复操作',409,409);
const unavailable = () => new ServiceUnavailableException('无法核对小程序直播商品，未发送审核操作');
const intent = 'live_review_intent', ack = 'live_review_ack';

function authorize(live: AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 &&
    (!live.keys.has(permission) || !live.keys.has('live_broadcast.manage'))))
    throw new AuthException('无权操作直播商品审核',ApiErrorCode.ERR_AUTH);
}

async function currentGoods(db: DbClient, request: LiveReview) {
  const rows = await db.select({ ...getTableColumns(goods), version:sql<string>`xmin::text` }).from(goods)
    .where(and(eq(goods.goodsId,request.goodsId),eq(goods.isDel,0))).limit(2);
  if (rows.length !== 1 || rows[0].id !== request.id || !rows[0].name.trim() || !rows[0].url.trim()) throw conflict();
  return rows[0];
}

async function credentials(db: DbClient, env: Env & { LIVE_GOODS_REVIEW_APP_ID?: string }) {
  // Legacy goods have no app column. An operator must independently bind the imported catalogue.
  const pair = await readRoutineCredentialsInTx(db,env).catch(() => { throw unavailable(); });
  if (pair.appId !== env.LIVE_GOODS_REVIEW_APP_ID) throw unavailable();
  return pair;
}

export async function reviewLiveGoods(container: Container, env: Env, actor: AdminAuthorityActor, request: LiveReview) {
  const { id, goodsId, auditId, requestId, operation } = request;
  const before = operation === 'audit' ? 0 : 1, after = 1 - before;
  const prefix = '/adminapi/live/goods/' + goodsId + '/', path = prefix + requestId;
  const result = (next: number) => ({id, goods_id:goodsId, audit_id:next, audit_status:after, request_id:requestId});
  const types = inArray(log.type,[intent,ack]);
  const entries = (db: DbClient) => db.select({path:log.path,type:log.type,admin:log.adminId,action:log.action})
    .from(log).where(and(types,like(log.path,'%/'+requestId))).orderBy(asc(log.id)).limit(3);
  // A different UUID, operator or local row cannot bypass an unresolved provider call.
  async function unresolved(db: DbClient) {
    const [row] = await db.select({n:sql<number>`sum(case when ${log.type}=${intent} then 1 else -1 end)::int`})
      .from(log).where(and(types,like(log.path,prefix+'%')));
    return row.n ?? 0;
  }
  const receipt = (appId: string) => createHash('sha256').update(JSON.stringify([appId,operation,id,goodsId,auditId,requestId])).digest('hex');
  const state = async (db: DbClient, appId: string) => {
    const records = await entries(db);
    const key = receipt(appId);
    if (!records.length) {
      if (await unresolved(db)) throw unknown();
      return {stage:'new' as const};
    }
    if (records.some(row=>row.admin !== actor.id || row.path !== path) ||
        records[0].type !== intent || records[0].action !== key) throw conflict();
    if (records.length === 1 && await unresolved(db) === 1) return {stage:'pending' as const};
    const next = Number(records[1]?.action.slice(key.length+1));
    if (records.length !== 2 || records[1].type !== ack || records[1].action !== key+':'+next ||
        !Number.isSafeInteger(next) || next < 1 || next > 2147483647 || (before === 1) !== (next === auditId)) throw unknown();
    return {stage:'done' as const,next};
  };
  const inspect = () => adminReadSnapshot(container,async ({db})=>{
    authorize(await loadAdminAuthorityReadActor(db,actor,permission));
    const pair = await credentials(db,env);
    const status = await state(db,pair.appId);
    if (status.stage === 'pending') throw unknown();
    const row = await currentGoods(db,request);
    if (status.stage === 'new' && (row.auditStatus !== before || row.auditId !== auditId)) throw conflict();
    await assertAdminLegacyProductReadDeadline(db,actor);
    return {pair,row,status};
  }).catch(adminAuthorityWriteError);

  const { pair, row, status } = await inspect();
  if (status.stage === 'done') return result(status.next);
  const token = await getRoutineAccessToken(container,env,pair).catch(() => { throw unavailable(); });
  const checked = await inspect();
  if (checked.status.stage === 'done') return result(checked.status.next);
  if (checked.pair.stamp !== pair.stamp || checked.row.version !== row.version) throw conflict();
  await confirmRemoteGoods(token,pair.appId,actor.expiresAt,row).catch(() => { throw unavailable(); });

  // Commit admission before dispatch. Only the creator of an intent ever sends it.
  // No transaction, table lock or callback retry spans a network request.
  const write = (next?: number) => withAdminAuthorityWriteTx(container,actor,permission,async (tx,live)=>{
    authorize(live);
    const [gate] = await tx.execute(sql`select pg_try_advisory_xact_lock_shared(731666,0) as locked`);
    if (gate?.locked !== true || (await credentials(tx,env)).stamp !== pair.stamp) throw conflict();
    await tx.execute(sql`lock table ${goods} in share row exclusive mode nowait`);
    const previous = await state(tx,pair.appId);
    if (previous.stage !== (next === undefined ? 'new' : 'pending') ||
        JSON.stringify(await currentGoods(tx,request)) !== JSON.stringify(row)) throw conflict();
    let expected = row;
    if (next !== undefined) {
      const [updated] = await tx.update(goods).set({auditStatus:after,auditId:next})
        .where(and(eq(goods.id,id),eq(goods.goodsId,goodsId),eq(goods.auditId,auditId),
          eq(goods.isDel,0),eq(goods.auditStatus,before),sql`xmin::text=${row.version}`))
        .returning({version:sql<string>`xmin::text`});
      if (!updated) throw conflict();
      expected = {...row, auditId:next, auditStatus:after, version:updated.version};
    }
    await recordLegacyMutation(tx,{adminId:actor.id,path,method:'GET',type:next === undefined ? intent : ack,
      page:before ? '撤回直播商品审核' : '重新提审直播商品',
      action:receipt(pair.appId)+(next === undefined ? '' : ':'+next)});
    const saved = await state(tx,pair.appId);
    if ((next === undefined ? saved.stage !== 'pending' : saved.stage !== 'done' || saved.next !== next) ||
        JSON.stringify(await currentGoods(tx,request)) !== JSON.stringify(expected) ||
        (await credentials(tx,env)).stamp !== pair.stamp) throw conflict();
    authorize(await loadAdminAuthorityLiveActor(tx,actor,permission));
    await assertAdminLegacyProductReadDeadline(tx,actor);
  });

  await write();
  try {
    const next = await sendLiveReview(token,actor.expiresAt,request);
    await write(next);
    return result(next);
  } catch {
    // Never retry a possibly accepted POST or return provider diagnostics.
    throw unknown();
  }
}
