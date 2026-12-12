import { and, count, desc, eq, gte, ilike, lt, or } from 'drizzle-orm';
import type { Container } from '@/lib/di';
import { storeOrder, storeOrderRefund as refund, systemSupplier } from '@/models/schema';
import { readStaffRefundHistory } from '@/services/order/RefundReadSnapshot';
import { readSupplierRefundApplicationReview, supplierRefundApplicationCartInfo,
  supplierRefundApplicationOrderColumns } from '@/services/supplier/SupplierRefundApplicationReview';
import { NotFoundException, ValidateException } from '@/utils/errors';
import { adminRefundId } from './AdminRefundReadService';
import { parseSupplierOrderStatisticsRange } from './AdminSupplierOrderStatisticsScreenService';
import { supplierFinanceSnapshot, visibleSupplierFinanceOrder, type AdminSupplierFinanceScope } from './AdminSupplierFinanceScope';

const supplierLabel = and(eq(systemSupplier.id, refund.supplierId), eq(systemSupplier.isDel, 0));
const fields = {
  id: refund.id, supplier_id: refund.supplierId, store_id: refund.storeId, uid: refund.uid,
  supplier_name: systemSupplier.supplierName,
  refund_order_id: refund.orderId, store_order_id: refund.storeOrderId, order_id: storeOrder.orderId,
  apply_type: refund.applyType, apply_price: refund.applyPrice, refund_type: refund.refundType,
  refund_num: refund.refundNum, refund_price: refund.refundPrice, refunded_price: refund.refundedPrice,
  refund_reason: refund.refundReason, refuse_reason: refund.refuseReason, remark: refund.remark,
  add_time: refund.addTime, refunded_time: refund.refundedTime, pay_type: storeOrder.payType,
  pay_price: storeOrder.payPrice,
};

function visible(scope: AdminSupplierFinanceScope) {
  return and(visibleSupplierFinanceOrder(scope), eq(refund.uid, storeOrder.uid), eq(refund.supplierId, storeOrder.supplierId),
    eq(refund.storeId, storeOrder.storeId), eq(refund.isCancel, 0), eq(refund.isDel, 0));
}

const keys = ['page', 'limit', 'order_id', 'keyword', 'refund_reason', 'apply_type', 'refund_type', 'status', 'time', 'data'];
const invalid = () => new ValidateException('供应商售后查询参数无效');
function filters(params: URLSearchParams) {
  for (const [key, value] of params) {
    if (!keys.includes(key) || params.getAll(key).length !== 1 || /[\p{Cc}]/u.test(value)) throw invalid();
  }
  if ((params.has('keyword') && params.has('order_id')) || (params.has('status') && params.has('refund_type'))
    || (params.has('time') && params.has('data'))) throw invalid();
  const date = params.get('time') ?? params.get('data');
  const range = date ? parseSupplierOrderStatisticsRange(date) : undefined;
  const page = params.get('page') ?? '1', limit = params.get('limit') ?? '20';
  if (!/^[1-9]\d{0,4}$/.test(page) || !/^[1-9]\d{0,2}$/.test(limit) || Number(limit) > 100) throw invalid();
  const offset = (Number(page) - 1) * Number(limit);
  const status = params.get('refund_type') ?? params.get('status'), apply = params.get('apply_type');
  const reason = params.get('refund_reason')?.trim();
  const term = (params.get('keyword') ?? params.get('order_id') ?? '').trim();
  if (offset > 10000 || (status && !/^[0-6]$/.test(status)) || (apply && !/^[1-4]$/.test(apply)) ||
    (reason && reason.length > 255) || term.length > 64) throw invalid();
  const search = '%' + term.replace(/[\\%_]/g, '\\$&') + '%';
  return { page: Number(page), limit: Number(limit), offset,
    where: and(range && gte(refund.addTime, range.start), range && lt(refund.addTime, range.endExclusive),
      status ? eq(refund.refundType, Number(status)) : undefined,
      apply ? eq(refund.applyType, Number(apply)) : undefined, reason ? eq(refund.refundReason, reason) : undefined,
      term ? or(ilike(refund.orderId, search), ilike(storeOrder.orderId, search)) : undefined) };
}

export class AdminLegacySupplierRefundReadService {
  constructor(private readonly container: Container, private readonly scope: AdminSupplierFinanceScope) {}

  list(params: URLSearchParams) {
    const { page, limit, offset, where } = filters(params);
    const predicate = and(visible(this.scope), where);
    return supplierFinanceSnapshot(this.container, this.scope, 'refund.view', async db => {
      const [total] = await db.select({ count: count() }).from(refund)
        .innerJoin(storeOrder, eq(storeOrder.id, refund.storeOrderId)).where(predicate);
      const list = await db.select(fields).from(refund).innerJoin(storeOrder, eq(storeOrder.id, refund.storeOrderId))
        .leftJoin(systemSupplier, supplierLabel).where(predicate).orderBy(desc(refund.id)).limit(limit).offset(offset);
      return { list, count: total.count, page, limit };
    });
  }

  detail(rawId: unknown) {
    const id = adminRefundId(rawId);
    return supplierFinanceSnapshot(this.container, this.scope, 'refund.view', async db => {
      const [row] = await db.select({
        detail: { ...fields, is_cancel: refund.isCancel, refund_explain: refund.refundExplain,
          refund_express: refund.refundExpress, refund_express_name: refund.refundExpressName,
          refund_goods_explain: refund.refundGoodsExplain },
        cart: supplierRefundApplicationCartInfo, order: supplierRefundApplicationOrderColumns,
      }).from(refund).innerJoin(storeOrder, eq(storeOrder.id, refund.storeOrderId))
        .leftJoin(systemSupplier, supplierLabel).where(and(eq(refund.id, id), visible(this.scope))).limit(1);
      if (!row) throw new NotFoundException('供应商售后记录不存在');
      const { detail } = row;
      const claim = { id: detail.id, storeOrderId: detail.store_order_id, orderId: detail.refund_order_id,
        uid: detail.uid, supplierId: detail.supplier_id, storeId: detail.store_id, refundType: detail.refund_type,
        refundNum: detail.refund_num, refundPrice: detail.refund_price, refundedPrice: detail.refunded_price,
        isCancel: detail.is_cancel, cartInfo: row.cart };
      // The supplier's own review includes recipient and delivery instructions.
      // A platform refund viewer gets the authorized application items only.
      const { order_context: _private, ...application_review } = await readSupplierRefundApplicationReview(db, claim, row.order);
      const history = await readStaffRefundHistory(db, { ...claim,
        cartInfo: row.cart && new TextEncoder().encode(row.cart).length > 65536 ? null : row.cart });
      return { ...detail, application_review, refundHistory: history };
    });
  }
}
