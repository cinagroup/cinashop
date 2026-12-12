import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { AdminLegacyUserAccountService } from '@/services/admin/AdminLegacyUserAccountService';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

function service(c: C) {
  return new AdminLegacyUserAccountService(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  });
}

export async function status(c: C) {
  const request = c.req.raw;
  const length = request.headers.get('content-length');
  if (request.headers.has('transfer-encoding') || request.headers.has('content-encoding') ||
    (request.body === null ? length !== null && length !== '0' : Object.keys(await legacyWriteBody(request, 256)).length))
    throw new ValidateException('用户状态不接受额外参数');
  await service(c).status(c.req.param('id'), c.req.param('status'));
  return jsonOk(c, null, '设置成功');
}

export async function editOther(c: C) {
  if (new URL(c.req.url).search) throw new ValidateException('账户调整表单不接受查询参数');
  return jsonOk(c, await service(c).editOther(c.req.param('id')));
}

export async function updateOther(c: C) {
  const admin = c.get('adminInfo');
  if (!admin) throw new ValidateException('管理员身份不存在');
  const result = await service(c).updateOther(c.req.param('id'), await legacyWriteBody(c.req.raw, 1024),
    c.req.header('Idempotency-Key'), admin.realName || admin.account, c.req.header('CF-Connecting-IP') ?? '');
  return jsonOk(c, result, '修改成功');
}
