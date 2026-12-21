import { and, eq, gt, inArray, sql } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { storeOrder as order, storeOrderCartInfo } from '@/models/schema';
import { boundedOrderCartRows, parseSupplierSnapshot, supplierSnapshotObject } from '@/services/supplier/SupplierReadSupport';
import { ServiceUnavailableException, ValidateException } from '@/utils/errors';

const invalid = () => new ValidateException('订单商品的自营归属或数量不明确');
const unknownAssignment = () => new ServiceUnavailableException('门店履约分配记录无法核对');

// A store assignment leaves the financial owner at zero. Exclude even a
// revoked assignment: this read never infers current grants from the ledger.
export async function excludeDelegatedOrders(db: DbClient, ids: number[], assignmentConfigured: boolean, unavailable: () => Error) {
  const [catalog] = await db.execute(sql`SELECT a.oid IS NOT NULL AS installed,
    a.relkind='r' AND a.relpersistence='p' AND NOT a.relrowsecurity AND NOT a.relforcerowsecurity
      AND pg_catalog.has_table_privilege(a.oid,'SELECT') AS readable,
    pg_catalog.to_regclass('public.manager_assigned_fulfillment_request') IS NOT NULL AS manager_receipts
    FROM (SELECT pg_catalog.to_regclass('public.store_order_fulfillment_assignment') AS id) t
    LEFT JOIN pg_catalog.pg_class a ON a.oid=t.id`);
  if (catalog?.installed === false && catalog.manager_receipts === false && !assignmentConfigured) return;
  if (catalog?.installed !== true || catalog.readable !== true) throw unknownAssignment();
  const [match] = await db.execute(sql`SELECT 1 FROM public.store_order_fulfillment_assignment
    WHERE order_id IN ${ids} OR root_order_id IN ${ids} LIMIT 1`);
  if (match) throw unavailable();
}

export function checkSelfOperatedSnapshot(snapshot: Record<string, unknown> | null) {
  checkSnapshot(snapshot, 0);
}

function checkSnapshot(snapshot: Record<string, unknown> | null, productType: number) {
  if (!snapshot) throw invalid();
  for (const source of [snapshot, supplierSnapshotObject(snapshot.product), supplierSnapshotObject(snapshot.productInfo)]) {
    if (!source) continue;
    for (const key of ['type', 'product_type', 'productType', 'store_id', 'storeId', 'supplier_id', 'supplierId',
      'relation_id', 'relationId', 'staff_id', 'staffId']) {
      const expected = key === 'productType' || key === 'product_type' ? productType : 0;
      if (Object.hasOwn(source, key) && source[key] !== expected && source[key] !== String(expected)) throw invalid();
    }
  }
}

export function selfOperatedOrderScope(ids: number[]) {
  return and(platformWholeOrder(ids), eq(order.productType, 0), eq(order.shippingType, 1), eq(order.deliveryUid, 0),
    inArray(order.deliveryType, ['', 'express']));
}

export function queueOrderScope(ids: number[], kind: number) {
  if (kind === 7) return selfOperatedOrderScope(ids);
  if (kind === 9) return and(platformWholeOrder(ids), eq(order.productType, 0), inArray(order.shippingType, [1, 3]),
    sql`((${order.deliveryType}='' AND ${order.deliveryUid}=0) OR (${order.deliveryType}='send' AND ${order.deliveryUid}>0))`);
  if (kind !== 10) throw invalid();
  return and(platformWholeOrder(ids), inArray(order.productType, [2, 3]), eq(order.shippingType, 1), eq(order.deliveryUid, 0),
    inArray(order.deliveryType, ['', 'fictitious']));
}

function platformWholeOrder(ids: number[]) {
  return and(inArray(order.id, ids),
    eq(order.pid, 0), eq(order.type, 0), gt(order.uid, 0),
    eq(order.supplierId, 0), eq(order.storeId, 0), eq(order.merId, 0), eq(order.staffId, 0), eq(order.clerkId, 0),
    eq(order.isDel, 0), eq(order.isSystemDel, 0), inArray(order.supplierAllocationStatus, [0, 2]),
    sql`NOT EXISTS (SELECT 1 FROM ${order} child WHERE child.pid=${order.id})`,
    sql`NOT EXISTS (SELECT 1 FROM ${storeOrderCartInfo} line WHERE line.oid=${order.id}
      AND (line.staff_id<>0 OR line.delivery_id<>0 OR line.old_cart_id<>''))`);
}

export async function verifySelfOperatedOrderContents(db: DbClient, row: { id: number; uid: number; total: number }, missing: () => Error) {
  const carts = await boundedOrderCartRows(db, [row], 65536, 200);
  verifySelfOperatedCartRows(row, carts, missing);
}

// Bulk reads load the bounded cart set once in the same read-only snapshot.
export function verifySelfOperatedCartRows(row: { id: number; uid: number; total: number },
  carts: Awaited<ReturnType<typeof boundedOrderCartRows>>, missing: () => Error) {
  checkCartRows(row, carts, missing, 0);
}

export async function verifyVirtualQueueContents(db: DbClient, row: { id: number; uid: number; total: number; product: number }, missing: () => Error) {
  if (![2, 3].includes(row.product)) throw missing();
  checkCartRows(row, await boundedOrderCartRows(db, [row], 65536, 200), missing, row.product);
}

function checkCartRows(row: { id: number; uid: number; total: number },
  carts: Awaited<ReturnType<typeof boundedOrderCartRows>>, missing: () => Error, productType: number) {
  if (!carts.length || carts.reduce((sum, cart) => sum + cart.cartNum, 0) !== row.total) throw missing();
  const ids = new Set<string>();
  for (const cart of carts) {
    if (cart.oid !== row.id || cart.oversized || cart.uid !== row.uid || cart.cartNum < 1 || cart.productId < 1 || cart.type !== 0 ||
        cart.relationId !== 0 || cart.productType !== productType || cart.splitStatus !== 0 || ![0, 1].includes(cart.isGift) ||
        !cart.cartId || cart.cartId !== cart.cartId.trim() || ids.has(cart.cartId)) throw missing();
    ids.add(cart.cartId);
    const data = parseSupplierSnapshot(cart.cartInfo, 65536);
    if (!data) throw missing();
    checkSnapshot(data, productType);
    for (const key of ['product', 'productInfo', 'product_info']) {
      if (!Object.hasOwn(data, key)) continue;
      const product = supplierSnapshotObject(data[key]);
      if (!product || (product.id !== undefined && product.id !== cart.productId && product.id !== String(cart.productId))) throw missing();
      checkSnapshot(product, productType);
    }
    for (const [value, expected] of [[data.oid, row.id], [data.uid, row.uid], [data.product_id, cart.productId], [data.productId, cart.productId]]) {
      if (value !== undefined && value !== expected && value !== String(expected)) throw missing();
    }
  }
}
