import { and, asc, desc, eq, gte, inArray, ne, sql } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { expressCompany, storeOrder, storeOrderRefund } from '@/models/schema';
import { supplierOrderListInput } from '@/services/supplier/SupplierOrderListInput';
import { platformSupplierOrderListConditions } from '@/services/supplier/SupplierOrderListFilter';
import { readSupplierCarts } from '@/services/supplier/SupplierReadSupport';
import { NotFoundException, ValidateException } from '@/utils/errors';
import { AdminLegacyOrderSnapshot, legacyOrderHeader as header, legacyOrderItem,
  legacyOrderParentMatches as parentMatches } from './AdminLegacyOrderReadSupport';
import { adminOrderHistoryId, readLegacyAdminOrderHistory } from './AdminOrderHistoryService';
import { parseSupplierOrderStatisticsRange } from './AdminSupplierOrderStatisticsScreenService';

const listKeys = ['time', 'data', 'start_time', 'end_time', 'type', 'pay_type', 'paid', 'status', 'business_status',
  'field_key', 'real_name', 'order', 'order_id', 'uid', 'page', 'limit'];
const invalid = () => new ValidateException('供应商订单查询参数无效');
const missing = () => new NotFoundException('供应商订单不存在');
function scope(params: URLSearchParams, keys: string[]) {
  for (const [key, value] of params) {
    if ((key !== 'supplier_id' && !keys.includes(key)) || params.getAll(key).length !== 1 || /[\p{Cc}]/u.test(value)) throw invalid();
  }
  const id = params.get('supplier_id');
  if (!id || id === '0') return null;
  if (!/^[1-9]\d{0,9}$/u.test(id) || Number(id) > 2147483647) throw invalid();
  return Number(id);
}

function listQuery(params: URLSearchParams) {
  const supplierId = scope(params, listKeys);
  const query = Object.fromEntries(params);
  const terms = ['real_name', 'order', 'order_id', 'uid'].filter(key => params.has(key));
  if (terms.length > 1 || (params.has('status') && params.has('business_status')) ||
    (params.has('data') && params.has('time'))) throw invalid();
  // The PHP selector is a business state. Raw status=1 means shipped and
  // cannot implement the UI's status=1 (still awaiting fulfillment).
  if (params.has('status')) {
    query.business_status = query.status;
    delete query.status;
  }
  if (terms[0] === 'order_id' || terms[0] === 'uid') {
    if (params.has('field_key') || !query[terms[0]].trim()) throw invalid();
    query.field_key = terms[0];
    query.order = query[terms[0]];
  }
  query.field_key ??= 'all';
  if (params.has('time') || params.has('data')) {
    if (params.has('start_time') || params.has('end_time')) throw invalid();
    const time = query.time ?? query.data;
    if (time) {
      const range = parseSupplierOrderStatisticsRange(time);
      query.start_time = String(range.start);
      query.end_time = String(range.endExclusive - 1);
    }
  }
  const input = supplierOrderListInput(query);
  // The platform order view does not grant the Supplier UI's deleted-order history.
  if (input.businessStatus === -4 || (input.page - 1) * input.limit > 10000) throw invalid();
  return { input, supplierId };
}

function visible(supplierId: number | null) {
  return and(gte(storeOrder.supplierId, 1), supplierId === null ? undefined : eq(storeOrder.supplierId, supplierId),
    eq(storeOrder.isSystemDel, 0), eq(storeOrder.isDel, 0), gte(storeOrder.pid, -1), parentMatches);
}
async function reference(db: DbClient, id: number, supplierId: number | null) {
  const [row] = await db.select(header).from(storeOrder)
    .where(and(eq(storeOrder.id, id), visible(supplierId))).limit(1);
  if (!row) throw missing();
  return row;
}
type Order = Awaited<ReturnType<typeof reference>>;
async function withCartItems(db: DbClient, orders: Order[]) {
  if (!orders.length) return [];
  const carts = await readSupplierCarts(db, orders[0].supplier_id, orders);
  return orders.map(order => ({ ...order, cart_info: carts.filter(cart => cart.oid === order.id).map(legacyOrderItem) }));
}

/** Platform readers use order.view. Never derive a supplier JWT or delegate
 * platform authorization to a caller-supplied supplier_id. */
export class AdminLegacySupplierOrderService extends AdminLegacyOrderSnapshot {
  list(params: URLSearchParams) {
    const { supplierId, input } = listQuery(params);
    const where = and(visible(supplierId), ...platformSupplierOrderListConditions(input));
    const { page, limit } = input;
    return this.snapshot(async db => {
      const list = await db.select(header).from(storeOrder).where(where).orderBy(desc(storeOrder.id))
        .limit(limit).offset((page - 1) * limit);
      const [total] = await db.select({ count: sql<number>`count(*)::int` }).from(storeOrder).where(where);
      return { list, count: total.count, page, limit };
    });
  }

  info(value: unknown, params: URLSearchParams) {
    const id = adminOrderHistoryId(value), supplierId = scope(params, []);
    return this.snapshot(async db => {
      const row = await reference(db, id, supplierId);
      const [detail] = await withCartItems(db, [row]);
      return detail;
    });
  }

  status(value: unknown, params: URLSearchParams) {
    const id = adminOrderHistoryId(value), supplierId = scope(params, ['page', 'limit']);
    // Like the legacy platform status endpoint, return the complete ordered
    // history regardless of the caller's optional pagination controls.
    supplierOrderListInput(Object.fromEntries(params));
    return this.snapshot(async db => {
      await reference(db, id, supplierId);
      return readLegacyAdminOrderHistory(db, id);
    });
  }

  expressList(params: URLSearchParams) {
    if (params.size) throw invalid();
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

  splitCart(value: unknown, params: URLSearchParams) {
    const id = adminOrderHistoryId(value), supplierId = scope(params, []);
    return this.snapshot(async db => {
      const row = await reference(db, id, supplierId);
      let active = row;
      if (row.pid === -1) {
        // Resolve only a single pending shipment for the same owner. A direct
        // child lookup never falls through to siblings under a payment root.
        const pending = await db.select(header).from(storeOrder).where(and(
          visible(row.supplier_id), eq(storeOrder.pid, row.id), eq(storeOrder.uid, row.uid),
          eq(storeOrder.storeId, row.store_id), eq(storeOrder.status, 0), ne(storeOrder.refundStatus, 2),
        )).orderBy(asc(storeOrder.id)).limit(2);
        if (pending.length > 1) throw new ValidateException('订单存在多个待发货子单，请先完成数据核对');
        if (!pending.length) return [];
        active = pending[0];
      }
      if (active.status !== 0 || active.refund_status === 2) return [];
      if (active.paid !== 1 || active.shipping_type === 2 || ![0, 3].includes(active.refund_status)
        || [2, 3].includes(active.product_type)) throw new ValidateException('订单状态不允许拆分发货');
      // A conflicting refund owner must not make this order look shippable.
      const [refund] = await db.select({ id: storeOrderRefund.id }).from(storeOrderRefund).where(and(
        eq(storeOrderRefund.storeOrderId, active.id), eq(storeOrderRefund.isCancel, 0), eq(storeOrderRefund.isDel, 0),
        inArray(storeOrderRefund.refundType, [0, 1, 2, 4, 5]))).limit(1);
      if (refund) throw new ValidateException('订单存在进行中的售后');
      const carts = await readSupplierCarts(db, active.supplier_id, [active]);
      const seen = new Set<string>();
      return carts.flatMap(cart => {
        if (cart.cartNum < 0 || cart.refundNum < 0 || cart.refundNum > cart.cartNum
          || cart.splitSurplusNum < 0 || cart.splitSurplusNum > cart.cartNum || ![0, 1, 2].includes(cart.splitStatus)) {
          throw new ValidateException('订单商品数量或拆分状态不一致，请核对');
        }
        if (cart.splitStatus === 2 || !cart.splitSurplusNum) return [];
        if (!cart.cartId || cart.cartId !== cart.cartId.trim() || seen.has(cart.cartId)) throw new ValidateException('订单商品快照 ID 无效或重复');
        seen.add(cart.cartId);
        return [legacyOrderItem(cart)];
      });
    });
  }

  split(value: unknown, params: URLSearchParams) {
    const id = adminOrderHistoryId(value), supplierId = scope(params, ['page', 'limit']);
    const { page, limit } = supplierOrderListInput(Object.fromEntries(params));
    return this.snapshot(async db => {
      const row = await reference(db, id, supplierId);
      const children = row.pid === 0 ? [row] : await db.select(header).from(storeOrder)
        .where(and(visible(row.supplier_id), eq(storeOrder.pid, row.pid > 0 ? row.pid : row.id),
          eq(storeOrder.uid, row.uid), eq(storeOrder.storeId, row.store_id))).orderBy(asc(storeOrder.id)).limit(201);
      if (children.length > 200) throw new ValidateException('供应商拆单明细过多');
      const items = await withCartItems(db, children);
      return params.has('page') || params.has('limit') ? items.slice((page - 1) * limit, page * limit) : items;
    });
  }
}
