import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { assertConfirmedGet } from '@/middleware/private-confirmed-admin-get';
import { requestUuid } from '@/services/admin/AdminFollowerSyncReceipt';
import { syncOfficialFollowers } from '@/services/admin/AdminWechatFollowerSync';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

export const confirm: MiddlewareHandler<AppHonoEnv> = async (c,next) => {
  c.header('Cache-Control','private, no-store');
  c.header('Pragma','no-cache');
  c.header('Referrer-Policy','no-referrer');
  const id = c.req.header('Idempotency-Key') ?? '', parent = c.req.header('X-Sync-Previous');
  const url = new URL(c.req.url);
  assertConfirmedGet(c.req.raw,'X-Admin-Confirmed',() => 'sync-followers:' + id + ':' + (parent ?? 'start'));
  if (url.pathname !== '/adminapi/user/user/syncUsers' || /[?#]/.test(url.href) || !requestUuid.test(id)
    || (parent !== undefined && (!requestUuid.test(parent) || parent === id))
    || ['x-store-id','x-tenant-id','x-merchant-id','x-supplier-id','x-admin-id','content-encoding',
      'x-method-override','x-http-method-override','x-original-method','x-http-method','range']
      .some(name => c.req.raw.headers.has(name))) throw new ValidateException('公众号同步请求无效');
  await next();
};
export async function sync(c: Context<AppHonoEnv>) {
  const actor = { id:c.get('adminId') ?? 0, authVersion:c.get('socketAuthVersion') ?? '',
    expiresAt:c.get('socketTokenExp') ?? 0 };
  return jsonOk(c,await syncOfficialFollowers(c.get('container'),actor,c.env,
    c.req.header('Idempotency-Key')!,c.req.header('X-Sync-Previous') ?? ''));
}
