import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { readSupplierCustomer } from '@/services/supplier/SupplierCustomerReadService';
import { ApiErrorCode, AuthException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { categoryActor } from './SupplierProductCategoryController';

type C = Context<AppHonoEnv>;
export const privateResponse: MiddlewareHandler<AppHonoEnv> = async (c, next) => {
  c.header('Cache-Control', 'private, no-store, max-age=0');
  c.header('Pragma', 'no-cache');
  c.header('Referrer-Policy', 'no-referrer');
  await next();
};

async function read(c: C, action: 'user' | 'one_info') {
  const request = c.req.raw, id = c.req.param('id'), headers = request.headers;
  if (!id || !/^[1-9]\d{0,9}$/u.test(id) || Number(id) > 2147483647
    || new URL(request.url).pathname !== '/supplierapi/user/' + action + '/' + id || /[?#]/u.test(request.url)
    || request.body !== null || (headers.get('content-length') ?? '0') !== '0'
    || ['transfer-encoding', 'content-encoding', 'x-supplier-id', 'x-store-id', 'x-merchant-id', 'x-tenant-id', 'x-uid']
      .some(name => headers.has(name))) throw new ValidateException('请仅指定顾客编号');
  const supplierId = c.get('supplierId'), actor = await categoryActor(c);
  if (!supplierId || supplierId !== c.get('supplierInfo')?.id || actor.id !== c.get('supplierAdminId'))
    throw new AuthException('供应商登录状态有误', ApiErrorCode.ERR_BANNED);
  return jsonOk(c, await readSupplierCustomer(c.get('container'), { ...actor, supplierId }, Number(id), action === 'user'));
}

export const detail = (c: C) => read(c, 'user');
export const summary = (c: C) => read(c, 'one_info');
