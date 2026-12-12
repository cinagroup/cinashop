import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { orderPickingSheet } from '@/services/admin/AdminLegacyOrderPickingSheet';
import { jsonOk } from '@/utils/json';

export async function preview(c: Context<AppHonoEnv>) {
  c.header('Referrer-Policy', 'no-referrer');
  const configured = c.env.ADMIN_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined
    || c.env.MANAGER_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined;
  return jsonOk(c, await orderPickingSheet(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, new URL(c.req.url).searchParams, configured));
}
