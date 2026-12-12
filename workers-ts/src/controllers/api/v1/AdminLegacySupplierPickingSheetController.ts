import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { supplierPickingSheet } from '@/services/admin/AdminLegacySupplierPickingSheet';
import { jsonOk } from '@/utils/json';

export async function preview(c: Context<AppHonoEnv>) {
  c.header('Referrer-Policy', 'no-referrer');
  return jsonOk(c, await supplierPickingSheet(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, new URL(c.req.url).searchParams));
}
