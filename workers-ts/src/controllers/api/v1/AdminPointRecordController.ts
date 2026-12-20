import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { parseAdminIntegralLogQuery } from '@/services/admin/AdminIntegralLogService';
import { AdminPointRecordService } from '@/services/admin/AdminPointRecordService';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

function service(c: C) {
  return new AdminPointRecordService(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, c.env.APP_KEY);
}

function id(value: string | undefined) {
  if (!value || !/^[1-9][0-9]{0,9}$/u.test(value) || Number(value) > 2147483647) throw new ValidateException('积分流水号无效');
  return Number(value);
}

export async function list(c: C) {
  const params = new URL(c.req.url).searchParams;
  for (const key of params.keys()) {
    if (!['id', 'keyword', 'type', 'start', 'stop', 'page', 'limit'].includes(key) || params.getAll(key).length !== 1)
      throw new ValidateException('积分流水查询条件无效');
  }
  const query = parseAdminIntegralLogQuery(Object.fromEntries(params));
  if ((query.page - 1) * query.limit > 10000) throw new ValidateException('请缩小积分流水查询范围');
  return jsonOk(c, await service(c).list(query, params.has('id') ? id(params.get('id')!) : undefined));
}

export async function remark(c: C) {
  if (new URL(c.req.url).search) throw new ValidateException('积分备注不接受查询参数');
  return jsonOk(c, await service(c).remark(id(c.req.param('id')), await legacyWriteBody(c.req.raw, 2048)), '内部备注已保存');
}
