import { and, eq, sql } from 'drizzle-orm';
import { storeOrder as order, storeOrderStatus as history, storeOrderRefund as refund } from '@/models/schema';
import { unshippedOrderStatusPredicate } from '@/services/order/OrderReadStatusPredicate';

export const deliveryReminderType = (supplierId: number) => 'supplier_remind_' + supplierId;
export const deliveryReminderText = '平台提醒发货，请及时核对并处理此订单';

// Keep the outer ID qualified inside correlated SELECT fields as well as WHERE clauses.
const parcelId = sql`${order}.${sql.identifier(order.id.name)}`;

// The legacy flag also exists on imported orders. Only a matching notification
// addressed to this merchant can put an order in the platform reminder queue.
export function pendingSupplierDispatch(supplierId: number) {
  return and(eq(order.supplierId, supplierId), unshippedOrderStatusPredicate(), eq(order.status, 0),
    eq(order.shippingType, 1), eq(order.type, 0), eq(order.productType, 0), eq(order.storeId, 0),
    eq(order.deliveryCode, ''), eq(order.deliveryName, ''), eq(order.deliveryId, ''), eq(order.deliveryType, ''), eq(order.deliveryUid, 0),
    sql`${order.pid}>=0 AND NOT EXISTS (SELECT 1 FROM ${order} child WHERE child.pid=${parcelId})`,
    sql`NOT EXISTS (SELECT 1 FROM ${refund} r WHERE r.store_order_id=${parcelId}
      AND r.is_cancel=0 AND r.is_del=0 AND r.refund_type IN (0,1,2,4,5))`);
}

export function activeDeliveryReminder(supplierId: number) {
  return and(pendingSupplierDispatch(supplierId), eq(order.isRemind, 1),
    sql`EXISTS (SELECT 1 FROM ${history} n WHERE n.oid=${parcelId} AND n.change_type=${deliveryReminderType(supplierId)}
      AND n.change_message=${deliveryReminderText} AND n.change_time>0)`)!;
}
