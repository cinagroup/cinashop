import { createHash } from 'node:crypto';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { printDocument, storeOrder, storeOrderCartInfo } from '@/models/schema';
import { excludeDelegatedOrders, selfOperatedOrderScope, verifySelfOperatedOrderContents } from '@/services/admin/AdminSelfOperatedOrderScope';
import { printDocumentReadiness } from '@/services/system/PrintDocumentManagementService';
import { NotFoundException, ValidateException } from '@/utils/errors';

export const platformPrintPrefix = 'order.print.manual:platform:';
const missing = () => new NotFoundException('没有可打印的自营订单');

// Bind a queued receipt to the exact versions admitted at confirmation.
// Never expose the order, printer credentials or cart data in the queue.
export async function platformReceipt(tx: DbClient, orderId: number, printerId: number, assignmentConfigured: boolean,
  phase: 'confirm' | 'dispatch') {
  const orderQuery = tx.select({ id: storeOrder.id, orderId: storeOrder.orderId, uid: storeOrder.uid,
    total: storeOrder.totalNum, version: sql<string>`xmin::text` })
    .from(storeOrder).where(and(selfOperatedOrderScope([orderId]), eq(storeOrder.paid, 1),
      eq(storeOrder.divisionId, 0), eq(storeOrder.divisionAgentId, 0), eq(storeOrder.divisionStaffId, 0),
      inArray(storeOrder.status, [0, 1, 2, 3]), eq(storeOrder.refundStatus, 0), eq(storeOrder.refundType, 0),
      eq(storeOrder.refundPrice, '0.00')));
  const [order] = await (phase === 'confirm' ? orderQuery.for('share', { noWait: true }) : orderQuery);
  if (!order || !order.orderId || order.orderId === '0') throw missing();
  await excludeDelegatedOrders(tx, [orderId], assignmentConfigured, missing);
  const cartQuery = tx.select({ id: storeOrderCartInfo.id, version: sql<string>`xmin::text` })
    .from(storeOrderCartInfo).where(eq(storeOrderCartInfo.oid, orderId))
    .orderBy(asc(storeOrderCartInfo.id)).limit(201);
  const lines = await (phase === 'confirm' ? cartQuery.for('share', { noWait: true }) : cartQuery);
  if (!lines.length || lines.length > 200) throw missing();
  await verifySelfOperatedOrderContents(tx, order, missing);
  const printerQuery = tx.select({ printer: printDocument, version: sql<string>`xmin::text` })
    .from(printDocument).where(and(eq(printDocument.id, printerId), eq(printDocument.supplierId, 0),
      eq(printDocument.isDel, 0), eq(printDocument.status, 1), inArray(printDocument.type, [1, 2])));
  // The queue uses a read-only snapshot and has SELECT only on printers.
  const [device] = await (phase === 'confirm' ? printerQuery.for('share', { noWait: true }) : printerQuery);
  if (!device || !printDocumentReadiness(device.printer).ready) throw new ValidateException('请选择已就绪的平台打印机');
  const version = createHash('sha256').update(JSON.stringify([order, lines, printerId, device.version])).digest('base64url');
  return { order, printer: device.printer, version };
}
