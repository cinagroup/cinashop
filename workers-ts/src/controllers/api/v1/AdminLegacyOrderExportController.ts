import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { deliveryExport } from '@/services/admin/AdminLegacyDeliveryExportService';
import { orderExport } from '@/services/admin/AdminLegacyOrderExportService';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

function request(c: Context<AppHonoEnv>) {
  c.header('Referrer-Policy', 'no-referrer');
  if (['x-store-id', 'x-supplier-id', 'x-merchant-id'].some(name => c.req.raw.headers.has(name)))
    throw new ValidateException('订单导出不接受租户参数');
  const configured = c.env.ADMIN_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined
    || c.env.MANAGER_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined;
  const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
  return { actor, url: new URL(c.req.url), configured };
}

export async function manifest(c: Context<AppHonoEnv>) {
  const { actor, url, configured } = request(c);
  return jsonOk(c, await orderExport(c.get('container'), actor, url.searchParams, configured));
}

export async function delivery(c: Context<AppHonoEnv>) {
  const { actor, url, configured } = request(c);
  return jsonOk(c, await deliveryExport(c.get('container'), actor, url, configured));
}
