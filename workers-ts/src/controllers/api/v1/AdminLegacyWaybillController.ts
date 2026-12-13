import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { platformSheetInfo, platformWaybillTemplates, requestedCarrier } from '@/services/admin/AdminLegacyWaybillRead';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<AppHonoEnv>;

function actor(c: C) {
  if (['x-supplier-id', 'x-store-id', 'x-merchant-id'].some(key => c.req.raw.headers.has(key)))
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
  const headers = c.req.raw.headers;
  if (['purpose', 'sec-purpose', 'x-purpose', 'x-moz'].some(key => headers.has(key))
      || (headers.get('sec-fetch-site') ?? 'same-origin') !== 'same-origin'
      || (headers.get('sec-fetch-dest') ?? 'empty') !== 'empty') throw new ValidateException('请在发货页面查询面单模板');
  return jsonOk(c, await platformWaybillTemplates(c.get('container'), actor(c), c.env, new URL(c.req.url).searchParams));
}
