import type { Container, DbClient } from '@/lib/di';
import { storeOrder as order } from '@/models/schema';
import { boundedOrderCartRows, parseSupplierSnapshot, supplierCartGiftFlag, supplierReadSnapshot } from '@/services/supplier/SupplierReadSupport';
import { ApiErrorCode, AuthException, NotFoundException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, assertAdminAuthoritySession, loadAdminAuthorityReadActor,
  type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { checkSelfOperatedSnapshot, excludeDelegatedOrders, selfOperatedOrderScope } from './AdminSelfOperatedOrderScope';
import { hasAdminPermission } from './AdminPermissionService';
import { pickingSheetHeader, pickingSheetIds, projectAdminPickingSheets } from './AdminPickingSheetProjection';

const unavailable = () => new NotFoundException('部分订单不可用于平台自营配货预览');
const invalid = () => new ValidateException('订单商品的自营归属或数量不明确');
async function authorize(db: DbClient, actor: AdminAuthorityActor) {
  const live = await loadAdminAuthorityReadActor(db, actor, 'order_picking_sheet.view');
  if (live.level !== 0 && !hasAdminPermission(live.keys, 'order.view')) {
    throw new AuthException('缺少平台订单查看权限', ApiErrorCode.ERR_AUTH);
  }
}

async function sheets(db: DbClient, ids: number[], assignmentConfigured: boolean) {
  const orders = await db.select(pickingSheetHeader).from(order).where(selfOperatedOrderScope(ids));
  if (orders.length !== ids.length) throw unavailable();
  await excludeDelegatedOrders(db, ids, assignmentConfigured, unavailable);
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
    checkSelfOperatedSnapshot(snapshot);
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
