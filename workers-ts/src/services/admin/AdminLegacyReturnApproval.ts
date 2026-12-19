import { createHmac, timingSafeEqual } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container, DbClient } from '@/lib/di';
import { storeOrderRefund as refund } from '@/models/schema';
import { reviewRefundApplication } from '@/services/order/OrderRefusalReview';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor,
  type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';
import { authorizeAdminRefundActorReadTx } from './AdminRefundDecisionService';
import { executeAdminRefundOperation } from './AdminRefundOperationService';
import { adminRefundReview } from './AdminRefundReadService';

type Domain = 'platform' | 'supplier';
type Command = { tag: string; confirmation: string; key: string };
const stale = () => new HttpApiException('退货审批内容已变化，请重新核对', 412, 412);

// The public number is not unique in the migrated schema. Never fall back to
// the application PK, the merchandise order number or a different tenant.
async function identify(tx: DbClient, number: string, domain: Domain) {
  const rows = await tx.select({ id: refund.id, uid: refund.uid, storeOrderId: refund.storeOrderId,
    storeId: refund.storeId, supplierId: refund.supplierId, orderId: refund.orderId, refundPrice: refund.refundPrice,
    applyType: refund.applyType, canceled: refund.isCancel, deleted: refund.isDel,
  }).from(refund).where(eq(refund.orderId, number)).limit(2);
  const row = rows[0];
  if (rows.length !== 1 || row.id <= 0 || row.orderId !== number || row.storeId || row.deleted || row.canceled
    || (domain === 'platform' ? row.supplierId !== 0 : row.supplierId <= 0))
    throw new NotFoundException('未找到可核对的售后单号');
  const { id, applyType, canceled, deleted, ...review } = row;
  adminRefundReview(review);
  return { id, applyType, review };
}

export async function legacyReturnApproval(container: Container, env: Env, actor: AdminAuthorityActor,
  domain: Domain, number: string, command?: Command) {
  const prefix = domain === 'platform' ? '' : 'supplier_';
  async function authorize(tx: DbClient, write: boolean) {
    if (!write) await authorizeAdminRefundActorReadTx(tx, actor);
    const load = write ? loadAdminAuthorityLiveActor : loadAdminAuthorityReadActor;
    const live = await load(tx, actor, prefix + 'return_approval.manage');
    if (live.divisionId !== 0 || (live.level !== 0 && (!live.keys.has(prefix + 'return_approval.manage')
      || !live.keys.has(prefix + 'refund_review_form.view') || !live.keys.has(prefix + 'refund_review_submit.manage')
      || !hasAdminPermission(live.keys, 'order.view'))))
      throw new AuthException('无权审批退货', ApiErrorCode.ERR_AUTH);
  }

  const prepared = await adminReadSnapshot(container, async ({ db }) => {
    await authorize(db, false);
    const target = await identify(db, number, domain);
    if (!env.APP_KEY) throw new HttpApiException('退货审批版本暂不可用', 503, 503);
    // The decision hash must be identical for the old route and the modern
    // receipt protocol, even after approval changes refund_type to 4. Bind
    // the original type to the immutable projection without putting PII in headers.
    function challenge(tag: string, type: number) {
      const digest = createHmac('sha256', env.APP_KEY).update(JSON.stringify([
        'admin.return.approval.v1', domain, actor.id, actor.authVersion, actor.expiresAt, tag, type, target,
      ])).digest('hex');
      return 'return:' + type + ':' + digest;
    }
    if (command) {
      const refundType = Number(command.confirmation.split(':')[1]);
      const expected = challenge(command.tag, refundType);
      if (!timingSafeEqual(new TextEncoder().encode(command.confirmation), new TextEncoder().encode(expected))) throw stale();
      await assertAdminLegacyProductReadDeadline(db, actor);
      return { id: target.id, command, review: target.review,
        decision: { applyType: target.applyType, refundType, received: false } };
    }
    const current = await reviewRefundApplication(db, target.id, env, domain, actor);
    if (current.action !== 'return') throw new HttpApiException('申请不处于等待同意退货的阶段', 409, 409);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return { tag: current.tag, preview: { refund_id: target.id, order_id: number, order_no: current.orderNo,
      refund_num: current.quantity, refund_price: target.review.refundPrice, action: 'return' as const,
      requires_confirmation: true, requires_idempotency_key: true,
      confirmation: challenge(current.tag, current.decision.refundType) } };
  }).catch(adminAuthorityWriteError);
  if (!prepared.command) return { tag: prepared.tag, preview: prepared.preview };

  const { id, review, decision, command: confirmed } = prepared;
  const result = await executeAdminRefundOperation(container, env, actor, id, confirmed.key, 'return', { review, decision }, {
    authorize: tx => authorize(tx, true),
    async review(tx) {
      // Executed only for new operations, after locking the order and refund.
      // Prevent a concurrent duplicate number appearing during the final check.
      await tx.execute(sql`LOCK TABLE ONLY public.store_order_refund IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
      if ((await identify(tx, number, domain)).id !== id) throw stale();
      const fresh = await reviewRefundApplication(tx, id, env, domain, actor, true);
      if (fresh.action !== 'return' || fresh.tag !== confirmed.tag) throw stale();
    },
  }).catch(adminAuthorityWriteError);
  return { receipt: result.receipt, replayed: result.replayed };
}
