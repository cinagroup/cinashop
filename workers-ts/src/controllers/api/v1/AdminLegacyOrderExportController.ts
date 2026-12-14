import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { orderExport } from '@/services/admin/AdminLegacyOrderExportService';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

export async function manifest(c: Context<AppHonoEnv>) {
  c.header('Referrer-Policy', 'no-referrer');
  if (['x-store-id', 'x-supplier-id', 'x-merchant-id'].some(name => c.req.raw.headers.has(name)))
    throw new ValidateException('订单导出不接受租户参数');
  const configured = c.env.ADMIN_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined
    || c.env.MANAGER_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined;
  return jsonOk(c, await orderExport(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, new URL(c.req.url).searchParams, configured));
}
