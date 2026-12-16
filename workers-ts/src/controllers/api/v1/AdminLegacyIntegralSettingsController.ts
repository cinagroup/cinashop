import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { integralSettings, saveIntegralSettings } from '@/services/admin/AdminLegacyIntegralSettings';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<AppHonoEnv>;
function actor(c: C) {
  if (['x-supplier-id', 'x-store-id', 'x-merchant-id', 'x-tenant-id'].some(name => c.req.raw.headers.has(name)))
    throw new ValidateException('仅允许平台积分抵扣设置');
  return { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
}
export async function form(c: C) {
  return jsonOk(c, await integralSettings(c.get('container'), actor(c), c.env.APP_KEY, new URL(c.req.url).searchParams));
}
export async function save(c: C) {
  return jsonOk(c, await saveIntegralSettings(c.get('container'), actor(c), c.env, await legacyWriteBody(c.req.raw, 2048)));
}
