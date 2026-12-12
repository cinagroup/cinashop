import { sql } from 'drizzle-orm';
import type { Container } from '@/lib/di';
import { storeOrder, storeOrderInvoice as invoice, user, userBrokerage, userExtract, userRecharge } from '@/models/schema';
import type { AdminAuthorityActor } from './AdminAuthorityWriteService';
import { commissionExportFilter } from './AdminCommissionReadService';
import { dateCell, exportPage, readFinancialExport, textCell, type Projection } from './AdminFinancialExportManifest';
import { invoiceExportPage } from './AdminInvoiceService';
import { rechargeExportFilter } from './AdminRechargeOrderService';

function recharges(parameters: URLSearchParams): Projection {
  const { filters, ...page } = exportPage(parameters);
  const { query, where, labels } = rechargeExportFilter(filters);
  const types = sql.join(labels.map(([key, label]) => sql`WHEN ${key} THEN ${label}::text`), sql` `);
  const from = sql`FROM ${userRecharge} LEFT JOIN ${user} ON ${user.uid}=${userRecharge.uid} WHERE ${where ?? sql`true`}`;
  return { ...page, domain: 'recharge_order', filters: query, filename: '充值订单',
    countFrom: from,
    header: ['ID', '会员ID', '用户昵称', '订单号', '支付金额', '赠送金额', '支付状态', '充值类型', '支付时间'],
    keys: ['id', 'uid', 'nickname', 'order_id', 'price', 'give_price', 'paid_type', 'recharge_type_label', 'pay_time'],
    select: sql`SELECT ${userRecharge.id} AS row_id, ${userRecharge.id} AS sort_key,
      jsonb_build_array(${userRecharge}.xmin::text, ${user}.xmin::text) AS version,
      (${userRecharge.price}::text !~ '^[0-9]+[.][0-9]{2}$' OR ${userRecharge.givePrice}::text !~ '^[0-9]+[.][0-9]{2}$') AS invalid_money,
      ARRAY[${userRecharge.id}::text, ${userRecharge.uid}::text, ${textCell(user.nickname)}, ${textCell(userRecharge.orderId)},
        ${userRecharge.price}::text, ${userRecharge.givePrice}::text,
        CASE ${userRecharge.paid} WHEN 1 THEN '已支付' WHEN 0 THEN '待付款' ELSE '状态异常' END,
        CASE ${userRecharge.rechargeType} ${types} ELSE '其他充值' END, ${dateCell(userRecharge.payTime)}]::text[] AS cells
      ${from}` };
}

function commissions(parameters: URLSearchParams): Projection {
  const { filters, ...page } = exportPage(parameters);
  const { query, where } = commissionExportFilter(filters);
  const from = sql`FROM ${user} LEFT JOIN ${userBrokerage} ON ${user.uid}=${userBrokerage.uid}
    WHERE ${where ?? sql`true`} GROUP BY ${user.uid}`;
  // Aggregate each relation separately. Date filters select users via the
  // brokerage ledger, never the all-time withdrawal amounts or current balances.
  return { ...page, domain: 'commission', filters: query, filename: '佣金记录',
    countFrom: from,
    header: ['昵称', '总佣金金额', '账户余额', '账户佣金', '累计提现（含待审核及手续费）', '最近匹配流水时间'],
    keys: ['nickname', 'sum_number', 'now_money', 'brokerage_price', 'extract_price', 'time'],
    select: sql`WITH matched AS MATERIALIZED (
      SELECT ${user.uid} AS id, ${user.nickname} AS nickname, ${user.nowMoney} AS balance,
        ${user.brokeragePrice} AS brokerage, ${user}.xmin::text AS version,
        coalesce(max(${userBrokerage.id}),0) AS sort_key, coalesce(max(${userBrokerage.addTime}),0) AS last_time
      ${from}, ${user}.xmin::text
    ), withdrawals AS (
      SELECT ${userExtract.uid} AS id, sum(${userExtract.extractPrice} + ${userExtract.extractFee}) AS amount
      FROM ${userExtract} INNER JOIN matched m ON m.id=${userExtract.uid}
      WHERE ${userExtract.status} IN (0,1) GROUP BY ${userExtract.uid}
    ) SELECT m.id AS row_id, m.sort_key, m.version,
      (m.balance::text !~ '^[0-9]+[.][0-9]{2}$' OR m.brokerage::text !~ '^[0-9]+[.][0-9]{2}$'
        OR coalesce(w.amount,0.00)::text !~ '^[0-9]+[.][0-9]{2}$') AS invalid_money,
      ARRAY[${textCell(sql`m.nickname`)}, (m.brokerage+coalesce(w.amount,0.00))::text,
        m.balance::text, m.brokerage::text, coalesce(w.amount,0.00)::text, ${dateCell(sql`m.last_time`)}]::text[] AS cells
      FROM matched m LEFT JOIN withdrawals w ON w.id=m.id` };
}

/** Match the eight columns of the Admin currentInvoicePageCsv consumer.
 * Keep the order amount distinct from the customer's recorded application. */
function invoices(parameters: URLSearchParams): Projection {
  const { query, where } = invoiceExportPage(parameters);
  return { domain: 'invoice', filters: query, filename: '发票申请', snapshot: null,
    page: query.page, limit: query.limit, offset: 0,
    header: ['订单号', '订单金额', '发票类型', '发票抬头类型', '发票抬头名称', '下单时间', '开票状态', '订单状态'],
    keys: ['order_number', 'pay_price', 'type', 'header_type', 'name', 'add_time', 'is_invoice', 'order_status'],
    select: sql`SELECT ${invoice.id} AS row_id, ${invoice.addTime} AS sort_key,
      jsonb_build_array(${invoice}.xmin::text, ${storeOrder}.xmin::text) AS version,
      (${storeOrder.id} IS NOT NULL AND ${storeOrder.payPrice}::text !~ '^[0-9]+[.][0-9]{2}$') AS invalid_money,
      ARRAY[${textCell(storeOrder.orderId)}, coalesce(${storeOrder.payPrice}::text,''),
        CASE ${invoice.type} WHEN 1 THEN '电子普通发票' WHEN 2 THEN '纸质专用发票' ELSE '未知票种（'||${invoice.type}||'）' END,
        CASE ${invoice.headerType} WHEN 1 THEN '个人' WHEN 2 THEN '企业' ELSE '未知抬头类型（'||${invoice.headerType}||'）' END,
        ${textCell(invoice.name)}, CASE WHEN ${storeOrder.id} IS NULL THEN '' ELSE ${dateCell(storeOrder.addTime)} END,
        CASE ${invoice.isInvoice} WHEN 1 THEN '已开票' WHEN -1 THEN '已拒绝' WHEN 0 THEN '待开票' ELSE '历史异常状态（'||${invoice.isInvoice}||'）' END,
        CASE WHEN ${storeOrder.id} IS NULL THEN '关联订单异常' WHEN ${storeOrder.refundStatus}=1 THEN '退款中'
          WHEN ${storeOrder.refundStatus}>0 THEN '已退款' ELSE CASE ${storeOrder.status} WHEN 0 THEN '未发货'
            WHEN 1 THEN '待收货' WHEN 2 THEN '待评价' WHEN 3 THEN '已完成' ELSE '未知状态（'||${storeOrder.status}||'）' END END]::text[] AS cells
      FROM ${invoice} LEFT JOIN ${storeOrder} ON ${storeOrder.id}=${invoice.orderId}
      WHERE ${where ?? sql`true`} ORDER BY ${invoice.addTime} DESC, ${invoice.id} DESC LIMIT ${query.limit} OFFSET ${query.offset}` };
}

export class AdminLegacyFinanceExportService {
  constructor(private readonly container: Container, private readonly actor: AdminAuthorityActor) {}

  userRecharge(params: URLSearchParams) { return this.read(recharges(params)); }
  userCommission(params: URLSearchParams) { return this.read(commissions(params)); }
  invoiceExport(params: URLSearchParams) { return this.read(invoices(params)); }

  private read(source: Projection) {
    return readFinancialExport(this.container, this.actor, source.domain, () => source);
  }
}
