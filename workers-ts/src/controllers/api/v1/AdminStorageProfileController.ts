import { createHmac } from 'node:crypto';
import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { extractToken } from '@/middleware/auth';
import { assertAdminConfirmation } from '@/middleware/private-confirmed-admin-get';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { storageProfileForm,saveStorageProfile } from '@/services/admin/AdminStorageProfile';
import { AuthException,ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C=Context<AppHonoEnv>;
const invalid=()=>new ValidateException('存储配置请求无效');
function context(c:C,suffix:string) {
  const id=c.get('adminId'),token=extractToken(c),request=c.req.raw;
  if (!id || !token || id!==c.get('socketAuthId') || id!==c.get('adminInfo')?.id) throw new AuthException('请重新登录');
  if (new URL(request.url).pathname!=='/adminapi/setting/config/storage/'+suffix || /[?#]/u.test(request.url)
    || ['x-admin-id','x-method-override','x-http-method','x-http-method-override','x-original-method',
      'x-store-id','x-supplier-id','x-tenant-id','x-merchant-id','if-match','idempotency-key'].some(h=>request.headers.has(h)))
    throw invalid();
  return [c.get('container'),{id,authVersion:c.get('socketAuthVersion')??'',expiresAt:c.get('socketTokenExp')??0},
    createHmac('sha256',c.env.APP_KEY).update(token).digest('hex')] as const;
}
export async function form(c:C) {
  const type=c.req.param('type');
  if (!type || !/^[234]$/u.test(type)) throw invalid();
  return jsonOk(c,await storageProfileForm(...context(c,'form/'+type),Number(type)));
}
export async function save(c:C) {
  const body=await legacyWriteBody(c.req.raw,1024);
  if (typeof body.type!=='number' || typeof body.id!=='number' || typeof body.request_id!=='string') throw invalid();
  assertAdminConfirmation(c.req.raw,'X-Admin-Confirmed',['storage-profile',body.type,body.id,body.request_id].join(':'));
  return jsonOk(c,await saveStorageProfile(...context(c,'config'),c.env,body));
}
