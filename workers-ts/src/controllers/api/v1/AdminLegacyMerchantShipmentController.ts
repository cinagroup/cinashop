import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { merchantShipmentInquiry, shipmentPriceInput } from '@/services/admin/AdminLegacyMerchantShipment';
import { requireInteractiveCatalogRequest } from '@/services/waybill/LegacyWaybillRead';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { waybillActor } from './AdminWaybillCatalogController';

type C = Context<AppHonoEnv>;
function operator(c: C) {
  const request = c.req.raw;
  if (/[?#]/u.test(request.url) || ['x-http-method-override', 'x-method-override', 'x-original-method']
    .some(name => request.headers.has(name))) throw new ValidateException('商家寄件查询参数无效');
  requireInteractiveCatalogRequest(request);
  return waybillActor(c);
}

export async function catalog(c: C) {
  if (c.req.method !== 'GET') { c.header('Allow', 'GET'); return c.body(null, 405); }
  return jsonOk(c, await merchantShipmentInquiry(c.get('container'), operator(c), c.env, { operation: 'catalog' }));
}

export async function price(c: C) {
  const actor = operator(c);
  const input = shipmentPriceInput(await legacyWriteBody(c.req.raw, 4096));
  return jsonOk(c, await merchantShipmentInquiry(c.get('container'), actor, c.env, input));
}
