import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import { withTx, type Container, type DbClient } from '@/lib/di';
import { ApiErrorCode, AuthException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, assertAdminAuthoritySession, loadAdminAuthorityReadActor,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { hasAdminPermission } from './AdminPermissionService';
import { activityHash } from './AdminSeckillActivityInput';

const MAX_ROWS = 100_000, MAX_BYTES = 16 * 1024 * 1024, MAX_RESPONSE = 4 * 1024 * 1024;
const encoder = new TextEncoder();
const invalid = () => new ValidateException('财务导出参数无效');
type Domain = 'recharge_order' | 'commission' | 'invoice' | 'division' | 'order' | 'order_delivery';
export interface Projection {
  domain: Domain; header: string[]; keys: string[]; filename: string; select: SQL; filters: unknown;
  page: number; limit: number; offset: number; snapshot: string | null; countFrom?: SQL;
}

export function exportPage(parameters: URLSearchParams) {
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
export const textCell = (value: SQLWrapper) => sql`CASE WHEN ${value} ~ ${prefix} THEN chr(39)||${value} ELSE coalesce(${value},'') END`;
export const dateCell = (value: SQLWrapper) => sql`CASE WHEN ${value}=0 THEN '—'
  ELSE to_char(to_timestamp(${value}) AT TIME ZONE 'Asia/Shanghai','YYYY/MM/DD HH24:MI') END`;

async function authorize(tx: DbClient, actor: AdminAuthorityActor, domain: Domain) {
  const live = await loadAdminAuthorityReadActor(tx, actor, domain + '.export');
  const required = domain === 'order_delivery' ? ['order.view', 'order_tracking.view', 'legacy_runtime.view'] : [domain + '.view'];
  if (live.level !== 0 && required.some(key => !hasAdminPermission(live.keys, key))) {
    throw new AuthException('缺少对应的查看权限', ApiErrorCode.ERR_AUTH);
  }
  return live;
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
  if (!Number.isSafeInteger(count) || count < 0 || (expected !== undefined && count !== expected) ||
    typeof result.fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(result.fingerprint)) {
    throw new ValidateException('财务导出快照不完整，请重试');
  }
  if (result.invalid_money !== false) throw new ValidateException('导出记录含异常金额，请先核对');
  const csvBytes = Number(result.bytes) + encoder.encode('\ufeff' + header.map(name => '"' + name.replaceAll('"', '""') + '"').join(',') + '\r\n').byteLength;
  if (!Number.isSafeInteger(csvBytes) || csvBytes > MAX_BYTES) throw new ValidateException('导出超过16MiB，请缩小查询范围');
  const single = domain === 'invoice' || domain === 'order' || domain === 'order_delivery';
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

/** Derive any organizational scope from the same live identity that owns the
 * RR/RO data snapshot. No export action implies its domain's view action. */
export function readFinancialExport(container: Container, actor: AdminAuthorityActor, domain: Domain,
  project: (live: AdminAuthorityLiveActor, tx: DbClient) => Projection | Promise<Projection>) {
  assertAdminAuthoritySession(actor);
  return withTx(container, async tx => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
    await tx.execute(sql`SELECT set_config('statement_timeout',
      LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='statement_timeout'),0),5000)::text||'ms',true),
      set_config('lock_timeout',LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='lock_timeout'),0),2000)::text||'ms',true),
      set_config('idle_in_transaction_session_timeout',LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='idle_in_transaction_session_timeout'),0),5000)::text||'ms',true)`);
    const live = await authorize(tx, actor, domain);
    const source = await project(live, tx);
    if (source.domain !== domain) throw invalid();
    const output = await manifest(tx, actor, source);
    await authorize(tx, actor, source.domain);
    return output;
  }).catch(adminAuthorityWriteError);
}
