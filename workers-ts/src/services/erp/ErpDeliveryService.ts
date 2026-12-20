import { and, eq, inArray, or, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import { createContainerFromDb, withTx, type Container, type DbClient } from '@/lib/di';
import { NotFoundException, ValidateException } from '@/utils/errors';
import { erpOperation, type ErpOperationScope } from '@/models/erp';
import { storeOrder as order, storeOrderCartInfo as cart, storeOrderOutbox as outbox,
  storeOrderStatus as history } from '@/models/schema';
import { dispatchInput } from '@/services/admin/AdminLegacyDispatchInput';
import { lockDispatchParcel, resolveDispatchChannel, verifyPendingParcel } from '@/services/admin/AdminLegacyDispatchScope';
import { orderDeliveryNoticeEventKey, ORDER_DELIVERY_NOTICE_EVENT } from '@/services/order/OrderNotificationOutboxService';
import { SupplierFulfillmentService } from '@/services/supplier/SupplierFulfillmentService';
import { erpBinding, erpConflict, erpDeadlines } from './ErpConnectionPolicy';
import type { ErpDeliverInput } from './ErpInput';
import { ErpOperationService, erpOperationDto, type ErpRuntimeSnapshot } from './ErpOperationService';
import { erpCartIdentity } from './ErpOrderScope';
import type { ErpObservedOrder } from './ErpProviderFacts';
import { erpCanonical, erpSha256 } from './ErpProtocol';

const conflict = () => erpConflict('ERP 整单发货范围或回执不一致');
const fresh = (observedAt: number) => {
  const age = Math.floor(Date.now() / 1000) - observedAt;
  if (age < 0 || age > 30) throw erpConflict('ERP 发货事实已过期，请重新查询');
};

async function parcelRows(tx: DbClient, input: ErpDeliverInput, id: number) {
  const matches = await tx.select().from(order).where(or(eq(order.erpOrderId, input.orderId),
    eq(order.orderId, input.orderId), eq(order.erpId, input.providerOrderId), eq(order.pid, id))).limit(2);
  if (matches.length !== 1 || matches[0].id !== id) throw conflict();
  const [blocked] = await tx.execute(sql`SELECT 1 WHERE
    EXISTS (SELECT 1 FROM public.store_order_fulfillment_branch WHERE
      payment_order_id=${id} OR source_order_id=${id} OR child_order_id=${id})
    OR EXISTS (SELECT 1 FROM public.store_order_refund WHERE store_order_id=${id})
    OR EXISTS (SELECT 1 FROM public.store_order_cart_info WHERE oid=${id} AND octet_length(cart_info)>65536)`);
  if (blocked) throw conflict();
  const lines = await tx.select().from(cart).where(eq(cart.oid, id)).orderBy(cart.id).limit(201);
  return { row: matches[0], lines };
}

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
  erpBinding(snapshot.connection, provider.shopId, 0, 0);
  if (snapshot.connection.bindings.filter(b => b.providerShopId === provider.shopId).length !== 1) throw conflict();
  const [candidate] = await tx.select({ id: order.id }).from(order).where(and(
    eq(order.erpOrderId, input.orderId), eq(order.orderId, input.orderId),
    eq(order.erpId, input.providerOrderId), eq(order.status, 0))).limit(1);
  if (!candidate) return;
  // Neither ERP identifier is unique in the legacy schema. Fence new aliases,
  // hidden siblings and cart inserts until the order and receipt commit.
  await tx.execute(sql`LOCK TABLE ONLY public.store_order, ONLY public.store_order_cart_info,
    ONLY public.store_order_refund, ONLY public.store_order_fulfillment_branch,
    ONLY public.express_company IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
  const [assignment] = await tx.execute(sql`SELECT to_regclass('public.store_order_fulfillment_assignment') AS installed`);
  if (assignment?.installed) await tx.execute(sql`LOCK TABLE ONLY public.store_order_fulfillment_assignment IN SHARE MODE NOWAIT`);
  const { row, lines } = await parcelRows(tx, input, candidate.id);
  if (row.erpOrderId !== input.orderId ||
    row.orderId !== input.orderId || row.erpId !== input.providerOrderId || row.pid !== 0 ||
    row.uid < 1 || row.status !== 0 || row.paid !== 1 || row.isDel || row.isSystemDel ||
    row.type || row.pinkId || row.activityId || row.supplierAllocationStatus !== 2 ||
    row.storeId || row.supplierId || row.merId || row.productType || row.shippingType !== 1 ||
    row.refundStatus || row.refundType || Number(row.refundPrice) !== 0 ||
    row.isStockUp || row.kuaidiTaskId || row.kuaidiOrderId || row.virtualInfo) throw conflict();
  const cartIds = row.cartId?.split(',') ?? [];
  if (lines.length !== provider.items.length || cartIds.length !== lines.length ||
    lines.some(line => !cartIds.includes(line.cartId))) throw conflict();
  const used = new Set<string>();
  const cartRows = lines.map(line => {
    const { code, unique } = erpCartIdentity(line);
    if (used.has(unique) || line.isGift || line.oldCartId || line.splitSurplusNum !== line.cartNum ||
      line.surplusNum !== line.cartNum || !provider.items.some(item =>
        item.code === code && item.externalRowId === unique && item.quantity === line.cartNum)) throw conflict();
    used.add(unique);
    return { id: line.id, quantity: line.cartNum, code };
  });
  return { source: JSON.stringify(row), lines: JSON.stringify(lines), scope: { providerShopId: provider.shopId, storeId: 0, supplierId: 0, customerUid: row.uid,
    rootOrderId: row.id, activeOrderId: row.id, cartRows } };
}

export async function deliverErpOrder(container: Container, env: Env, snapshot: ErpRuntimeSnapshot,
  input: ErpDeliverInput, orders: ErpObservedOrder[], observedAt: number, sourceTs: number, businessKey: string) {
  const facts = { callback: input, provider: { orders } };
  return withTx(container, async tx => {
    await erpDeadlines(tx);
    const scoped = createContainerFromDb(tx);
    const operations = new ErpOperationService(scoped, env);
    await operations.recheck(tx, snapshot);
    const plan = await parcelScope(tx, snapshot, input, orders);
    const scope = plan?.scope;
    fresh(observedAt);
    const admission = await operations.claim(snapshot, 'deliver', businessKey, input, sourceTs, scope ?? {}, facts);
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
    const final = await parcelRows(tx, input, id);
    const [operation] = await tx.select().from(erpOperation).where(eq(erpOperation.id, receipt.id));
    if (JSON.stringify(final.row) !== JSON.stringify(expected) || JSON.stringify(final.lines) !== plan.lines ||
      JSON.stringify(await statuses()) !== JSON.stringify(audit) || JSON.stringify(await notices()) !== JSON.stringify(events) ||
      !operation || erpCanonical(operation) !== erpCanonical(committed) ||
      erpCanonical(committed) !== erpCanonical({ ...receipt, state: 'business_committed', leaseHash: null,
        leaseExpiresAt: null, completedAt: committed.completedAt, updatedAt: committed.updatedAt,
        businessResult: { orderId: id, remainingOrderId: null, completed: true, providerStatus: orders[0].status } }))
      throw conflict();
    await lockDispatchParcel(tx, env, id, command);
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
