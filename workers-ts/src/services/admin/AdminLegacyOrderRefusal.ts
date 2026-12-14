import type { Env } from '@/env';
import { createContainerFromDb, type Container } from '@/lib/di';
import { refusalConflict as conflict, refusalDecision, reviewOrderRefusal as review, verifyOrderRefusal as verifyEffects } from '@/services/order/OrderRefusalReview';
import { StoreOrderRefundService } from '@/services/order/StoreOrderRefundService';
import { normalizeOutRequestKey, outRequestHash } from '@/services/out/OutIdempotency';
import { ApiErrorCode, AuthException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';
import { adminRefundDecisionScope } from './AdminRefundDecisionService';
import { appendAdminRefundOperation, checkAdminRefundOperation } from './AdminRefundOperationLedger';

const scopes = {
  platform: { grant: 'order_refusal.manage', path: '/order/no_refund/', salt: 'admin.order.refusal.v1',
    log: 'legacy_order_refusal', page: '平台订单售后拒绝' },
  supplier: { grant: 'supplier_order_refusal.manage', path: '/supplier/order/no_refund/', salt: 'admin.supplier.order.refusal.v1',
    log: 'supplier_order_refusal', page: '平台代审供应商售后拒绝' },
} as const;
export type RefusalDomain = keyof typeof scopes;
function authorize(actor: AdminAuthorityLiveActor) {
  if (actor.divisionId !== 0 || (actor.level !== 0 && (!actor.keys.has('refund.manage') || !hasAdminPermission(actor.keys, 'order.view'))))
    throw new AuthException('无权拒绝订单售后', ApiErrorCode.ERR_AUTH);
}

export function refusalForm(container: Container, actor: AdminAuthorityActor, env: Env, id: number, domain: RefusalDomain) {
  return adminReadSnapshot(container, async ({ db }) => {
    authorize(await loadAdminAuthorityReadActor(db, actor, scopes[domain].grant));
    const { o, r, revision } = await review(db, id, actor, env, domain);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return { ...(domain === 'supplier' ? { supplier_id: r.supplier } : {}),
      action: '/adminapi' + scopes[domain].path + id, method: 'PUT', order_id: id, order_no: o.no, refund_id: r.id,
      refund_no: r.no, refund_price: r.amount, refund_num: r.quantity, apply_type: r.apply, revision,
      fields: [{ field: 'refuse_reason', type: 'textarea', title: '拒绝原因', required: true, maxlength: 240 }] };
  });
}

export async function refuseByOrder(container: Container, actor: AdminAuthorityActor, env: Env, id: number,
  requestId: string | undefined, body: Record<string, unknown>, domain: RefusalDomain) {
  const { grant, salt, path, log, page } = scopes[domain];
  const { refundId, reason, revision } = refusalDecision(body);
  const operation = { action: 'refuse' as const, adminId: actor.id, requestKey: normalizeOutRequestKey(requestId), refundId,
    requestHash: await outRequestHash([salt, id, refundId, reason, revision]) };
  return withAdminAuthorityWriteTx(container, actor, grant, async (tx, live) => {
    authorize(live);
    const prior = await checkAdminRefundOperation(tx, operation);
    if (prior) {
      if (prior.outcome !== 'refused') throw conflict();
      await assertAdminLegacyProductReadDeadline(tx, actor);
      return { order_id: id, refund_id: refundId, outcome: prior.outcome, replayed: true };
    }
    const before = await review(tx, id, actor, env, domain);
    const { o, r } = before;
    if (r.id !== refundId || before.revision !== revision) throw conflict();
    const scope = adminRefundDecisionScope({ uid: o.uid, storeOrderId: id, storeId: 0, supplierId: r.supplier, orderId: r.no, refundPrice: r.amount },
      { applyType: r.apply, refundType: r.type, received: false }, 'refuse', actor);
    const validate = scope.authorizeLockedDecision!;
    scope.authorizeLockedDecision = async (locked, application, original) => {
      await validate(locked, application, original);
      if ((await review(locked, id, actor, env, domain, true)).revision !== revision) throw conflict();
    };
    // Refusal is SQL-only. The nested savepoint includes release, order history and notice outbox.
    await new StoreOrderRefundService(createContainerFromDb(tx), env).refuseRefund(refundId, reason, scope);
    await appendAdminRefundOperation(tx, operation, 'refused');
    await recordLegacyMutation(tx, { adminId: actor.id, path: path + id, method: 'PUT',
      type: log, action: 'refuse:' + refundId + ':' + operation.requestKey, page });
    await verifyEffects(tx, before, reason, env);
    if ((await checkAdminRefundOperation(tx, operation))?.outcome !== 'refused') throw conflict();
    authorize(await loadAdminAuthorityLiveActor(tx, actor, grant));
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return { order_id: id, refund_id: refundId, outcome: 'refused', replayed: false };
  });
}
