import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { giveMembershipDuration, membershipDurationForm } from '@/services/admin/AdminLegacyMembershipDuration';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

function context(c: Context<AppHonoEnv>) {
  if (new URL(c.req.url).search || ['x-store-id', 'x-merchant-id', 'x-supplier-id', 'idempotency-key'].some(k => c.req.raw.headers.has(k)))
    throw new ValidateException('请仅使用平台会员时长表单');
  return [c.get('container'), { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '',
    expiresAt: c.get('socketTokenExp') ?? 0 }, c.env.APP_KEY, Number(c.req.param('id'))] as const;
}

export async function form(c: Context<AppHonoEnv>) {
  return jsonOk(c, await membershipDurationForm(...context(c)));
}
export async function save(c: Context<AppHonoEnv>) {
  return jsonOk(c, await giveMembershipDuration(...context(c), await legacyWriteBody(c.req.raw, 1024)), '赠送成功');
}
