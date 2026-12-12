import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { readSupplierSheetInfo, SHEET_INFO_PERMISSIONS } from '@/services/supplier/SupplierSheetInfo';
import { ApiErrorCode, AuthException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { categoryActor } from './SupplierProductCategoryController';

export const privateResponse: MiddlewareHandler<AppHonoEnv> = async (c, next) => {
  c.header('Cache-Control', 'private, no-store, max-age=0');
  c.header('Pragma', 'no-cache');
  c.header('Referrer-Policy', 'no-referrer');
  await next();
};

export async function read(c: Context<AppHonoEnv>) {
  // Keep the numeric GET menu's existing order.view mapping. Adding the
  // configuration or issuance grant there would grant it to old order readers.
  const grants = c.get('supplierPermissions');
  if (SHEET_INFO_PERMISSIONS.some(key => !grants?.includes(key))) {
    throw new AuthException('暂时没有权限访问', ApiErrorCode.ERR_AUTH);
  }
  const request = c.req.raw;
  const url = new URL(request.url);
  if (!['GET', 'HEAD'].includes(request.method) || url.pathname !== '/supplierapi/order/sheet_info'
    || url.search || request.body !== null || request.headers.has('transfer-encoding')
    || (request.headers.get('content-length') ?? '0') !== '0') {
    throw new ValidateException('面单配置不接受查询参数或请求内容');
  }
  const supplierId = c.get('supplierId');
  const actor = await categoryActor(c);
  if (!supplierId || supplierId !== c.get('supplierInfo')?.id || actor.id !== c.get('supplierAdminId')) {
    throw new AuthException('供应商登录状态有误', ApiErrorCode.ERR_BANNED);
  }
  return jsonOk(c, await readSupplierSheetInfo(c.get('container'), { ...actor, supplierId }));
}
