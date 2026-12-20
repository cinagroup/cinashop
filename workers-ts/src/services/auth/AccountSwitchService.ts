import { createHmac } from 'node:crypto';
import { and, asc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import { createContainerFromDb, withTx, type Container, type DbClient } from '@/lib/di';
import { user, wechatUser } from '@/models/schema';
import { evaluateAgentLevelsAfterRegistration } from '@/services/agent/AgentLevelRegistrationEffects';
import { LoginService } from '@/services/user/LoginService';
import { clearToken, getRedis, getTokenBucket } from '@/utils/cache';
import { HttpApiException, ServiceUnavailableException } from '@/utils/errors';
import { md5, verifyToken } from '@/utils/jwt';

export type SwitchFrom = 'h5' | 'routine' | 'wechat';
type Session = { uid: number; key: string; exp: number; auth: string };
type Challenge = { key: string; binding: string; until: number };
const unavailable = () => new ServiceUnavailableException('账号切换服务暂不可用');
const denied = () => new HttpApiException('请重新验证两个账号后再切换', 403, 403);
const now = () => Math.floor(Date.now() / 1000);
const tag = (env: Env, ...parts: unknown[]) => createHmac('sha256', env.APP_KEY)
  .update(JSON.stringify(['account-switch-v1', ...parts])).digest('hex');

function storage(env: Env) {
  if (!env.APP_KEY || !env.UPSTASH_REDIS_URL || !env.UPSTASH_REDIS_TOKEN) throw unavailable();
  const redis = getRedis(env);
  if (!redis) throw unavailable();
  return redis;
}

// Redis locators alone are never authority. Require the exact live API bucket,
// its signed bearer and the current password version, with no expiry leeway.
async function session(env: Env, key: string, presented?: string): Promise<Session> {
  if (!/^[a-f0-9]{32}$/.test(key)) throw denied();
  const bucket = await getTokenBucket(key, env);
  if (!bucket || bucket.type !== 'api' || typeof bucket.token !== 'string' || md5(bucket.token) !== key ||
    (presented !== undefined && presented !== bucket.token)) throw denied();
  const claims = await verifyToken(bucket.token, env.APP_KEY).catch(() => null);
  if (!claims || claims.type !== 'api' || claims.id !== bucket.uid || !Number.isSafeInteger(claims.id) ||
    claims.id <= 0 || !claims.auth || claims.exp <= now()) throw denied();
  return { uid: claims.id, auth: claims.auth, exp: claims.exp, key };
}

const columns = { uid: user.uid, type: user.userType, account: user.account, phone: user.phone,
  status: user.status, pwd: user.pwd, login: user.loginType };
const active = and(eq(user.isDel, 0), isNull(user.deleteTime));
type Account = Pick<typeof user.$inferSelect, 'uid' | 'account' | 'phone' | 'status' | 'pwd'> & { type: string; login: string };

function verifyAccount(row: Account | undefined, auth: Session) {
  if (!row || row.uid !== auth.uid || row.status !== 1 || md5(row.pwd) !== auth.auth || auth.exp <= now()) throw denied();
  return row;
}

function identity(row: Account) {
  return [row.uid, row.type, row.account, row.phone, row.pwd, row.login];
}

async function pair(tx: DbClient, from: SwitchFrom, source: Session, target: Session) {
  if (source.uid === target.uid) throw denied();
  const rows = await tx.select(columns).from(user).where(and(active, inArray(user.uid, [source.uid, target.uid])))
    .orderBy(asc(user.uid)).for('update', { noWait: true });
  const first = verifyAccount(rows.find(row => row.uid === source.uid), source);
  const second = verifyAccount(rows.find(row => row.uid === target.uid), target);
  if (first.type !== from) throw denied();
  const [h5, social] = from === 'h5' ? [first, second] : [second, first];
  // user_active_phone_uq forbids the old duplicate-phone layout. The old
  // account|phone lookup also admits a phone-named H5 account. Require both
  // owners' live sessions and an unambiguous provider binding in either direction.
  if (h5.type !== 'h5' || h5.phone !== '' || h5.account !== social.phone || !/^1[3-9]\d{9}$/.test(social.phone) ||
    !['routine', 'wechat'].includes(social.type)) throw denied();
  const candidates = await tx.select({ uid: user.uid }).from(user).where(and(active, or(eq(user.phone, social.phone),
    and(eq(user.userType, 'h5'), eq(user.account, social.phone))))).limit(3);
  if (candidates.length !== 2) throw denied();
  const bindings = await tx.select({ id: wechatUser.id, openid: wechatUser.openid, union: wechatUser.unionid })
    .from(wechatUser).where(and(eq(wechatUser.uid, social.uid), eq(wechatUser.userType, social.type),
      eq(wechatUser.isDel, 0))).limit(2).for('share', { noWait: true });
  const provider = bindings[0];
  if (bindings.length !== 1 || !provider.openid.trim() || provider.openid.trim() !== provider.openid) throw denied();
  if (provider.union) {
    const owners = await tx.selectDistinct({ uid: wechatUser.uid }).from(wechatUser)
      .where(and(eq(wechatUser.unionid, provider.union), eq(wechatUser.isDel, 0))).limit(2);
    if (owners.length !== 1 || owners[0].uid !== social.uid) throw denied();
  }
  return { first, second, provider };
}

export async function prepareAccountSwitch(container: Container, env: Env, token: string, from: SwitchFrom) {
  const redis = storage(env);
  const source = await session(env, md5(token), token);
  const [row] = await container.db.select(columns).from(user).where(and(active, eq(user.uid, source.uid))).limit(1);
  const current = verifyAccount(row, source);
  if (current.type !== from) throw denied();
  const ticket = crypto.randomUUID(), until = Math.min(source.exp, now() + 60);
  const proof: Challenge = { key: source.key, until,
    binding: tag(env, 'source', ticket, until, source, identity(current)) };
  const result = await redis.set('switch-h5:' + tag(env, 'ticket', ticket, from), proof, { nx: true, ex: 60 })
    .catch(() => { throw unavailable(); });
  if (result !== 'OK') throw unavailable();
  return { ticket, expires_time: until };
}

// The confirmation request is authenticated as the destination. No UID,
// credentials or account selectors are accepted from the initiating session.
export async function confirmAccountSwitch(container: Container, env: Env, token: string, from: SwitchFrom, ticket: string, ip: string) {
  const redis = storage(env);
  const target = await session(env, md5(token), token);
  const proof = await redis.getdel<Challenge>('switch-h5:' + tag(env, 'ticket', ticket, from))
    .catch(() => { throw unavailable(); });
  if (!proof || typeof proof.key !== 'string' || !Number.isSafeInteger(proof.until) || proof.until <= now()) throw denied();
  const source = await session(env, proof.key);
  let issued = '';
  try {
    const switched = await withTx(container, async tx => {
      await tx.execute(sql`SET LOCAL statement_timeout = '5s'`);
      await tx.execute(sql`SET LOCAL lock_timeout = '1s'`);
      const { first, second, provider } = await pair(tx, from, source, target);
      if (proof.binding !== tag(env, 'source', ticket, proof.until, source, identity(first))) throw denied();
      const login = from === 'h5' ? 'wechat' : 'h5';
      const [changed] = await tx.update(user).set({ loginType: login }).where(and(active, eq(user.uid, target.uid)))
        .returning({ uid: user.uid });
      if (changed?.uid !== target.uid) throw denied();
      // Cap the new bearer at the destination session's original expiration.
      // A fresh nonce lets rollback revoke exactly this issuance.
      const result = await new LoginService(createContainerFromDb(tx), env).loginByVerifiedUid(target.uid,
        ip, Math.min(now(), target.exp - 7 * 86400), value => { issued = value; }, crypto.randomUUID(), true);
      await tx.execute(sql`SET CONSTRAINTS ALL IMMEDIATE`);
      const final = await pair(tx, from, source, target);
      if (result.expires_time > target.exp || proof.until <= now() ||
        tag(env, identity(first), identity({ ...second, login }), provider) !==
        tag(env, identity(final.first), identity(final.second), final.provider)) throw denied();
      await session(env, source.key);
      await session(env, target.key, token);
      if (proof.until <= now() || result.expires_time <= now()) throw denied();
      // PHP userInfo describes the initiating account, not the bearer owner.
      return { ...result, uid: second.uid, userInfo: { uid: first.uid, user_type: first.type } };
    });
    await evaluateAgentLevelsAfterRegistration(container, target.uid);
    return switched;
  } catch (error) {
    if (issued) await clearToken(md5(issued), env).catch(() => false);
    if (error instanceof HttpApiException || error instanceof ServiceUnavailableException) throw error;
    throw unavailable();
  }
}
