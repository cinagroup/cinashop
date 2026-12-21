import { createHmac, timingSafeEqual } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import type { Env } from '@/env';
import { createContainerFromDb, withTx, type Container, type DbClient } from '@/lib/di';
import { storeOrder, systemAdmin } from '@/models/schema';
import { quoteOrderRefundApplication } from '@/services/order/StoreOrderRefundService';
import { ApiErrorCode, AuthException, NotFoundException, HttpApiException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { AdminPermissionService, hasAdminPermission } from './AdminPermissionService';
import { ADMIN_REFUND_CREATION_VERSION, ADMIN_REFUND_CREATION_QUOTE_VERSION, adminRefundCreationReview,
  refundCreationId, parseAdminRefundCreation, parseAdminRefundCreationQuote, type AdminRefundCreationInput } from './AdminRefundCreationProtocol';
import { executeAdminProactiveRefund } from './AdminRefundCreationService';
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
async function authorize(tx: DbClient, actor: AdminRefundDecisionActor, domain: RefundFormDomain, selected = false) {
  await authorizeAdminRefundActor(tx, actor);
  const [admin] = await tx.select({ level: systemAdmin.level, roles: systemAdmin.roles }).from(systemAdmin)
    .where(and(eq(systemAdmin.id, actor.id), eq(systemAdmin.relationId, 0), eq(systemAdmin.divisionId, 0)));
  if (!admin || admin.level < 0 || admin.level > 9) throw denied();
  if (admin.level === 0) return;
  const { keys } = await new AdminPermissionService(createContainerFromDb(tx)).resolveRoleAssignment(admin.roles, true);
  if (selected && (!keys.has('order_item_refund.manage') || !keys.has('order_refund_submit.manage'))) throw denied();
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

function version(env: Env, actor: AdminRefundDecisionActor, domain: RefundFormDomain,
  body: Pick<AdminRefundCreationInput, 'review' | 'quotedPrice' | 'quoteFingerprint'>, items?: AdminRefundCreationInput['items']) {
  if (!env.APP_KEY) throw new HttpApiException('退款确认版本暂不可用', 503, 503);
  // The shared source fingerprint covers the whole order. Bind the exact
  // quantities separately, including when two different selections cost the same.
  const scope = items ? ['legacy.proactive.items.v1', items] : ['legacy.proactive.remaining.v1'];
  return '"' + createHmac('sha256', env.APP_KEY).update(JSON.stringify([...scope,
    domain, actor.id, actor.authVersion, actor.expiresAt, body.review, body.quotedPrice, body.quoteFingerprint,
  ])).digest('hex') + '"';
}

// Use the same locked, non-materializing preparation as /refund/creation/quote.
// Only the separate selected-items POST can supply selectors. Neither quote
// issues a request key, reserves items or authorizes an unconfirmed payout.
export async function legacyRefundForm(container: Container, env: Env, principal: AdminRefundDecisionActor,
  orderId: number, domain: RefundFormDomain, selection?: unknown) {
  if (!Object.hasOwn(container.db, '$client')) throw Error('Refund form requires a root database client');
  const actor = Object.freeze({ ...principal }), id = refundCreationId(orderId);
  const requested = selection === undefined ? null : parseAdminRefundCreationQuote(selection);
  if (requested && (domain !== 'platform' || requested.mode !== 'items' || requested.orderId !== id))
    throw new ValidateException('请明确选择自营订单商品和数量');
  const items = requested?.items;
  const assigned = env.ADMIN_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined || env.MANAGER_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined;
  return withTx(container, async tx => {
    await limitAdminRefundQuoteTransaction(tx);
    await authorize(tx, actor, domain, !!items);
    const candidate = await target(tx, id, domain, assigned, false);
    const preview = await quoteOrderRefundApplication(createContainerFromDb(tx), {
      uid: candidate.uid, orderId: candidate.orderId, applyType: 4, privilegedActor: 'admin',
      ...(items ? { cartSelections: items.map(item => ({ ...item })) } : {}),
      resolveRefundTimeDays: lockAdminRefundWindow,
      authorizeApplication: async (locked, order) => {
        if (order.id !== id || order.supplierId !== candidate.supplierId) throw missing();
        await authorize(locked, actor, domain, !!items);
        await lockAdminRefundQuoteCarts(locked, id, items ?? []);
        await target(locked, id, domain, assigned, true);
      },
    }, 0);
    if (items && (preview.items.length !== items.length || items.some(item =>
      !preview.items.some(line => line.cartId === item.cartId && line.cartNum === item.cartNum))))
      throw new ValidateException('退款商品或件数已变化');
    const o = preview.order;
    const review = adminRefundCreationReview({ id: o.id, orderId: o.orderId, uid: o.uid, storeId: o.storeId,
      supplierId: o.supplierId, payPrice: o.payPrice, totalNum: o.totalNum, status: o.status, refundPrice: o.refundPrice, payType: o.payType });
    const quote = { version: ADMIN_REFUND_CREATION_QUOTE_VERSION, review, mode: items ? 'items' as const : 'remaining' as const, items: preview.items,
      quotedPrice: preview.quotedPrice, refundNum: preview.refundNum, refundTimeDays: preview.refundTimeDays,
      receivedAt: preview.receivedAt, quoteFingerprint: await adminRefundQuoteFingerprint(preview) };
    await assertAdminLegacyProductReadDeadline(tx, actor);
    const action = items ? '/adminapi/order/open/refund/' + id
      : '/adminapi/' + (domain === 'platform' ? '' : 'supplier/') + 'order/refund/' + id;
    return {
      action: items ? action : '/adminapi/refund/creation/create', method: 'POST', order_id: id, order_no: o.orderId,
      return_funds: { method: items ? 'POST' : 'PUT', action,
        if_match: version(env, actor, domain, quote, items), requires_confirmation: true },
      supplier_id: o.supplierId, refund_price: quote.quotedPrice, refund_num: quote.refundNum, quote,
      headers: { 'X-Refund-Operation-Scope': 'v1:admin:' + actor.id }, requires_idempotency_key: true,
      defaults: { version: ADMIN_REFUND_CREATION_VERSION, review, mode: quote.mode, items: items ?? [],
        quotedPrice: quote.quotedPrice, quoteFingerprint: quote.quoteFingerprint },
      fields: [
        { field: 'refundPrice', type: 'input', title: '申请退款金额', required: true, value: quote.quotedPrice, max: quote.quotedPrice },
        { field: 'reason', type: 'textarea', title: '退款原因', required: true, maxlength: 255 },
      ],
    };
  }).catch(adminAuthorityWriteError);
}

// A PUT explicitly confirms both stages. The pre-existing POST form default
// only creates an application. Keep creation and payment in separate commits.
export async function submitLegacyRefund(container: Container, env: Env, actor: AdminRefundDecisionActor,
  id: number, domain: RefundFormDomain, key: string, tag: string, input: Record<string, unknown>,
  scope: 'remaining' | 'items' = 'remaining') {
  const { confirmed, ...intent } = input;
  if (confirmed !== true) throw new ValidateException('请确认主动退款');
  const body = parseAdminRefundCreation(intent), { review } = body;
  const selected = scope === 'items';
  if ((selected && domain !== 'platform') || body.mode !== scope || review.id !== id || review.storeId !== 0 ||
    (domain === 'supplier' ? review.supplierId <= 0 : review.supplierId !== 0))
    throw new ValidateException('退款范围或订单编号无效');
  const fresh = version(env, actor, domain, body, selected ? body.items : undefined);
  if (!/^"[a-f0-9]{64}"$/u.test(tag) || !timingSafeEqual(new TextEncoder().encode(tag), new TextEncoder().encode(fresh)))
    throw new HttpApiException('请使用当前会话的退款表单', 412, 412);
  const assigned = env.ADMIN_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined || env.MANAGER_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined;
  const grant = (domain === 'supplier' ? 'supplier_' : '') + 'order_refund_submit.manage';
  const verify = async (tx: DbClient) => {
    await authorize(tx, actor, domain, selected);
    const live = await loadAdminAuthorityLiveActor(tx, actor, grant);
    if (live.level !== 0 && !live.keys.has(grant)) throw denied();
    await assertAdminLegacyProductReadDeadline(tx, actor);
  };
  return executeAdminProactiveRefund(container, env, actor, key, body, {
    authorize: verify,
    async review(tx) {
      await verify(tx);
      await lockAdminRefundQuoteCarts(tx, id, body.items);
      const source = await target(tx, id, domain, assigned, true);
      if (source.uid !== review.uid || source.orderId !== review.orderId || source.supplierId !== review.supplierId
        || source.total !== review.totalNum) throw missing();
    },
  }).catch(adminAuthorityWriteError);
}
