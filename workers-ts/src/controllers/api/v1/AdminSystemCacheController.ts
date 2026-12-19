import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { assertConfirmedGet } from '@/middleware/private-confirmed-admin-get';
import { clearSystemCache } from '@/services/admin/AdminSystemCache';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

export const confirm: MiddlewareHandler<AppHonoEnv> = async (c,next) => {
  const url = new URL(c.req.url);
  c.header('Referrer-Policy','no-referrer');
  c.header('Cache-Control','private, no-store');
  c.header('Pragma','no-cache');
  const id = c.req.header('Idempotency-Key') ?? '';
  assertConfirmedGet(c.req.raw,'X-Admin-Confirmed',() => 'clear-system-cache:' + id);
  if (url.pathname !== '/adminapi/system/refresh_cache/cache' || /[?#]/u.test(url.href)
    || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(id)
    || ['x-store-id','x-tenant-id','x-merchant-id','x-supplier-id','x-admin-id','content-encoding','x-method-override',
      'x-http-method-override','x-original-method','x-http-method'].some(name => c.req.raw.headers.has(name)))
    throw new ValidateException('系统缓存清理请求无效');
  await next();
};

export async function clear(c:Context<AppHonoEnv>) {
  const actor = {id:c.get('adminId') ?? 0,authVersion:c.get('socketAuthVersion') ?? '',expiresAt:c.get('socketTokenExp') ?? 0};
  return jsonOk(c,await clearSystemCache(c.get('container'),actor,c.env.CONFIG_KV,c.req.header('Idempotency-Key')!));
}
