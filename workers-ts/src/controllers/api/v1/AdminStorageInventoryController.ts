import { createHmac } from 'node:crypto';
import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { assertAdminConfirmation } from '@/middleware/private-confirmed-admin-get';
import { extractToken } from '@/middleware/auth';
import { syncStorageInventory } from '@/services/admin/AdminStorageInventory';
import { AuthException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

const invalid=()=>new ValidateException('云存储清单同步请求无效');
export const exact:MiddlewareHandler<AppHonoEnv>=async(c,next)=>{
  c.header('Cache-Control','private, no-store');
  c.header('Pragma','no-cache');
  const type=c.req.param('type');
  if(!type || !/^[234]$/u.test(type) || /[?#]/u.test(c.req.url) ||
    new URL(c.req.url).pathname!=='/adminapi/setting/config/storage/synch/'+type)throw invalid();
  await next();
};

export async function sync(c:Context<AppHonoEnv>){
  const request=c.req.raw,h=request.headers,provider=Number(c.req.param('type')) as 2|3|4;
  const requestId=h.get('idempotency-key')??'',tag=h.get('if-match');
  if(request.body!==null || (h.get('content-length')??'0')!=='0' ||
    ['content-encoding','transfer-encoding','x-tenant-id','x-supplier-id','x-store-id','x-admin-id','x-merchant-id',
      'x-method-override','x-http-method','x-http-method-override','x-original-method'].some(name=>h.has(name)) ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(requestId) ||
    (tag!==null && !/^"[1-9]\d{9}\.[a-f0-9]{64}"$/u.test(tag)))throw invalid();
  const ticket=tag?.slice(1,-1);
  assertAdminConfirmation(request,'X-Admin-Confirmed',['storage-sync',provider,ticket??'preview',requestId].join(':'));
  const token=extractToken(c),id=c.get('adminId');
  if(!token || !c.env.APP_KEY || !id || id!==c.get('socketAuthId') || id!==c.get('adminInfo')?.id)
    throw new AuthException('请重新登录');
  const session=createHmac('sha256',c.env.APP_KEY).update(token).digest('hex');
  const actor={id,authVersion:c.get('socketAuthVersion')??'',expiresAt:c.get('socketTokenExp')??0};
  return jsonOk(c,await syncStorageInventory(c.get('container'),c.env,actor,session,{provider,requestId,ticket}));
}
