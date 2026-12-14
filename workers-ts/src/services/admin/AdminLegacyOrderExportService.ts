import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { storeOrder as order } from '@/models/schema';
import { boundedOrderCartRows } from '@/services/supplier/SupplierReadSupport';
import { ApiErrorCode, AuthException, NotFoundException, ValidateException } from '@/utils/errors';
import type { AdminAuthorityActor, AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { dateCell, exportPage, readFinancialExport, textCell } from './AdminFinancialExportManifest';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { excludeDelegatedOrders, selfOperatedOrderScope, verifySelfOperatedCartRows } from './AdminSelfOperatedOrderScope';

const missing = () => new NotFoundException('部分订单不可用于平台自营订单导出');
const invalid = () => new ValidateException('请明确选择最多250个自营订单，普通导出仅支持单页');
const maximum = 250;

function selection(parameters: URLSearchParams) {
  const { page, filters, snapshot, limit } = exportPage(parameters);
  const ids = filters.get('ids')?.split(',') ?? [];
  if (page !== 1 || filters.get('selection') !== 'exact' || (filters.get('type') ?? '0') !== '0'
    || [...filters.keys()].some(name => !['ids', 'selection', 'type'].includes(name))
    || !ids.length || ids.length > maximum || ids.length > limit || new Set(ids).size !== ids.length
    || ids.some(id => !/^[1-9]\d{0,9}$/u.test(id) || Number(id) > 2147483647)) throw invalid();
  return { ids: ids.map(Number).sort((a, b) => a - b), snapshot, limit: Math.min(limit, maximum) };
}

export function assertPlatformExporter(live: AdminAuthorityLiveActor) {
  if (live.divisionId !== 0) throw new AuthException('无权导出平台自营订单', ApiErrorCode.ERR_AUTH);
}

export async function verifiedOrderExportScope(tx: DbClient, actor: AdminAuthorityActor, ids: number[],
  configured: boolean, missing: () => Error, paidOnly = false) {
  const scope = and(selfOperatedOrderScope(ids), eq(order.divisionId, 0), eq(order.divisionAgentId, 0),
    eq(order.divisionStaffId, 0), paidOnly ? eq(order.paid, 1) : inArray(order.paid, [0, 1]),
    sql`${order.orderId} ~ '^[A-Za-z0-9_-]{1,32}$' AND ${order.orderId} <> '0' AND ${order.orderId} !~ '^1[3-9][0-9]{9}$'
      AND ${order.orderId} NOT IN (${order.userPhone},${order.verifyCode},${order.tradeNo},${order.realName},${order.userAddress})`);
  const rows = await tx.select({ id: order.id, uid: order.uid, total: order.totalNum }).from(order).where(scope);
  if (rows.length !== ids.length) throw missing();
  await excludeDelegatedOrders(tx, ids, configured, missing);
  const carts = await boundedOrderCartRows(tx, rows, 65536, 2000);
  const grouped = new Map<number, typeof carts>();
  for (const cart of carts) {
    const current = grouped.get(cart.oid);
    if (current) current.push(cart);
    else grouped.set(cart.oid, [cart]);
  }
  for (const row of rows) verifySelfOperatedCartRows(row, grouped.get(row.id) ?? [], missing);
  await assertAdminLegacyProductReadDeadline(tx, actor);
  return scope;
}

// Ordinary orders only. A selection is indivisible: no expanding a payment
// header to children, dropping a foreign ID, or falling back to a broad list.
export async function orderExport(container: Container, actor: AdminAuthorityActor, params: URLSearchParams, configured: boolean) {
  const { ids, snapshot, limit } = selection(params);
  const result = await readFinancialExport(container, actor, 'order', async (live, tx) => {
    assertPlatformExporter(live);
    const scope = await verifiedOrderExportScope(tx, actor, ids, configured, missing);
    const amounts = [order.totalPrice, order.payPrice, order.payPostage, order.couponPrice, order.deductionPrice];
    const invalidAmount = sql.join(amounts.map(column => sql`${column}::text !~ '^[0-9]+[.][0-9]{2}$'`), sql` OR `);
    return {
      domain: 'order', filename: '平台自营订单', filters: { ids, selection: 'exact', type: 0 }, page: 1, limit, offset: 0, snapshot,
      header: ['订单编号', '订单号', '件数', '订单金额', '支付金额', '支付运费', '优惠券抵扣', '积分抵扣', '支付状态',
        '订单状态码', '退款状态码', '支付时间', '下单时间'],
      keys: ['id', 'order_id', 'total_num', 'total_price', 'pay_price', 'pay_postage', 'coupon_price', 'deduction_price',
        'paid', 'status', 'refund_status', 'pay_time', 'add_time'],
      select: sql`SELECT ${order.id} AS row_id, ${order.addTime} AS sort_key, ${order}.xmin::text AS version,
        (${invalidAmount}) AS invalid_money,
        ARRAY[${order.id}::text, ${textCell(order.orderId)}, ${order.totalNum}::text,
          ${order.totalPrice}::text, ${order.payPrice}::text, ${order.payPostage}::text, ${order.couponPrice}::text,
          ${order.deductionPrice}::text, CASE WHEN ${order.paid}=1 THEN '已支付' ELSE '未支付' END,
          ${textCell(sql`${order.status}::text`)}, ${textCell(sql`${order.refundStatus}::text`)},
          ${dateCell(order.payTime)}, ${dateCell(order.addTime)}] AS cells FROM ${order} WHERE ${scope}`,
    };
  });
  if (result.count !== ids.length || result.export.length !== ids.length) throw missing();
  return result;
}
