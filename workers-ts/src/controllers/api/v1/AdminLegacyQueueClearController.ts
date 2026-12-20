import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { assertConfirmedGet } from '@/middleware/private-confirmed-admin-get';
import { clearLegacyQueue } from '@/services/admin/AdminLegacyQueueClear';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

export const confirm: MiddlewareHandler<AppHonoEnv> = async (c,next) => {
  c.header('Cache-Control','private, no-store');
  c.header('Referrer-Policy','no-referrer');
  c.header('Pragma','no-cache');
  if (c.req.method!=='GET') return c.body(null,405,{Allow:'GET'});
  const req=c.req.raw, id=Number(c.req.param('id')), kind=Number(c.req.param('type')), h=req.headers;
  const key=h.get('Idempotency-Key')??'', tag=h.get('If-Match');
  assertConfirmedGet(req,'X-Admin-Confirmed',()=>['queue-clear',id,kind,tag?.slice(1,-1)??'preview',key].join(':'));
  if(new URL(req.url).pathname!=='/adminapi/queue/del/wrong_queue/'+id+'/'+kind || /[?#]/u.test(req.url)
    || !Number.isInteger(kind) || kind<1 || kind>10 || !Number.isInteger(id) || id<1 || id>2147483647
    || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(key)
    || (tag!==null && !/^"[a-f0-9]{64}"$/u.test(tag))
    || ['x-admin-id','x-store-id','x-supplier-id','x-merchant-id','x-tenant-id','range','content-encoding',
      'x-original-method','x-http-method','x-http-method-override','x-method-override'].some(k=>h.has(k)))
    throw new ValidateException('旧异常队列清除请求无效');
  await next();
};

export async function clear(c:Context<AppHonoEnv>) {
  const actor={id:c.get('adminId')??0,authVersion:c.get('socketAuthVersion')??'',expiresAt:c.get('socketTokenExp')??0};
  if(actor.id!==c.get('socketAuthId') || actor.id!==c.get('adminInfo')?.id) throw new ValidateException('管理员身份无效');
  return jsonOk(c,await clearLegacyQueue(c.get('container'),actor,c.env.APP_KEY,{
    id:Number(c.req.param('id')),kind:Number(c.req.param('type')),key:c.req.header('Idempotency-Key')!,
    revision:c.req.header('If-Match')?.slice(1,-1),assignments:c.env.ADMIN_FULFILLMENT_ASSIGNMENT_RUNTIME!==undefined
      || c.env.MANAGER_FULFILLMENT_ASSIGNMENT_RUNTIME!==undefined,
  }));
}
