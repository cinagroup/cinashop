import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { assertConfirmedGet } from '@/middleware/private-confirmed-admin-get';
import { archiveLegacyLogs } from '@/services/admin/AdminSystemLogArchive';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

export const confirm: MiddlewareHandler<AppHonoEnv> = async (c,next) => {
  c.header('Cache-Control','private, no-store');
  c.header('Referrer-Policy','no-referrer');
  c.header('Pragma','no-cache');
  const req = c.req.raw, id = req.headers.get('Idempotency-Key') ?? '';
  if (req.method !== 'GET') return c.body(null,405,{ Allow:'GET' });
  assertConfirmedGet(req,'X-Admin-Confirmed',() => 'archive-platform-logs:90:200:' + id);
  if (new URL(req.url).pathname !== '/adminapi/system/refresh_cache/log' || /[?#]/u.test(req.url)
    || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(id)
    || ['x-admin-id','x-tenant-id','x-merchant-id','x-store-id','x-supplier-id','content-encoding',
      'x-method-override','x-original-method','x-http-method-override','x-http-method','range']
      .some(key => req.headers.has(key))) throw new ValidateException('日志清理请求无效');
  await next();
};

export async function clear(c: Context<AppHonoEnv>) {
  const actor = { id:c.get('adminId') ?? 0, authVersion:c.get('socketAuthVersion') ?? '', expiresAt:c.get('socketTokenExp') ?? 0 };
  return jsonOk(c, await archiveLegacyLogs(c.get('container'), actor, c.req.header('Idempotency-Key')!));
}
