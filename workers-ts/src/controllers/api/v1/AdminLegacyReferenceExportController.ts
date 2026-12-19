import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { AdminLegacyReferenceExportService } from '@/services/admin/AdminLegacyReferenceExportService';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

function service(c: C) {
  return new AdminLegacyReferenceExportService(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  });
}

function exportParams(c: C) {
  c.header('Referrer-Policy', 'no-referrer');
  const url = new URL(c.req.url);
  if (url.search.length > 1024 || /%(?![a-f\d]{2})/iu.test(url.search)
    || ['x-store-id', 'x-supplier-id', 'x-merchant-id', 'x-tenant-id'].some(k => c.req.raw.headers.has(k)))
    throw new ValidateException('导出参数无效');
  return url.searchParams;
}

export async function wechatUsers(c: C) {
  return jsonOk(c, await service(c).wechatUsers(exportParams(c)));
}

export async function pickupStores(c: C) {
  return jsonOk(c, await service(c).pickupStores(exportParams(c)));
}

export async function expressList(c: C) {
  return jsonOk(c, await service(c).expressList(new URL(c.req.url).searchParams));
}

export async function formData(c: C) {
  return jsonOk(c, await service(c).formData(Number(c.req.param('id')), new URL(c.req.url).searchParams));
}
