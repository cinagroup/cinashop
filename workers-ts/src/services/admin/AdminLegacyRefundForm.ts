import { and, eq, inArray } from 'drizzle-orm';
import type { Env } from '@/env';
import { createContainerFromDb, withTx, type Container, type DbClient } from '@/lib/di';
import { storeOrder, systemAdmin } from '@/models/schema';
import { quoteOrderRefundApplication } from '@/services/order/StoreOrderRefundService';
import { ApiErrorCode, AuthException, NotFoundException } from '@/utils/errors';
import { adminAuthorityWriteError } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { AdminPermissionService, hasAdminPermission } from './AdminPermissionService';
import { ADMIN_REFUND_CREATION_VERSION, ADMIN_REFUND_CREATION_QUOTE_VERSION, adminRefundCreationReview,
  refundCreationId } from './AdminRefundCreationProtocol';
import { authorizeAdminRefundActor, type AdminRefundDecisionActor } from './AdminRefundDecisionService';
import { adminRefundQuoteFingerprint, limitAdminRefundQuoteTransaction, lockAdminRefundQuoteCarts,
  lockAdminRefundWindow } from './AdminRefundQuotePolicy';
import { excludeDelegatedOrders, selfOperatedOrderScope, verifySelfOperatedOrderContents } from './AdminSelfOperatedOrderScope';
import { activeSupplierParcelVersion, independentSupplierParcel } from './AdminSupplierTrackingScope';

const grants = { platform: 'order_refund_form.view', supplier: 'supplier_order_refund_form.view' } as const;
export type RefundFormDomain = keyof typeof grants;
const missing = () => new NotFoundException('订单不存在');
const denied = () => new AuthException('无权查看本订单的主动退款表单', ApiErrorCode.ERR_AUTH);

// The quote authority already locks the actor and assigned roles/menus FOR SHARE.
// Check the narrower form grants and platform affiliation under those locks.
async function authorize(tx: DbClient, actor: AdminRefundDecisionActor, domain: RefundFormDomain) {
  await authorizeAdminRefundActor(tx, actor);
  const [admin] = await tx.select({ level: systemAdmin.level, roles: systemAdmin.roles }).from(systemAdmin)
    .where(and(eq(systemAdmin.id, actor.id), eq(systemAdmin.relationId, 0), eq(systemAdmin.divisionId, 0)));
  if (!admin || admin.level < 0 || admin.level > 9) throw denied();
  if (admin.level === 0) return;
  const { keys } = await new AdminPermissionService(createContainerFromDb(tx)).resolveRoleAssignment(admin.roles, true);
  if (!keys.has(grants[domain]) || !hasAdminPermission(keys, 'order.view')) throw denied();
}

async function target(tx: DbClient, id: number, domain: RefundFormDomain, assigned: boolean, locked: boolean) {
  const scope = domain === 'platform' ? selfOperatedOrderScope([id]) : independentSupplierParcel(id);
  const [row] = await tx.select({ id: storeOrder.id, uid: storeOrder.uid, orderId: storeOrder.orderId,
    total: storeOrder.totalNum, supplierId: storeOrder.supplierId }).from(storeOrder).where(and(scope,
    eq(storeOrder.divisionId, 0), eq(storeOrder.divisionAgentId, 0), eq(storeOrder.divisionStaffId, 0),
    eq(storeOrder.paid, 1), inArray(storeOrder.deliveryType, ['', 'express'])));
  if (!row || !/^[a-zA-Z0-9_-]{1,32}$/u.test(row.orderId) || row.orderId === '0') throw missing();
  // The shared core can reject an existing application before its callback.
  // Reject ambiguous ownership before that lookup and again under the order lock.
  await excludeDelegatedOrders(tx, [id], assigned, missing);
  if (domain === 'platform') await verifySelfOperatedOrderContents(tx, row, missing);
  else await activeSupplierParcelVersion(tx, row, locked);
  return row;
}

// Use the same locked, non-materializing preparation as /refund/creation/quote.
// The review set is concrete, but the subsequent remaining-mode intent has no
// explicit line selectors. Neither a request key nor a reservation is issued here.
export async function legacyRefundForm(container: Container, env: Env, principal: AdminRefundDecisionActor,
  orderId: number, domain: RefundFormDomain) {
  if (!Object.hasOwn(container.db, '$client')) throw Error('Refund form requires a root database client');
  const actor = Object.freeze({ ...principal }), id = refundCreationId(orderId);
  const assigned = env.ADMIN_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined || env.MANAGER_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined;
  return withTx(container, async tx => {
    await limitAdminRefundQuoteTransaction(tx);
    await authorize(tx, actor, domain);
    const candidate = await target(tx, id, domain, assigned, false);
    const preview = await quoteOrderRefundApplication(createContainerFromDb(tx), {
      uid: candidate.uid, orderId: candidate.orderId, applyType: 4, privilegedActor: 'admin',
      resolveRefundTimeDays: lockAdminRefundWindow,
      authorizeApplication: async (locked, order) => {
        if (order.id !== id || order.supplierId !== candidate.supplierId) throw missing();
        await authorize(locked, actor, domain);
        await lockAdminRefundQuoteCarts(locked, id, []);
        await target(locked, id, domain, assigned, true);
      },
    }, 0);
    const o = preview.order;
    const review = adminRefundCreationReview({ id: o.id, orderId: o.orderId, uid: o.uid, storeId: o.storeId,
      supplierId: o.supplierId, payPrice: o.payPrice, totalNum: o.totalNum, status: o.status, refundPrice: o.refundPrice, payType: o.payType });
    const quote = { version: ADMIN_REFUND_CREATION_QUOTE_VERSION, review, mode: 'remaining' as const, items: preview.items,
      quotedPrice: preview.quotedPrice, refundNum: preview.refundNum, refundTimeDays: preview.refundTimeDays,
      receivedAt: preview.receivedAt, quoteFingerprint: await adminRefundQuoteFingerprint(preview) };
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return {
      action: '/adminapi/refund/creation/create', method: 'POST', order_id: id, order_no: o.orderId,
      supplier_id: o.supplierId, refund_price: quote.quotedPrice, refund_num: quote.refundNum, quote,
      headers: { 'X-Refund-Operation-Scope': 'v1:admin:' + actor.id }, requires_idempotency_key: true,
      defaults: { version: ADMIN_REFUND_CREATION_VERSION, review, mode: quote.mode, items: [],
        quotedPrice: quote.quotedPrice, quoteFingerprint: quote.quoteFingerprint },
      fields: [
        { field: 'refundPrice', type: 'input', title: '申请退款金额', required: true, value: quote.quotedPrice, max: quote.quotedPrice },
        { field: 'reason', type: 'textarea', title: '退款原因', required: true, maxlength: 255 },
      ],
    };
  }).catch(adminAuthorityWriteError);
}
