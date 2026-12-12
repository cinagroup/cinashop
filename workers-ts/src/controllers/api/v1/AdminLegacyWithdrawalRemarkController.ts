import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { AdminLegacyWithdrawalRemarkService } from '@/services/admin/AdminLegacyWithdrawalRemarkService';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

function service(c: C) {
  if (new URL(c.req.url).search) throw new ValidateException('提现备注不接受查询参数');
  return new AdminLegacyWithdrawalRemarkService(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, c.env.APP_KEY);
}

export async function form(c: C) {
  return jsonOk(c, await service(c).form(c.req.param('id')));
}

export async function save(c: C) {
  await service(c).save(c.req.param('id'), await legacyWriteBody(c.req.raw, 4096));
  return jsonOk(c, null, '备注已保存');
}
