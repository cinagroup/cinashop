import type { Env } from '@/env';
import { prepareCityAreaPurge } from '@/services/system/CityAreaCache';
import { createHash } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { systemLog } from '@/models/schema';
import { ApiErrorCode, ApiException, AuthException, ServiceUnavailableException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor,
  withAdminAuthorityWriteTx, type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { adminReadSnapshot } from './AdminReadSnapshot';

const grant = 'system_cache.manage';
const unavailable = () => new ServiceUnavailableException('系统缓存清理未完成，请核对操作记录');
const conflict = () => new ApiException('缓存清理请求已受理或回执不一致，请核对操作记录',409);
type Cache = Pick<KVNamespace,'list'|'delete'>;
const limit = 768;
const batchSize = 16;

function authorize(live:AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 &&
    ![grant,'system.manage','config.manage'].every(key => live.keys.has(key))))
    throw new AuthException('无权清理平台系统缓存',ApiErrorCode.ERR_AUTH);
}

// A timeout on a deletion means its outcome is unknown. Record only
// acknowledged operations and never retry the timed-out call automatically.
async function bounded<T>(deadline:number, work:()=>Promise<T>) {
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw unavailable();
  let timer:ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work(),new Promise<never>((_,reject) => {
      timer = setTimeout(() => reject(unavailable()),remaining);
    })]);
  } finally { clearTimeout(timer); }
}

// Only derived configuration and level entries. The same binding holds live
// checkout receipts, payment state and provider credentials. Never list the root.
async function plan(cache:Cache, deadline:number) {
  const names = new Set<string>();
  const encoder = new TextEncoder();
  for (const prefix of ['cfg_', 'level_']) {
    let cursor: string | undefined;
    const seen = new Set<string>();
    for (;;) {
      if (Date.now() >= deadline || seen.size >= 16) throw unavailable();
      const page: KVNamespaceListResult<unknown> = await bounded(deadline,() =>
        cache.list({prefix,limit:256,...(cursor ? {cursor} : {})}));
      if (typeof page.list_complete !== 'boolean' || !Array.isArray(page.keys) || page.keys.length > 256) throw unavailable();
      for (const {name} of page.keys) {
        if (typeof name !== 'string' || !name.startsWith(prefix) || name.length <= prefix.length ||
          encoder.encode(name).length > 512 || /[\u0000-\u001f\u007f]/u.test(name) || names.has(name)
          || (prefix === 'level_' && (!/^level_[1-9]\d{0,9}$/u.test(name) || Number(name.slice(6)) > 2147483647))) throw unavailable();
        names.add(name);
      }
      if (names.size > limit) return {names:[...names].slice(0,limit),more:true};
      if (page.list_complete) break;
      cursor = page.cursor;
      if (typeof cursor !== 'string' || !cursor || cursor.length > 4096 || seen.has(cursor)) throw unavailable();
      seen.add(cursor);
    }
  }
  return {names:[...names],more:false};
}

function cacheJournal(container:Container, actor:AdminAuthorityActor, path:string, options: {
  type:string; page:string; grant:string; authorize:(live:AdminAuthorityLiveActor) => void;
}) {
  const { type, page, grant, authorize } = options;
  const entries = (db:DbClient) => db.select().from(systemLog).where(and(eq(systemLog.type,type),
    eq(systemLog.path,path),eq(systemLog.adminId,actor.id))).orderBy(systemLog.id).limit(3);
  const check = (prior?:string) => adminReadSnapshot(container,async ({db}) => {
    authorize(await loadAdminAuthorityReadActor(db,actor,grant));
    const rows = await entries(db);
    if (prior ? rows.length !== 1 || rows[0].action !== prior : rows.length !== 0) throw conflict();
    await assertAdminLegacyProductReadDeadline(db,actor);
  }).catch(adminAuthorityWriteError);
  const record = (action:string,prior?:string) => withAdminAuthorityWriteTx(container,actor,grant,async (tx,live) => {
    authorize(live);
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${path}))`);
    const rows = await entries(tx);
    if (prior ? rows.length !== 1 || rows[0].action !== prior : rows.length !== 0) throw conflict();
    await recordLegacyMutation(tx,{adminId:actor.id,type,path,method:'GET',page,action});
    const saved = await entries(tx);
    if (saved.length !== rows.length + 1 || saved.at(-1)?.action !== action ||
      (prior && (saved[0].action !== prior || saved[0].id !== rows[0].id))) throw conflict();
    authorize(await loadAdminAuthorityLiveActor(tx,actor,grant));
    await assertAdminLegacyProductReadDeadline(tx,actor);
  });

  return {check, record};
}

export async function clearSystemCache(container:Container, actor:AdminAuthorityActor, cache:Cache, requestId:string) {
  const {check, record} = cacheJournal(container,actor,'/system/refresh_cache/cache/' + requestId,{
    type:'system_cache',page:'清除系统缓存',grant,authorize,
  });
  await check();
  if (!cache || typeof cache.list !== 'function' || typeof cache.delete !== 'function') throw unavailable();
  const deadline = Math.min(Date.now() + 20000,actor.expiresAt * 1000);
  const {names,more} = await plan(cache,deadline).catch(() => { throw unavailable(); });
  if (Date.now() >= deadline) throw unavailable();
  const digest = createHash('sha256').update(JSON.stringify(names)).digest('hex');
  const claim = `planned:${names.length}:${digest}`;
  // A durable claim precedes external effects. KV and PostgreSQL cannot
  // commit together. Never replay an interrupted request against a fresh list.
  await record(claim);
  let cleared = 0;
  for (let i = 0; i < names.length; i += batchSize) {
    await check(claim);
    if (Date.now() >= deadline) break;
    const batch = await Promise.allSettled(names.slice(i,i+batchSize).map(name => bounded(deadline,() => cache.delete(name))));
    cleared += batch.filter(result => result.status === 'fulfilled').length;
    if (batch.some(result => result.status === 'rejected')) break;
  }
  const state = cleared !== names.length ? 'interrupted' : more ? 'more' : 'completed';
  await record(`${state}:${cleared}:${digest}`,claim);
  if (state === 'interrupted') throw unavailable();
  return {request_id:requestId,cleared,more};
}

export async function clearCityCache(container: Container, actor: AdminAuthorityActor, env: Env, requestId: string) {
  const permission = 'city_cache.manage';
  const { check, record } = cacheJournal(container, actor, '/setting/city/clean_cache/' + requestId, {
    type: 'city_cache', page: '清除地区缓存', grant: permission,
    authorize(live) {
      if (live.divisionId !== 0 || (live.level !== 0 &&
        ![permission, 'city_definition.manage', 'config.manage'].every(key => live.keys.has(key))))
        throw new AuthException('无权清理平台地区缓存', ApiErrorCode.ERR_AUTH);
    },
  });
  await check();
  const purge = prepareCityAreaPurge(env);
  const digest = createHash('sha256').update(purge.scope).digest('hex');
  const claim = 'planned:' + digest;
  await record(claim);
  await check(claim);
  const abort = new AbortController();
  let accepted = false;
  try {
    const deadline = Math.min(Date.now() + 8000, actor.expiresAt * 1000);
    accepted = await bounded(deadline, () => purge.send(abort.signal));
  } catch {
    // Even a timeout can follow successful submission. Never retry this key.
  } finally {
    abort.abort();
  }
  await record((accepted ? 'accepted:' : 'unconfirmed:') + digest, claim);
  if (!accepted) throw new ServiceUnavailableException('地区缓存清理未确认，请核对操作记录');
  return { request_id: requestId, accepted: true, scope: 'city_area' };
}
