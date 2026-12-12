import type { MiddlewareHandler } from 'hono';
import type { AppVariables, Env } from '@/env';
import { ValidateException } from '@/utils/errors';

/** Static legacy reads use the literal registered Admin path. Apply privacy
 * headers before authentication so rejected reads cannot be cached either. */
export const privateExactAdminRead: MiddlewareHandler<{ Bindings: Env; Variables: AppVariables }> = async (c, next) => {
  c.header('Cache-Control', 'private, no-store');
  c.header('Pragma', 'no-cache');
  if (!['GET', 'HEAD'].includes(c.req.method) || new URL(c.req.url).pathname !== c.req.routePath) {
    throw new ValidateException('读取路径或方法无效');
  }
  await next();
};
