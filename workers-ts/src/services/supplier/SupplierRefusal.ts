import { createHmac, timingSafeEqual } from 'node:crypto';
import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container, DbClient } from '@/lib/di';
import { storeOrder, storeOrderCartInfo, storeOrderRefund, storeOrderRefundPayment } from '@/models/schema';
import { readRefundQuantityReservation, refundClaimCartKey } from '@/services/order/RefundQuantityReservation';
import { StoreOrderRefundService } from '@/services/order/StoreOrderRefundService';
import { HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { supplierReadSnapshot } from './SupplierReadSupport';
import { assertSupplierVideoAuthority, type SupplierVideoActor } from './SupplierVideoAuthority';

type Refund = typeof storeOrderRefund.$inferSelect;
type Order = typeof storeOrder.$inferSelect;
const permissions = ['supplier.order.view', 'supplier.refund.manage'] as const;
const missing = () => new NotFoundException('售后申请不存在或不属于当前供应商');
const conflict = () => new HttpApiException('售后申请已变化或需人工核对，请刷新', 409, 409);

// Only a pending, ordinary refund-only application can transition here. A replay
// of that decision has the same original signed facts; the core checks the reason.
async function review(db: DbClient, env: Env, actor: SupplierVideoActor, refund: Refund, order: Order, write: boolean) {
  if (refund.supplierId !== actor.supplierId || order.supplierId !== actor.supplierId || refund.storeOrderId !== order.id
    || refund.uid !== order.uid || order.uid <= 0 || refund.storeId !== 0 || order.storeId !== 0
    || refund.isCancel || refund.isDel || order.isDel || order.isSystemDel) throw missing();
  const replay = write && refund.refundType === 3;
  if ((!replay && (refund.refundType !== 0 || refund.refundedTime !== 0 || refund.refuseReason !== ''))
    || refund.applyType !== 1 || refund.refundedPrice !== '0.00'
    || order.paid !== 1 || order.type !== 0 || order.pid !== 0 || order.supplierAllocationStatus !== 0
    || !order.orderId.trim() || !refund.orderId.trim() || !env.APP_KEY) throw conflict();
  // Old order lists and refund lists both submit row.id. Never reinterpret an
  // unrelated order in this tenant as a refund application with the same PK.
  const [collision] = await db.select({ id: storeOrder.id }).from(storeOrder).where(and(
    eq(storeOrder.id, refund.id), ne(storeOrder.id, order.id), eq(storeOrder.supplierId, actor.supplierId))).limit(1);
  const [other] = await db.select({ id: storeOrderRefund.id }).from(storeOrderRefund).where(and(
    eq(storeOrderRefund.storeOrderId, order.id), ne(storeOrderRefund.id, refund.id), eq(storeOrderRefund.isDel, 0),
    eq(storeOrderRefund.isCancel, 0), inArray(storeOrderRefund.refundType, [0, 1, 2, 4, 5]))).limit(1);
  const [payment] = await db.select({ id: storeOrderRefundPayment.id }).from(storeOrderRefundPayment)
    .where(eq(storeOrderRefundPayment.refundId, refund.id)).limit(1);
  if (collision || other || payment) throw conflict();
  const claim = readRefundQuantityReservation(refund);
  if (!claim || !claim.items.length) throw conflict();
  const query = db.select({ id: storeOrderCartInfo.id, uid: storeOrderCartInfo.uid, type: storeOrderCartInfo.type,
    relationId: storeOrderCartInfo.relationId, productId: storeOrderCartInfo.productId, cartId: storeOrderCartInfo.cartId,
    quantity: storeOrderCartInfo.cartNum, held: storeOrderCartInfo.refundNum, split: storeOrderCartInfo.splitStatus })
    .from(storeOrderCartInfo).where(eq(storeOrderCartInfo.oid, order.id)).orderBy(asc(storeOrderCartInfo.id)).limit(201);
  const rows = await (write ? query.for('update') : query);
  if (!rows.length || rows.length > 200 || rows.some(row => row.type !== 2 || row.relationId !== actor.supplierId
    || row.uid !== order.uid || row.productId <= 0 || row.quantity <= 0 || row.split !== 0)
    || rows.reduce((sum, row) => sum + row.quantity, 0) !== order.totalNum) throw conflict();
  for (const item of claim.items) {
    const row = rows.find(line => line.id === item.rowId);
    if (!row || row.cartId !== refundClaimCartKey(item) || row.quantity !== item.totalNum
      || (!replay && row.held !== item.beforeRefundNum + item.cartNum)) throw conflict();
  }
  const facts = [actor.id, actor.supplierId, actor.authVersion, actor.expiresAt, refund.id, refund.orderId, refund.addTime, refund.cartInfo,
    refund.refundPrice, refund.refundReason, refund.refundExplain, refund.refundImg, order.id, order.orderId, order.uid,
    order.payPrice, order.status, rows.map(row => [row.id, row.cartId, row.productId, row.quantity])];
  return createHmac('sha256', env.APP_KEY).update('supplier.refusal.v1\0').update(JSON.stringify(facts)).digest('hex');
}

export function refusalForm(container: Container, env: Env, actor: SupplierVideoActor, id: number) {
  return supplierReadSnapshot(container, async db => {
    await assertSupplierVideoAuthority(db, actor, permissions);
    const [target] = await db.select({ refund: storeOrderRefund, order: storeOrder }).from(storeOrderRefund)
      .innerJoin(storeOrder, eq(storeOrder.id, storeOrderRefund.storeOrderId)).where(and(eq(storeOrderRefund.id, id),
        eq(storeOrderRefund.supplierId, actor.supplierId), eq(storeOrder.supplierId, actor.supplierId))).limit(1);
    if (!target) throw missing();
    const revision = await review(db, env, actor, target.refund, target.order, false);
    await assertSupplierVideoAuthority(db, actor, permissions);
    return { title: '不退款原因', action: `/order/no_refund/${id}`, method: 'PUT', refund_id: id,
      order_id: target.order.orderId, refund_order_id: target.refund.orderId, revision,
      fields: [
        { field: 'order_id', label: '不退款单号', type: 'input', value: target.order.orderId, disabled: true },
        { field: 'refund_reason', label: '不退款原因', type: 'textarea', required: true, maxlength: 255 },
      ] };
  });
}

export async function submitRefusal(container: Container, env: Env, actor: SupplierVideoActor, id: number, input: unknown) {
  const body = input as Record<string, unknown>;
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 4
    || typeof body.order_id !== 'string' || typeof body.refund_order_id !== 'string'
    || typeof body.revision !== 'string' || !/^[a-f0-9]{64}$/.test(body.revision)
    || typeof body.refund_reason !== 'string' || !body.refund_reason.trim() || body.refund_reason.length > 255
    || /[\p{Cc}\p{Cs}]/u.test(body.refund_reason)) throw new ValidateException('请提交原表单版本、订单号、售后单号和有效的不退款原因');
  const { order_id, refund_order_id, revision } = body;
  await new StoreOrderRefundService(container, env).refuseRefund(id, body.refund_reason.trim(), {
    expectedSupplierId: actor.supplierId, expectedStoreId: 0, expectedRefundOrderId: refund_order_id,
    expectedRefundedAmountCents: 0, requirePaid: true, requireSystemVisible: true,
    authorizeBeforeRefundLock: async (db, preliminary) => {
      if (preliminary.supplierId !== actor.supplierId) throw missing();
      await db.execute(sql`SELECT set_config('lock_timeout', LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='lock_timeout'),0),2000)::text || 'ms',true)`);
      await db.execute(sql`LOCK TABLE ONLY public.system_admin, ONLY public.system_supplier, ONLY public.system_role, ONLY public.system_menus IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
      await assertSupplierVideoAuthority(db, actor, permissions);
    },
    authorizeLockedDecision: async (db, refund, order) => {
      const expected = await review(db, env, actor, refund, order, true);
      if (order.orderId !== order_id || !timingSafeEqual(new TextEncoder().encode(revision), new TextEncoder().encode(expected))) throw conflict();
      await assertSupplierVideoAuthority(db, actor, permissions);
    },
    recordLockedDecision: async db => { await assertSupplierVideoAuthority(db, actor, permissions); },
  }, { changeType: 'refund_n', changeMessage: `供应商${actor.supplierId}操作员${actor.id}拒绝售后申请${id}` }).catch(error => {
    let cause = error;
    for (let depth = 0; depth < 6 && cause && typeof cause === 'object'; depth++) {
      if (['55P03', '40P01', '40001'].includes(cause.code)) throw conflict();
      cause = cause.cause;
    }
    throw error;
  });
}