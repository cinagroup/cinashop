import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { assertConfirmedGet } from '@/middleware/private-confirmed-admin-get';
import { clearRecycle } from '@/services/admin/AdminProductPurge';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { waybillActor } from './AdminWaybillCatalogController';

export const confirm: MiddlewareHandler<AppHonoEnv> = async (c,next) => {
  c.header('Cache-Control','private, no-store');
  c.header('Referrer-Policy','no-referrer');
  c.header('Pragma','no-cache');
  const request=c.req.raw, h=request.headers;
  if (request.method!=='GET') return c.body(null,405,{Allow:'GET'});
  if (new URL(request.url).pathname!=='/adminapi/system/clear/recycle')
    return c.json({status:501,msg:'未开放该清理类型',data:null},501);
  const key=h.get('Idempotency-Key')??'', match=h.get('If-Match');
  assertConfirmedGet(request,'X-Admin-Confirmed',()=>['clear-recycle',match?.slice(1,-1)??'preview',key].join(':'));
  if (/[?#]/u.test(request.url) || (match!==null && !/^"[a-f0-9]{64}"$/u.test(match)) ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(key) ||
      ['x-admin-id','x-division-id','x-tenant-id','x-merchant-id','x-store-id','x-supplier-id','x-user-id',
       'content-encoding','x-method-override','x-original-method','x-http-method-override','x-http-method',
       'range','if-none-match','if-modified-since','if-unmodified-since'].some(name=>h.has(name)))
    throw new ValidateException('回收站清理参数无效');
  await next();
};

export async function clear(c:Context<AppHonoEnv>) {
  const actor=waybillActor(c);
  if (actor.id!==c.get('socketAuthId') || actor.id!==c.get('adminInfo')?.id)
    throw new ValidateException('管理员登录状态已变化');
  return jsonOk(c,await clearRecycle(c.get('container'),actor,c.env.APP_KEY,
    c.req.header('Idempotency-Key')!,c.req.header('If-Match')?.slice(1,-1)));
}
