import { createHmac } from 'node:crypto';
import type { Context,MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { extractToken } from '@/middleware/auth';
import { assertConfirmedGet } from '@/middleware/private-confirmed-admin-get';
import { directStorage } from '@/services/admin/AdminDirectStorage';
import { AuthException,ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

const invalid=()=>new ValidateException('只能确认恢复平台直传，不能切换到外部存储');
export const confirm:MiddlewareHandler<AppHonoEnv>=async(c,next)=>{
  c.header('Cache-Control','private, no-store');
  c.header('Referrer-Policy','no-referrer');
  c.header('Pragma','no-cache');
  if (c.req.method!=='GET') return c.body(null,405,{Allow:'GET'});
  const req=c.req.raw,h=req.headers,key=h.get('Idempotency-Key')??'',tag=h.get('If-Match');
  const state=h.get('X-Storage-Review');
  assertConfirmedGet(req,'X-Admin-Confirmed',()=>['storage-type',1,state??'preview',key].join(':'));
  if (new URL(req.url).pathname!=='/adminapi/setting/config/storage/save_type/1' || /[?#]/u.test(req.url)
    || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(key)
    || ['x-admin-id','x-store-id','x-supplier-id','x-merchant-id','x-tenant-id','range','content-encoding',
      'x-original-method','x-http-method','x-http-method-override','x-method-override'].some(k=>h.has(k))) throw invalid();
  if (tag===null ? state!==null : !/^"[a-f0-9]{64}"$/u.test(tag) || !/^[2-7]:[1-9]\d{9}$/u.test(state??'')) throw invalid();
  await next();
};
export async function restore(c:Context<AppHonoEnv>) {
  const token=extractToken(c),id=c.get('adminId');
  if (!token || !id || id!==c.get('socketAuthId') || id!==c.get('adminInfo')?.id) throw new AuthException('请重新登录');
  const actor={id,authVersion:c.get('socketAuthVersion')??'',expiresAt:c.get('socketTokenExp')??0};
  const key=createHmac('sha256',c.env.APP_KEY).update(token).digest('hex');
  const review=c.req.header('X-Storage-Review')?.split(':').map(Number);
  return jsonOk(c,await directStorage(c.get('container'),c.env,actor,key,c.req.header('Idempotency-Key')!,
    review?{previous:review[0],expires_at:review[1],revision:c.req.header('If-Match')!.slice(1,-1)}:undefined));
}
