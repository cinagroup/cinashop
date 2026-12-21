import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { brokerageRates, saveBrokerageRates } from '@/services/admin/AdminLegacyBrokerageRates';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<AppHonoEnv>;
function actor(c: C) {
  if (['x-supplier-id', 'x-store-id', 'x-merchant-id', 'x-tenant-id', 'x-http-method', 'x-http-method-override',
    'x-method-override'].some(name => c.req.raw.headers.has(name))) throw new ValidateException('仅允许平台返佣设置');
  return { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
}
export async function form(c: C) {
  return jsonOk(c, await brokerageRates(c.get('container'), actor(c), c.env.APP_KEY, new URL(c.req.url).searchParams));
}
export async function save(c: C) {
  return jsonOk(c, await saveBrokerageRates(c.get('container'), actor(c), c.env, await legacyWriteBody(c.req.raw, 2048)));
}
