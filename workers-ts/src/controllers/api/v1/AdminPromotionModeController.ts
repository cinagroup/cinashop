import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { promotionMode } from '@/services/admin/AdminLegacyPromoterDirectory';
import { AuthException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

export async function read(c: Context<AppHonoEnv>) {
  c.header('Referrer-Policy', 'no-referrer');
  if (['x-admin-id', 'x-tenant-id', 'x-store-id', 'x-user-id', 'x-division-id', 'x-supplier-id',
    'x-merchant-id', 'x-original-method', 'x-http-method', 'x-http-method-override', 'x-method-override']
    .some(name => c.req.raw.headers.has(name))) throw new ValidateException('不接受范围或方法覆盖');
  const actor = {id:c.get('adminId') ?? 0,authVersion:c.get('socketAuthVersion') ?? '',expiresAt:c.get('socketTokenExp') ?? 0};
  if (!actor.id || actor.id !== c.get('socketAuthId') || actor.id !== c.get('adminInfo')?.id)
    throw new AuthException('请重新登录');
  return jsonOk(c,await promotionMode(c.get('container'),c.env,actor,c.req.param('type') ?? '',new URL(c.req.url).searchParams));
}
