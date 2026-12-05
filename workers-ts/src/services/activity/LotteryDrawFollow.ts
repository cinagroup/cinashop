import { sql } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { readOfficialAccountCredentialsInTx } from '@/services/wechat/OfficialAccountRuntimeConfig';
import { ServiceUnavailableException } from '@/utils/errors';

export class LotteryFollowRequired extends ServiceUnavailableException {
  constructor(readonly credentialStamp: string) {
    super('请先关注公众号，邀请抽奖关注码暂不可用');
  }
}

/** A historical wechat_user alone does not identify the official AppID.
 * Match its current member binding to the latest verified follow event of
 * the effective account and its committed follow projection. */
export async function requireLotteryDrawFollow(tx: DbClient, uid: number, appKey?: string): Promise<void> {
  const retry = () => new ServiceUnavailableException('公众号关注状态暂时无法核验，请稍后重试');
  const [gate] = await tx.execute<{ locked: boolean }>(sql`SELECT pg_try_advisory_xact_lock_shared(731659,0) AS locked`);
  if (!gate?.locked || !appKey) throw retry();
  const { appId, stamp } = await readOfficialAccountCredentialsInTx(tx, { APP_KEY: appKey }).catch(() => { throw retry(); });
  const [follower] = await tx.execute<{ uid: number }>(sql`
    SELECT w.uid FROM ONLY public.wechat_user w
    CROSS JOIN LATERAL (
      SELECT e.id,e.event_key,e.event_type,e.event_time,e.sequence_rank,e.status,e.reply_payload FROM ONLY public.wechat_callback_event e
      WHERE e.source='official' AND e.app_id=${appId} AND e.from_user=w.openid AND e.msg_type='event'
        AND e.subject_key_hash=encode(sha256(convert_to('follow:' || w.openid,'UTF8')),'hex')
        AND e.event_type IN ('subscribe','unsubscribe')
      ORDER BY e.event_time DESC,e.sequence_rank DESC,e.id DESC LIMIT 1
    ) latest
    JOIN ONLY public.wechat_callback_watermark wm ON wm.last_event_id=latest.id AND wm.source='official'
      AND wm.projection_type='follow' AND wm.last_event_key=latest.event_key
      AND wm.last_event_time=latest.event_time AND wm.last_sequence_rank=latest.sequence_rank
    WHERE w.uid=${uid} AND w.user_type='wechat' AND w.is_del=0 AND w.subscribe=1 AND w.openid<>''
      AND latest.event_type='subscribe' AND latest.status='APPLIED'
      AND (latest.reply_payload->>'lotteryInvitationQr' IS DISTINCT FROM 'true' OR latest.reply_payload->>'lotteryCredentialStamp'=${stamp})
    LIMIT 1 FOR SHARE OF w`);
  if (follower?.uid !== uid) throw new LotteryFollowRequired(stamp);
}
