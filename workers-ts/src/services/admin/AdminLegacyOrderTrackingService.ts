import { and, eq, inArray, sql, type GetColumnData } from 'drizzle-orm';
import type { Container } from '@/lib/di';
import { storeOrder as order } from '@/models/schema';
import type { ExpressQueryResult, TrackingPackage } from '@/services/order/ExpressService';
import { normalizeConfigScalar } from '@/utils/config';
import { ApiErrorCode, AuthException, NotFoundException, ServiceUnavailableException } from '@/utils/errors';
import { adminAuthorityWriteError, assertAdminAuthoritySession, loadAdminAuthorityReadActor,
  type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';
import { missingSupplierParcel, supplierParcelScope, verifySupplierParcel } from './AdminSupplierTrackingScope';
import { verifySelfOperatedOrderContents, excludeDelegatedOrders, selfOperatedOrderScope } from './AdminSelfOperatedOrderScope';

const missing = () => new NotFoundException('订单没有可供平台查看的自营快递包裹');
const fields = {
  id: order.id, uid: order.uid, total: order.totalNum, status: order.status, orderId: order.orderId,
  expressName: order.deliveryName, expressCode: order.deliveryCode, expressNo: order.deliveryId,
};
type PackageRow = { [K in keyof typeof fields]: GetColumnData<(typeof fields)[K]> };

// Match ExpressService's merchant-only package and the legacy Order trait.
// This reader has no provider, KV binding, credential or telephone dependency.
export function validateMerchantTracking(row: Pick<PackageRow, 'orderId' | 'expressName' | 'expressCode' | 'expressNo'>,
  unavailable: () => Error) {
  const { orderId, expressName, expressCode, expressNo } = row;
  if (!/^[A-Za-z0-9_-]{1,32}$/u.test(orderId) || orderId === '0' ||
      !/^[\p{L}0-9 （）()·_-]{1,64}$/u.test(expressName) || expressName !== expressName.trim() ||
      !/\p{L}/u.test(expressName) || /[0-9]{7,}/u.test(expressName) ||
      !/^[A-Za-z0-9_-]{0,50}$/u.test(expressCode) ||
      !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/u.test(expressNo) || expressNo === '0' ||
      [orderId, expressCode, expressNo].some(value => /^1[3-9][0-9]{9}$/u.test(value))) throw unavailable();
}

function merchantPackage(row: PackageRow, unavailable: () => Error) {
  validateMerchantTracking(row, unavailable);
  const { orderId, expressName, expressCode, expressNo } = row;
  const parcel: TrackingPackage = {
    orderId, expressName, expressCode, expressNo, deliveryStatus: row.status === 1 ? '已发货' : '已收货',
    trackingState: 'not_configured', trackingSource: 'merchant',
    message: '物流轨迹服务未配置，当前仅展示商家填写的运单信息', lastUpdatedAt: 0, traces: [],
  };
  const result: ExpressQueryResult = {
    ...parcel, packages: [parcel], express: [],
    order: { order_id: orderId, delivery_name: expressName, delivery_id: expressNo, delivery_code: expressCode, delivery_type: 'express' },
  };
  return { ...result, delivery_name: expressName, delivery_id: expressNo, result: result.express };
}

function tracking(container: Container, actor: AdminAuthorityActor, id: number, assignmentConfigured: boolean,
  target: { kind: 'platform' } | { kind: 'supplier'; supplierId?: number }) {
  const supplier = target.kind === 'supplier';
  const unavailable = supplier ? missingSupplierParcel : missing;
  const permission = supplier ? 'supplier_order_tracking.view' : 'order_tracking.view';
  assertAdminAuthoritySession(actor);
  return adminReadSnapshot(container, async ({ db, systemConfigDao }) => {
    const live = await loadAdminAuthorityReadActor(db, actor, permission);
    if (live.divisionId !== 0 || (live.level !== 0 && !hasAdminPermission(live.keys, 'order.view')))
      throw new AuthException('缺少平台订单查看权限', ApiErrorCode.ERR_AUTH);
    const [row] = await db.select({ ...fields, supplierId: order.supplierId, pid: order.pid }).from(order).where(and(
      supplier ? supplierParcelScope(id, target.supplierId) : selfOperatedOrderScope([id]),
      eq(order.paid, 1), inArray(order.status, [1, 2, 3]), eq(order.deliveryType, 'express'),
      eq(order.divisionId, 0), eq(order.divisionAgentId, 0), eq(order.divisionStaffId, 0),
      sql`NOT EXISTS (SELECT 1 FROM unnest(ARRAY[${order.orderId},${order.deliveryName},${order.deliveryCode},${order.deliveryId}]) t(v)
        WHERE v <> '' AND v IN (${order.userPhone},${order.verifyCode},${order.tradeNo},${order.realName},${order.userAddress}))`,
    ));
    if (!row) throw unavailable();
    await excludeDelegatedOrders(db, row.pid > 0 ? [id, row.pid] : [id], assignmentConfigured, unavailable);
    if (supplier) await verifySupplierParcel(db, row);
    else await verifySelfOperatedOrderContents(db, row, missing);
    const result = merchantPackage(row, unavailable);
    const channel = normalizeConfigScalar(await systemConfigDao.getValue('logistics_type'));
    if (!['', '0', '1'].includes(channel))
      throw new ServiceUnavailableException('此入口不支持当前物流查询渠道，请通过已授权渠道核对');
    await assertAdminLegacyProductReadDeadline(db, actor);
    return result;
  }).catch(adminAuthorityWriteError);
}

export function readOrderTracking(container: Container, actor: AdminAuthorityActor, id: number, assignmentConfigured: boolean) {
  return tracking(container, actor, id, assignmentConfigured, { kind: 'platform' });
}

export function readSupplierOrderTracking(container: Container, actor: AdminAuthorityActor, id: number,
  assignmentConfigured: boolean, supplierId?: number) {
  return tracking(container, actor, id, assignmentConfigured, { kind: 'supplier', supplierId });
}
