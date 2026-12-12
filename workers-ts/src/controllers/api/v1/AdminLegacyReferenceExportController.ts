import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { AdminLegacyReferenceExportService } from '@/services/admin/AdminLegacyReferenceExportService';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

function service(c: C) {
  return new AdminLegacyReferenceExportService(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  });
}

export async function expressList(c: C) {
  return jsonOk(c, await service(c).expressList(new URL(c.req.url).searchParams));
}

export async function formData(c: C) {
  return jsonOk(c, await service(c).formData(Number(c.req.param('id')), new URL(c.req.url).searchParams));
}
