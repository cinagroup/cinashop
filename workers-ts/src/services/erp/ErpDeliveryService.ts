import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import { createContainerFromDb, withTx, type Container, type DbClient } from '@/lib/di';
import { BadRequestException, NotFoundException, ValidateException } from '@/utils/errors';
import { erpOperation, type ErpOperationScope } from '@/models/erp';
import { storeOrder as order, storeOrderCartInfo as cart, storeOrderOutbox as outbox,
  storeOrderStatus as history } from '@/models/schema';
import { verifySelfOperatedCartRows } from '@/services/admin/AdminSelfOperatedOrderScope';
import { dispatchInput } from '@/services/admin/AdminLegacyDispatchInput';
import { lockDispatchParcel, resolveDispatchChannel, verifyPendingParcel } from '@/services/admin/AdminLegacyDispatchScope';
import { orderDeliveryNoticeEventKey, ORDER_DELIVERY_NOTICE_EVENT } from '@/services/order/OrderNotificationOutboxService';
import { SupplierFulfillmentService } from '@/services/supplier/SupplierFulfillmentService';
import { erpConflict, erpDeadlines } from './ErpConnectionPolicy';
import type { ErpDeliverInput } from './ErpInput';
import { ErpOperationService, erpOperationDto, type ErpRuntimeSnapshot } from './ErpOperationService';
import { resolveErpOrderEvent } from './ErpOrderMapping';
import { erpParcelIdentities } from './ErpParcelIdentity';
import { parcelRows, pendingErpParcel } from './ErpPendingParcel';
import type { ErpObservedOrder } from './ErpProviderFacts';
import { erpCanonical, erpSha256 } from './ErpProtocol';

const conflict = () => erpConflict('ERP 整单发货范围或回执不一致');
const fresh = (observedAt: number) => {
  const age = Math.floor(Date.now() / 1000) - observedAt;
  if (age < 0 || age > 30) throw erpConflict('ERP 发货事实已过期，请重新查询');
};

// Only the intersection of callback, provider and local identities can ship.
// The generic order planner also supports selecting part of a payment tree.
// A whole-parcel callback must never fall through to another pending child.
async function parcelScope(tx: DbClient, snapshot: ErpRuntimeSnapshot, input: ErpDeliverInput,
  orders: ErpObservedOrder[]): Promise<{ scope: ErpOperationScope; source: string; lines: string } | undefined> {
  const provider = orders[0];
  if (orders.length !== 1 || provider.shopId !== snapshot.config.defaultShopId ||
    provider.status !== 'sent' || provider.items.length !== input.items.length ||
    provider.items.some(line => line.status !== 'sent' || !line.externalRowId ||
      !input.items.some(item => item.externalRowId === line.externalRowId &&
        item.code === line.code && item.quantity === line.quantity))) return;
  return pendingErpParcel(tx, snapshot, provider, 'delivery');
}

// Shipped orders leave the pending set. Reconstruct the original identities
// in one statement snapshot without re-locking the whole order catalogue.
// Receipt, evaluation, refund counters and notice progress can advance later.
async function verifyDeliveredParcel(tx: DbClient, input: ErpDeliverInput, receipt: typeof erpOperation.$inferSelect) {
  const { activeOrderId: id, customerUid: uid, cartRows } = receipt.scope ?? {};
  if (!id || id < 1 || !uid || uid < 1 || !cartRows?.length || cartRows.length !== input.items.length ||
    cartRows.length > 200) throw conflict();
  const notice = JSON.stringify({ orderId: id, orderNo: input.orderId, userId: uid, deliveryType: 'express',
    deliveryName: input.logisticsCompany, deliveryId: input.logisticsId });
  const rows = await tx.select({
    line: cart, total: order.totalNum, ids: order.cartId,
  }).from(order).innerJoin(cart, eq(cart.oid, order.id)).where(and(
    eq(order.id, id), eq(order.uid, uid), eq(order.pid, 0), eq(order.paid, 1), inArray(order.status, [1, 2, 3]),
    eq(order.storeId, 0), eq(order.supplierId, 0), eq(order.merId, 0), eq(order.supplierAllocationStatus, 2),
    eq(order.productType, 0), eq(order.type, 0), eq(order.shippingType, 1), eq(order.deliveryType, 'express'),
    eq(order.staffId, 0), eq(order.clerkId, 0), eq(order.deliveryUid, 0),
    eq(order.deliveryName, input.logisticsCompany), eq(order.deliveryCode, input.logisticsCode),
    eq(order.deliveryId, input.logisticsId), eq(order.erpId, input.providerOrderId),
    eq(order.orderId, input.orderId), eq(order.erpOrderId, input.orderId),
    sql`octet_length(${order.cartId}) <= 65536
      AND NOT EXISTS (SELECT 1 FROM ${cart} WHERE oid=${id}
        HAVING max(octet_length(cart_info))>65536 OR sum(octet_length(cart_info))>8388608)
      AND NOT EXISTS (SELECT 1 FROM ${order} other WHERE other.id <> ${id} AND
        (other.erp_id=${input.providerOrderId} OR other.erp_order_id=${input.orderId}
         OR other.order_id=${input.orderId} OR other.pid=${id}))
      AND NOT EXISTS (SELECT 1 FROM public.store_order_fulfillment_branch
        WHERE payment_order_id=${id} OR source_order_id=${id} OR child_order_id=${id})
      AND NOT EXISTS (SELECT 1 FROM ${erpOperation} WHERE kind='cancel'
        AND (scope->>'activeOrderId'=${String(id)} OR scope->>'rootOrderId'=${String(id)}))
      AND EXISTS (SELECT 1 FROM ${history} WHERE oid=${id}
        AND change_type IN ('delivery_goods','erp_delivery','erp_cancel_review')
        HAVING count(*)=2 AND count(*) FILTER (WHERE change_type='delivery_goods')=1
          AND count(*) FILTER (WHERE change_type='erp_delivery' AND change_message=${receipt.id})=1)
      AND EXISTS (SELECT 1 FROM ${outbox} WHERE event_key=${orderDeliveryNoticeEventKey(id)}
        AND aggregate_type='order' AND aggregate_id=${id} AND event_type=${ORDER_DELIVERY_NOTICE_EVENT}
        AND payload @> ${notice}::jsonb)`,
  )).orderBy(cart.id).limit(cartRows.length + 1);
  if (rows.length !== cartRows.length) throw conflict();
  const ids = rows[0].ids?.split(',') ?? [];
  if (ids.length !== rows.length) throw conflict();
  const cartIds = new Set(ids);
  const lines = new Set<string>();
  verifySelfOperatedCartRows({ id, uid, total: rows[0].total },
    rows.map(({ line }) => ({ ...line, orderProductType: 0, oversized: false })), conflict);
  const identities = await erpParcelIdentities(tx, rows.map(row => row.line));
  for (const [i, { line: row }] of rows.entries()) {
    const saved = cartRows[i];
    if (row.staffId || row.deliveryId || row.isGift || row.oldCartId ||
      !cartIds.delete(row.cartId) || row.id !== saved.id || row.cartNum !== saved.quantity) throw conflict();
    const { code, unique } = identities[i];
    if (lines.has(unique) || code !== saved.code || !input.items.some(item =>
      item.externalRowId === unique && item.code === code && item.quantity === row.cartNum)) throw conflict();
    lines.add(unique);
  }
  if (cartIds.size) throw conflict();
}

export async function deliverErpOrder(container: Container, env: Env, snapshot: ErpRuntimeSnapshot,
  input: ErpDeliverInput, orders: ErpObservedOrder[], observedAt: number, sourceTs: number, businessKey: string) {
  return withTx(container, async tx => {
    await erpDeadlines(tx);
    const scoped = createContainerFromDb(tx);
    const operations = new ErpOperationService(scoped, env);
    await operations.recheck(tx, snapshot);
    const plan = await parcelScope(tx, snapshot, input, orders);
    const scope = plan?.scope;
    fresh(observedAt);
    const event = await resolveErpOrderEvent(tx, snapshot, input, businessKey, { callback: input, provider: { orders } }, scope);
    const { facts } = event;
    const admission = await operations.claim(snapshot, 'deliver', event.key, input, sourceTs, scope ?? {}, facts);
    const receipt = admission.operation;
    if (scope && (receipt.connectionRevision !== snapshot.connection.revision ||
      receipt.capabilityVersion !== snapshot.connection.capabilityVersion ||
      receipt.credentialVersion !== snapshot.credential.version || receipt.scopeRevision !== snapshot.connection.scopeRevision))
      throw conflict();
    if (admission.replay) {
      const completed = receipt.state === 'business_committed';
      if (completed && ((scope && erpCanonical(receipt.scope) !== erpCanonical(scope)) ||
        !receipt.scope?.activeOrderId || receipt.scope.activeOrderId !== receipt.scope.rootOrderId ||
        receipt.businessResult?.orderId !== receipt.scope.activeOrderId || !receipt.businessResult.completed ||
        receipt.scope.providerShopId !== snapshot.config.defaultShopId || receipt.scope.storeId !== 0 ||
        receipt.scope.supplierId !== 0 || receipt.scopeRevision !== snapshot.connection.scopeRevision ||
        receipt.businessResult.providerStatus !== 'sent' || receipt.businessResult.remainingOrderId !== null ||
        !receipt.completedAt || receipt.paymentAdmissionId !== null || receipt.observationHash !== erpSha256(erpCanonical(facts)))) throw conflict();
      if (completed) {
        if (scope) throw conflict();
        try { await verifyDeliveredParcel(tx, input, receipt); }
        catch (error) {
          if (error instanceof BadRequestException) throw conflict();
          throw error;
        }
        await operations.recheck(tx, snapshot);
        fresh(observedAt);
      }
      await event.verify?.();
      return { completed, receipt: erpOperationDto(receipt) };
    }
    const id = scope?.activeOrderId;
    if (!id) return { completed: false, receipt: erpOperationDto(await operations.pending(admission, 'pending_order_mapping')) };
    const command = dispatchInput({ type: 1, delivery_code: input.logisticsCode,
      delivery_id: input.logisticsId, delivery_name: input.logisticsCompany }, receipt.id, false, false);
    const { row, rootId } = await lockDispatchParcel(tx, env, id, command);
    if (rootId !== id || row.uid !== scope.customerUid || JSON.stringify(row) !== plan?.source) throw conflict();
    await verifyPendingParcel(tx, row, rootId, command);
    const channel = await resolveDispatchChannel(tx, row, command);
    const notices = () => tx.select().from(outbox).where(eq(outbox.eventKey, orderDeliveryNoticeEventKey(id))).limit(2);
    const statuses = () => tx.select().from(history).where(and(eq(history.oid, id),
      inArray(history.changeType, ['delivery_goods', 'erp_delivery']))).orderBy(history.id).limit(3);
    if ((await notices()).length || (await statuses()).length) throw conflict();
    const result = await new SupplierFulfillmentService(scoped, env).deliver(0, id, channel, {
      expectedStoreId: 0, expectedRootStoreId: 0,
      audit: { changeType: 'erp_delivery', changeMessage: receipt.id },
    });
    const [saved] = await tx.select().from(order).where(eq(order.id, id));
    // The writer may only change the shipping fields on this unsplit order.
    const expected = { ...row, status: 1, deliveryType: 'express', deliveryName: input.logisticsCompany,
      deliveryCode: input.logisticsCode, deliveryId: input.logisticsId };
    const audit = await statuses(), events = await notices();
    const payload = events[0]?.payload;
    if (result.order_id !== id || result.split || result.idempotent || result.remaining_order_id !== null ||
      JSON.stringify(saved) !== JSON.stringify(expected) ||
      audit.length !== 2 || !audit.some(s => s.changeType === 'delivery_goods') ||
      !audit.some(s => s.changeType === 'erp_delivery' && s.changeMessage === receipt.id) ||
      events.length !== 1 || events[0].aggregateId !== id || events[0].eventType !== ORDER_DELIVERY_NOTICE_EVENT ||
      events[0].status !== 'PENDING' || !payload || !('deliveryType' in payload) ||
      payload.deliveryType !== 'express' || payload.orderId !== id || payload.orderNo !== row.orderId ||
      payload.userId !== row.uid || payload.deliveryName !== input.logisticsCompany ||
      payload.deliveryId !== input.logisticsId) throw conflict();
    fresh(observedAt);
    const committed = await operations.complete(tx, admission, { orderId: id, remainingOrderId: null,
      completed: true, providerStatus: orders[0].status });
    // Finalizing a receipt can itself fire triggers. Flush deferred effects
    // before accepting any order, cart, notice, audit or authorization.
    await tx.execute(sql`SET CONSTRAINTS ALL IMMEDIATE`);
    const final = await parcelRows(tx, input, id, 'delivery');
    const [operation] = await tx.select().from(erpOperation).where(eq(erpOperation.id, receipt.id));
    if (JSON.stringify(final.row) !== JSON.stringify(expected) || JSON.stringify(final.lines) !== plan.lines ||
      JSON.stringify(await statuses()) !== JSON.stringify(audit) || JSON.stringify(await notices()) !== JSON.stringify(events) ||
      !operation || erpCanonical(operation) !== erpCanonical(committed) ||
      erpCanonical(committed) !== erpCanonical({ ...receipt, state: 'business_committed', leaseHash: null,
        leaseExpiresAt: null, completedAt: committed.completedAt, updatedAt: committed.updatedAt,
        businessResult: { orderId: id, remainingOrderId: null, completed: true, providerStatus: orders[0].status } }))
      throw conflict();
    await lockDispatchParcel(tx, env, id, command);
    await event.verify?.();
    await operations.recheck(tx, snapshot);
    fresh(observedAt);
    return { completed: true, receipt: erpOperationDto(committed) };
  }).catch(error => {
    // Human-facing fulfillment validation uses HTTP 200 with an error body.
    // A provider must never interpret such a rejection as an acknowledgement.
    if (error instanceof NotFoundException || error instanceof ValidateException) throw conflict();
    throw error;
  });
}
