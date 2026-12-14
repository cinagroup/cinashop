import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { platformSheetInfo, platformWaybillTemplates, supplierSheetInfo, supplierWaybillTemplates } from '@/services/admin/AdminLegacyWaybillRead';
import { requestedCarrier, requireInteractiveCatalogRequest } from '@/services/waybill/LegacyWaybillRead';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<AppHonoEnv>;

function actor(c: C) {
  if (['x-supplier-id', 'x-store-id', 'x-merchant-id', 'x-tenant-id'].some(key => c.req.raw.headers.has(key)))
    throw new ValidateException('平台面单查询不接受主体覆盖');
  c.header('Referrer-Policy', 'no-referrer');
  return { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
}

export async function sheetInfo(c: C) {
  return jsonOk(c, await platformSheetInfo(c.get('container'), actor(c), new URL(c.req.url).searchParams));
}

// Validate the literal carrier selector before the order tracking /:id route.
export const requireCompany: MiddlewareHandler<AppHonoEnv> = async (c, next) => {
  requestedCarrier(new URL(c.req.url).searchParams);
  await next();
};

export async function templates(c: C) {
  if (c.req.method !== 'GET') { c.header('Allow', 'GET'); return c.body(null, 405); }
  requireInteractiveCatalogRequest(c.req.raw);
  return jsonOk(c, await platformWaybillTemplates(c.get('container'), actor(c), c.env, new URL(c.req.url).searchParams));
}

export async function supplierDefaults(c: C) {
  return jsonOk(c, await supplierSheetInfo(c.get('container'), actor(c), new URL(c.req.url).searchParams));
}

export async function supplierTemplates(c: C) {
  if (c.req.method !== 'GET') { c.header('Allow', 'GET'); return c.body(null, 405); }
  requireInteractiveCatalogRequest(c.req.raw);
  return jsonOk(c, await supplierWaybillTemplates(c.get('container'), actor(c), c.env, new URL(c.req.url).searchParams));
}
