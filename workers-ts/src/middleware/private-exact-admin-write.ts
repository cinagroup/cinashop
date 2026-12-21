import type { MiddlewareHandler } from 'hono';
import type { AppVariables, Env } from '@/env';
import { parseLevelActivationJson } from '@/services/admin/AdminLevelActivationInput';
import { ValidateException } from '@/utils/errors';
import { readBoundedUtf8Text } from '@/utils/request-body';

type AdminMiddleware = MiddlewareHandler<{ Bindings: Env; Variables: AppVariables }>;

function exactWrite(allowCreate: boolean): AdminMiddleware {
  return async (c, next) => {
    c.header('Cache-Control', 'private, no-store');
    c.header('Pragma', 'no-cache');
    const url = new URL(c.req.url);
    const path = c.req.routePath.replace(/:(id|uid|supplier_id|city_id|is_show|status)\b/gu, (_, key: string) => {
      const value = c.req.param(key);
      if (key === 'id' || key === 'uid' || key === 'supplier_id' || key === 'city_id') {
        if (allowCreate && key === 'id' && c.req.method === 'POST' && value === '0') return value;
        if (!value || !/^[1-9][0-9]{0,9}$/u.test(value) || Number(value) > 2_147_483_647)
          throw new ValidateException('操作记录 ID 无效');
      } else if (value !== '0' && value !== '1') throw new ValidateException('操作状态无效');
      return value;
    });
    if (!['POST', 'PUT', 'DELETE'].includes(c.req.method) || url.pathname !== path || url.search)
      throw new ValidateException('操作路径或参数无效');
    await next();
  };
}

export const privateExactAdminWrite = exactWrite(false);
/** Only for old POST save/:id actions using literal 0 to create. */
export const privateExactAdminSave = exactWrite(true);

export async function legacyWriteBody(request: Request, limit: number,
  parse: (text: string) => unknown = parseLevelActivationJson): Promise<Record<string, unknown>> {
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/iu.test(request.headers.get('content-type') ?? '')
    || request.headers.has('content-encoding')) throw new ValidateException('请提交 UTF-8 JSON');
  const text = await readBoundedUtf8Text(request, limit);
  let value: unknown;
  try { value = parse(text); }
  catch { throw new ValidateException('JSON 无效或字段重复'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ValidateException('请提交 JSON 对象');
  return value as Record<string, unknown>;
}
