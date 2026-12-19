import { createHmac } from 'node:crypto';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { storeOrder as order, storeOrderCartInfo as cart, storeOrderInvoice as invoice } from '@/models/schema';
import { NotFoundException, ValidateException } from '@/utils/errors';
import type { AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { hasAdminPermission } from './AdminPermissionService';
import { visibleSupplierInvoice, type AdminSupplierFinanceScope } from './AdminSupplierFinanceScope';
import { activeSupplierParcelVersion, supplierParcelScope } from './AdminSupplierTrackingScope';

export type DelegatedInvoice = { scope: AdminSupplierFinanceScope; appKey: string };

export function canProcessSupplierInvoice(live: AdminAuthorityLiveActor) {
  return live.divisionId === 0 && (live.level === 0 ||
    (live.keys.has('supplier_invoice.manage') && hasAdminPermission(live.keys, 'invoice.manage')));
}

// The read directory also admits older unassigned carts. Mutations need positive
// ownership of every item and a live supplier, including on receipt replay.
export async function supplierInvoiceBinding(tx: DbClient, scope: AdminSupplierFinanceScope,
  invoiceId: number, lock: boolean) {
  const missing = () => new NotFoundException('未找到可处理的供应商发票申请');
  if (!scope.supplierId) throw missing();
  const [target] = await tx.select({ id: order.id }).from(invoice)
    .innerJoin(order, eq(invoice.orderId, order.id))
    .where(and(eq(invoice.id, invoiceId), visibleSupplierInvoice(scope))).limit(1);
  if (!target) throw missing();
  const [row] = await tx.select({ id: order.id, uid: order.uid, supplierId: order.supplierId,
    total: order.totalNum, pid: order.pid, version: sql<string>`${order}.xmin::text`,
    parent: sql<string | null>`(SELECT p.xmin::text FROM ${order} p WHERE p.id=${order}.pid)` })
    .from(order).where(and(supplierParcelScope(target.id, scope.supplierId),
      eq(order.divisionId, 0), eq(order.divisionAgentId, 0), eq(order.divisionStaffId, 0),
      eq(order.paid, 1), eq(order.type, 0))).limit(1);
  if (!row || (row.pid > 0 && !row.parent)) throw missing();
  const owner = await activeSupplierParcelVersion(tx, row, lock);
  const lines = await tx.select({ id: cart.id, version: sql<string>`xmin::text` })
    .from(cart).where(eq(cart.oid, row.id)).orderBy(asc(cart.id)).limit(201);
  if (!lines.length || lines.length > 200) throw missing();
  return { orderId: row.id, version: JSON.stringify([row, owner, lines]) };
}

export function supplierInvoiceRevision({ scope, appKey }: DelegatedInvoice, binding: string, revision: string) {
  if (!appKey?.trim() || !scope.supplierId) throw new ValidateException('供应商发票版本不可用');
  const actor = scope.actor;
  return createHmac('sha256', appKey).update(JSON.stringify(['admin.supplier.invoice.v1',
    actor.id, actor.authVersion, actor.expiresAt, scope.supplierId, binding, revision])).digest('hex');
}
