import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { orderDeletionInput } from '@/services/order/OrderDeletionInput';
import { SupplierOrderArchive } from '@/services/supplier/SupplierOrderArchive';
import { ApiErrorCode, AuthException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { categoryActor } from './SupplierProductCategoryController';
export { privateResponse } from './SupplierOrderRefusalController';

type C = Context<AppHonoEnv>;
async function target(c: C, operation: 'preview' | 'remove' | 'batch') {
  const url = new URL(c.req.url), id = c.req.param('id'), read = operation === 'preview';
  const path = read ? 'info/' + id : operation === 'remove' ? 'del/' + id : 'dels';
  const request = c.req.raw;
  if ((operation !== 'batch' && (!id || !/^[1-9]\d{0,9}$/u.test(id) || Number(id) > 2147483647))
    || url.pathname !== '/supplierapi/order/' + path || url.search !== (read ? '?action=delete' : '')
    || (read && (request.body || request.headers.has('transfer-encoding') || request.headers.has('content-encoding')
      || (request.headers.get('content-length') ?? '0') !== '0'))
    || ['x-supplier-id', 'x-store-id', 'x-merchant-id', 'x-tenant-id', 'x-admin-id', 'x-http-method-override']
      .some(name => request.headers.has(name))) throw new ValidateException('订单删除路径或参数无效');
  const supplierId = c.get('supplierId'), actor = await categoryActor(c);
  if (!supplierId || supplierId !== c.get('supplierInfo')?.id || actor.id !== c.get('supplierAdminId'))
    throw new AuthException('供应商登录状态有误', ApiErrorCode.ERR_BANNED);
  return { service: new SupplierOrderArchive(c.get('container'), c.env, { ...actor, supplierId }), id };
}

export async function preview(c: C) {
  const { service, id } = await target(c, 'preview');
  return jsonOk(c, await service.preview(Number(id)));
}
async function submit(c: C, operation: 'remove' | 'batch') {
  const { service, id } = await target(c, operation);
  return jsonOk(c, await service.archive(await orderDeletionInput(c.req.raw, id)), '订单已从本店列表删除');
}
export const remove = (c: C) => submit(c, 'remove');
export const batch = (c: C) => submit(c, 'batch');
