import { and, eq, gt, gte, ilike, lt, or, sql, type SQL } from 'drizzle-orm';
import type { Container } from '@/lib/di';
import { storeOrder as order } from '@/models/schema';
import { parseDivisionDateRange } from '@/services/division/DivisionManagementService';
import { ApiErrorCode, AuthException, ValidateException } from '@/utils/errors';
import type { AdminAuthorityActor } from './AdminAuthorityWriteService';
import { dateCell, exportPage, readFinancialExport, textCell } from './AdminFinancialExportManifest';

const keys = ['division_id', 'division_agent_id', 'agent_id', 'keyword', 'real_name', 'field_key', 'time'];
const invalid = () => new ValidateException('事业部订单导出参数无效');

function filters(params: URLSearchParams) {
  for (const key of params.keys()) if (!keys.includes(key)) throw invalid();
  function single(...names: string[]) {
    const selected = names.filter(key => params.has(key));
    if (selected.length > 1) throw invalid();
    return selected.length ? params.get(selected[0])! : '';
  }
  function id(value: string) {
    if (value === '' || value === '0') return null;
    if (!/^[1-9]\d{0,9}$/.test(value) || Number(value) > 2147483647) throw invalid();
    return Number(value);
  }
  const divisionId = id(single('division_id')), agentId = id(single('division_agent_id', 'agent_id'));
  const keyword = single('keyword', 'real_name', 'field_key').trim();
  if ([...keyword].length > 80) throw invalid();
  const time = single('time').trim();
  if (!time) return { divisionId, agentId, keyword };
  const match = /^(\d{4}-\d{2}-\d{2})\s+-\s+(\d{4}-\d{2}-\d{2})$/.exec(time);
  if (!match) throw invalid();
  const { start, endExclusive } = parseDivisionDateRange(match[1], match[2]);
  if (start < 0 || endExclusive > 2_147_483_648) throw invalid();
  return { divisionId, agentId, keyword, start, endExclusive };
}

/** Follow DivisionManagementService.orderList, including the unbound empty
 * scope. Never reuse the paid-only predicate of the statistics screen. */
export function divisionOrderExport(container: Container, actor: AdminAuthorityActor,
  initial: { level: number; divisionId: number }, parameters: URLSearchParams) {
  const { filters: params, ...page } = exportPage(parameters);
  const query = filters(params);
  return readFinancialExport(container, actor, 'division', live => {
    if (initial.level !== live.level || initial.divisionId !== live.divisionId) {
      throw new AuthException('事业部授权范围已变化，请重新读取', ApiErrorCode.ERR_AUTH);
    }
    const selected = live.level === 0 ? query.divisionId : live.divisionId;
    const predicates: SQL[] = [eq(order.pid, 0), gt(order.divisionId, 0)];
    if (live.level !== 0 && (!selected || selected <= 0)) predicates.push(sql`false`);
    else if (selected) predicates.push(eq(order.divisionId, selected));
    if (query.agentId) predicates.push(eq(order.divisionAgentId, query.agentId));
    if (query.start !== undefined && query.endExclusive !== undefined) {
      predicates.push(gte(order.addTime, query.start), lt(order.addTime, query.endExclusive));
    }
    if (query.keyword) {
      const value = '%' + query.keyword.replace(/[\\%_]/g, '\\$&') + '%';
      predicates.push(or(ilike(order.orderId, value), ilike(order.realName, value), ilike(order.userPhone, value))!);
    }
    const from = sql`FROM ${order} WHERE ${and(...predicates)}`;
    return { ...page, domain: 'division', filters: { ...query, selected, level: live.level }, filename: '事业部订单',
      header: ['订单号', '实付', '事业部', '代理商', '员工', '事业部佣金', '代理商佣金', '员工佣金', '角色佣金合计', '支付状态', '下单时间'],
      keys: ['order_id', 'pay_price', 'division_id', 'division_agent_id', 'division_staff_id',
        'division_brokerage', 'division_agent_brokerage', 'division_staff_brokerage', 'commission_total', 'paid_type', 'add_time'],
      countFrom: from,
      select: sql`SELECT ${order.id} AS row_id, ${order.id} AS sort_key, ${order}.xmin::text AS version,
        (${order.payPrice}::text !~ '^[0-9]+[.][0-9]{2}$' OR ${order.divisionBrokerage}::text !~ '^[0-9]+[.][0-9]{2}$'
          OR ${order.divisionAgentBrokerage}::text !~ '^[0-9]+[.][0-9]{2}$'
          OR ${order.divisionStaffBrokerage}::text !~ '^[0-9]+[.][0-9]{2}$') AS invalid_money,
        ARRAY[${textCell(order.orderId)}, ${order.payPrice}::text, ${order.divisionId}::text,
          ${order.divisionAgentId}::text, ${order.divisionStaffId}::text, ${order.divisionBrokerage}::text,
          ${order.divisionAgentBrokerage}::text, ${order.divisionStaffBrokerage}::text,
          (${order.divisionBrokerage}+${order.divisionAgentBrokerage}+${order.divisionStaffBrokerage})::text,
          CASE ${order.paid} WHEN 1 THEN '已支付' WHEN 0 THEN '未支付' ELSE '状态异常' END,
          ${dateCell(order.addTime)}]::text[] AS cells ${from}` };
  });
}
