import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { merchantShipmentInquiry, shipmentPriceInput } from '@/services/admin/AdminLegacyMerchantShipment';
import { requireInteractiveCatalogRequest } from '@/services/waybill/LegacyWaybillRead';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { cancelShipment } from '@/services/admin/AdminShipmentCancellation';
import { assertAdminConfirmation } from '@/middleware/private-confirmed-admin-get';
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

export async function cancel(c:C) {
  const actor=operator(c), id=Number(c.req.param('id')), h=c.req.raw.headers;
  const key=h.get('Idempotency-Key')??'', tag=h.get('If-Match');
  const invalid=()=>new ValidateException('请核对商城订单号和取消寄件原因');
  if (new URL(c.req.url).pathname!=='/adminapi/order/shipment_cancel_order/'+id ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(key)
    || (tag!==null && !/^"[a-f0-9]{64}"$/u.test(tag)) || h.has('x-admin-id') || h.has('x-http-method')
    || actor.id!==c.get('socketAuthId') || actor.id!==c.get('adminInfo')?.id) throw invalid();
  const revision=tag?.slice(1,-1);
  const body=await legacyWriteBody(c.req.raw,1024);
  const lookup=!revision && !Object.hasOwn(body,'cancel_msg');
  assertAdminConfirmation(c.req.raw,'X-Admin-Confirmed',['shipment-cancel',id,lookup?'lookup':revision??'preview',key].join(':'));
  const {order_no:orderNo,cancel_msg:reason=''}=body;
  if (Object.keys(body).length!==(lookup?1:2) || typeof orderNo!=='string' || !/^[A-Za-z0-9_-]{1,32}$/u.test(orderNo)
    || orderNo==='0' || typeof reason!=='string' || (!reason && !lookup) || reason.trim()!==reason || [...reason].length>100
    || /[\p{Cc}\p{Cf}\p{Cs}<>\uFFFD]/u.test(reason)) throw invalid();
  return jsonOk(c,await cancelShipment(c.get('container'),actor,c.env,{id,orderNo,key,revision,reason}));
}
