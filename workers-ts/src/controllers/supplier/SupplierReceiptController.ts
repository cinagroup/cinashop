import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { assertConfirmedGet } from '@/middleware/private-confirmed-admin-get';
import { enqueueSupplierReceipt } from '@/services/supplier/SupplierReceiptService';
import { ApiErrorCode, AuthException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { categoryActor } from './SupplierProductCategoryController';

export const privateResponse: MiddlewareHandler<AppHonoEnv> = async (c, next) => {
  if (c.req.method === 'GET' || c.req.method === 'HEAD') {
    c.header('Cache-Control', 'private, no-store, max-age=0');
    c.header('Pragma', 'no-cache');
    c.header('Referrer-Policy', 'no-referrer');
  }
  await next();
};

export async function submit(c: Context<AppHonoEnv>) {
  const supplierId = c.get('supplierId'), { id, authVersion, expiresAt } = await categoryActor(c);
  if (!supplierId || supplierId !== c.get('supplierInfo')?.id || id !== c.get('supplierAdminId'))
    throw new AuthException('请核对供应商身份', ApiErrorCode.ERR_BANNED);
  const order = c.req.param('id'), printer = c.req.header('X-Printer-Id'), key = c.req.header('Idempotency-Key');
  if (!order || !printer || [order, printer].some(v => !/^[1-9][0-9]{0,9}$/u.test(v) || Number(v) > 2147483647)
    || !key || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(key)
    || ['x-tenant-id', 'x-store-id', 'x-supplier-id', 'x-merchant-id', 'x-admin-confirmed', 'x-admin-operation-id']
      .some(name => c.req.raw.headers.has(name))
    || new URL(c.req.url).pathname !== '/supplierapi/order/print/' + order || /[?#]/u.test(c.req.url))
    throw new ValidateException('请明确指定订单、打印机和本次请求编号');
  assertConfirmedGet(c.req.raw, 'X-Supplier-Confirmed', () => `order-print:${supplierId}:${id}:${order}:${printer}:${key}`);
  const result = await enqueueSupplierReceipt(c.get('container'), { supplierId, id, authVersion, expiresAt },
    { orderId: Number(order), printerId: Number(printer), key }, c.env.ADMIN_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined
      || c.env.MANAGER_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined);
  return jsonOk(c, result, result.duplicate ? '已受理过该请求' : '已创建打印任务');
}
