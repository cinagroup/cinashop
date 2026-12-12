import { and, asc, eq, gte, inArray, ne } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { storeOrder, storeOrderRefund } from '@/models/schema';
import { boundedOrderCartRows, parseSupplierSnapshot, supplierCartGiftFlag } from '@/services/supplier/SupplierReadSupport';
import { NotFoundException, ValidateException } from '@/utils/errors';
import { adminOrderHistoryId } from './AdminOrderHistoryService';
import { AdminLegacyOrderSnapshot, legacyOrderHeader, legacyOrderItem,
  legacyOrderParentMatches } from './AdminLegacyOrderReadSupport';

const header = { ...legacyOrderHeader, user_address: storeOrder.userAddress,
  total_price: storeOrder.totalPrice, total_postage: storeOrder.totalPostage,
  pay_postage: storeOrder.payPostage, coupon_price: storeOrder.couponPrice,
  deduction_price: storeOrder.deductionPrice, refund_price: storeOrder.refundPrice,
  mark: storeOrder.mark };
const visible = () => and(eq(storeOrder.isDel, 0), eq(storeOrder.isSystemDel, 0),
  gte(storeOrder.supplierId, 0), gte(storeOrder.storeId, 0), gte(storeOrder.pid, -1), legacyOrderParentMatches);

async function reference(db: DbClient, id: number) {
  const [row] = await db.select(header).from(storeOrder).where(and(eq(storeOrder.id, id), visible())).limit(1);
  if (!row) throw new NotFoundException('订单不存在');
  return row;
}
type Order = Awaited<ReturnType<typeof reference>>;

async function children(db: DbClient, root: Order) {
  if (root.pid !== -1) return [];
  const rows = await db.select(header).from(storeOrder).where(and(visible(), eq(storeOrder.pid, root.id),
    eq(storeOrder.uid, root.uid))).orderBy(asc(storeOrder.id)).limit(201);
  if (rows.length > 200) throw new ValidateException('订单子单过多，请按子单号查询');
  return rows;
}

function ownsCart(order: Order, type: number, relationId: number) {
  if (type === 1) return order.store_id > 0 && relationId === order.store_id;
  if (type === 2 || (type === 0 && relationId > 0)) return order.supplier_id > 0 && relationId === order.supplier_id;
  return type === 0 && relationId === 0 && order.supplier_id === 0 && order.store_id === 0;
}

async function items(db: DbClient, orders: Order[], sourceChildren: Order[] = []) {
  if (!orders.length) return [];
  const carts = await boundedOrderCartRows(db, orders, 65536, 200);
  const owners = new Map(orders.map(order => [order.id, order]));
  const explicit = new Set(carts.filter(cart => cart.type !== 0 || cart.relationId !== 0).map(cart => cart.oid));
  return carts.map(cart => {
    const order = owners.get(cart.oid);
    // A payment root can contain original source carts for multiple owners.
    // Only visible children in this same snapshot may attest those owners.
    if (!order || cart.uid !== order.uid || cart.oversized ||
      (explicit.has(cart.oid) && !ownsCart(order, cart.type, cart.relationId)
        && !(order.pid === -1 && sourceChildren.some(child => child.pid === order.id
          && ownsCart(child, cart.type, cart.relationId))))) {
      throw new ValidateException('订单商品归属不一致或明细过大，请核对');
    }
    supplierCartGiftFlag(cart.isGift);
    const item = legacyOrderItem({ ...cart, snapshot: parseSupplierSnapshot(cart.cartInfo, 65536) });
    return { oid: cart.oid, splitStatus: cart.splitStatus, item };
  });
}

function params(query: URLSearchParams, paged = false) {
  for (const [key, value] of query) {
    if (!paged || !['page', 'limit'].includes(key) || query.getAll(key).length !== 1 ||
      !/^[1-9]\d{0,4}$/u.test(value) || Number(value) > (key === 'page' ? 10000 : 100)) {
      throw new ValidateException('订单查询参数无效');
    }
  }
  if (!query.has('page') && !query.has('limit')) return null;
  const page = Number(query.get('page') ?? '1'), limit = Number(query.get('limit') ?? '20');
  return { start: (page - 1) * limit, end: page * limit };
}

export class AdminLegacyOrderReadService extends AdminLegacyOrderSnapshot {
  info(value: unknown, query: URLSearchParams) {
    const id = adminOrderHistoryId(value);
    params(query);
    return this.snapshot(async db => {
      const order = await reference(db, id);
      const split = await children(db, order);
      const carts = await items(db, [order], split);
      return { ...order, cart_info: carts.map(row => row.item), split_order: split.map(row => ({
        id: row.id, pid: row.pid, order_id: row.order_id, supplier_id: row.supplier_id, store_id: row.store_id,
        total_num: row.total_num, pay_price: row.pay_price, status: row.status, refund_status: row.refund_status,
      })) };
    });
  }

  split(value: unknown, query: URLSearchParams) {
    const id = adminOrderHistoryId(value), page = params(query, true);
    return this.snapshot(async db => {
      const order = await reference(db, id);
      // A child lookup never expands to other shipments under the same root.
      const rows = order.pid === -1 ? await children(db, order) : [order];
      const carts = await items(db, rows);
      return (page ? rows.slice(page.start, page.end) : rows).map(row => ({
        ...row, cart_info: carts.filter(cart => cart.oid === row.id).map(cart => cart.item),
      }));
    });
  }

  splitCart(value: unknown, query: URLSearchParams) {
    const id = adminOrderHistoryId(value);
    params(query);
    return this.snapshot(async db => {
      const order = await reference(db, id);
      let active = order;
      if (order.pid === -1) {
        // Resolve one pending fulfillment in the requested owner's scope.
        // Refunded leaves can still have raw status zero.
        const pending = await db.select(header).from(storeOrder).where(and(visible(), eq(storeOrder.pid, order.id),
          eq(storeOrder.uid, order.uid), eq(storeOrder.supplierId, order.supplier_id), eq(storeOrder.storeId, order.store_id),
          eq(storeOrder.status, 0), ne(storeOrder.refundStatus, 2))).orderBy(asc(storeOrder.id)).limit(2);
        if (pending.length > 1) throw new ValidateException('订单存在多个待发货子单，请先完成数据核对');
        if (!pending.length) return [];
        active = pending[0];
      }
      if (active.status !== 0 || active.refund_status === 2) return [];
      if (active.paid !== 1 || active.shipping_type === 2 || ![0, 3].includes(active.refund_status)
        || [2, 3].includes(active.product_type)) throw new ValidateException('订单状态不允许拆分发货');
      const [refund] = await db.select({ id: storeOrderRefund.id }).from(storeOrderRefund).where(and(
        eq(storeOrderRefund.storeOrderId, active.id), eq(storeOrderRefund.isCancel, 0), eq(storeOrderRefund.isDel, 0),
        inArray(storeOrderRefund.refundType, [0, 1, 2, 4, 5]))).limit(1);
      if (refund) throw new ValidateException('订单存在进行中的售后');
      const carts = await items(db, [active]);
      const seen = new Set<string>();
      return carts.flatMap(({ item, splitStatus }) => {
        if (item.cart_num < 0 || item.refund_num < 0 || item.refund_num > item.cart_num ||
          item.surplus_num < 0 || item.surplus_num > item.cart_num || ![0, 1, 2].includes(splitStatus)) {
          throw new ValidateException('订单商品数量或拆分状态不一致，请核对');
        }
        if (splitStatus === 2 || item.surplus_num === 0) return [];
        if (!item.cart_id || seen.has(item.cart_id)) throw new ValidateException('订单商品快照 ID 无效或重复');
        seen.add(item.cart_id);
        return [item];
      });
    });
  }
}
