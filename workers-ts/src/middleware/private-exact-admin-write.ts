import type { MiddlewareHandler } from 'hono';
import type { AppVariables, Env } from '@/env';
import { parseLevelActivationJson } from '@/services/admin/AdminLevelActivationInput';
import { ValidateException } from '@/utils/errors';
import { readBoundedUtf8Text } from '@/utils/request-body';

/** Literal mounted path with one optional positive int32 ID. Never take write targets from query/body. */
export const privateExactAdminWrite: MiddlewareHandler<{ Bindings: Env; Variables: AppVariables }> = async (c, next) => {
  c.header('Cache-Control', 'private, no-store');
  c.header('Pragma', 'no-cache');
  const url = new URL(c.req.url);
  let path = c.req.routePath;
  if (path.endsWith('/:id')) {
    const id = c.req.param('id');
    if (!id || !/^[1-9][0-9]{0,9}$/u.test(id) || Number(id) > 2_147_483_647)
      throw new ValidateException('操作记录 ID 无效');
    path = path.slice(0, -3) + id;
  }
  if (!['POST', 'PUT', 'DELETE'].includes(c.req.method) || url.pathname !== path || url.search)
    throw new ValidateException('操作路径或参数无效');
  await next();
};

export async function legacyWriteBody(request: Request, limit: number): Promise<Record<string, unknown>> {
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/iu.test(request.headers.get('content-type') ?? '')
    || request.headers.has('content-encoding')) throw new ValidateException('请提交 UTF-8 JSON');
  const text = await readBoundedUtf8Text(request, limit);
  let value: unknown;
  try { value = parseLevelActivationJson(text); }
  catch { throw new ValidateException('JSON 无效或字段重复'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ValidateException('请提交 JSON 对象');
  return value as Record<string, unknown>;
}
