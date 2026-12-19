import { createHmac } from 'node:crypto';
import { and, eq, or, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { DbClient } from '@/lib/di';
import { storeOrder as order, storeOrderCartInfo as cart, storeOrderRefund as refund, storeOrderRefundPayment as payment,
  storeOrderOutbox as outbox, storeOrderStatus as history } from '@/models/schema';
import { decimalToCents } from '@/services/order/OrderBrokerageService';
import { readRefundQuantityReservation, refundClaimCartKey } from '@/services/order/RefundQuantityReservation';
import { orderRefundRefusedNoticeEventKey, readRefundRefusalNoticePayloadTx } from '@/services/order/OrderNotificationOutboxService';
import { HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { selfOperatedOrderScope, verifySelfOperatedOrderContents, excludeDelegatedOrders } from '../admin/AdminSelfOperatedOrderScope';
import { activeSupplierParcelVersion, independentSupplierParcel } from '../admin/AdminSupplierTrackingScope';

type Actor = { id: number; authVersion: string; expiresAt: number };
type RefusalDomain = 'platform' | 'supplier' | { supplierId: number };
const salts = { platform: 'admin.order.refusal.v1', supplier: 'admin.supplier.order.refusal.v1' };
const invalid = () => new ValidateException('请核对拒绝原因和售后申请');
export const refusalConflict = () => new HttpApiException('订单、申请或预占数量已变化，请重新核对', 409, 409);

// Hash non-editable fields in SQL. The form never includes customer contact, notes, images or cart details.
async function source(tx: DbClient, id: number, env: Env, domain: RefusalDomain, lockCarts = false) {
  const target = domain !== 'platform'
    ? and(independentSupplierParcel(id), typeof domain === 'object' ? eq(order.supplierId, domain.supplierId) : undefined,
        eq(order.divisionAgentId, 0), eq(order.divisionStaffId, 0),
        or(eq(order.deliveryType, ''), eq(order.deliveryType, 'express')))
    : selfOperatedOrderScope([id]);
  const [row] = await tx.select({ id: order.id, supplierId: order.supplierId, uid: order.uid, no: order.orderId, pay: order.payPrice, quantity: order.totalNum,
    status: order.refundStatus, type: order.refundType, version: sql<string>`xmin::text`,
    fixed: sql<string>`encode(sha256(convert_to((to_jsonb(${order})-'refund_status'-'refund_type')::text,'UTF8')),'hex')`,
  }).from(order).where(and(target, eq(order.divisionId, 0),
    eq(order.paid, 1), eq(order.refundPrice, '0.00')));
  if (!row) throw new NotFoundException('订单不存在');
  const { supplierId, ...o } = row;
  if (o.uid < 1 || o.quantity < 1 || !/^[\w-]{1,32}$/u.test(o.no) || o.no === '0')
    throw new NotFoundException('订单不存在');
  const rows = await tx.select({ id: refund.id, no: refund.orderId, uid: refund.uid, store: refund.storeId, supplier: refund.supplierId,
    apply: refund.applyType, amount: refund.refundPrice, quantity: refund.refundNum, refunded: refund.refundedPrice,
    type: refund.refundType, reason: refund.refuseReason, time: refund.refundedTime, canceled: refund.isCancel, deleted: refund.isDel,
    cartInfo: sql<string | null>`CASE WHEN octet_length(${refund.cartInfo}) <= 65536 THEN ${refund.cartInfo} END`,
    version: sql<string>`xmin::text`,
    fixed: sql<string>`encode(sha256(convert_to((to_jsonb(${refund})-'refund_type'-'refuse_reason'-'refunded_time')::text,'UTF8')),'hex')`,
  }).from(refund).where(eq(refund.storeOrderId, id)).limit(2);
  const r = rows[0];
  if (!r) throw new NotFoundException('未找到售后申请');
  if (rows.length !== 1 || r.id < 1 || !/^[\w-]{1,50}$/u.test(r.no) || r.uid !== o.uid || r.store !== 0 || r.supplier !== supplierId
    || r.canceled || r.deleted || ![1, 2, 3].includes(r.apply) || r.refunded !== '0.00' || r.quantity < 1 || r.quantity > o.quantity
    || decimalToCents(r.amount) <= 0 || decimalToCents(r.amount) > decimalToCents(o.pay) || !r.cartInfo) throw refusalConflict();
  if ((await tx.select({ id: payment.refundId }).from(payment)
      .where(or(eq(payment.refundId, r.id), eq(payment.storeOrderId, id))).limit(1)).length) throw refusalConflict();

  const query = tx.select({ id: cart.id, uid: cart.uid, key: cart.cartId, total: cart.cartNum, held: cart.refundNum,
    split: cart.splitStatus, productType: cart.productType, version: sql<string>`xmin::text`,
    fixed: sql<string>`encode(sha256(convert_to((to_jsonb(${cart})-'refund_num')::text,'UTF8')),'hex')`,
  }).from(cart).where(eq(cart.oid, id)).orderBy(cart.id).limit(201);
  const carts = await (lockCarts ? query.for('update', { noWait: true }) : query);
  if (carts.length > 200 || carts.some(c => c.id < 1 || c.uid !== o.uid || c.total < 1 || c.split || c.productType)
    || carts.reduce((n, c) => n + c.total, 0) !== o.quantity) throw refusalConflict();
  await excludeDelegatedOrders(tx, [id], env.ADMIN_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined
    || env.MANAGER_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined, refusalConflict);
  const parcel = { id, uid: o.uid, total: o.quantity, supplierId };
  const owner = domain !== 'platform' ? await activeSupplierParcelVersion(tx, parcel, lockCarts) : null;
  if (domain === 'platform') await verifySelfOperatedOrderContents(tx, parcel, refusalConflict);
  return { o, r, carts, owner, domain };
}
type Source = Awaited<ReturnType<typeof source>>;

async function checkApplication(tx: DbClient, { o, r, carts, domain }: Source) {
  const claim = readRefundQuantityReservation({ storeOrderId: o.id, uid: o.uid, refundNum: r.quantity, cartInfo: r.cartInfo });
  if (domain !== 'platform' && !claim) throw refusalConflict();
  if (claim) {
    if (claim.items.some(item => item.beforeRefundNum !== 0 || !carts.some(c => c.id === item.rowId && c.key === refundClaimCartKey(item)
      && c.total === item.totalNum && c.held === item.cartNum))) throw refusalConflict();
  } else {
    // Only an unambiguous, pre-reservation application with explicit quantities can use the old selector.
    let items: unknown;
    try { items = JSON.parse(r.cartInfo!).cartIds; } catch { throw refusalConflict(); }
    if (!Array.isArray(items) || !items.length || items.length > carts.length) throw refusalConflict();
    const seen = new Set<number>();
    let count = 0;
    for (const item of items) {
      if (!item || !Number.isSafeInteger(item.cartId) || item.cartId < 1 || !Number.isInteger(item.cartNum) || item.cartNum < 1)
        throw refusalConflict();
      const match = carts.filter(c => c.id === item.cartId || Number(c.key) === item.cartId);
      if (match.length !== 1 || seen.has(match[0].id) || match[0].total < item.cartNum) throw refusalConflict();
      seen.add(match[0].id);
      count += item.cartNum;
    }
    if (count !== r.quantity) throw refusalConflict();
  }
  if (carts.some(c => c.held < 0) || carts.reduce((n, c) => n + c.held, 0) !== (claim ? r.quantity : 0)) throw refusalConflict();
  const eventKey = orderRefundRefusedNoticeEventKey(r.id);
  if ((await tx.select({ id: outbox.id }).from(outbox).where(eq(outbox.eventKey, eventKey)).limit(1)).length
    || (await refusedHistory(tx, o.id)).length) throw refusalConflict();
}

// A review starts with the application primary key. Never retry it as an order
// id, even when both sequences contain that number.
export async function reviewRefundApplication(tx: DbClient, refundId: number, env: Env, domain: 'platform' | 'supplier',
  actor: Actor, locked = false) {
  const [row] = await tx.select({ id: refund.storeOrderId }).from(refund).where(and(eq(refund.id, refundId),
    eq(refund.storeId, 0), eq(refund.isDel, 0), eq(refund.isCancel, 0),
    domain === 'platform' ? eq(refund.supplierId, 0) : sql`${refund.supplierId}>0`));
  if (!row || row.id <= 0) throw new NotFoundException('未找到售后申请');
  const state = await source(tx, row.id, env, domain, locked);
  const { o, r } = state;
  if (r.id !== refundId || r.reason || r.time || r.no === '0') throw refusalConflict();
  const initial = [0, 1, 2].includes(r.type);
  // Approval marks the order as awaiting a return. Customer shipping updates
  // the application alone, leaving the order at type 4.
  if (initial ? ![0, 1].includes(o.status) || ![0, 1, 2].includes(o.type)
    : o.status !== 1 || o.type !== 4 || !(r.apply === 2 && r.type === 5 || r.apply === 3 && [4, 5].includes(r.type)))
    throw refusalConflict();
  await checkApplication(tx, state);
  if (!env.APP_KEY) throw new HttpApiException('审批版本暂不可用', 503, 503);
  const revision = createHmac('sha256', env.APP_KEY).update(JSON.stringify([
    'admin.refund.review.v1', domain, actor.id, actor.authVersion, actor.expiresAt, state,
  ])).digest('hex');
  return { tag: '"' + revision + '"', orderNo: o.no, quantity: r.quantity,
    review: { uid: r.uid, storeOrderId: o.id, storeId: r.store, supplierId: r.supplier, orderId: r.no, refundPrice: r.amount },
    action: initial && r.apply !== 1 ? 'return' as const : 'refund' as const,
    needsReceipt: !initial, decision: { applyType: r.apply, refundType: r.type, received: false } };
}

export async function reviewOrderRefusal(tx: DbClient, id: number, actor: Actor, env: Env, domain: RefusalDomain, locked = false) {
  const state = await source(tx, id, env, domain, locked);
  const { o, r, carts, owner } = state;
  if (r.type !== 0 || r.reason || r.time || ![0, 1].includes(o.status) || ![0, 1, 2].includes(o.type)) throw refusalConflict();
  await checkApplication(tx, state);
  const salt = typeof domain === 'object' ? 'supplier.order.refusal.v1/' + domain.supplierId : salts[domain];
  const revision = createHmac('sha256', env.APP_KEY).update(JSON.stringify([salt, actor.id, actor.authVersion,
    actor.expiresAt, o, r, carts, ...(owner === null ? [] : [owner])])).digest('hex');
  return { o, r, carts, revision, owner, domain };
}

function refusedHistory(tx: DbClient, id: number) {
  return tx.select({ reason: history.changeMessage, time: history.changeTime }).from(history)
    .where(and(eq(history.oid, id), eq(history.changeType, 'refund_n'))).limit(2);
}

export async function verifyOrderRefusal(tx: DbClient, before: Source, reason: string, env: Env) {
  const { o, r, carts, owner } = await source(tx, before.o.id, env, before.domain);
  if (owner !== before.owner) throw refusalConflict();
  const logs = await refusedHistory(tx, o.id);
  if (o.fixed !== before.o.fixed || o.status !== 0 || o.type !== 3 || r.fixed !== before.r.fixed || r.type !== 3
    || r.reason !== reason || r.time <= 0 || logs.length !== 1 || logs[0].reason !== '管理员拒绝退款：' + reason
    || logs[0].time !== r.time || carts.length !== before.carts.length
    || carts.some((c, index) => c.fixed !== before.carts[index].fixed || c.held !== 0)) throw refusalConflict();
  await readRefundRefusalNoticePayloadTx(tx, orderRefundRefusedNoticeEventKey(r.id), {
    orderId: o.id, orderNo: o.no, refundId: r.id, userId: o.uid, payPrice: o.pay,
  });
}

export function refusalDecision(body: Record<string, unknown>) {
  const { refund_id: refundId, refuse_reason: reason, revision } = body;
  if (Object.keys(body).length !== 3 || typeof refundId !== 'number' || !Number.isInteger(refundId) || refundId < 1
    || refundId > 2147483647 || typeof revision !== 'string' || !/^[a-f0-9]{64}$/u.test(revision)
    || typeof reason !== 'string' || !reason || reason !== reason.trim() || reason.length > 240 || /[\p{Cc}\p{Cf}\p{Cs}<>]/u.test(reason))
    throw invalid();
  return { refundId, reason, revision };
}
