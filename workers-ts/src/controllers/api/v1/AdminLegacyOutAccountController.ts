import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { saveOutAccount, type OutOperation } from '@/services/admin/AdminLegacyOutAccount';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

export const privateWrite: MiddlewareHandler<AppHonoEnv> = async (c, next) => {
  c.header('Cache-Control', 'private, no-store');
  c.header('Pragma', 'no-cache');
  c.header('Referrer-Policy', 'no-referrer');
  const url = new URL(c.req.url);
  const path = c.req.routePath.replace(/:(id|status)\b/gu, (_, key) => {
    const value = c.req.param(key);
    if (!value || (key === 'status' ? !/^[12]$/u.test(value)
      : !/^[1-9][0-9]{0,9}$/u.test(value) || Number(value) > 2147483647)) throw new ValidateException('账号编号或状态无效');
    return value;
  });
  if (url.pathname !== path || url.search || ['x-store-id', 'x-merchant-id', 'x-supplier-id'].some(key => c.req.raw.headers.has(key)))
    throw new ValidateException('账号操作路径或参数无效');
  await next();
};

function handler(operation: OutOperation) {
  return async (c: Context<AppHonoEnv>) => {
    const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
    const body = await legacyWriteBody(c.req.raw, 16 * 1024);
    const result = await saveOutAccount(c.get('container'), actor, c.env.APP_KEY, operation,
      Number(c.req.param('id') ?? 0), Number(c.req.param('status') ?? 0), c.req.raw.headers.get('if-match'), body);
    return jsonOk(c, operation === 'delete' ? null : result, operation === 'delete' ? '删除成功' : '保存成功');
  };
}
export const create = handler('create');
export const update = handler('update');
export const status = handler('status');
export const remove = handler('delete');
