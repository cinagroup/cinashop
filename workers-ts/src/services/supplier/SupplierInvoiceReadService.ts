import { and, count, desc, eq, gte, ilike, inArray, lte, or, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { storeOrder as order, storeOrderCartInfo as cart, storeOrderInvoice as invoice } from '@/models/schema';
import { NotFoundException, ValidateException } from '@/utils/errors';
import { supplierInvoiceForm } from './SupplierInvoiceProcessing';
import type { SupplierInvoiceFilters } from './SupplierInvoiceReadInput';
import { readSupplierOrderInvoiceReview } from './SupplierOrderInvoiceReview';
import { readSupplierCarts, supplierReadSnapshot, supplierSnapshotObject } from './SupplierReadSupport';
import { assertSupplierVideoAuthority, type SupplierVideoActor } from './SupplierVideoAuthority';

const missing = () => new NotFoundException('发票申请不存在');
const states = {
  pending: and(eq(invoice.isInvoice, 0), eq(invoice.invoiceTime, 0), eq(invoice.isRefund, 0))!,
  unissued: eq(invoice.isInvoice, 0),
  issued: and(eq(invoice.isInvoice, 1), eq(invoice.isRefund, 0))!,
  rejected: eq(invoice.isInvoice, -1),
  refunded: eq(invoice.isRefund, 1),
};

/** Count only the tenant's own unambiguous, paid fulfillment applications.
 * Neither a payment root nor an archived application contributes a second time. */
function visible(supplierId: number) {
  return and(eq(order.supplierId, supplierId), gte(order.id, 1), gte(order.pid, 0), gte(order.uid, 0), gte(order.storeId, 0),
    eq(order.paid, 1), eq(order.isDel, 0), eq(order.isSystemDel, 0),
    gte(invoice.id, 1), eq(invoice.uid, order.uid), eq(invoice.category, 'order'), eq(invoice.isPay, 1), eq(invoice.isDel, 0),
    inArray(invoice.type, [1, 2]), inArray(invoice.headerType, [1, 2]), inArray(invoice.isInvoice, [-1, 0, 1]),
    inArray(invoice.isRefund, [0, 1]), sql`${invoice.invoiceAmount} BETWEEN 0 AND 9999999999.99`,
    sql`${invoice.name} !~ '[[:cntrl:]]'`,
    sql`(${order.pid}=0 OR EXISTS (SELECT 1 FROM ${order} root WHERE root.id=${order.pid}
      AND root.pid=-1 AND root.uid=${order.uid} AND root.is_del=0 AND root.is_system_del=0
      AND root.paid=1 AND root.pay_type=${order.payType}
      AND ((root.supplier_id=${order.supplierId} AND root.store_id=${order.storeId})
        OR (root.supplier_id=0 AND root.store_id=0 AND root.supplier_allocation_status=2))))`,
    sql`NOT EXISTS (SELECT 1 FROM ${invoice} other WHERE other.is_del=0 AND other.id<>${invoice.id}
      AND (other.order_id=${order.id} OR (${order.pid}>0 AND other.order_id=${order.pid})))`,
    // Require the complete cart before counting or filtering. A legacy order
    // may be wholly 0/0, never a mixture with explicitly attributed rows.
    sql`EXISTS (SELECT 1 FROM ${cart} line WHERE line.oid=${order.id} GROUP BY line.oid
      HAVING count(*) BETWEEN 1 AND 200 AND sum(line.cart_num)=${order.totalNum}
      AND bool_and((line.uid=${order.uid} AND line.cart_num>0 AND line.product_id>0 AND line.is_gift IN (0,1)
        AND CASE WHEN octet_length(line.cart_info) BETWEEN 1 AND 65536 THEN
          CASE WHEN pg_input_is_valid(line.cart_info, 'jsonb') THEN jsonb_typeof(line.cart_info::jsonb)='object'
          ELSE false END ELSE false END) IS TRUE)
      AND sum(octet_length(line.cart_info))<=524288
      AND (bool_and((line.type=0 AND line.relation_id=0) IS TRUE)
        OR bool_and((line.type IN (0,2) AND line.relation_id=${order.supplierId}) IS TRUE)))`);
}

function predicate(supplierId: number, input: SupplierInvoiceFilters) {
  const pattern = '%' + input.keyword.replace(/[\\%_]/g, '\\$&') + '%';
  const status = input.status === 'pending' ? states.pending : input.status === 'refunded' ? states.refunded
    : input.status === '-1' ? states.rejected : input.status === '1' ? states.issued
    : input.status === '0' ? states.unissued : undefined;
  return and(visible(supplierId), status, input.start === null ? undefined : gte(invoice.addTime, input.start),
    input.end === null ? undefined : lte(invoice.addTime, input.end),
    !input.keyword ? undefined : or(input.field === 'invoice_name' ? undefined : ilike(order.orderId, pattern),
      input.field === 'order_number' ? undefined : ilike(invoice.name, pattern)));
}

const badItem = () => new ValidateException('发票关联商品快照无法核对');
function item(row: Awaited<ReturnType<typeof readSupplierCarts>>[number]) {
  const legacy = supplierSnapshotObject(row.snapshot?.productInfo), product = supplierSnapshotObject(row.snapshot?.product);
  const attr = supplierSnapshotObject(legacy?.attrInfo), sku = supplierSnapshotObject(row.snapshot?.sku);
  const name = product?.storeName ?? legacy?.store_name, spec = sku?.suk ?? attr?.suk ?? '';
  if (row.productId <= 0 || typeof name !== 'string' || !name.trim() || name.length > 512 ||
    typeof spec !== 'string' || spec.length > 512 || /[\p{Cc}]/u.test(name + spec)) throw badItem();
  for (const productId of [legacy?.id, product?.id, row.snapshot?.product_id]) {
    if (productId !== undefined && productId !== row.productId && productId !== String(row.productId)) throw badItem();
  }
  return { product_id: row.productId, product_name: name, sku: spec, quantity: row.cartNum, is_gift: row.isGift };
}

export class SupplierInvoiceReadService {
  constructor(private readonly container: Container, private readonly actor: SupplierVideoActor) {}

  private snapshot<T>(read: (db: DbClient) => Promise<T>) {
    return supplierReadSnapshot(this.container, async db => {
      await assertSupplierVideoAuthority(db, this.actor, 'supplier.order.view');
      const result = await read(db);
      await assertSupplierVideoAuthority(db, this.actor, 'supplier.order.view');
      return result;
    });
  }

  list(input: SupplierInvoiceFilters) {
    const where = predicate(this.actor.supplierId, input);
    return this.snapshot(async db => {
      const [total] = await db.select({ count: count() }).from(invoice).innerJoin(order, eq(order.id, invoice.orderId)).where(where);
      const list = await db.select({
        id: invoice.id, order_id: order.id, order_number: order.orderId, type: invoice.type, header_type: invoice.headerType,
        name: invoice.name, recorded_amount: invoice.invoiceAmount, issuance_state: invoice.isInvoice,
        is_refund: invoice.isRefund, invoice_time: invoice.invoiceTime, add_time: invoice.addTime,
      }).from(invoice).innerJoin(order, eq(order.id, invoice.orderId)).where(where)
        .orderBy(desc(invoice.addTime), desc(invoice.id)).limit(input.limit).offset(input.offset);
      return { list, count: total.count, page: input.page, limit: input.limit };
    });
  }

  chart(input: SupplierInvoiceFilters) {
    const where = predicate(this.actor.supplierId, input);
    const bucket = (key: keyof typeof states) => sql`count(*) FILTER (WHERE ${states[key]})`.mapWith(Number);
    return this.snapshot(async db => {
      const [result] = await db.select({ all: count(), pending: bucket('pending'), unissued: bucket('unissued'),
        issued: bucket('issued'), rejected: bucket('rejected'), refunded: bucket('refunded') })
        .from(invoice).innerJoin(order, eq(order.id, invoice.orderId)).where(where);
      return result;
    });
  }

  orderInfo(id: number, processingKey?: string) {
    return this.snapshot(async db => {
      const [row] = await db.select({ id: order.id, uid: order.uid, pid: order.pid, supplierId: order.supplierId,
        storeId: order.storeId, order_number: order.orderId, total_num: order.totalNum, pay_price: order.payPrice,
        pay_time: order.payTime, status: order.status, refund_status: order.refundStatus })
        .from(invoice).innerJoin(order, eq(order.id, invoice.orderId))
        .where(and(eq(invoice.id, id), visible(this.actor.supplierId))).limit(1);
      if (!row) throw missing();
      const carts = await readSupplierCarts(db, this.actor.supplierId, [row]);
      const review = await readSupplierOrderInvoiceReview(db, row);
      if (review.state !== 'recorded' || !review.record || review.record.id !== id || review.record.archived) throw missing();
      const processing = processingKey === undefined ? null : await supplierInvoiceForm(db, this.actor, id, processingKey);
      return { invoice: review.record, ...(processing ? { processing } : {}),
        order: { id: row.id, order_number: row.order_number, total_num: row.total_num, pay_price: row.pay_price,
          pay_time: row.pay_time, status: row.status, refund_status: row.refund_status },
        cart_items: carts.map(item) };
    });
  }
}
