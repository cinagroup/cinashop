import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { processSupplierInvoice } from '@/services/supplier/SupplierInvoiceProcessing';
import { SupplierPermissionService } from '@/services/supplier/SupplierPermissionService';
import { ApiErrorCode, AuthException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { invoiceActor } from './SupplierInvoiceReadController';

/** The former order-only entry never accepted an ID as a decision.
 * Keep its authenticated response for callers without a command. */
export const rejectIdOnly: MiddlewareHandler<AppHonoEnv> = async (c, next) => {
  if (c.req.method !== 'POST' || c.req.raw.body !== null) return next();
  const principal = c.get('supplierAdminInfo'), supplierId = c.get('supplierId');
  if (!principal || !supplierId) throw new AuthException('请重新登录');
  const keys = await new SupplierPermissionService(c.get('container').db).permissionsFor(principal, supplierId);
  if (!keys.has('supplier.order.manage')) throw new AuthException('无权管理订单', ApiErrorCode.ERR_AUTH);
  return c.json({ status: 501, msg: '不支持仅按申请编号开票，请先核对本店发票并提交完整版本和操作号', data: null });
};

export async function save(c: Context<AppHonoEnv>) {
  const id = c.req.param('id'), url = new URL(c.req.url);
  if (!id || !/^[1-9]\d{0,9}$/u.test(id) || Number(id) > 2147483647 ||
    url.pathname !== '/supplierapi/order/invoice/set/' + id || url.search ||
    ['x-supplier-id', 'x-tenant-id', 'x-store-id', 'x-merchant-id', 'x-admin-id',
      'x-http-method-override', 'x-method-override', 'x-http-method', 'idempotency-key'].some(h => c.req.raw.headers.has(h)))
    throw new ValidateException('发票处理路径或参数无效');
  const actor = await invoiceActor(c);
  const result = await processSupplierInvoice(c.get('container'), actor, Number(id), c.env.APP_KEY, await legacyWriteBody(c.req.raw, 4096));
  return jsonOk(c, result, '已记录本店发票处理结果');
}
