import { and, asc, desc, eq, getTableColumns, sql } from 'drizzle-orm';
import { withTx, type Container, type DbClient } from '@/lib/di';
import { storeOrder, storeOrderCartInfo } from '@/models/schema';
import { NotFoundException, ValidateException } from '@/utils/errors';
import { activeDeliveryReminder } from './SupplierDeliveryReminder';
import { supplierOrderListInput, supplierOrderParameter, type SupplierOrderQuery } from './SupplierOrderListInput';
import { inSupplierDirectory } from './SupplierOrderArchiveVisibility';
import { supplierOrderListConditions } from './SupplierOrderListFilter';
import { readSupplierOrderReview, supplierOrderReviewColumns } from './SupplierOrderReview';
import { readSupplierOrderInvoiceReview } from './SupplierOrderInvoiceReview';
import { readSupplierOrderPromotionReview } from './SupplierOrderPromotionReview';
import { readSupplierOrderVirtualReview } from './SupplierOrderVirtualReview';
import { supplierPublicCartText } from './SupplierReadSupport';
export type { SupplierOrderQuery } from './SupplierOrderListInput';

const maximumId = 2_147_483_647;
function identity(id: number) {
  if (!Number.isSafeInteger(id) || id <= 0 || id > maximumId) throw new ValidateException('订单查询身份错误');
}
// Preserve the established Supplier snake-case DTO. Only bounded scalar header
// fields cross the wire; no SELECT * of unrelated private/TEXT order columns.
const header = {
  id: storeOrder.id, pid: storeOrder.pid, order_id: storeOrder.orderId,
  real_name: storeOrder.realName, user_phone: storeOrder.userPhone,
  total_num: storeOrder.totalNum, pay_price: storeOrder.payPrice,
  paid: storeOrder.paid, status: storeOrder.status, pay_type: storeOrder.payType, type: storeOrder.type, is_del: storeOrder.isDel,
  refund_status: storeOrder.refundStatus, shipping_type: storeOrder.shippingType,
  product_type: storeOrder.productType, delivery_type: storeOrder.deliveryType,
  delivery_name: storeOrder.deliveryName, delivery_code: storeOrder.deliveryCode,
  delivery_id: storeOrder.deliveryId, fictitious_content: storeOrder.fictitiousContent,
  remark: storeOrder.remark, add_time: storeOrder.addTime, pay_time: storeOrder.payTime,
};
const visible = (supplierId: number) => and(eq(storeOrder.supplierId, supplierId), eq(storeOrder.isSystemDel, 0), inSupplierDirectory);

/** Existing flat Supplier list/info contracts, not PHP's full grouped lst,
 * picking sheets, split shipments or reporting. Authenticated route middleware
 * supplies the tenant. Customer-side deletion does not erase staff history. */
export class SupplierOrderReadService {
  constructor(private readonly container: Container) {}

  private snapshot<T>(read: (db: DbClient) => Promise<T>) {
    return withTx(this.container, async db => {
      await db.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await db.execute(sql`SELECT set_config('statement_timeout',
        LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='statement_timeout'),0),5000)::text || 'ms',true)`);
      return read(db);
    });
  }

  async list(supplierId: number, query: SupplierOrderQuery) {
    identity(supplierId);
    const input = supplierOrderListInput(query), { page, limit } = input;
    const priority = supplierOrderParameter(query, 'delivery_reminders');
    if (priority !== undefined && priority !== 'first') throw new ValidateException('发货提醒排序无效');
    const conditions = supplierOrderListConditions(supplierId, input);
    return this.snapshot(async db => {
      const where = and(...conditions, inSupplierDirectory);
      const active = sql<boolean>`(${activeDeliveryReminder(supplierId)}) IS TRUE`;
      const fields = priority ? { ...header, delivery_reminded: active } : header;
      const list = await db.select(fields).from(storeOrder).where(where)
        .orderBy(...(priority ? [desc(active)] : []), desc(storeOrder.id)).limit(limit).offset((page - 1) * limit);
      const [count] = await db.select({ count: sql<number>`COUNT(*)::integer` }).from(storeOrder).where(where);
      return { list, count: count.count, page, limit };
    });
  }

  async detail(supplierId: number, orderId: number, appKey?: string) {
    identity(supplierId); identity(orderId);
    return this.snapshot(async db => {
      const [source] = await db.select({ ...header, reviewSource: supplierOrderReviewColumns }).from(storeOrder)
        .where(and(eq(storeOrder.id, orderId), visible(supplierId))).limit(1);
      if (!source) throw new NotFoundException('订单不存在或不属于当前供应商');
      const { reviewSource, ...order } = source;
      // Guard both variable-width fields before SQL sends them to the Worker.
      const bytes = sql`COALESCE(octet_length(${storeOrderCartInfo.cartInfo})::bigint,0)
        +COALESCE(octet_length(${storeOrderCartInfo.promotionsId}),0)`;
      const oversized = sql`${bytes}>65536 OR SUM(${bytes}) OVER ()>8388608`;
      const carts = await db.select({ ...getTableColumns(storeOrderCartInfo),
        cartInfo: sql<string | null>`CASE WHEN NOT (${oversized}) THEN ${storeOrderCartInfo.cartInfo} ELSE NULL END`,
        promotionsId: sql<string | null>`CASE WHEN NOT (${oversized}) THEN ${storeOrderCartInfo.promotionsId} ELSE NULL END`,
        oversized: sql<boolean>`${oversized}`,
      }).from(storeOrderCartInfo).where(eq(storeOrderCartInfo.oid, order.id)).orderBy(asc(storeOrderCartInfo.id)).limit(201);
      const legacyOwnership = carts.every(cart => cart.type === 0 && cart.relationId === 0);
      if (carts.length > 200 || carts.some(cart => cart.uid !== reviewSource.uid || cart.oversized
        || (!legacyOwnership && (cart.relationId !== supplierId || ![0, 2].includes(cart.type))))) {
        throw new ValidateException('订单商品归属不一致或明细过大，请核对');
      }
      const cartInfo = carts.map(cart => {
        const { oversized: _oversized, ...row } = cart;
        // Preserve the old string/null wire format, but never silently replace
        // corrupt JSON with an empty object or a current product lookup.
        if (row.cartInfo !== null && row.cartInfo !== '') {
          let parsed: unknown;
          try { parsed = JSON.parse(row.cartInfo); } catch { throw new ValidateException('订单商品快照无法读取'); }
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new ValidateException('订单商品快照无法读取');
        }
        return row;
      });
      const review = await readSupplierOrderReview(db, reviewSource, cartInfo, appKey);
      const invoice = await readSupplierOrderInvoiceReview(db, reviewSource);
      const promotions = await readSupplierOrderPromotionReview(db, reviewSource, cartInfo);
      const virtualDelivery = await readSupplierOrderVirtualReview(db, { ...reviewSource, orderId: order.order_id,
        productType: order.product_type, paid: order.paid, status: order.status, deliveryType: order.delivery_type }, cartInfo);
      return { ...order, cart_info: cartInfo.map(cart => ({ ...cart, cartInfo: supplierPublicCartText(cart.cartInfo, order.product_type === 1 ? 1 : cart.productType) })),
        review: { ...review, invoice, promotions, virtual_delivery: virtualDelivery } };
    });
  }
}
