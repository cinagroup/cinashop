import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { platformSheetInfo, supplierSheetInfo } from '@/services/admin/AdminLegacyWaybillRead';
import { requestedCarrier } from '@/services/waybill/LegacyWaybillRead';
import { waybillActor } from './AdminWaybillCatalogController';
export { templates, expr, supplierTemplates, supplierExpr } from './AdminWaybillCatalogController';
import { jsonOk } from '@/utils/json';

type C = Context<AppHonoEnv>;

export async function sheetInfo(c: C) {
  return jsonOk(c, await platformSheetInfo(c.get('container'), waybillActor(c), new URL(c.req.url).searchParams));
}

// Validate the literal carrier selector before the order tracking /:id route.
export const requireCompany: MiddlewareHandler<AppHonoEnv> = async (c, next) => {
  requestedCarrier(new URL(c.req.url).searchParams);
  await next();
};

export async function supplierDefaults(c: C) {
  return jsonOk(c, await supplierSheetInfo(c.get('container'), waybillActor(c), new URL(c.req.url).searchParams));
}
