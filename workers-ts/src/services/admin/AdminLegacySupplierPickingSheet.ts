import { and, eq, gte, inArray } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { storeOrder as order, systemSupplier } from '@/models/schema';
import { pickingSheetHeader, pickingSheetIds, projectAdminPickingSheets } from './AdminPickingSheetProjection';
import { readSupplierCarts, supplierReadSnapshot } from '@/services/supplier/SupplierReadSupport';
import { ApiErrorCode, AuthException, NotFoundException } from '@/utils/errors';
import { adminAuthorityWriteError, assertAdminAuthoritySession, loadAdminAuthorityReadActor,
  type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { legacyOrderParentMatches } from './AdminLegacyOrderReadSupport';
import { hasAdminPermission } from './AdminPermissionService';

const unavailable = () => new NotFoundException('部分订单不可用于本次供应商配货预览');

async function authorize(db: DbClient, actor: AdminAuthorityActor) {
  const live = await loadAdminAuthorityReadActor(db, actor, 'supplier_picking_sheet.view');
  if (live.level !== 0 && !hasAdminPermission(live.keys, 'order.view')) {
    throw new AuthException('缺少平台订单查看权限', ApiErrorCode.ERR_AUTH);
  }
}

async function sheets(db: DbClient, ids: number[]) {
  // A single header is shown for the batch. Derive its supplier from all
  // selected rows, not from a caller-supplied tenant or the first match.
  const orders = await db.select(pickingSheetHeader).from(order).where(and(inArray(order.id, ids), gte(order.supplierId, 1), gte(order.pid, 0),
    gte(order.uid, 0), gte(order.storeId, 0), eq(order.isDel, 0), eq(order.isSystemDel, 0), legacyOrderParentMatches));
  if (orders.length !== ids.length || new Set(orders.map(row => row.supplierId)).size !== 1) throw unavailable();
  const supplierId = orders[0].supplierId;
  const [supplier] = await db.select({ name: systemSupplier.supplierName }).from(systemSupplier)
    .where(and(eq(systemSupplier.id, supplierId), eq(systemSupplier.isDel, 0))).limit(1);
  if (!supplier?.name.trim()) throw unavailable();
  const carts = await readSupplierCarts(db, supplierId, orders);
  return projectAdminPickingSheets(ids, orders, carts, supplierId, supplier.name);
}

export function supplierPickingSheet(container: Container, actor: AdminAuthorityActor, params: URLSearchParams) {
  const ids = pickingSheetIds(params);
  assertAdminAuthoritySession(actor);
  return supplierReadSnapshot(container, async db => {
    await authorize(db, actor);
    const result = await sheets(db, ids);
    await authorize(db, actor);
    return result;
  }).catch(adminAuthorityWriteError);
}
