import { sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { DbClient } from '@/lib/di';
import { recordOfficialSubscriptionLottery } from '@/services/activity/LotteryService';
import { normalizeConfigScalar } from '@/utils/config';
import { readOfficialAccountCredentialsInTx, type OfficialAccountCredentials } from './OfficialAccountRuntimeConfig';
import { requireLotteryCallbackAccount } from './LotteryInvitationQr';
import { seckillQrScene } from './SeckillQrCallbackNews';

export interface SeckillSubscribeReceipt {
  eventId: number;
  replayKey: string;
  leaseToken: string;
  appId: string;
  lotteryStamp?: string;
}

const unavailable = () => new Error('seckill_subscriber_referral_evidence_unavailable');

type ExistingSubscriber = { spreadUid: number; spreadTime: number; unionid: string };
type AuthorizedBinding = { bindingId: number; unionid: string };
type BindingConfig = { name: string; value: string };

function configNumber(rows: readonly BindingConfig[], name: string, fallback: number): number {
  const values = new Set(rows.filter(config => config.name === name)
    .map(config => Number(normalizeConfigScalar(config.value))));
  if (values.size === 0) return fallback;
  const [value] = values;
  if (values.size > 1 || !Number.isSafeInteger(value) || value < 0 || value > 2147483647) throw unavailable();
  return value;
}

/** The first official binding of a user found by unionid runs LoginServices'
 * existing-member policy. The same exact openid never enters this branch. */
async function existingReferralAllowed(tx: DbClient, member: ExistingSubscriber, uid: number, parent: number, now: number) {
  const rows = await tx.execute<BindingConfig>(sql`
    SELECT DISTINCT menu_name AS name,value FROM ONLY public.system_config
    WHERE is_store=0 AND menu_name IN ('store_brokerage_binding_status','brokerage_bindind','store_brokerage_binding_time')`);
  const mode = configNumber(rows, 'store_brokerage_binding_status', 1);
  if (member.spreadUid && mode === 1 || configNumber(rows, 'brokerage_bindind', 1) !== 1) return false;
  if (member.spreadUid && mode !== 3 &&
      (mode !== 2 || member.spreadTime + configNumber(rows, 'store_brokerage_binding_time', 30) * 86400 >= now)) return false;

  // The caller holds the same relationship lock as UserFinanceService before
  // locking this account. Lock each ancestor as well for the other SQL writers.
  const seen = new Set<number>([uid]);
  let cursor = parent;
  while (cursor > 0) {
    if (seen.has(cursor) || seen.size > 100) return false;
    seen.add(cursor);
    const ancestors: { spread_uid: number }[] = await tx.execute<{ spread_uid: number }>(sql`
      SELECT spread_uid FROM ONLY public."user" WHERE uid=${cursor} FOR UPDATE`);
    if (!ancestors.length) break;
    cursor = ancestors[0].spread_uid;
  }
  return true;
}

async function bindSubscriber(tx: DbClient, parent: number, uid: number, now: number, existing?: ExistingSubscriber) {
  if (parent === uid) return;

  if (existing && !(await existingReferralAllowed(tx, existing, uid, parent, now))) return;
  const result = await tx.execute<{ eligible: boolean; bound: boolean; counted: boolean; recorded: boolean; linked: boolean }>(sql`
    WITH promoter AS MATERIALIZED (
      SELECT uid FROM ONLY public."user" WHERE uid=${parent} AND is_del=0 AND delete_time IS NULL FOR UPDATE
    ), bound AS (
      UPDATE ONLY public."user" u SET spread_uid=p.uid, spread_time=${now} FROM promoter p
      WHERE u.uid=${uid} AND u.spread_uid=${existing?.spreadUid ?? 0} AND u.is_del=0 AND u.delete_time IS NULL RETURNING u.uid,u.spread_uid
    ), counted AS (
      UPDATE ONLY public."user" p SET spread_count=p.spread_count+1 FROM bound b WHERE p.uid=b.spread_uid RETURNING p.uid
    ), recorded AS (
      INSERT INTO public.user_spread(uid,spread_uid,spread_time) SELECT uid,spread_uid,${now} FROM bound RETURNING id
    ), friend AS (
      INSERT INTO public.user_friends(uid,friends_uid,add_time) SELECT b.uid,b.spread_uid,${now} FROM bound b
      WHERE NOT EXISTS (SELECT 1 FROM ONLY public.user_friends f WHERE f.uid=b.uid AND f.friends_uid=b.spread_uid)
      RETURNING uid
    ) SELECT EXISTS(SELECT FROM promoter) AS eligible, EXISTS(SELECT FROM bound) AS bound,
        EXISTS(SELECT FROM counted) AS counted, EXISTS(SELECT FROM recorded) AS recorded,
        (EXISTS(SELECT FROM friend) OR EXISTS(SELECT FROM ONLY public.user_friends f
          JOIN bound b ON f.uid=b.uid AND f.friends_uid=b.spread_uid)) AS linked`);
  const row = result[0];
  if (result.length !== 1 || typeof row.eligible !== 'boolean' ||
      ![row.bound, row.counted, row.recorded, row.linked].every(done => done === row.eligible)) throw unavailable();
}

/** Called in the identity transaction for a new binding or its first verified follow.
 * Admission already verified the ticket, including its generation and third_id.
 * The immutable event and delivery receipt retain that decision after renewal. */
export async function applySeckillSubscriberReferral(
  tx: DbClient, env: Env, receipt: SeckillSubscribeReceipt, credentials: Pick<OfficialAccountCredentials, 'appId' | 'stamp'>,
  openid: string, uid: number, now: number, existing?: ExistingSubscriber | AuthorizedBinding,
): Promise<void> {
  const fromLottery = receipt.lotteryStamp !== undefined;
  const siteOrigin = fromLottery ? env.PUBLIC_H5_ORIGIN : env.SECKILL_QR_CALLBACK_SITE_ORIGIN;
  if (!siteOrigin || siteOrigin !== env.PUBLIC_H5_ORIGIN ||
      !Number.isSafeInteger(uid) || uid <= 0 || !openid || credentials.appId !== receipt.appId) throw unavailable();
  const current = await readOfficialAccountCredentialsInTx(tx, env);
  if (current.appId !== credentials.appId || current.stamp !== credentials.stamp) throw unavailable();

  if (fromLottery) await requireLotteryCallbackAccount(tx, env, receipt.appId, receipt.lotteryStamp);
  const rows = await tx.execute<{ scene: string }>(sql`
    SELECT ${fromLottery ? sql`e.reply_payload->>'lotteryOwnerUid'` : sql`e.payload->>'eventKey'`} AS scene FROM ONLY public.wechat_callback_outbox o
    JOIN ONLY public.wechat_callback_event e ON e.id=o.event_id AND e.replay_key=o.replay_key
    ${fromLottery ? sql`` : sql`JOIN ONLY public.seckill_qr_scan_delivery_v1 d ON d.event_id=e.id`}
    WHERE e.id=${receipt.eventId} AND e.replay_key=${receipt.replayKey} AND e.source='official'
      AND e.app_id=${receipt.appId} AND e.from_user=${openid} AND e.payload->>'fromUser'=e.from_user
      AND e.msg_type='event' AND e.event_type='subscribe'
      AND ${fromLottery ? sql`e.reply_payload @> '{"type":"news","lotteryInvitationQr":true}'::jsonb
        AND e.reply_payload->>'lotteryCredentialStamp'=${current.stamp}` : sql`e.reply_payload @> '{"type":"transfer","seckillQrScan":true}'::jsonb
      AND e.event_time BETWEEN d.issued_at AND d.expires_at`}
      AND o.status='PROCESSING' AND e.status='PROCESSING' AND o.lease_token=${receipt.leaseToken}
      AND o.lease_token<>'' AND e.lease_token=o.lease_token
      AND LEAST(o.lease_until,e.lease_until)>=floor(extract(epoch FROM clock_timestamp()))
    FOR SHARE OF o,e`).catch(() => { throw unavailable(); });
  const scene = rows.length === 1 ? rows[0].scene : '';
  const parent = fromLottery
    ? (/^[1-9][0-9]{0,9}$/.test(scene) && Number(scene) <= 2147483647 ? Number(scene) : null)
    : seckillQrScene('event', 'subscribe', scene);
  if (parent === null) throw unavailable();
  if (existing && 'bindingId' in existing) {
    // Take the first-follow transition in the same commit as the award. A prior
    // Worker unsubscribe used to clear subscribe_time, so check its signed history.
    const claimed = await tx.execute<{ previously_followed: boolean; spread_uid: number }>(sql`
      UPDATE ONLY public.wechat_user w SET subscribe_time=${now} FROM ONLY public."user" u
      WHERE u.uid=w.uid AND u.is_del=0 AND u.delete_time IS NULL
        AND w.id=${existing.bindingId} AND w.openid=${openid} AND w.uid=${uid}
        AND w.user_type='wechat' AND w.is_del=0 AND w.subscribe_time=0
        AND (${existing.unionid}='' OR (
          w.unionid IN ('',${existing.unionid}) AND NOT EXISTS (
            SELECT FROM ONLY public.wechat_user other WHERE other.unionid=${existing.unionid}
              AND other.is_del=0 AND other.uid<>w.uid)))
      RETURNING u.spread_uid, EXISTS (
        SELECT FROM ONLY public.wechat_callback_event prior
        JOIN ONLY public.wechat_callback_event admitted ON admitted.id=${receipt.eventId}
        WHERE prior.source='official' AND prior.app_id=admitted.app_id AND prior.from_user=w.openid
          AND prior.subject_key_hash=admitted.subject_key_hash AND prior.msg_type='event'
          AND prior.event_type IN ('subscribe','unsubscribe') AND prior.status IN ('APPLIED','APPLIED_NOOP')
          AND prior.id<>admitted.id
      ) AS previously_followed`);
    if (claimed.length !== 1 || typeof claimed[0].previously_followed !== 'boolean') throw unavailable();
    const { previously_followed, spread_uid } = claimed[0];
    if (!previously_followed) await recordOfficialSubscriptionLottery(tx, receipt.eventId, uid, siteOrigin, spread_uid, now, !fromLottery);
    return;
  }
  if (existing) {
    // The grouped identity lookup found this UID. Lock a real WeChat binding
    // which still proves it before inserting the new openid, even on scene 0.
    const witnesses = await tx.execute<{ uid: number }>(sql`
      SELECT w.uid FROM ONLY public.wechat_user w
      WHERE w.uid=${uid} AND w.unionid=${existing.unionid} AND w.unionid<>'' AND w.is_del=0
        AND w.user_type IN ('wechat','routine','pc','app')
        AND NOT EXISTS (SELECT FROM ONLY public.wechat_user other
          WHERE other.unionid=w.unionid AND other.is_del=0 AND other.uid<>w.uid)
      ORDER BY w.id LIMIT 1 FOR SHARE OF w`);
    if (witnesses.length !== 1 || witnesses[0].uid !== uid) throw unavailable();
  }
  if (parent) await bindSubscriber(tx, parent, uid, now, existing);
  // For a first official binding PHP passes the original scene even when the
  // existing-member policy preserves a different permanent referrer.
  await recordOfficialSubscriptionLottery(tx, receipt.eventId, uid, siteOrigin, parent, now, !fromLottery);
}
