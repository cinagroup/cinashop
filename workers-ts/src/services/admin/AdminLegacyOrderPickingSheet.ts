import { and, eq, gt, inArray, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { storeOrder as order, storeOrderCartInfo } from '@/models/schema';
import { boundedOrderCartRows, parseSupplierSnapshot, supplierCartGiftFlag, supplierReadSnapshot,
  supplierSnapshotObject } from '@/services/supplier/SupplierReadSupport';
import { ApiErrorCode, AuthException, NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, assertAdminAuthoritySession, loadAdminAuthorityReadActor,
  type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { hasAdminPermission } from './AdminPermissionService';
import { pickingSheetHeader, pickingSheetIds, projectAdminPickingSheets } from './AdminPickingSheetProjection';

const unavailable = () => new NotFoundException('部分订单不可用于平台自营配货预览');
const invalid = () => new ValidateException('订单商品的自营归属或数量不明确');
const unknownAssignment = () => new ServiceUnavailableException('门店履约分配记录无法核对');

async function authorize(db: DbClient, actor: AdminAuthorityActor) {
  const live = await loadAdminAuthorityReadActor(db, actor, 'order_picking_sheet.view');
  if (live.level !== 0 && !hasAdminPermission(live.keys, 'order.view')) {
    throw new AuthException('缺少平台订单查看权限', ApiErrorCode.ERR_AUTH);
  }
}

// A store assignment leaves the financial owner at zero. Exclude even a
// revoked assignment: this read never infers current grants from the ledger.
async function excludeDelegatedOrders(db: DbClient, ids: number[], assignmentConfigured: boolean) {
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

function checkSnapshot(snapshot: Record<string, unknown> | null) {
  if (!snapshot) throw invalid();
  for (const source of [snapshot, supplierSnapshotObject(snapshot.product), supplierSnapshotObject(snapshot.productInfo)]) {
    if (!source) continue;
    for (const key of ['type', 'product_type', 'productType', 'store_id', 'storeId', 'supplier_id', 'supplierId',
      'relation_id', 'relationId', 'staff_id', 'staffId']) {
      if (Object.hasOwn(source, key) && source[key] !== 0 && source[key] !== '0') throw invalid();
    }
  }
}

async function sheets(db: DbClient, ids: number[], assignmentConfigured: boolean) {
  const orders = await db.select(pickingSheetHeader).from(order).where(and(inArray(order.id, ids),
    eq(order.pid, 0), eq(order.type, 0), eq(order.productType, 0), gt(order.uid, 0),
    eq(order.supplierId, 0), eq(order.storeId, 0), eq(order.merId, 0), eq(order.staffId, 0), eq(order.clerkId, 0),
    eq(order.isDel, 0), eq(order.isSystemDel, 0), eq(order.shippingType, 1), eq(order.deliveryUid, 0),
    inArray(order.deliveryType, ['', 'express']), inArray(order.supplierAllocationStatus, [0, 2]),
    sql`NOT EXISTS (SELECT 1 FROM ${order} child WHERE child.pid=${order.id})`,
    sql`NOT EXISTS (SELECT 1 FROM ${storeOrderCartInfo} line WHERE line.oid=${order.id}
      AND (line.staff_id<>0 OR line.delivery_id<>0 OR line.old_cart_id<>''))`));
  if (orders.length !== ids.length) throw unavailable();
  await excludeDelegatedOrders(db, ids, assignmentConfigured);
  const rows = await boundedOrderCartRows(db, orders, 65536, 200);
  const owners = new Map(orders.map(item => [item.id, item.uid]));
  const seen = new Set<string>();
  const carts = rows.map(({ oversized, ...cart }) => {
    const key = cart.oid + '/' + cart.cartId;
    if (oversized || cart.uid !== owners.get(cart.oid) || cart.type !== 0 || cart.relationId !== 0 ||
      cart.productType !== 0 || cart.splitStatus !== 0 || !cart.cartId || cart.cartId !== cart.cartId.trim() || seen.has(key)) throw invalid();
    seen.add(key);
    supplierCartGiftFlag(cart.isGift);
    const snapshot = parseSupplierSnapshot(cart.cartInfo, 65536);
    checkSnapshot(snapshot);
    return { ...cart, snapshot };
  });
  return projectAdminPickingSheets(ids, orders, carts, 0, '平台自营');
}

export function orderPickingSheet(container: Container, actor: AdminAuthorityActor, params: URLSearchParams,
  assignmentConfigured: boolean) {
  const ids = pickingSheetIds(params);
  assertAdminAuthoritySession(actor);
  return supplierReadSnapshot(container, async db => {
    await authorize(db, actor);
    const result = await sheets(db, ids, assignmentConfigured);
    await authorize(db, actor);
    return result;
  }).catch(adminAuthorityWriteError);
}
