import type { MiddlewareHandler } from 'hono';
import type { AppVariables, Env } from '@/env';
import { ValidateException } from '@/utils/errors';

/** Require a literal Admin path, optionally ending in a single positive :id. Apply privacy
 * headers before authentication so rejected reads cannot be cached either. */
export const privateExactAdminRead: MiddlewareHandler<{ Bindings: Env; Variables: AppVariables }> = async (c, next) => {
  c.header('Cache-Control', 'private, no-store');
  c.header('Pragma', 'no-cache');
  let expected = c.req.routePath;
  if (expected.endsWith('/:id')) {
    const id = c.req.param('id');
    if (!id || !/^[1-9][0-9]{0,9}$/u.test(id) || Number(id) > 2_147_483_647)
      throw new ValidateException('读取记录 ID 无效');
    expected = expected.slice(0, -3) + id;
  }
  if (!['GET', 'HEAD'].includes(c.req.method) || new URL(c.req.url).pathname !== expected) {
    throw new ValidateException('读取路径或方法无效');
  }
  await next();
};
