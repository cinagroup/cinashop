import { sql } from 'drizzle-orm';
import type { Env } from '@/env';
import { withTx, type Container, type DbClient } from '@/lib/di';
import { integralPublicH5Origin } from '@/services/activity/IntegralProductDetailData';
import { cacheDelete } from '@/utils/cache';
import { ServiceUnavailableException } from '@/utils/errors';
import { officialCredentialCacheKey, readOfficialAccountCallbackConfigInTx, readOfficialAccountCredentialsInTx } from './OfficialAccountRuntimeConfig';
import { readOfficialShareAccessToken, readOfficialShareJson } from './OfficialAccountShareAccessToken';
import { boundedProductShareFetch } from './ProductShareProviderPolicy';
import type { NormalizedWechatCallback } from './WechatCallbackCrypto';

export interface LotteryQrRequester { uid?: number; authVersion?: string; expiresAt?: number }
const unavailable = () => new ServiceUnavailableException('请先关注公众号，邀请抽奖关注码暂不可用');
const now = () => Math.floor(Date.now() / 1000);
const ttl = 30 * 86400;
const table = sql`public.lottery_invitation_qr_v1`;
const prefix = 'lottery1_';

function imageUrl(ticket: string) {
  if (!ticket || ticket !== ticket.trim() || ticket.length > 255 || /[\u0000-\u001f\u007f\ud800-\udfff]/u.test(ticket)) throw unavailable();
  const query = new URLSearchParams({ticket}).toString().replace(/\*/g, '%2A');
  const url = 'https://mp.weixin.qq.com/cgi-bin/showqrcode?' + query;
  if (url.length > 255) throw unavailable();
  return url;
}

async function authority(tx: DbClient, env: Env) {
  await tx.execute(sql`SET LOCAL lock_timeout='2s'`);
  await tx.execute(sql`SET LOCAL statement_timeout='5s'`);
  const [gate] = await tx.execute<{locked: boolean}>(sql`SELECT pg_try_advisory_xact_lock_shared(731659,0) AS locked`);
  if (!gate?.locked) throw unavailable();
  const [registry] = await tx.execute<{ready: boolean}>(sql`SELECT c.relkind='r' AND c.relpersistence='p'
    AND NOT c.relispartition AND NOT c.relrowsecurity AND NOT c.relforcerowsecurity
    AND NOT EXISTS (SELECT FROM pg_catalog.pg_inherits i WHERE i.inhrelid=c.oid OR i.inhparent=c.oid)
    AND pg_catalog.has_table_privilege(c.oid,'SELECT') AND pg_catalog.has_table_privilege(c.oid,'INSERT')
    AND pg_catalog.has_table_privilege(c.oid,'UPDATE')
    AND pg_catalog.to_regclass('system_config')=pg_catalog.to_regclass('public.system_config') AS ready
    FROM pg_catalog.pg_class c WHERE c.oid=pg_catalog.to_regclass('public.lottery_invitation_qr_v1')`);
  if (!registry?.ready) throw unavailable();
  const credentials = await readOfficialAccountCredentialsInTx(tx, env);
  const verifier = await readOfficialAccountCallbackConfigInTx(tx, env);
  if (credentials.appId !== verifier.appId || verifier.mode === 0) throw unavailable();
  return { credentials, verifier };
}

async function issuanceAuthority(tx: DbClient, env: Env, uid: number, actor: LotteryQrRequester, stamp: string) {
  const { credentials } = await authority(tx, env);
  if (credentials.stamp !== stamp || actor.uid !== uid || !Number.isSafeInteger(uid) || uid < 1 ||
      !actor.authVersion || !/^[a-f0-9]{32}$/.test(actor.authVersion) || !actor.expiresAt || actor.expiresAt <= now()) throw unavailable();
  const [owner] = await tx.execute<{uid: number}>(sql`SELECT uid FROM ONLY public."user"
    WHERE uid=${uid} AND status=1 AND is_del=0 AND delete_time IS NULL AND md5(pwd)=${actor.authVersion} FOR UPDATE`);
  if (owner?.uid !== uid) throw unavailable();
  return credentials;
}

/** Reservations survive an uncertain provider POST. A later attempt uses a
 * fresh scene, so even a delayed remote ticket from the previous one is inert. */
export async function publishLotteryInvitationQr(container: Container, env: Env, uid: number,
  actor: LotteryQrRequester, stamp: string) {
  if (!integralPublicH5Origin(env.PUBLIC_H5_ORIGIN)) throw unavailable();
  const generation = crypto.randomUUID();
  try {
    const admission = await withTx(container, async tx => {
      const credentials = await issuanceAuthority(tx, env, uid, actor, stamp);
      const [row] = await tx.execute<{ticket: string | null; stamp: string; expires: number; reserved: number}>(sql`
        SELECT ticket,credential_stamp AS stamp,(issued_at+provider_ttl)::float8 AS expires,reserved_at::float8 AS reserved
        FROM ONLY ${table} WHERE app_id=${credentials.appId} AND uid=${uid} FOR UPDATE`);
      const time = now();
      if (row?.stamp === stamp) {
        if (row.ticket && row.expires >= time) return { url: imageUrl(row.ticket) };
        if (!row.ticket && row.reserved + 60 >= time) throw unavailable();
      }
      await tx.execute(sql`INSERT INTO ${table}(app_id,uid,credential_stamp,generation,reserved_at)
        VALUES (${credentials.appId},${uid},${stamp},${generation}::uuid,${time})
        ON CONFLICT(app_id,uid) DO UPDATE SET credential_stamp=EXCLUDED.credential_stamp,generation=EXCLUDED.generation,
          reserved_at=EXCLUDED.reserved_at,ticket=NULL,issued_at=NULL,provider_ttl=NULL,scans=0`);
      return {credentials};
    });
    if (admission.url) return {code: 'subscribe' as const, url: admission.url};
    if (!admission.credentials) throw unavailable();
    const send = boundedProductShareFetch(fetch);
    const token = await readOfficialShareAccessToken(env, admission.credentials, send);
    const url = await withTx(container, async tx => {
      const credentials = await issuanceAuthority(tx, env, uid, actor, stamp);
      const [claim] = await tx.execute<{uid: number}>(sql`SELECT uid FROM ONLY ${table}
        WHERE app_id=${credentials.appId} AND uid=${uid} AND generation=${generation}::uuid
          AND credential_stamp=${stamp} AND ticket IS NULL AND reserved_at>=${now()-60} FOR UPDATE`);
      if (!claim) throw unavailable();
      // A bounded POST while holding the account-writer barrier and this owner
      // lock prevents publication across password changes or credential rotation.
      const endpoint = new URL('https://api.weixin.qq.com/cgi-bin/qrcode/create');
      endpoint.searchParams.set('access_token', token);
      const issuedAt = now();
      const response = await send(endpoint, { method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({action_name: 'QR_STR_SCENE', expire_seconds: ttl,
          action_info: {scene: {scene_str: prefix + generation}}}) });
      const data = await readOfficialShareJson(response);
      if ((response.ok || [400,401,403].includes(response.status)) && typeof data.errcode === 'number' &&
          [40001,40014,42001].includes(data.errcode) && !('ticket' in data) && !('url' in data) && !('expire_seconds' in data)) {
        await cacheDelete(officialCredentialCacheKey(credentials, 'access-token'), env);
        throw unavailable();
      }
      if (!response.ok || data.errcode !== undefined && data.errcode !== 0 || typeof data.ticket !== 'string' ||
          typeof data.expire_seconds !== 'number' || !Number.isSafeInteger(data.expire_seconds) ||
          data.expire_seconds < 1 || data.expire_seconds > ttl) throw unavailable();
      const display = imageUrl(data.ticket);
      if ((await readOfficialAccountCredentialsInTx(tx, env)).stamp !== stamp ||
          !actor.expiresAt || actor.expiresAt <= now() || issuedAt + data.expire_seconds < now()) throw unavailable();
      const [saved] = await tx.execute<{uid: number}>(sql`UPDATE ONLY ${table}
        SET ticket=${data.ticket},issued_at=${issuedAt},provider_ttl=${data.expire_seconds}
        WHERE app_id=${credentials.appId} AND uid=${uid} AND generation=${generation}::uuid RETURNING uid`);
      if (saved?.uid !== uid) throw unavailable();
      return display;
    });
    return {code: 'subscribe' as const, url};
  } catch {
    // Query and transport errors may contain the token, ticket or credentials.
    throw unavailable();
  }
}

export function lotteryQrNamespace(key: unknown) {
  return typeof key === 'string' && (key.startsWith(prefix) || key.startsWith('qrscene_' + prefix));
}

/** Called only inside the callback insertion transaction, after authenticating
 * and decrypting the envelope. The inviter is derived from the stored ticket. */
export async function admitLotteryInvitationQr(tx: DbClient, env: Env, event: NormalizedWechatCallback,
  authenticated: {appId: string; token: string; aesKey: string; mode: number}) {
  const origin = integralPublicH5Origin(env.PUBLIC_H5_ORIGIN);
  const {credentials, verifier} = await authority(tx, env);
  if (!origin || event.source !== 'official' || event.msgType !== 'event' || !event.payload.ticket ||
      event.eventTime > now() + 60 || !['subscribe','scan'].includes(event.eventType) || event.appId !== verifier.appId ||
      authenticated.appId !== verifier.appId || authenticated.token !== verifier.token ||
      authenticated.aesKey !== verifier.aesKey || authenticated.mode !== verifier.mode) throw unavailable();
  const scene = (event.eventType === 'subscribe' ? /^qrscene_lottery1_(.+)$/u : /^lottery1_(.+)$/u).exec(event.payload.eventKey ?? '')?.[1];
  if (!scene || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(scene)) throw unavailable();
  const [receipt] = await tx.execute<{uid: number}>(sql`UPDATE ONLY ${table} t SET scans=scans+1
    FROM ONLY public."user" u WHERE u.uid=t.uid AND u.status=1 AND u.is_del=0 AND u.delete_time IS NULL
      AND t.app_id=${credentials.appId} AND t.credential_stamp=${credentials.stamp} AND t.generation=${scene}::uuid
      AND t.ticket=${event.payload.ticket} AND ${event.eventTime}::bigint BETWEEN t.issued_at AND t.issued_at+t.provider_ttl
      AND ${now()}::bigint BETWEEN t.issued_at AND t.issued_at+t.provider_ttl RETURNING t.uid`).catch(() => { throw unavailable(); });
  if (!receipt) throw unavailable();
  return {type: 'news', lotteryInvitationQr: true, lotteryOwnerUid: receipt.uid, lotteryCredentialStamp: credentials.stamp, title: '关注成功，立即参与抽奖', description: '关注成功，获得一次抽奖机会',
    url: origin + '/pages/goods/lottery/grids/index?type=5&spread=' + receipt.uid + '&spid=' + receipt.uid};
}

/** The callback marker was written under the signed envelope's verifier and
 * the issuing credential stamp. Recheck it before the asynchronous effect. */
export async function requireLotteryCallbackAccount(tx: DbClient, env: Env, appId: string, stamp: unknown) {
  const {credentials} = await authority(tx, env);
  if (credentials.appId !== appId || credentials.stamp !== stamp) throw unavailable();
}
