import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { privateConfirmedAdminGet } from '@/middleware/private-confirmed-admin-get';
import { enqueueLegacyOrderPrint } from '@/services/admin/AdminLegacyOrderPrint';
import { ApiErrorCode, AuthException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;
function target(c: C, url: URL, managed = false) {
  const supplier = c.req.header('X-Order-Supplier');
  if (managed ? !supplier || !/^[1-9][0-9]{0,9}$/u.test(supplier) || Number(supplier) > 2147483647 : supplier !== undefined)
    throw new ValidateException('请核对订单所属供应商');
  const base = managed ? '/adminapi/supplier/order/print/' : '/adminapi/order/print/';
  const id = c.req.param('id'), printer = c.req.header('X-Printer-Id'), key = c.req.header('X-Admin-Operation-Id');
  if (!id || !printer || [id, printer].some(v => !/^[1-9][0-9]{0,9}$/u.test(v) || Number(v) > 2147483647)
    || !key || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(key)
    || ['x-tenant-id', 'x-store-id', 'x-supplier-id', 'x-merchant-id'].some(name => c.req.raw.headers.has(name))
    || url.pathname !== base + id || /[?#]/u.test(c.req.url))
    throw new ValidateException('请明确指定订单、打印机和本次请求编号');
  return { orderId: Number(id), printerId: Number(printer), key, orderSupplier: managed ? Number(supplier) : 0 };
}

export const confirm = privateConfirmedAdminGet('X-Admin-Confirmed', (c, url) => {
  if (!c.req.header('Authorization') && !c.req.header('Authori-zation'))
    throw new AuthException('请使用管理员令牌', ApiErrorCode.ERR_LOGIN);
  const { orderId, printerId, key } = target(c, url);
  return `order-print:${orderId}:${printerId}:${key}`;
});

export const confirmSupplier = privateConfirmedAdminGet('X-Admin-Confirmed', (c, url) => {
  if (!c.req.header('Authorization') && !c.req.header('Authori-zation'))
    throw new AuthException('请使用管理员令牌', ApiErrorCode.ERR_LOGIN);
  const { orderId, printerId, key, orderSupplier } = target(c, url, true);
  return `supplier-order-print:${orderSupplier}:${orderId}:${printerId}:${key}`;
});

export const submit = (c: C) => print(c, false);
export const submitSupplier = (c: C) => print(c, true);

async function print(c: C, managed: boolean) {
  const receipt = await enqueueLegacyOrderPrint(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, target(c, new URL(c.req.url), managed), c.env.ADMIN_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined
    || c.env.MANAGER_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined);
  return jsonOk(c, receipt, receipt.duplicate ? '已受理过该请求' : '已创建打印任务');
}
