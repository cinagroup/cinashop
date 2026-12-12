import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { ApiErrorCode, AuthException, ValidateException } from '@/utils/errors';
import { categoryActor } from './SupplierProductCategoryController';

export const privateResponse: MiddlewareHandler<AppHonoEnv> = async (c, next) => {
  c.header('Cache-Control', 'private, no-store, max-age=0');
  c.header('Pragma', 'no-cache');
  c.header('Referrer-Policy', 'no-referrer');
  await next();
};

/** Only the template catalog takes a selector. No caller-selected tenant or configuration keys. */
export async function metadataActor(c: Context<AppHonoEnv>, path: '/copyright' | '/order/sheet_info' | '/order/express/temp',
  permissions: readonly [string, ...string[]]) {
  const grants = c.get('supplierPermissions');
  if (permissions.some(key => !grants?.includes(key))) {
    throw new AuthException('暂时没有权限访问', ApiErrorCode.ERR_AUTH);
  }
  const request = c.req.raw;
  const url = new URL(request.url);
  if (!['GET', 'HEAD'].includes(request.method) || url.pathname !== '/supplierapi' + path
    || (path !== '/order/express/temp' && url.search) || request.body !== null || request.headers.has('transfer-encoding')
    || (request.headers.get('content-length') ?? '0') !== '0') {
    throw new ValidateException((path === '/copyright' ? '版权信息' : '面单配置') + '不接受查询参数或请求内容');
  }
  const supplierId = c.get('supplierId');
  const actor = await categoryActor(c);
  if (!supplierId || supplierId !== c.get('supplierInfo')?.id || actor.id !== c.get('supplierAdminId')) {
    throw new AuthException('供应商登录状态有误', ApiErrorCode.ERR_BANNED);
  }
  return { ...actor, supplierId };
}
