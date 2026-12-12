import type { MiddlewareHandler } from 'hono';
import type { AppVariables, Env } from '@/env';
import { ValidateException } from '@/utils/errors';

/** The legacy type is a literal template name. Storage type 3 is not a URL selector. */
export const privateLegacyTheme: MiddlewareHandler<{ Bindings: Env; Variables: AppVariables }> = async (c, next) => {
  c.header('Cache-Control', 'private, no-store');
  c.header('Pragma', 'no-cache');
  const request = c.req.raw;
  const { pathname } = new URL(request.url);
  const read = request.method === 'GET' || request.method === 'HEAD';
  const valid = read ? pathname === '/adminapi/diy/get_color_change/color_change'
    : request.method === 'PUT' && /^\/adminapi\/diy\/color_change\/[1-6]\/color_change$/u.test(pathname);
  if (!valid || c.req.param('type') !== 'color_change' || request.url.includes('?') || request.url.includes('#'))
    throw new ValidateException('主题配置路径或参数无效');
  const length = request.headers.get('content-length');
  if (request.headers.has('transfer-encoding') || request.headers.has('content-encoding') ||
    (read && (request.body !== null || (length !== null && length !== '0'))))
    throw new ValidateException('主题配置请求正文无效');
  await next();
};
