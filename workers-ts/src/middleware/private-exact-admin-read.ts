import type { MiddlewareHandler } from 'hono';
import type { AppVariables, Env } from '@/env';
import { ValidateException } from '@/utils/errors';

/** Require a literal Admin path, optionally ending in a single positive :id, :qid, :card_batch_id or :type. Apply privacy
 * headers before authentication so rejected reads cannot be cached either. */
export const privateExactAdminRead: MiddlewareHandler<{ Bindings: Env; Variables: AppVariables }> = async (c, next) => {
  c.header('Cache-Control', 'private, no-store');
  c.header('Pragma', 'no-cache');
  let expected = c.req.routePath;
  const parameter = /\/:(id|qid|card_batch_id|type)$/u.exec(expected);
  if (parameter) {
    const id = c.req.param(parameter[1]);
    if (!id || !/^[1-9][0-9]{0,9}$/u.test(id) || Number(id) > 2_147_483_647)
      throw new ValidateException('读取记录 ID 无效');
    expected = expected.slice(0, parameter.index + 1) + id;
  }
  if (!['GET', 'HEAD'].includes(c.req.method) || new URL(c.req.url).pathname !== expected) {
    throw new ValidateException('读取路径或方法无效');
  }
  const request = c.req.raw;
  const length = request.headers.get('content-length');
  if (request.body !== null || request.headers.has('transfer-encoding') || (length !== null && length !== '0'))
    throw new ValidateException('读取请求不能携带正文');
  // URLSearchParams alone silently repairs malformed UTF-8 and percent escapes.
  const { search, searchParams } = new URL(request.url);
  if (search.length > 8192) throw new ValidateException('读取参数过长');
  try { decodeURIComponent(search); }
  catch { throw new ValidateException('读取参数编码无效'); }
  const seen = new Set<string>();
  for (const [key, value] of searchParams) {
    if (seen.has(key) || /[\p{Cc}]/u.test(key + value)) throw new ValidateException('读取参数无效或重复');
    seen.add(key);
  }
  await next();
};
