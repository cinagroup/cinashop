import { createHash } from 'node:crypto';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { printDocument, storeOrder, storeOrderCartInfo } from '@/models/schema';
import { activeSupplierParcelVersion, supplierParcelScope } from '@/services/admin/AdminSupplierTrackingScope';
import { excludeDelegatedOrders, selfOperatedOrderScope, verifySelfOperatedOrderContents } from '@/services/admin/AdminSelfOperatedOrderScope';
import { printDocumentReadiness } from '@/services/system/PrintDocumentManagementService';
import { NotFoundException, ValidateException } from '@/utils/errors';

export const platformPrintPrefix = 'order.print.manual:platform:';
export const managedPrintPrefix = 'order.print.manual:managed:';
export const supplierPrintPrefix = 'order.print.manual:supplier:';
const missing = () => new NotFoundException('没有可打印的订单');

// Bind a queued receipt to the exact versions admitted at confirmation.
// Never expose the order, printer credentials or cart data in the queue.
export async function confirmedReceipt(tx: DbClient, orderId: number, printerId: number, assignmentConfigured: boolean,
  phase: 'confirm' | 'dispatch', supplierId: number, printerOwner = supplierId) {
  if (printerOwner !== 0 && printerOwner !== supplierId) throw missing();
  const scope = supplierId === 0 ? selfOperatedOrderScope([orderId]) : and(supplierParcelScope(orderId, supplierId),
    inArray(storeOrder.deliveryType, ['', 'express']), eq(storeOrder.type, 0),
    sql`NOT EXISTS (SELECT 1 FROM ${storeOrderCartInfo} line WHERE line.oid=${storeOrder.id}
      AND (line.type<>2 OR line.relation_id<>${supplierId} OR line.refund_num<>0))`);
  const orderQuery = tx.select({ pid: storeOrder.pid, id: storeOrder.id, orderId: storeOrder.orderId, uid: storeOrder.uid,
    total: storeOrder.totalNum, version: sql<string>`xmin::text` })
    .from(storeOrder).where(and(scope, eq(storeOrder.paid, 1),
      eq(storeOrder.divisionId, 0), eq(storeOrder.divisionAgentId, 0), eq(storeOrder.divisionStaffId, 0),
      inArray(storeOrder.status, [0, 1, 2, 3]), eq(storeOrder.refundStatus, 0), eq(storeOrder.refundType, 0),
      eq(storeOrder.refundPrice, '0.00')));
  const [selected] = await (phase === 'confirm' ? orderQuery.for('share', { noWait: true }) : orderQuery);
  if (!selected || !selected.orderId || selected.orderId === '0') throw missing();
  // Keep the platform version image stable for already queued receipts.
  const { pid, ...order } = selected;
  await excludeDelegatedOrders(tx, pid > 0 ? [orderId, pid] : [orderId], assignmentConfigured, missing);
  const cartQuery = tx.select({ id: storeOrderCartInfo.id, version: sql<string>`xmin::text` })
    .from(storeOrderCartInfo).where(eq(storeOrderCartInfo.oid, orderId))
    .orderBy(asc(storeOrderCartInfo.id)).limit(201);
  const lines = await (phase === 'confirm' ? cartQuery.for('share', { noWait: true }) : cartQuery);
  if (!lines.length || lines.length > 200) throw missing();
  const supplierVersions: (number | string | { id: number; version: string })[] = [];
  if (supplierId === 0) {
    await verifySelfOperatedOrderContents(tx, order, missing);
  } else {
    const owner = await activeSupplierParcelVersion(tx, { ...order, supplierId }, phase === 'confirm');
    supplierVersions.push(supplierId, owner);
    if (pid > 0) {
      const parentQuery = tx.select({ id: storeOrder.id, version: sql<string>`xmin::text` }).from(storeOrder)
        .where(and(eq(storeOrder.id, pid), eq(storeOrder.uid, order.uid), eq(storeOrder.paid, 1),
          eq(storeOrder.isDel, 0), eq(storeOrder.isSystemDel, 0), eq(storeOrder.refundStatus, 0)));
      const [parent] = await (phase === 'confirm' ? parentQuery.for('share', { noWait: true }) : parentQuery);
      if (!parent) throw missing();
      supplierVersions.push(parent);
    }
  }
  const printerQuery = tx.select({ printer: printDocument, version: sql<string>`xmin::text` })
    .from(printDocument).where(and(eq(printDocument.id, printerId), eq(printDocument.supplierId, printerOwner),
      eq(printDocument.isDel, 0), eq(printDocument.status, 1), inArray(printDocument.type, [1, 2])));
  // Supplier and queue logins have SELECT only on printers. Verify the device version again before dispatch.
  const [device] = await (phase === 'confirm' && printerOwner === 0 ? printerQuery.for('share', { noWait: true }) : printerQuery);
  if (!device || !printDocumentReadiness(device.printer).ready) throw new ValidateException('请选择已就绪的本方打印机');
  const version = createHash('sha256').update(JSON.stringify([order, lines, printerId, device.version, ...supplierVersions])).digest('base64url');
  return { order, printer: device.printer, version };
}
