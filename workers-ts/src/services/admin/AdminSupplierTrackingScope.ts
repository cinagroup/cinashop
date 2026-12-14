import { and, eq, gt, gte, inArray, sql } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { storeOrder as order, storeOrderCartInfo as cart, systemSupplier } from '@/models/schema';
import { readSupplierCarts, supplierSnapshotObject } from '@/services/supplier/SupplierReadSupport';
import { NotFoundException } from '@/utils/errors';
import { legacyOrderParentMatches } from './AdminLegacyOrderReadSupport';

export const missingSupplierParcel = () => new NotFoundException('没有可供平台查看的供应商快递包裹');

// A shipment must be a visible leaf. A payment root may cover several
// suppliers, but is never used to choose or replace the requested package.
export function supplierParcelScope(id: number, supplierId: number | undefined) {
  return and(eq(order.id, id), gt(order.supplierId, 0),
    supplierId === undefined ? undefined : eq(order.supplierId, supplierId),
    gt(order.uid, 0), gte(order.pid, 0), legacyOrderParentMatches,
    eq(order.isDel, 0), eq(order.isSystemDel, 0), eq(order.shippingType, 1), eq(order.productType, 0),
    eq(order.storeId, 0), eq(order.merId, 0), eq(order.staffId, 0), eq(order.clerkId, 0), eq(order.deliveryUid, 0),
    inArray(order.supplierAllocationStatus, [0, 2]),
    sql`NOT EXISTS (SELECT 1 FROM ${order} child WHERE child.pid=${order.id})`,
    sql`EXISTS (SELECT 1 FROM ${systemSupplier} s WHERE s.id=${order.supplierId}
      AND s.is_del=0 AND s.is_show=1 AND btrim(s.supplier_name)<>'')`,
    sql`NOT EXISTS (SELECT 1 FROM ${cart} line WHERE line.oid=${order.id} AND (line.staff_id<>0 OR line.delivery_id<>0))`,
    sql`(${order.pid}=0 OR EXISTS (SELECT 1 FROM ${order} root WHERE root.id=${order.pid}
      AND root.paid=1 AND root.division_id=0 AND root.division_agent_id=0 AND root.division_staff_id=0
      AND root.mer_id=0 AND root.staff_id=0 AND root.clerk_id=0))`);
}

export async function verifySupplierParcel(db: DbClient, row: { id: number; uid: number; total: number; supplierId: number }) {
  const lines = await readSupplierCarts(db, row.supplierId, [row]);
  if (!lines.length || lines.reduce((sum, line) => sum + line.cartNum, 0) !== row.total) throw missingSupplierParcel();
  const seen = new Set<string>();
  for (const line of lines) {
    const data = line.snapshot;
    // Old unowned (type=0, relation_id=0) snapshots may be displayed by
    // the order directory but cannot positively establish shipment ownership.
    if (!data || line.relationId !== row.supplierId || line.productType !== 0 || line.splitStatus !== 0 ||
        !line.cartId || line.cartId.trim() !== line.cartId || seen.has(line.cartId) ||
        line.productId < 1 || line.cartNum < 1 || line.refundNum < 0 || line.refundNum > line.cartNum) throw missingSupplierParcel();
    seen.add(line.cartId);
    function match(value: unknown, expected: number) {
      if (value !== undefined && value !== expected && value !== String(expected)) throw missingSupplierParcel();
    }
    match(data.uid, row.uid);
    match(data.oid, row.id);
    match(data.product_id, line.productId);
    match(data.productId, line.productId);
    for (const key of ['', 'product', 'product_info', 'productInfo']) {
      if (key && !Object.hasOwn(data, key)) continue;
      const detail = key ? supplierSnapshotObject(data[key]) : data;
      if (!detail) throw missingSupplierParcel();
      if (key) match(detail.id, line.productId);
      for (const field of ['supplier_id', 'supplierId', 'relation_id', 'relationId']) match(detail[field], row.supplierId);
      for (const field of ['store_id', 'storeId', 'staff_id', 'staffId', 'mer_id', 'merId', 'product_type', 'productType']) match(detail[field], 0);
    }
  }
}

/** Platform writes require a standalone order with every line explicitly assigned to its supplier. */
export function independentSupplierParcel(id: number) {
  return and(supplierParcelScope(id, undefined), eq(order.pid, 0), eq(order.type, 0),
    sql`NOT EXISTS (SELECT 1 FROM ${cart} line WHERE line.oid=${order.id}
      AND (line.type<>2 OR line.relation_id<>${order.supplierId} OR line.old_cart_id<>''))`);
}

export async function activeSupplierParcelVersion(db: DbClient,
  row: { id: number; uid: number; total: number; supplierId: number }, lock: boolean) {
  const owner = db.select({ version: sql<string>`xmin::text` }).from(systemSupplier)
    .where(and(eq(systemSupplier.id, row.supplierId), eq(systemSupplier.isShow, 1), eq(systemSupplier.isDel, 0),
      sql`btrim(${systemSupplier.supplierName})<>''`));
  const [active] = await (lock ? owner.for('share', { noWait: true }) : owner);
  if (!active) throw missingSupplierParcel();
  await verifySupplierParcel(db, row);
  return active.version;
}
