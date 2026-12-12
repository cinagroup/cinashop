import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import { withTx, type Container, type DbClient } from '@/lib/di';
import { storeOrder, storeOrderInvoice as invoice, user, userBrokerage, userExtract, userRecharge } from '@/models/schema';
import { ApiErrorCode, AuthException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, assertAdminAuthoritySession, loadAdminAuthorityReadActor,
  type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { commissionExportFilter } from './AdminCommissionReadService';
import { invoiceExportPage } from './AdminInvoiceService';
import { hasAdminPermission } from './AdminPermissionService';
import { rechargeExportFilter } from './AdminRechargeOrderService';
import { activityHash } from './AdminSeckillActivityInput';

const MAX_ROWS = 100_000, MAX_BYTES = 16 * 1024 * 1024, MAX_RESPONSE = 4 * 1024 * 1024;
const encoder = new TextEncoder();
const invalid = () => new ValidateException('财务导出参数无效');
type Domain = 'recharge_order' | 'commission' | 'invoice';
interface Projection {
  domain: Domain; header: string[]; keys: string[]; filename: string; select: SQL; filters: unknown;
  page: number; limit: number; offset: number; snapshot: string | null; countFrom?: SQL;
}

function exportPage(parameters: URLSearchParams) {
  const filters = new URLSearchParams(parameters);
  for (const [key, value] of filters) {
    if (filters.getAll(key).length !== 1 || /[\p{Cc}]/u.test(value)) throw invalid();
  }
  const raw = filters.get('page') ?? '1', size = filters.get('limit') ?? '1000', snapshot = filters.get('snapshot');
  if (!/^[1-9]\d{0,5}$/.test(raw) || !/^[1-9]\d{0,3}$/.test(size) || Number(size) > 1000 ||
    (snapshot !== null && !/^[a-f0-9]{64}$/.test(snapshot)) || (Number(raw) > 1 && !snapshot)) throw invalid();
  const page = Number(raw), limit = Number(size), offset = (page - 1) * limit;
  if (offset >= MAX_ROWS) throw invalid();
  for (const key of ['page', 'limit', 'snapshot']) filters.delete(key);
  return { page, limit, offset, snapshot, filters };
}

// Apply formula protection before computing either the snapshot or quoted CSV size.
const prefix = '^([\\x01-\\x20\\x7f-\\x9f\u00a0\u1680\u2000-\u200b\u2028\u2029\u202f\u205f\u3000\ufeff]*[=+@-]|[\\x09\\x0a\\x0d])';
const textCell = (value: SQLWrapper) => sql`CASE WHEN ${value} ~ ${prefix} THEN chr(39)||${value} ELSE coalesce(${value},'') END`;
const dateCell = (value: SQLWrapper) => sql`CASE WHEN ${value}=0 THEN '—'
  ELSE to_char(to_timestamp(${value}) AT TIME ZONE 'Asia/Shanghai','YYYY/MM/DD HH24:MI') END`;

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

async function authorize(tx: DbClient, actor: AdminAuthorityActor, domain: Domain) {
  const live = await loadAdminAuthorityReadActor(tx, actor, domain + '.export');
  if (live.level !== 0 && !hasAdminPermission(live.keys, domain + '.view')) {
    throw new AuthException('缺少对应的查看权限', ApiErrorCode.ERR_AUTH);
  }
}

async function manifest(tx: DbClient, actor: AdminAuthorityActor, source: Projection) {
  const { page, limit, offset, keys, header, domain } = source;
  let expected: number | undefined;
  if (source.countFrom) {
    const [size] = await tx.execute(sql`SELECT count(*)::int AS n FROM
      (SELECT 1 ${source.countFrom} LIMIT ${MAX_ROWS + 1}) bounded`);
    expected = Number(size?.n);
    if (!Number.isSafeInteger(expected) || expected > MAX_ROWS) throw new ValidateException('导出超过100000行，请缩小查询范围');
  }
  // Only page rows leave PostgreSQL. Fingerprint all ordered projection rows,
  // including row identity, so changing another page invalidates this cursor.
  const [result] = await tx.execute(sql`WITH projected AS MATERIALIZED (${source.select}),
    ranked AS (SELECT *, row_number() OVER (ORDER BY sort_key DESC, row_id DESC) AS pos FROM projected)
    SELECT count(*)::int AS total, coalesce(bool_or(invalid_money),false) AS invalid_money,
      coalesce(sum((SELECT sum(octet_length(replace(cell,'"','""'))+2) FROM unnest(cells) cell)+${keys.length + 1}::int),0)::text AS bytes,
      encode(sha256(convert_to(coalesce(string_agg(encode(sha256(convert_to(
        jsonb_build_array(row_id,sort_key,version,cells)::text,'UTF8')),'hex'),'' ORDER BY pos),''),'UTF8')),'hex') AS fingerprint,
      coalesce(jsonb_agg(cells ORDER BY pos) FILTER (WHERE pos>${offset} AND pos<=${offset+limit}), '[]'::jsonb) AS items
    FROM ranked`);
  const count = Number(result?.total);
  if (!Number.isSafeInteger(count) || count < 0 || count !== (expected ?? count) ||
    typeof result.fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(result.fingerprint)) {
    throw new ValidateException('财务导出快照不完整，请重试');
  }
  if (result.invalid_money !== false) throw new ValidateException('导出记录含异常金额，请先核对');
  const csvBytes = Number(result.bytes) + encoder.encode('\ufeff' + header.map(name => '"' + name.replaceAll('"', '""') + '"').join(',') + '\r\n').byteLength;
  if (!Number.isSafeInteger(csvBytes) || csvBytes > MAX_BYTES) throw new ValidateException('导出超过16MiB，请缩小查询范围');
  const single = domain === 'invoice';
  const snapshot = await activityHash({ version: 1, domain, actorId: actor.id, filters: source.filters, header, keys, limit,
    count, csvBytes, fingerprint: result.fingerprint });
  if (source.snapshot !== null && source.snapshot !== snapshot) throw new ValidateException('财务导出数据已变化，请重新开始');
  if (page > 1 && offset >= count) throw new ValidateException('导出页码超出结果范围');
  if (!Array.isArray(result.items) || result.items.length !== Math.min(limit, count - offset)) {
    throw new ValidateException('导出结果不完整，请重试');
  }
  const rows = result.items.map((cells: unknown) => {
    if (!Array.isArray(cells) || cells.length !== keys.length || cells.some(value => typeof value !== 'string')) {
      throw new ValidateException('财务导出字段异常');
    }
    return Object.fromEntries(keys.map((key, i) => [key, cells[i]]));
  });
  const output = { header, filekey: keys, export: rows, filename: source.filename, count, page, limit,
    has_more: !single && offset + rows.length < count, snapshot, csv_bytes: csvBytes,
    max_rows: single ? limit : MAX_ROWS, max_bytes: MAX_BYTES, timezone: 'Asia/Shanghai' };
  if (encoder.encode(JSON.stringify(output)).byteLength > MAX_RESPONSE - 1024) throw new ValidateException('导出单页超过4MiB，请减少条数');
  return output;
}

export class AdminLegacyFinanceExportService {
  constructor(private readonly container: Container, private readonly actor: AdminAuthorityActor) {}

  userRecharge(params: URLSearchParams) { return this.read(recharges(params)); }
  userCommission(params: URLSearchParams) { return this.read(commissions(params)); }
  invoiceExport(params: URLSearchParams) { return this.read(invoices(params)); }

  private read(source: Projection) {
    assertAdminAuthoritySession(this.actor);
    return withTx(this.container, async tx => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await tx.execute(sql`SELECT set_config('statement_timeout',
        LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='statement_timeout'),0),5000)::text||'ms',true),
        set_config('lock_timeout',LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='lock_timeout'),0),2000)::text||'ms',true),
        set_config('idle_in_transaction_session_timeout',LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='idle_in_transaction_session_timeout'),0),5000)::text||'ms',true)`);
      await authorize(tx, this.actor, source.domain);
      const output = await manifest(tx, this.actor, source);
      await authorize(tx, this.actor, source.domain);
      return output;
    }).catch(adminAuthorityWriteError);
  }
}
