import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { AdminLegacyFinanceExportService } from '@/services/admin/AdminLegacyFinanceExportService';
import { jsonOk } from '@/utils/json';

type C = Context<AppHonoEnv>;

function service(c: C) {
  c.header('Referrer-Policy', 'no-referrer');
  return new AdminLegacyFinanceExportService(c.get('container'), {
    id: c.get('adminId') ?? 0,
    authVersion: c.get('socketAuthVersion') ?? '',
    expiresAt: c.get('socketTokenExp') ?? 0,
  });
}

export async function userRecharge(c: C) {
  return jsonOk(c, await service(c).userRecharge(new URL(c.req.url).searchParams));
}
export async function userCommission(c: C) {
  return jsonOk(c, await service(c).userCommission(new URL(c.req.url).searchParams));
}
export async function invoiceExport(c: C) {
  return jsonOk(c, await service(c).invoiceExport(new URL(c.req.url).searchParams));
}
