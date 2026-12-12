import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { AdminLegacyCatalogExportService } from '@/services/admin/AdminLegacyCatalogExportService';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

async function exportPage(c: C, kind: 'seckill' | 'bargain' | 'integralOrders') {
  const service = new AdminLegacyCatalogExportService(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  });
  return jsonOk(c, await service.manifest(kind, new URL(c.req.url).searchParams));
}

export const seckill = (c: C) => exportPage(c, 'seckill');
export const bargain = (c: C) => exportPage(c, 'bargain');
export const integralOrders = (c: C) => exportPage(c, 'integralOrders');
