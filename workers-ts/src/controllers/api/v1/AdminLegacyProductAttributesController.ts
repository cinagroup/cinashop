import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { readProductAttributes } from '@/services/admin/AdminLegacyProductAttributesService';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

// This selector has two parameters. Its type can be 0, unlike a record ID.
export const privateRead: MiddlewareHandler<AppHonoEnv> = async (c, next) => {
  c.header('Cache-Control', 'private, no-store');
  c.header('Pragma', 'no-cache');
  const request = c.req.raw, url = new URL(request.url);
  const id = c.req.param('id'), type = c.req.param('type');
  const length = request.headers.get('content-length');
  if (!['GET', 'HEAD'].includes(request.method) || url.search || request.body !== null
    || request.headers.has('transfer-encoding') || (length !== null && length !== '0')
    || !id || !/^[1-9][0-9]{0,9}$/u.test(id) || Number(id) > 2147483647 || !type || !/^[0-4]$/u.test(type)
    || url.pathname !== '/adminapi/product/product/attrs/' + id + '/' + type)
    throw new ValidateException('商品规格查询参数无效');
  await next();
};

export async function typed(c: Context<AppHonoEnv>) {
  const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
  const info = await readProductAttributes(c.get('container'), actor, Number(c.req.param('id')), Number(c.req.param('type')));
  return jsonOk(c, { info });
}
