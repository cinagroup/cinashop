import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { readSupplierCustomer, readSupplierReferrals, readSupplierVisits } from '@/services/supplier/SupplierCustomerReadService';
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

function pagination(url: URL) {
  const params = url.searchParams;
  if ([...params.keys()].some(key => key !== 'page' && key !== 'limit') || url.search.slice(1) !== params.toString())
    throw new ValidateException('请仅指定页码和每页条数');
  function integer(key: string, fallback: number, max: number) {
    const values = params.getAll(key);
    if (!values.length) return fallback;
    if (values.length !== 1 || !/^[1-9]\d{0,2}$/u.test(values[0]) || Number(values[0]) > max)
      throw new ValidateException('分页参数无效');
    return Number(values[0]);
  }
  return { page: integer('page', 1, 500), limit: integer('limit', 20, 100) };
}

async function read(c: C, action: 'user' | 'one_info' | 'spread_list' | 'visit_list') {
  const request = c.req.raw, id = c.req.param('id'), headers = request.headers;
  if (!id || !/^[1-9]\d{0,9}$/u.test(id) || Number(id) > 2147483647
    || new URL(request.url).pathname !== '/supplierapi/user/' + action + '/' + id || request.url.includes('#')
    || (action !== 'spread_list' && action !== 'visit_list' && request.url.includes('?'))
    || (action === 'visit_list' && (request.url.endsWith('?') || ['x-http-method-override','x-method-override','x-admin-id']
      .some(name => headers.has(name))))
    || request.body !== null || (headers.get('content-length') ?? '0') !== '0'
    || ['transfer-encoding', 'content-encoding', 'x-supplier-id', 'x-store-id', 'x-merchant-id', 'x-tenant-id', 'x-uid']
      .some(name => headers.has(name))) throw new ValidateException('请仅指定顾客编号');
  const supplierId = c.get('supplierId'), actor = await categoryActor(c);
  if (!supplierId || supplierId !== c.get('supplierInfo')?.id || actor.id !== c.get('supplierAdminId'))
    throw new AuthException('供应商登录状态有误', ApiErrorCode.ERR_BANNED);
  if (action === 'visit_list')
    return jsonOk(c, await readSupplierVisits(c.get('container'), { ...actor, supplierId }, Number(id), pagination(new URL(request.url))));
  if (action === 'spread_list')
    return jsonOk(c, await readSupplierReferrals(c.get('container'), { ...actor, supplierId }, Number(id), pagination(new URL(request.url))));
  return jsonOk(c, await readSupplierCustomer(c.get('container'), { ...actor, supplierId }, Number(id), action === 'user'));
}

export const detail = (c: C) => read(c, 'user');
export const summary = (c: C) => read(c, 'one_info');

export const visits = (c: C) => read(c, 'visit_list');
export const referrals = (c: C) => read(c, 'spread_list');
