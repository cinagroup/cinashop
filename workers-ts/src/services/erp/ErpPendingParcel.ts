import { and, eq, or, sql } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import type { ErpOperationScope } from '@/models/erp';
import { storeOrder as order, storeOrderCartInfo as cart } from '@/models/schema';
import { erpBinding, erpConflict } from './ErpConnectionPolicy';
import type { ErpRuntimeSnapshot } from './ErpOperationService';
import { erpParcelIdentities } from './ErpParcelIdentity';
import type { ErpObservedOrder } from './ErpProviderFacts';

const conflict = () => erpConflict('ERP 整单范围不一致');

type ParcelAction = 'delivery' | 'cancel';

// Only scoped receipts and order history can contradict an action. An
// unassigned observation (e.g. processing) must never suppress a later push.
// Check both sources independently, including changes from commit triggers.
async function rejectOppositeAction(tx: DbClient, id: number, purpose: ParcelAction) {
  const opposite = purpose === 'delivery' ? 'cancel' : 'deliver';
  const status = purpose === 'delivery' ? sql`change_type='erp_cancel_review'`
    : sql`change_type IN ('delivery_goods','erp_delivery')`;
  const [blocked] = await tx.execute(sql`SELECT 1 WHERE
    EXISTS (SELECT 1 FROM public.erp_operation WHERE kind=${opposite}
      AND (scope->>'activeOrderId'=${String(id)} OR scope->>'rootOrderId'=${String(id)}))
    OR EXISTS (SELECT 1 FROM public.store_order_status WHERE oid=${id} AND ${status})`);
  if (blocked) throw conflict();
}

export async function parcelRows(tx: DbClient, input: Pick<ErpObservedOrder, 'orderId' | 'providerOrderId'>,
  id: number, purpose: ParcelAction) {
  await rejectOppositeAction(tx, id, purpose);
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
  return { row: matches[0], lines, identities: await erpParcelIdentities(tx, lines) };
}

// Resolve the whole pending order under one lock. A provider order number
// alone cannot distinguish split parcels or hidden aliases.
export async function pendingErpParcel(tx: DbClient, snapshot: ErpRuntimeSnapshot, provider: ErpObservedOrder,
  purpose: ParcelAction): Promise<{ scope: ErpOperationScope; source: string; lines: string } | undefined> {
  if (provider.shopId !== snapshot.config.defaultShopId || !provider.items.length) throw conflict();
  erpBinding(snapshot.connection, provider.shopId, 0, 0);
  if (snapshot.connection.bindings.filter(b => b.providerShopId === provider.shopId).length !== 1) throw conflict();
  const [candidate, duplicate] = await tx.select({ id: order.id, status: order.status }).from(order).where(and(
    eq(order.erpOrderId, provider.orderId), eq(order.orderId, provider.orderId),
    eq(order.erpId, provider.providerOrderId), purpose === 'delivery' ? eq(order.status, 0) : undefined)).limit(2);
  if (duplicate) throw conflict();
  if (!candidate) return;
  if (candidate.status !== 0) {
    // A successful shipment is no longer in the pending set. Do not record
    // its contradictory cancellation as a new, unrelated pending observation.
    await rejectOppositeAction(tx, candidate.id, purpose);
    return;
  }
  // Neither ERP identifier is unique in the legacy schema. Fence new aliases,
  // hidden siblings and cart inserts until the order and receipt commit.
  await tx.execute(sql`LOCK TABLE ONLY public.store_order, ONLY public.store_order_cart_info,
    ONLY public.store_order_refund, ONLY public.store_order_fulfillment_branch IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
  if (purpose === 'delivery') await tx.execute(sql`LOCK TABLE ONLY public.express_company IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
  else await tx.execute(sql`LOCK TABLE ONLY public.order_waybill_job IN SHARE MODE NOWAIT`);
  const [assignment] = await tx.execute(sql`SELECT to_regclass('public.store_order_fulfillment_assignment') AS installed`);
  if (assignment?.installed) await tx.execute(sql`LOCK TABLE ONLY public.store_order_fulfillment_assignment IN SHARE MODE NOWAIT`);
  const { row, lines, identities } = await parcelRows(tx, provider, candidate.id, purpose);
  if (row.erpOrderId !== provider.orderId ||
    row.orderId !== provider.orderId || row.erpId !== provider.providerOrderId || row.pid !== 0 ||
    row.uid < 1 || row.status !== 0 || row.paid !== 1 || row.isDel || row.isSystemDel ||
    row.type || row.pinkId || row.activityId || row.supplierAllocationStatus !== 2 ||
    row.storeId || row.supplierId || row.merId || row.productType || row.shippingType !== 1 ||
    row.refundStatus || row.refundType || Number(row.refundPrice) !== 0 ||
    row.isStockUp || row.kuaidiTaskId || row.kuaidiOrderId || row.virtualInfo) throw conflict();
  const cartIds = row.cartId?.split(',') ?? [];
  if (lines.length !== provider.items.length || cartIds.length !== lines.length ||
    lines.some(line => !cartIds.includes(line.cartId))) throw conflict();
  const used = new Set<string>();
  const cartRows = lines.map((line, i) => {
    const { code, unique } = identities[i];
    if (used.has(unique) || line.isGift || line.oldCartId || line.splitSurplusNum !== line.cartNum ||
      line.surplusNum !== line.cartNum || !provider.items.some(item =>
        item.code === code && item.externalRowId === unique && item.quantity === line.cartNum)) throw conflict();
    used.add(unique);
    return { id: line.id, quantity: line.cartNum, code };
  });
  return { source: JSON.stringify(row), lines: JSON.stringify(lines), scope: { providerShopId: provider.shopId, storeId: 0, supplierId: 0, customerUid: row.uid,
    rootOrderId: row.id, activeOrderId: row.id, cartRows } };
}
