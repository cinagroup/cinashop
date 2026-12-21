import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { assertAdminConfirmation } from '@/middleware/private-confirmed-admin-get';
import { purgeProduct } from '@/services/admin/AdminProductPurge';
import { requireInteractiveCatalogRequest } from '@/services/waybill/LegacyWaybillRead';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { waybillActor } from './AdminWaybillCatalogController';

export async function thorough(c: Context<AppHonoEnv>) {
  const request = c.req.raw, h = request.headers, id = Number(c.req.param('id'));
  requireInteractiveCatalogRequest(request);
  const actor = waybillActor(c), key = h.get('Idempotency-Key') ?? '', tag = h.get('If-Match');
  if (request.body !== null || /[?#]/u.test(request.url) || (h.has('content-length') && h.get('content-length') !== '0')
    || ['transfer-encoding','x-http-method-override','x-method-override','x-original-method','x-supplier-id','x-store-id','x-admin-id','x-http-method']
      .some(name => h.has(name)) || actor.id !== c.get('socketAuthId') || actor.id !== c.get('adminInfo')?.id
    || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(key)
    || (tag !== null && !/^"[a-f0-9]{64}"$/u.test(tag))) throw new ValidateException('商品清理参数无效');
  const revision = tag?.slice(1,-1);
  assertAdminConfirmation(request,'X-Admin-Confirmed',['product-purge',id,revision ?? 'preview',key].join(':'));
  return jsonOk(c,await purgeProduct(c.get('container'),actor,c.env.APP_KEY,id,key,revision));
}
