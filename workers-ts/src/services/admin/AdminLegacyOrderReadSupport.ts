import { and, asc, desc, eq, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { ValidateException } from '@/utils/errors';
import { expressCompany, storeOrder } from '@/models/schema';
import { supplierDisplayCart, supplierReadSnapshot } from '@/services/supplier/SupplierReadSupport';
import { adminAuthorityWriteError, assertAdminAuthoritySession, loadAdminAuthorityReadActor,
  type AdminAuthorityActor } from './AdminAuthorityWriteService';

// Require a current supplier, store and buyer match on every child. A
// completed mixed allocation may use a platform payment root indirectly.
export const legacyOrderParentMatches = sql`(${storeOrder.pid}<=0 OR EXISTS (
  SELECT 1 FROM public.store_order root
  WHERE root.id=${storeOrder.pid} AND root.pid=-1 AND root.uid=${storeOrder.uid}
    AND root.is_del=0 AND root.is_system_del=0
    AND ((root.supplier_id=${storeOrder.supplierId} AND root.store_id=${storeOrder.storeId})
       OR (root.supplier_id=0 AND root.store_id=0 AND root.supplier_allocation_status=2))))`;

export const legacyOrderHeader = {
  id: storeOrder.id, pid: storeOrder.pid, order_id: storeOrder.orderId,
  supplier_id: storeOrder.supplierId, store_id: storeOrder.storeId, uid: storeOrder.uid,
  real_name: storeOrder.realName, user_phone: storeOrder.userPhone, total_num: storeOrder.totalNum,
  pay_price: storeOrder.payPrice, paid: storeOrder.paid, pay_type: storeOrder.payType, type: storeOrder.type,
  status: storeOrder.status, refund_status: storeOrder.refundStatus, refund_type: storeOrder.refundType,
  product_type: storeOrder.productType, shipping_type: storeOrder.shippingType, delivery_type: storeOrder.deliveryType,
  delivery_name: storeOrder.deliveryName, delivery_id: storeOrder.deliveryId, delivery_code: storeOrder.deliveryCode,
  remark: storeOrder.remark, add_time: storeOrder.addTime, pay_time: storeOrder.payTime,
};

export function legacyOrderItem(cart: Parameters<typeof supplierDisplayCart>[0]) {
  // Do not forward raw product or virtual-delivery snapshots to legacy reads.
  const { cart_info: _snapshot, ...item } = supplierDisplayCart(cart);
  return item;
}

export abstract class AdminLegacyOrderSnapshot {
  constructor(private readonly container: Container, private readonly actor: AdminAuthorityActor) {}

  expressList(params: URLSearchParams) {
    if (params.size) throw new ValidateException('快递公司选择器不接受查询参数');
    // The carrier selector is global. Never include partner options or
    // credentials, and never invoke the tracking or waybill providers.
    return this.snapshot(async db => {
      const companies = await db.select({ id: expressCompany.id, code: expressCompany.code, name: expressCompany.name })
        .from(expressCompany).where(and(eq(expressCompany.isShow, 1), eq(expressCompany.status, 1)))
        .orderBy(desc(expressCompany.sort), asc(expressCompany.id)).limit(2049);
      if (companies.length > 2048) throw new ValidateException('快递公司目录过大');
      return companies;
    });
  }

  protected snapshot<T>(read: (db: DbClient) => Promise<T>) {
    assertAdminAuthoritySession(this.actor);
    return supplierReadSnapshot(this.container, async db => {
      await loadAdminAuthorityReadActor(db, this.actor, 'order.view');
      const result = await read(db);
      await loadAdminAuthorityReadActor(db, this.actor, 'order.view');
      return result;
    }).catch(adminAuthorityWriteError);
  }
}
