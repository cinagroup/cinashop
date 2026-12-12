import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { AdminLegacyProductExportService } from '@/services/admin/AdminLegacyProductExportService';
import { jsonOk } from '@/utils/json';

export async function storeProduct(c: Context<{ Bindings: Env; Variables: AppVariables }>) {
  const service = new AdminLegacyProductExportService(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  });
  return jsonOk(c, await service.manifest(new URL(c.req.url).searchParams));
}
