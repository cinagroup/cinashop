import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { SupplierOrderIntegralRefund } from '@/services/supplier/SupplierOrderIntegralRefund';
import { ApiErrorCode, AuthException, HttpApiException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { categoryActor } from './SupplierProductCategoryController';
export { privateResponse } from './SupplierOrderRefusalController';

type C = Context<AppHonoEnv>;
async function target(c: C) {
  const url = new URL(c.req.url), value = c.req.param('id');
  if (!value || !/^[1-9]\d{0,9}$/u.test(value) || Number(value) > 2147483647
    || url.pathname !== '/supplierapi/order/refund_integral/' + value || url.search
    || ['x-supplier-id', 'x-store-id', 'x-merchant-id', 'x-tenant-id', 'x-admin-id', 'x-http-method-override']
      .some(name => c.req.raw.headers.has(name))
    || (c.req.method !== 'PUT' && (c.req.raw.body || c.req.header('Transfer-Encoding')
      || (c.req.header('Content-Length') ?? '0') !== '0'))) throw new ValidateException('订单路径或参数无效');
  const supplierId = c.get('supplierId'), { id, authVersion, expiresAt } = await categoryActor(c);
  if (!supplierId || supplierId !== c.get('supplierInfo')?.id || id !== c.get('supplierAdminId'))
    throw new AuthException('供应商登录状态有误', ApiErrorCode.ERR_BANNED);
  return { service: new SupplierOrderIntegralRefund(c.get('container'), c.env, { supplierId, id, authVersion, expiresAt }),
    orderId: Number(value), scope: `v1:supplier:${supplierId}:${id}` };
}
export async function form(c: C) {
  const { service, orderId, scope } = await target(c);
  return jsonOk(c, { ...await service.form(orderId), operation_scope: scope });
}
export async function save(c: C) {
  const { service, orderId, scope } = await target(c);
  if (c.req.header('X-Refund-Operation-Scope') !== scope)
    throw new HttpApiException('请使用当前供应商账号重新打开表单', 412, 412);
  return jsonOk(c, await service.save(orderId, c.req.header('Idempotency-Key'), await legacyWriteBody(c.req.raw, 512)));
}
