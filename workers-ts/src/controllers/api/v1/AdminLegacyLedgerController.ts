import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { AdminCommissionReadService } from '@/services/admin/AdminCommissionReadService';
import { AdminIntegralLogService, parseAdminIntegralLogQuery } from '@/services/admin/AdminIntegralLogService';
import { AdminUserMoneyLedgerService, parseAdminUserMoneyLedgerQuery } from '@/services/admin/AdminUserMoneyLedgerService';
import { CapitalFlowService } from '@/services/finance/CapitalFlowService';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { parseAdminCapitalFlowQuery } from './AdminCapitalFlowController';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

function filters(c: C, allowed: readonly string[]) {
  const params = new URL(c.req.url).searchParams;
  for (const key of params.keys()) {
    if (!allowed.includes(key)) throw new ValidateException('不支持的流水查询参数');
  }
  return Object.fromEntries(params);
}

export async function money(c: C) {
  const query = parseAdminUserMoneyLedgerQuery(new URL(c.req.url).searchParams);
  return jsonOk(c, await adminReadSnapshot(c.get('container'), db => new AdminUserMoneyLedgerService(db).list(query)));
}

export async function points(c: C) {
  const query = parseAdminIntegralLogQuery(filters(c, ['page', 'limit', 'keyword', 'type', 'start', 'stop']));
  return jsonOk(c, await adminReadSnapshot(c.get('container'), db => new AdminIntegralLogService(db).list(query)));
}

export async function pointStatistics(c: C) {
  const query = parseAdminIntegralLogQuery(filters(c, ['keyword', 'type', 'start', 'stop']));
  return jsonOk(c, await adminReadSnapshot(c.get('container'), db => new AdminIntegralLogService(db).statistics(query)));
}

export async function commissionUser(c: C) {
  filters(c, []);
  return jsonOk(c, await new AdminCommissionReadService(c.get('container')).detail(c.req.param('id')));
}

// Despite its name, extract_list is the user's brokerage history, not withdrawal applications.
export async function commissionRecords(c: C) {
  return jsonOk(c, await new AdminCommissionReadService(c.get('container'))
    .records(c.req.param('id'), new URL(c.req.url).searchParams));
}

export async function flow(c: C) {
  const query = parseAdminCapitalFlowQuery(filters(c, ['trading_type', 'keywords', 'ids', 'start', 'stop', 'page', 'limit', 'export']));
  return jsonOk(c, await adminReadSnapshot(c.get('container'), db => new CapitalFlowService(db).adminList(query)));
}

export async function mark(c: C) {
  const body = await legacyWriteBody(c.req.raw, 2048);
  if (Object.keys(body).length !== 1 || typeof body.mark !== 'string' || /[\u0000\uD800-\uDFFF]/u.test(body.mark))
    throw new ValidateException('备注无效');
  const admin = c.get('adminInfo');
  if (!admin) throw new ValidateException('管理员身份不存在');
  const actor = {
    id: admin.id, name: admin.realName || admin.account,
    ip: (c.req.header('CF-Connecting-IP') ?? '').trim().slice(0, 45),
    path: '/adminapi/finance/flow/set_mark/:id' as const,
  };
  return jsonOk(c, await new CapitalFlowService(c.get('container')).setMark(Number(c.req.param('id')), body.mark, actor), '备注成功');
}
