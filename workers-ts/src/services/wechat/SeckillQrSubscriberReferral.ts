import { sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { DbClient } from '@/lib/di';
import { readOfficialAccountCredentialsInTx, type OfficialAccountCredentials } from './OfficialAccountRuntimeConfig';
import { seckillQrScene } from './SeckillQrCallbackNews';

export interface SeckillSubscribeReceipt {
  eventId: number;
  replayKey: string;
  leaseToken: string;
  appId: string;
}

const unavailable = () => new Error('seckill_subscriber_referral_evidence_unavailable');

/** Only the identity transaction that inserted this new user calls this.
 * Admission already verified the ticket, including its generation and third_id.
 * The immutable event and delivery receipt retain that decision after renewal. */
export async function applyNewSeckillSubscriberReferral(
  tx: DbClient, env: Env, receipt: SeckillSubscribeReceipt, credentials: Pick<OfficialAccountCredentials, 'appId' | 'stamp'>,
  openid: string, newUid: number, now: number,
): Promise<void> {
  if (!env.SECKILL_QR_CALLBACK_SITE_ORIGIN || env.SECKILL_QR_CALLBACK_SITE_ORIGIN !== env.PUBLIC_H5_ORIGIN ||
      !Number.isSafeInteger(newUid) || newUid <= 0 || !openid || credentials.appId !== receipt.appId) throw unavailable();
  const current = await readOfficialAccountCredentialsInTx(tx, env);
  if (current.appId !== credentials.appId || current.stamp !== credentials.stamp) throw unavailable();

  const rows = await tx.execute<{ scene: string }>(sql`
    SELECT e.payload->>'eventKey' AS scene FROM ONLY public.wechat_callback_outbox o
    JOIN ONLY public.wechat_callback_event e ON e.id=o.event_id AND e.replay_key=o.replay_key
    JOIN ONLY public.seckill_qr_scan_delivery_v1 d ON d.event_id=e.id
    WHERE e.id=${receipt.eventId} AND e.replay_key=${receipt.replayKey} AND e.source='official'
      AND e.app_id=${receipt.appId} AND e.from_user=${openid} AND e.payload->>'fromUser'=e.from_user
      AND e.msg_type='event' AND e.event_type='subscribe'
      AND e.reply_payload @> '{"type":"transfer","seckillQrScan":true}'::jsonb
      AND e.event_time BETWEEN d.issued_at AND d.expires_at
      AND o.status='PROCESSING' AND e.status='PROCESSING' AND o.lease_token=${receipt.leaseToken}
      AND o.lease_token<>'' AND e.lease_token=o.lease_token
      AND LEAST(o.lease_until,e.lease_until)>=floor(extract(epoch FROM clock_timestamp()))
    FOR SHARE OF o,e`).catch(() => { throw unavailable(); });
  const parent = rows.length === 1 ? seckillQrScene('event', 'subscribe', rows[0].scene) : null;
  if (parent === null) throw unavailable();
  if (parent === 0 || parent === newUid) return;

  // This branch creates the registration relationship, history and friend only.
  // Existing accounts and their original referrer use separate PHP rules.
  const result = await tx.execute<{ eligible: boolean; bound: boolean; counted: boolean; recorded: boolean; linked: boolean }>(sql`
    WITH promoter AS MATERIALIZED (
      SELECT uid FROM ONLY public."user" WHERE uid=${parent} AND is_del=0 AND delete_time IS NULL FOR UPDATE
    ), bound AS (
      UPDATE ONLY public."user" u SET spread_uid=p.uid, spread_time=${now} FROM promoter p
      WHERE u.uid=${newUid} AND u.spread_uid=0 AND u.is_del=0 AND u.delete_time IS NULL RETURNING u.uid,u.spread_uid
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
