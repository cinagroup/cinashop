import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { distributionForm, updateDistribution } from '@/services/admin/AdminLegacyOrderDistribution';
import { AuthException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<AppHonoEnv>;
function context(c: C) {
  const id = c.get('adminId');
  if (!id || id !== c.get('socketAuthId') || id !== c.get('adminInfo')?.id) throw new AuthException('请重新登录');
  if (new URL(c.req.url).search || ['x-supplier-id', 'x-store-id', 'x-merchant-id'].some(key => c.req.raw.headers.has(key)))
    throw new ValidateException('手填运单修订不接受查询或租户选择');
  const actor = { id, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
  return [c.get('container'), actor, c.env, Number(c.req.param('id'))] as const;
}
export async function form(c: C) {
  return jsonOk(c, await distributionForm(...context(c), 'platform'));
}
export async function save(c: C) {
  return jsonOk(c, await updateDistribution(...context(c), 'platform', await legacyWriteBody(c.req.raw, 2048)));
}
export async function supplierForm(c: C) {
  return jsonOk(c, await distributionForm(...context(c), 'supplier'));
}
export async function supplierSave(c: C) {
  return jsonOk(c, await updateDistribution(...context(c), 'supplier', await legacyWriteBody(c.req.raw, 2048)));
}
