import { createHmac } from 'node:crypto';
import { and, eq, or, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import { createContainerFromDb, type Container, type DbClient } from '@/lib/di';
import { storeOrder as order, storeOrderCartInfo as cart, storeOrderRefund as refund, storeOrderRefundPayment as payment,
  storeOrderOutbox as outbox, storeOrderStatus as history } from '@/models/schema';
import { decimalToCents } from '@/services/order/OrderBrokerageService';
import { readRefundQuantityReservation, refundClaimCartKey } from '@/services/order/RefundQuantityReservation';
import { orderRefundRefusedNoticeEventKey, readRefundRefusalNoticePayloadTx } from '@/services/order/OrderNotificationOutboxService';
import { StoreOrderRefundService } from '@/services/order/StoreOrderRefundService';
import { normalizeOutRequestKey, outRequestHash } from '@/services/out/OutIdempotency';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';
import { adminRefundDecisionScope } from './AdminRefundDecisionService';
import { appendAdminRefundOperation, checkAdminRefundOperation } from './AdminRefundOperationLedger';
import { selfOperatedOrderScope, verifySelfOperatedOrderContents, excludeDelegatedOrders } from './AdminSelfOperatedOrderScope';

const grant = 'order_refusal.manage';
const invalid = () => new ValidateException('请核对拒绝原因和售后申请');
const conflict = () => new HttpApiException('订单、申请或预占数量已变化，请重新核对', 409, 409);
function authorize(actor: AdminAuthorityLiveActor) {
  if (actor.divisionId !== 0 || (actor.level !== 0 && (!actor.keys.has('refund.manage') || !hasAdminPermission(actor.keys, 'order.view'))))
    throw new AuthException('无权拒绝平台自营订单售后', ApiErrorCode.ERR_AUTH);
}

// Hash non-editable fields in SQL. The form never includes customer contact, notes, images or cart details.
async function source(tx: DbClient, id: number, env: Env, lockCarts = false) {
  const [o] = await tx.select({ id: order.id, uid: order.uid, no: order.orderId, pay: order.payPrice, quantity: order.totalNum,
    status: order.refundStatus, type: order.refundType, version: sql<string>`xmin::text`,
    fixed: sql<string>`encode(sha256(convert_to((to_jsonb(${order})-'refund_status'-'refund_type')::text,'UTF8')),'hex')`,
  }).from(order).where(and(selfOperatedOrderScope([id]), eq(order.divisionId, 0),
    eq(order.paid, 1), eq(order.refundPrice, '0.00')));
  if (!o || o.uid < 1 || o.quantity < 1 || !/^[\w-]{1,32}$/u.test(o.no) || o.no === '0')
    throw new NotFoundException('自营订单不存在');
  const rows = await tx.select({ id: refund.id, no: refund.orderId, uid: refund.uid, store: refund.storeId, supplier: refund.supplierId,
    apply: refund.applyType, amount: refund.refundPrice, quantity: refund.refundNum, refunded: refund.refundedPrice,
    type: refund.refundType, reason: refund.refuseReason, time: refund.refundedTime, canceled: refund.isCancel, deleted: refund.isDel,
    cartInfo: sql<string | null>`CASE WHEN octet_length(${refund.cartInfo}) <= 65536 THEN ${refund.cartInfo} END`,
    version: sql<string>`xmin::text`,
    fixed: sql<string>`encode(sha256(convert_to((to_jsonb(${refund})-'refund_type'-'refuse_reason'-'refunded_time')::text,'UTF8')),'hex')`,
  }).from(refund).where(eq(refund.storeOrderId, id)).limit(2);
  const r = rows[0];
  if (!r) throw new NotFoundException('未找到售后申请');
  if (rows.length !== 1 || r.id < 1 || !/^[\w-]{1,50}$/u.test(r.no) || r.uid !== o.uid || r.store !== 0 || r.supplier !== 0
    || r.canceled || r.deleted || ![1, 2, 3].includes(r.apply) || r.refunded !== '0.00' || r.quantity < 1 || r.quantity > o.quantity
    || decimalToCents(r.amount) <= 0 || decimalToCents(r.amount) > decimalToCents(o.pay) || !r.cartInfo) throw conflict();
  if ((await tx.select({ id: payment.refundId }).from(payment)
      .where(or(eq(payment.refundId, r.id), eq(payment.storeOrderId, id))).limit(1)).length) throw conflict();

  const query = tx.select({ id: cart.id, uid: cart.uid, key: cart.cartId, total: cart.cartNum, held: cart.refundNum,
    split: cart.splitStatus, productType: cart.productType, version: sql<string>`xmin::text`,
    fixed: sql<string>`encode(sha256(convert_to((to_jsonb(${cart})-'refund_num')::text,'UTF8')),'hex')`,
  }).from(cart).where(eq(cart.oid, id)).orderBy(cart.id).limit(201);
  const carts = await (lockCarts ? query.for('update', { noWait: true }) : query);
  if (carts.length > 200 || carts.some(c => c.id < 1 || c.uid !== o.uid || c.total < 1 || c.split || c.productType)
    || carts.reduce((n, c) => n + c.total, 0) !== o.quantity) throw conflict();
  await excludeDelegatedOrders(tx, [id], env.ADMIN_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined
    || env.MANAGER_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined, conflict);
  await verifySelfOperatedOrderContents(tx, { id, uid: o.uid, total: o.quantity }, conflict);
  return { o, r, carts };
}
type Source = Awaited<ReturnType<typeof source>>;

async function review(tx: DbClient, id: number, actor: AdminAuthorityActor, env: Env, locked = false) {
  const { o, r, carts } = await source(tx, id, env, locked);
  if (r.type !== 0 || r.reason || r.time || ![0, 1].includes(o.status) || ![0, 1, 2].includes(o.type)) throw conflict();
  const claim = readRefundQuantityReservation({ storeOrderId: o.id, uid: o.uid, refundNum: r.quantity, cartInfo: r.cartInfo });
  if (claim) {
    if (claim.items.some(item => item.beforeRefundNum !== 0 || !carts.some(c => c.id === item.rowId && c.key === refundClaimCartKey(item)
      && c.total === item.totalNum && c.held === item.cartNum))) throw conflict();
  } else {
    // Only an unambiguous, pre-reservation application with explicit quantities can use the old selector.
    let items: unknown;
    try { items = JSON.parse(r.cartInfo!).cartIds; } catch { throw conflict(); }
    if (!Array.isArray(items) || !items.length || items.length > carts.length) throw conflict();
    const seen = new Set<number>();
    let count = 0;
    for (const item of items) {
      if (!item || !Number.isSafeInteger(item.cartId) || item.cartId < 1 || !Number.isInteger(item.cartNum) || item.cartNum < 1)
        throw conflict();
      const match = carts.filter(c => c.id === item.cartId || Number(c.key) === item.cartId);
      if (match.length !== 1 || seen.has(match[0].id) || match[0].total < item.cartNum) throw conflict();
      seen.add(match[0].id);
      count += item.cartNum;
    }
    if (count !== r.quantity) throw conflict();
  }
  if (carts.some(c => c.held < 0) || carts.reduce((n, c) => n + c.held, 0) !== (claim ? r.quantity : 0)) throw conflict();
  const eventKey = orderRefundRefusedNoticeEventKey(r.id);
  if ((await tx.select({ id: outbox.id }).from(outbox).where(eq(outbox.eventKey, eventKey)).limit(1)).length
    || (await refusedHistory(tx, id)).length) throw conflict();
  const revision = createHmac('sha256', env.APP_KEY).update(JSON.stringify(['admin.order.refusal.v1', actor.id, actor.authVersion,
    actor.expiresAt, o, r, carts])).digest('hex');
  return { o, r, carts, revision };
}

function refusedHistory(tx: DbClient, id: number) {
  return tx.select({ reason: history.changeMessage, time: history.changeTime }).from(history)
    .where(and(eq(history.oid, id), eq(history.changeType, 'refund_n'))).limit(2);
}

export function refusalForm(container: Container, actor: AdminAuthorityActor, env: Env, id: number) {
  return adminReadSnapshot(container, async ({ db }) => {
    authorize(await loadAdminAuthorityReadActor(db, actor, grant));
    const { o, r, revision } = await review(db, id, actor, env);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return { action: '/adminapi/order/no_refund/' + id, method: 'PUT', order_id: id, order_no: o.no, refund_id: r.id,
      refund_no: r.no, refund_price: r.amount, refund_num: r.quantity, apply_type: r.apply, revision,
      fields: [{ field: 'refuse_reason', type: 'textarea', title: '拒绝原因', required: true, maxlength: 240 }] };
  });
}

async function verifyEffects(tx: DbClient, before: Source, reason: string, env: Env) {
  const { o, r, carts } = await source(tx, before.o.id, env);
  const logs = await refusedHistory(tx, o.id);
  if (o.fixed !== before.o.fixed || o.status !== 0 || o.type !== 3 || r.fixed !== before.r.fixed || r.type !== 3
    || r.reason !== reason || r.time <= 0 || logs.length !== 1 || logs[0].reason !== '管理员拒绝退款：' + reason
    || logs[0].time !== r.time || carts.length !== before.carts.length
    || carts.some((c, index) => c.fixed !== before.carts[index].fixed || c.held !== 0)) throw conflict();
  await readRefundRefusalNoticePayloadTx(tx, orderRefundRefusedNoticeEventKey(r.id), {
    orderId: o.id, orderNo: o.no, refundId: r.id, userId: o.uid, payPrice: o.pay,
  });
}

export async function refuseByOrder(container: Container, actor: AdminAuthorityActor, env: Env, id: number,
  requestId: string | undefined, body: Record<string, unknown>) {
  const { refund_id: refundId, refuse_reason: reason, revision } = body;
  if (Object.keys(body).length !== 3 || typeof refundId !== 'number' || !Number.isInteger(refundId) || refundId < 1
    || refundId > 2147483647 || typeof revision !== 'string' || !/^[a-f0-9]{64}$/u.test(revision)
    || typeof reason !== 'string' || !reason || reason !== reason.trim() || reason.length > 240 || /[\p{Cc}\p{Cf}\p{Cs}<>]/u.test(reason))
    throw invalid();
  const operation = { action: 'refuse' as const, adminId: actor.id, requestKey: normalizeOutRequestKey(requestId), refundId,
    requestHash: await outRequestHash(['admin.order.refusal.v1', id, refundId, reason, revision]) };
  return withAdminAuthorityWriteTx(container, actor, grant, async (tx, live) => {
    authorize(live);
    const prior = await checkAdminRefundOperation(tx, operation);
    if (prior) {
      if (prior.outcome !== 'refused') throw conflict();
      await assertAdminLegacyProductReadDeadline(tx, actor);
      return { order_id: id, refund_id: refundId, outcome: prior.outcome, replayed: true };
    }
    const before = await review(tx, id, actor, env);
    const { o, r } = before;
    if (r.id !== refundId || before.revision !== revision) throw conflict();
    const scope = adminRefundDecisionScope({ uid: o.uid, storeOrderId: id, storeId: 0, supplierId: 0, orderId: r.no, refundPrice: r.amount },
      { applyType: r.apply, refundType: r.type, received: false }, 'refuse', actor);
    const validate = scope.authorizeLockedDecision!;
    scope.authorizeLockedDecision = async (locked, application, original) => {
      await validate(locked, application, original);
      if ((await review(locked, id, actor, env, true)).revision !== revision) throw conflict();
    };
    // Refusal is SQL-only. The nested savepoint includes release, order history and notice outbox.
    await new StoreOrderRefundService(createContainerFromDb(tx), env).refuseRefund(refundId, reason, scope);
    await appendAdminRefundOperation(tx, operation, 'refused');
    await recordLegacyMutation(tx, { adminId: actor.id, path: '/order/no_refund/' + id, method: 'PUT',
      type: 'legacy_order_refusal', action: 'refuse:' + refundId + ':' + operation.requestKey, page: '平台订单售后拒绝' });
    await verifyEffects(tx, before, reason, env);
    if ((await checkAdminRefundOperation(tx, operation))?.outcome !== 'refused') throw conflict();
    authorize(await loadAdminAuthorityLiveActor(tx, actor, grant));
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return { order_id: id, refund_id: refundId, outcome: 'refused', replayed: false };
  });
}
