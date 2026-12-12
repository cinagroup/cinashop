import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { AdminLegacyOrderWriteoffService } from '@/services/admin/AdminLegacyOrderWriteoffService';
import { parseAdminWriteoffRecordsInput } from '@/services/admin/AdminMobileOrderOperationService';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

function service(c: C) {
  return new AdminLegacyOrderWriteoffService(c.get('container'), c.env, {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  });
}

function query(c: C, keys: string[]) {
  const params = new URL(c.req.url).searchParams;
  for (const [key, value] of params) {
    if (!keys.includes(key) || !/^(?:0|[1-9][0-9]{0,9})$/u.test(value) || Number(value) > 2_147_483_647)
      throw new ValidateException('核销查询参数无效');
  }
  return Object.fromEntries(params);
}

export async function records(c: C) {
  const input = parseAdminWriteoffRecordsInput(query(c, ['page', 'limit', 'product_type']));
  if ((input.page - 1) * input.limit > 10_000) throw new ValidateException('核销记录查询范围过大');
  return jsonOk(c, await service(c).records(Number(c.req.param('id')), input));
}

export async function cartInfo(c: C) {
  const oid = Number(query(c, ['oid']).oid);
  if (!oid) throw new ValidateException('缺少订单 ID');
  return jsonOk(c, await service(c).cartInfo(oid));
}
