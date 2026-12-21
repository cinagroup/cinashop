import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { assertConfirmedGet } from '@/middleware/private-confirmed-admin-get';
import { setShelfTimer } from '@/services/admin/AdminShelfTimer';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

export const confirm: MiddlewareHandler<AppHonoEnv> = async (c,next) => {
  c.header('Cache-Control','private, no-store');
  c.header('Referrer-Policy','no-referrer');
  c.header('Pragma','no-cache');
  if (c.req.method!=='GET') return c.body(null,405,{Allow:'GET'});
  const req=c.req.raw, id=Number(c.req.param('id')), open=c.req.param('is_show')??'', h=req.headers;
  const key=h.get('Idempotency-Key')??'', tag=h.get('If-Match');
  assertConfirmedGet(req,'X-Admin-Confirmed',()=>['shelf-timer',id,open,tag?.slice(1,-1)??'preview',key].join(':'));
  if(new URL(req.url).pathname!=='/adminapi/system/timer/set_show/'+id+'/'+open || !['0','1'].includes(open) || /[?#]/u.test(req.url)
    || !Number.isInteger(id) || id<1 || id>2147483647
    || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(key)
    || (tag!==null && !/^"[a-f0-9]{64}"$/u.test(tag))
    || ['x-admin-id','x-store-id','x-supplier-id','x-merchant-id','x-tenant-id','range','content-encoding',
      'x-original-method','x-http-method','x-http-method-override','x-method-override'].some(k=>h.has(k)))
    throw new ValidateException('自动上下架开关请求无效');
  await next();
};

export async function setOpen(c:Context<AppHonoEnv>) {
  const actor={id:c.get('adminId')??0,authVersion:c.get('socketAuthVersion')??'',expiresAt:c.get('socketTokenExp')??0};
  if(actor.id!==c.get('socketAuthId') || actor.id!==c.get('adminInfo')?.id) throw new ValidateException('管理员身份无效');
  return jsonOk(c,await setShelfTimer(c.get('container'),actor,c.env.APP_KEY,Number(c.req.param('id')), Number(c.req.param('is_show')),
    c.req.header('Idempotency-Key')!,c.req.header('If-Match')?.slice(1,-1)));
}
