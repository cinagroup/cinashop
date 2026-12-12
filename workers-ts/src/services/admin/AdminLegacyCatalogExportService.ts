import { and, eq, ilike, or, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import type { Container } from '@/lib/di';
import { storeBargain, storeOrder, storeSeckill } from '@/models/schema';
import { INTEGRAL_ORDER_TYPE, integralOrderStatusName } from '@/services/activity/StoreIntegralOrderService';
import { supplierReadSnapshot } from '@/services/supplier/SupplierReadSupport';
import { ValidateException } from '@/utils/errors';
import { parseAdminActivityListQuery } from './AdminActivityListService';
import { adminAuthorityWriteError, assertAdminAuthoritySession, loadAdminAuthorityReadActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { activityHash, activityId } from './AdminSeckillActivityInput';

const productColumns = { stock: '库存', sales: '销量', status: '活动状态', start_time: '开始时间', stop_time: '结束时间' };
const definitions = {
  seckill: {
    permission: 'seckill_export.view', filename: '秒杀商品导出',
    columns: { id: '编号', title: '秒杀名称', ot_price: '原价', price: '秒杀价', ...productColumns },
  },
  bargain: {
    permission: 'bargain_export.view', filename: '砍价商品导出',
    columns: { id: '编号', title: '砍价名称', price: '原价', min_price: '底价', ...productColumns },
  },
  integralOrders: {
    permission: 'integral_order_export.view', filename: '积分订单导出',
    columns: { id: '编号', order_id: '订单号', total_num: '商品数量', pay_integral: '兑换积分',
      pay_price: '实付金额', paid: '支付状态', status_name: '订单状态', add_time: '下单时间' },
  },
} as const;
type Kind = keyof typeof definitions;
const MAX_ROWS = 100_000, MAX_BYTES = 16 * 1024 * 1024, MAX_RESPONSE = 4 * 1024 * 1024;
const utf8 = new TextEncoder();

function pageInput(params: URLSearchParams) {
  for (const key of params.keys()) if (params.getAll(key).length !== 1) throw new ValidateException('导出参数重复');
  const page = activityId(params.get('page') ?? 1, '页码');
  const limit = activityId(params.get('limit') ?? 1000, '每页数量');
  const offset = (page - 1) * limit;
  if (limit > 1000 || offset >= MAX_ROWS) throw new ValidateException('导出分页超出范围');
  const snapshot = params.get('snapshot');
  if ((snapshot !== null && !/^[a-f0-9]{64}$/u.test(snapshot)) || (page > 1 && !snapshot))
    throw new ValidateException('后续导出页必须携带有效快照');
  const filters = new URLSearchParams(params);
  for (const key of ['page', 'limit', 'snapshot']) filters.delete(key);
  return { page, limit, offset, snapshot, filters };
}

// Quote dangerous spreadsheet prefixes before computing either the digest or
// the CSV size. Keep whitespace, delimiters and embedded line breaks intact.
const formulaPrefix = '^([\\x01-\\x20\\x7f-\\x9f\u00a0\u1680\u2000-\u200b\u2028\u2029\u202f\u205f\u3000\ufeff]*[=+@-]|[\\x09\\x0a\\x0d])';
const textCell = (value: SQLWrapper) => sql`CASE WHEN ${value} ~ ${formulaPrefix} THEN chr(39)||${value} ELSE ${value} END`;
const activityTime = (value: SQLWrapper) => sql`CASE WHEN ${value} IS NULL OR NOT isfinite(${value}) THEN ''
  ELSE to_char((${value} AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD HH24:MI:SS') END`;

function products(kind: 'bargain' | 'seckill', params: URLSearchParams) {
  const { keyword, status } = parseAdminActivityListQuery(params);
  const table = kind === 'bargain' ? storeBargain : storeSeckill;
  const pattern = '%' + keyword.replace(/[\\%_]/gu, '\\$&') + '%';
  const where = and(eq(table.isDel, 0), status === null ? undefined : eq(table.status, status),
    keyword ? or(ilike(table.storeName, pattern), kind === 'bargain' ? ilike(storeBargain.title, pattern) : undefined) : undefined)!;
  const title = kind === 'bargain' ? sql`coalesce(nullif(${storeBargain.title},''),${storeBargain.storeName})` : storeSeckill.storeName;
  const original = kind === 'bargain' ? storeBargain.price : storeSeckill.otPrice;
  const price = kind === 'bargain' ? storeBargain.minPrice : storeSeckill.price;
  return {
    filters: { keyword, status }, from: sql`FROM ${table} WHERE ${where}`,
    projection: sql`SELECT id,sort AS position,xmin::text AS revision,
      (${original}::text !~ '^[0-9]+[.][0-9]{2}$' OR ${price}::text !~ '^[0-9]+[.][0-9]{2}$' OR status NOT IN (0,1)) AS invalid,
      ARRAY[id::text, ${textCell(title)}, ${original}::text, ${price}::text, stock::text, sales::text,
        CASE WHEN status=1 THEN '启用' ELSE '停用' END,
        ${activityTime(table.startTime)}, ${activityTime(table.stopTime)}]::text[] AS cells`,
  };
}

function orders(params: URLSearchParams) {
  for (const key of params.keys()) if (!['uid', 'order_id', 'status', 'paid'].includes(key)) throw new ValidateException('不支持的积分订单导出参数');
  const uid = params.has('uid') ? activityId(params.get('uid'), '用户 ID') : null;
  const orderId = params.get('order_id') ?? '', paid = params.get('paid') ?? '', status = params.get('status') ?? '';
  if (orderId.length > 64 || orderId.trim() !== orderId || !['', '0', '1'].includes(paid)
    || !['', '-2', '-1', '0', '1', '2', '3', '4'].includes(status)) throw new ValidateException('积分订单筛选无效');
  const where = and(eq(storeOrder.type, INTEGRAL_ORDER_TYPE), eq(storeOrder.isSystemDel, 0),
    uid ? eq(storeOrder.uid, uid) : undefined, orderId ? eq(storeOrder.orderId, orderId) : undefined,
    paid ? eq(storeOrder.paid, Number(paid)) : undefined, status ? eq(storeOrder.status, Number(status)) : undefined)!;
  const label = (value: number) => integralOrderStatusName({ paid: 1, status: value });
  return {
    filters: { uid, orderId, paid, status }, from: sql`FROM ${storeOrder} WHERE ${where}`,
    projection: sql`SELECT id,add_time AS position,xmin::text AS revision,
      (pay_price::text !~ '^[0-9]+[.][0-9]{2}$' OR paid NOT IN (0,1)) AS invalid,
      ARRAY[id::text, ${textCell(storeOrder.orderId)}, total_num::text, pay_integral::text, pay_price::text,
        CASE WHEN paid=1 THEN '已支付' ELSE '未支付' END,
        CASE WHEN paid=0 THEN ${integralOrderStatusName({ paid: 0, status: 0 })}
          WHEN status=0 THEN ${label(0)} WHEN status IN (1,4) THEN ${label(1)} WHEN status=2 THEN ${label(2)}
          WHEN status=3 THEN ${label(3)} WHEN status=-2 THEN ${label(-2)} ELSE ${label(-1)} END,
        CASE WHEN add_time>0 THEN to_char(to_timestamp(add_time) AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD HH24:MI:SS') ELSE '' END]::text[] AS cells`,
  };
}

function totals(cte: SQL) {
  // One pair of quotes per cell, N-1 commas and two CRLF bytes per row.
  return sql`${cte} SELECT coalesce(bool_or(invalid),false) AS invalid,
    coalesce(sum((SELECT sum(octet_length(replace(cell,'"','""'))+2) FROM unnest(cells) cell)
      + cardinality(cells)+1),0)::text AS bytes,
    encode(sha256(convert_to(coalesce(string_agg(encode(sha256(convert_to(
      jsonb_build_array(id,position,revision,cells)::text,'UTF8')),'hex'),'' ORDER BY position DESC,id DESC),''),'UTF8')),'hex') AS fingerprint
    FROM projected`;
}

/** Full-filter manifests follow the combination CSV contract. Only the
 * requested page of safe scalar cells crosses the database connection. */
export class AdminLegacyCatalogExportService {
  constructor(private readonly container: Container, private readonly actor: AdminAuthorityActor) {}

  manifest(kind: Kind, params: URLSearchParams) {
    const query = pageInput(params);
    const source = kind === 'integralOrders' ? orders(query.filters) : products(kind, query.filters);
    const { permission, filename, columns } = definitions[kind];
    const filekey = Object.keys(columns), header = Object.values(columns);
    const headerBytes = utf8.encode('\ufeff"' + header.join('","') + '"\r\n').byteLength;
    assertAdminAuthoritySession(this.actor);
    return supplierReadSnapshot(this.container, async db => {
      await db.execute(sql`SELECT
        set_config('lock_timeout',LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='lock_timeout'),0),2000)::text||'ms',true),
        set_config('idle_in_transaction_session_timeout',LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='idle_in_transaction_session_timeout'),0),5000)::text||'ms',true)`);
      await loadAdminAuthorityReadActor(db, this.actor, permission);
      const [size] = await db.execute(sql`SELECT count(*)::int AS count FROM (SELECT 1 ${source.from} LIMIT ${MAX_ROWS + 1}) bounded`);
      const count = Number(size.count);
      if (!Number.isSafeInteger(count) || count > MAX_ROWS) throw new ValidateException('完整导出超过100000行，请缩小筛选范围');
      const cte = sql`WITH projected AS (${source.projection} ${source.from})`;
      const [aggregate] = await db.execute(totals(cte));
      if (aggregate.invalid) throw new ValidateException('导出金额或状态无效，请核对数据');
      const csvBytes = Number(aggregate.bytes) + headerBytes;
      if (!Number.isSafeInteger(csvBytes) || csvBytes > MAX_BYTES) throw new ValidateException('完整导出超过16MiB，请缩小筛选范围');
      const snapshot = await activityHash({ version: 1, kind, actor: this.actor.id, filters: source.filters, filekey, header,
        limit: query.limit, count, csvBytes, fingerprint: aggregate.fingerprint });
      if (query.snapshot !== null && query.snapshot !== snapshot) throw new ValidateException('导出数据已变化，请从第一页重新开始');
      if (query.offset >= count && query.page !== 1) throw new ValidateException('导出页码超出结果范围');
      const page = await db.execute(sql`${cte} SELECT cells FROM projected ORDER BY position DESC,id DESC
        LIMIT ${query.limit} OFFSET ${query.offset}`);
      const rows = page.map(({ cells }) => {
        if (!Array.isArray(cells) || cells.length !== filekey.length || cells.some(cell => typeof cell !== 'string'))
          throw new ValidateException('导出字段错误');
        return Object.fromEntries(filekey.map((key, index) => [key, cells[index]]));
      });
      if (rows.length !== Math.min(query.limit, count - query.offset)) throw new ValidateException('导出内容不完整');
      const result = { header, filekey, filename, export: rows, count, page: query.page, limit: query.limit,
        has_more: query.offset + rows.length < count, snapshot, csv_bytes: csvBytes,
        max_rows: MAX_ROWS, max_bytes: MAX_BYTES, timezone: 'Asia/Shanghai' };
      if (utf8.encode(JSON.stringify(result)).byteLength > MAX_RESPONSE - 1024) throw new ValidateException('导出单页超过4MiB，请减少每页数量');
      await loadAdminAuthorityReadActor(db, this.actor, permission);
      return result;
    }).catch(adminAuthorityWriteError);
  }
}
