import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { saveMembershipAgreement } from '@/services/admin/AdminLegacyMembershipAgreement';
import { jsonOk } from '@/utils/json';

export async function save(c: Context<{ Bindings: Env; Variables: AppVariables }>) {
  const result = await saveMembershipAgreement(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, Number(c.req.param('id')), await legacyWriteBody(c.req.raw, 1024 * 1024), c.req.header('X-Admin-Revision') ?? '');
  c.header('X-Admin-Revision', result.revision);
  return jsonOk(c, { id: result.id }, '会员协议保存成功');
}
