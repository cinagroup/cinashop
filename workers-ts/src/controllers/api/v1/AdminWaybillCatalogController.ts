import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { platformWaybillTemplates, supplierWaybillTemplates } from '@/services/admin/AdminLegacyWaybillRead';
import { requireInteractiveCatalogRequest } from '@/services/waybill/LegacyWaybillRead';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<AppHonoEnv>;

export function waybillActor(c: C) {
  if (['x-supplier-id', 'x-store-id', 'x-merchant-id', 'x-tenant-id'].some(key => c.req.raw.headers.has(key)))
    throw new ValidateException('平台面单查询不接受主体覆盖');
  c.header('Referrer-Policy', 'no-referrer');
  return { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
}

async function catalog(c: C, delegated: boolean, nested: boolean) {
  if (c.req.method !== 'GET') { c.header('Allow', 'GET'); return c.body(null, 405); }
  requireInteractiveCatalogRequest(c.req.raw);
  const lookup = delegated ? supplierWaybillTemplates : platformWaybillTemplates;
  const result = await lookup(c.get('container'), waybillActor(c), c.env, new URL(c.req.url).searchParams);
  // Common Order::express_temp unwraps the list, whereas expr_temp retains the catalog.
  return jsonOk(c, nested ? result : result.data);
}

export const templates = (c: C) => catalog(c, false, false);
export const expr = (c: C) => catalog(c, false, true);
export const supplierTemplates = (c: C) => catalog(c, true, false);
export const supplierExpr = (c: C) => catalog(c, true, true);
