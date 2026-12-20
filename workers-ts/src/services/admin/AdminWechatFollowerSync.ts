import { and, asc, eq, inArray, or, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container, DbClient } from '@/lib/di';
import { communityUser, systemConfig, user, wechatCallbackEvent as events, wechatUser as bindings } from '@/models/schema';
import { readOfficialFollowers, type Follower } from '@/services/wechat/OfficialFollowerDirectory';
import { readOfficialAccountCredentialsInTx } from '@/services/wechat/OfficialAccountRuntimeConfig';
import { ApiErrorCode, AuthException, HttpApiException, ServiceUnavailableException } from '@/utils/errors';
import { md5 } from '@/utils/jwt';
import { adminAuthorityWriteError, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { saveSyncPosition, syncPosition } from './AdminFollowerSyncReceipt';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { registration, verifyRow } from './AdminLegacyUserCreate';
import { adminReadSnapshot } from './AdminReadSnapshot';

const permission = 'wechat_user_sync.manage';
const conflict = () => new HttpApiException('关注状态、身份或公众号配置已变化，请重新同步',409,409);
function authorize(live: AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 && ![permission,'user.manage','user_registration.manage']
    .every(key => live.keys.has(key)))) throw new AuthException('无权同步公众号用户',ApiErrorCode.ERR_AUTH);
}
async function credentials(db: DbClient, env: Env) {
  try { return await readOfficialAccountCredentialsInTx(db,env); }
  catch { throw new ServiceUnavailableException('公众号凭据不可用'); }
}

async function versions(db: DbClient, ids: readonly string[]) {
  if (!ids.length) return '[]';
  const rows = await db.select({id:bindings.id, version:sql<string>`xmin::text`}).from(bindings)
    .where(inArray(bindings.openid,[...ids])).orderBy(asc(bindings.id)).limit(101);
  if (rows.length > ids.length) throw conflict();
  return JSON.stringify(rows);
}

// This import is not a signed subscribe callback. Pending events, first-follow
// claims and an unsubscribe at or after the profile timestamp belong to that path.
async function callbackState(tx: DbClient, ids: string[], appId: string) {
  if (!ids.length) return [];
  return tx.select({openid:events.fromUser, id:events.id, at:events.eventTime, app:events.appId,
    kind:events.eventType, status:events.status}).from(events).where(and(
    eq(events.source,'official'), inArray(events.fromUser,ids), inArray(events.eventType,['subscribe','unsubscribe']),
    or(sql`${events.status} NOT IN ('APPLIED','APPLIED_NOOP','SUPERSEDED')`,eq(events.eventType,'unsubscribe'),
      sql`${events.appId} <> ${appId}`))).orderBy(asc(events.id)).limit(2001);
}

async function applyBatch(tx: DbClient, followers: Follower[], appId: string, actor: AdminAuthorityActor,
  key: string, requestId: string) {
  const ids = followers.map(row => row.openid), unions = followers.map(row => row.unionid).filter(Boolean);
  const callbacks = await callbackState(tx,ids,appId);
  if (callbacks.length > 2000) throw conflict();
  const relevant = or(inArray(bindings.openid,ids), inArray(bindings.unionid,unions));
  const original = await tx.select().from(bindings).where(relevant).orderBy(bindings.id).limit(501).for('update',{noWait:true});
  if (original.length > 500) throw conflict();
  const memberRows = () => tx.select({uid:user.uid,status:user.status,deleted:user.isDel,removed:user.deleteTime})
    .from(user).where(inArray(user.uid,original.map(row => row.uid))).orderBy(user.uid).for('share',{noWait:true});
  const members = await memberRows();
  const membersById = new Map(members.map(row => [row.uid,row]));
  const now = Math.floor(Date.now()/1000);
  const create: Follower[] = [], updates = new Map<number,number>();
  let current = 0;
  for (const profile of followers) {
    const {openid,unionid,subscribeTime} = profile;
    if (callbacks.some(event => event.openid === openid && (event.app !== appId ||
      !['APPLIED','APPLIED_NOOP','SUPERSEDED'].includes(event.status) || event.at >= subscribeTime))) continue;
    const exact = original.filter(row => row.openid === openid);
    const related = unionid ? original.filter(row => row.unionid === unionid) : [];
    if (!exact.length) {
      // Only old, unbound followers can be created. A matching UnionID in another
      // channel must go through the normal interactive account binding process.
      if (!related.length && now - subscribeTime >= 86400) create.push(profile);
      continue;
    }
    const [row] = exact, owner = membersById.get(row.uid);
    if (exact.length !== 1 || row.isDel || row.userType !== 'wechat' || row.uid <= 0 ||
      !owner || owner.status !== 1 || owner.deleted || owner.removed !== null ||
      (row.unionid && row.unionid !== unionid) || related.some(item => item.uid !== row.uid || item.isDel) ||
      ![0,1].includes(row.subscribe) || row.subscribeTime <= 0 || row.subscribeTime > subscribeTime) continue;
    if (row.subscribe === 1 && row.subscribeTime === subscribeTime) current++;
    else if (row.subscribeTime < subscribeTime) updates.set(row.id,subscribeTime);
  }

  const expected = new Map(original.map(row => [row.id,row]));
  if (updates.size) {
    const cases = [...updates].map(([id,time]) => sql`WHEN ${id}::int THEN ${time}::int`);
    const changed = await tx.update(bindings).set({subscribe:1,
      subscribeTime:sql`CASE ${bindings.id} ${sql.join(cases,sql` `)} ELSE ${bindings.subscribeTime} END`})
      .where(inArray(bindings.id,[...updates.keys()])).returning({id:bindings.id});
    if (changed.length !== updates.size) throw conflict();
    for (const [id,subscribeTime] of updates) expected.set(id,{...expected.get(id)!,subscribe:1,subscribeTime});
  }

  const policy = create.length ? await registration(tx,actor,key,requestId,'resource') : null;
  const newUsers = new Map<number,typeof user.$inferInsert>();
  const newProfiles = new Map<number,typeof communityUser.$inferInsert>();
  const newBindings = new Map<number,typeof bindings.$inferInsert>();
  if (policy) {
    const values = create.map(() => ({
      account:'wx_' + crypto.randomUUID().replaceAll('-','').slice(0,28), pwd:md5(crypto.randomUUID()+crypto.randomUUID()),
      nickname:'微信用户' + crypto.randomUUID().slice(0,8), userType:'wechat', addTime:now, status:1,
      levelStatus:policy.levelStatus, isFirstOrder:policy.isFirstOrder, isNewcomer:policy.isNewcomer,
    }));
    const inserted = await tx.insert(user).values(values).returning({uid:user.uid,account:user.account});
    const byAccount = new Map(inserted.map(row => [row.account,row.uid]));
    const social = values.map((entry,i) => {
      const uid = byAccount.get(entry.account);
      if (!uid || uid < 1 || newUsers.has(uid)) throw conflict();
      newUsers.set(uid,{...entry,uid});
      return {uid,...create[i],nickname:entry.nickname,userType:'wechat',subscribe:1,addTime:now};
    });
    const profiles = social.map(row => ({type:2,relationId:row.uid,nickname:row.nickname,avatar:'',addTime:now}));
    const linked = await tx.insert(communityUser).values(profiles).returning({id:communityUser.id,uid:communityUser.relationId});
    const saved = await tx.insert(bindings).values(social).returning({id:bindings.id,uid:bindings.uid});
    for (const row of profiles) {
      const id = linked.find(item => item.uid === row.relationId)?.id;
      if (!id || id < 1) throw conflict();
      newProfiles.set(id,{...row,id});
    }
    for (const row of social) {
      const id = saved.find(item => item.uid === row.uid)?.id;
      if (!id || id < 1) throw conflict();
      newBindings.set(id,{...row,id});
    }
  }
  async function verify() {
    if (JSON.stringify(await callbackState(tx,ids,appId)) !== JSON.stringify(callbacks) ||
      JSON.stringify(await memberRows()) !== JSON.stringify(members)) throw conflict();
    const after = await tx.select().from(bindings).where(relevant).orderBy(bindings.id).limit(501);
    if (after.length !== expected.size + create.length) throw conflict();
    for (const row of after) {
      const fresh = newBindings.get(row.id);
      if (fresh) verifyRow(bindings,row,fresh);
      else if (JSON.stringify(row) !== JSON.stringify(expected.get(row.id))) throw conflict();
    }
    if (!policy) return;
    if ((await registration(tx,actor,key,requestId,'resource')).revision !== policy.revision) throw conflict();
    const uids = [...newUsers.keys()];
    const accounts = await tx.select().from(user).where(inArray(user.uid,uids));
    const profiles = await tx.select().from(communityUser).where(and(eq(communityUser.type,2),inArray(communityUser.relationId,uids)));
    if (accounts.length !== create.length || profiles.length !== create.length) throw conflict();
    for (const row of accounts) verifyRow(user,row,newUsers.get(row.uid)!);
    for (const row of profiles) {
      const entry = newProfiles.get(row.id);
      if (!entry) throw conflict();
      verifyRow(communityUser,row,entry);
    }
  }
  return {verify,counts:{created:create.length,updated:updates.size,current}};
}

export async function syncOfficialFollowers(container: Container, actor: AdminAuthorityActor, env: Env, id: string, parent: string) {
  const preview = () => adminReadSnapshot(container,async ({db}) => {
    authorize(await loadAdminAuthorityReadActor(db,actor,permission));
    const pair = await credentials(db,env);
    const session = { actor, stamp:pair.stamp, key:env.APP_KEY };
    const position = await syncPosition(db,session,id,parent);
    await assertAdminLegacyProductReadDeadline(db,actor);
    return {pair,session,position};
  }).catch(adminAuthorityWriteError);
  const {pair,session,position} = await preview();
  if (position.replay) return position.replay;
  let ids: readonly string[] = [], before = '[]';
  const batch = await readOfficialFollowers(env,pair,actor.expiresAt,position.cursor,async list => {
    const latest = await preview();
    if (latest.pair.stamp !== pair.stamp || JSON.stringify(latest.position) !== JSON.stringify(position)) throw conflict();
    ids = list;
    if (list.length) before = await adminReadSnapshot(container,({db}) => versions(db,list));
  });
  return withAdminAuthorityWriteTx(container,actor,permission,async (tx,live) => {
    authorize(live);
    await tx.execute(sql`LOCK TABLE ${systemConfig} IN SHARE MODE NOWAIT`);
    if ((await credentials(tx,env)).stamp !== pair.stamp) throw conflict();
    const latest = await syncPosition(tx,session,id,parent);
    if (latest.replay) return latest.replay;
    if (JSON.stringify(latest) !== JSON.stringify(position)) throw conflict();
    const locks = batch.followers.flatMap(row => ['social-openid:'+row.openid,...(row.unionid ? ['social-unionid:'+row.unionid] : [])]);
    if (locks.length) await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(k)) FROM
      (SELECT k FROM unnest(ARRAY[${sql.join(locks.sort().map(value => sql`${value}`),sql`,`)}]::text[]) AS item(k) ORDER BY k COLLATE "C") ordered`);
    if (await versions(tx,ids) !== before) throw conflict();
    const {counts,verify} = await applyBatch(tx,batch.followers,pair.appId,actor,env.APP_KEY,id);
    const {scanned,through,total} = batch;
    const result = await saveSyncPosition(tx,session,id,parent,{...counts,scanned,through,total},batch.continuation);
    await verify();
    if ((await credentials(tx,env)).stamp !== pair.stamp) throw conflict();
    authorize(await loadAdminAuthorityLiveActor(tx,actor,permission));
    await assertAdminLegacyProductReadDeadline(tx,actor);
    return result;
  });
}
