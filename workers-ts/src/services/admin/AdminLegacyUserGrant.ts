import { and, eq } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { adminUserWriteReplay as replay } from '@/models/schema';
import { normalizeOutRequestKey, outRequestHash } from '@/services/out/OutIdempotency';
import type { MobileUserCoreAudit } from '@/services/user/MobileUserManagementCore';
import { ApiErrorCode, AuthException, HttpApiException, ValidateException } from '@/utils/errors';
import type { AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { lockAdminUserWriteKey } from './AdminMobileUserService';
import { hasAdminPermission } from './AdminPermissionService';

export type UserGrantSource = 'direct' | 'batch';
export function requireBatchAccess(live: AdminAuthorityLiveActor, source: UserGrantSource) {
  if (source === 'batch' && (live.divisionId !== 0 || (live.level !== 0 && !hasAdminPermission(live.keys, 'user_batch.manage'))))
    throw new AuthException('无权批量处理平台用户', ApiErrorCode.ERR_AUTH);
}
export function authorizeUserGrant(live: AdminAuthorityLiveActor, secondary: string, source: UserGrantSource = 'direct') {
  requireBatchAccess(live, source);
  if (live.divisionId !== 0 || (live.level !== 0 && (!hasAdminPermission(live.keys, 'user.manage')
    || !hasAdminPermission(live.keys, secondary)))) throw new AuthException('无权赠送用户权益', ApiErrorCode.ERR_AUTH);
}

const conflict = () => new HttpApiException('权益赠送请求号已占用或回执不一致', 409, 409);
type Grant = { operation: 'membership'; uid: number; days: number; revision: string }
  | { operation: 'coupon_grant'; uids: number[]; issueId: number; revision: string };

/** Keep a distinct payload namespace while preserving the shared unique key and lock order. */
export async function beginUserGrant(tx: DbClient, adminId: number, request: unknown, grant: Grant, source: UserGrantSource) {
  const { operation } = grant;
  const key = normalizeOutRequestKey(request);
  if (key !== request) throw new ValidateException('请提交小写 UUIDv4 请求号');
  const hash = await outRequestHash(['admin.legacy.grant.v1', grant]);
  const uids = grant.operation === 'membership' ? [grant.uid] : grant.uids;
  const coupon = grant.operation === 'coupon_grant' ? grant.issueId : 0;
  const userId = uids.length === 1 ? uids[0] : 0;
  await lockAdminUserWriteKey(tx, adminId, operation, key);
  async function read() {
    const rows = await tx.select().from(replay).where(and(eq(replay.adminId, adminId),
      eq(replay.operation, operation), eq(replay.requestKey, key))).limit(2);
    if (!rows.length) return null;
    const row = rows[0];
    if (rows.length !== 1 || row.id < 1 || row.requestHash !== hash || row.userId !== userId || row.targetCount !== uids.length
      || row.moneyLedgerId || row.integralLedgerId || row.couponIssueId !== coupon || row.addTime < 1
      || (coupon ? row.otherOrderId !== 0 : row.otherOrderId < 1)) throw conflict();
    return row;
  }
  const prior = await read();
  let recorded = false;
  const audit: MobileUserCoreAudit = async event => {
    const evidence = event.evidence;
    if (prior || recorded || event.operation !== operation || event.uids.join() !== uids.join()
      || evidence.userId !== userId || evidence.targetCount !== uids.length || (evidence.couponIssueId ?? 0) !== coupon
      || evidence.moneyLedgerId || evidence.integralLedgerId) throw conflict();
    const otherOrderId = evidence.otherOrderId ?? 0;
    const [written] = await tx.insert(replay).values({ adminId, operation, requestKey: key, requestHash: hash,
      userId, targetCount: uids.length, otherOrderId, couponIssueId: coupon, addTime: event.now }).returning({ id: replay.id });
    await recordLegacyMutation(tx, { adminId, path: source === 'batch' ? '/user/batch_process' : coupon ? '/marketing/coupon/user/grant' : '/user/save_give_level_time/' + userId,
      page: '平台用户权益赠送', type: 'legacy_user_grant', method: coupon || source === 'batch' ? 'POST' : 'PUT',
      action: [operation, key, hash, uids.length, otherOrderId || coupon].join(':') });
    const saved = await read();
    if (!saved || saved.id !== written?.id || saved.otherOrderId !== otherOrderId || saved.addTime !== event.now) throw conflict();
    recorded = true;
  };
  return { key, prior, audit, assertRecorded() { if (!recorded) throw conflict(); } };
}
