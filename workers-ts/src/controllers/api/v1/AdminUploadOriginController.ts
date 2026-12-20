import { createHmac } from 'node:crypto';
import { extractToken } from '@/middleware/auth';
import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { assertAdminConfirmation } from '@/middleware/private-confirmed-admin-get';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { readBoundedUtf8Text } from '@/utils/request-body';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { changeUploadOrigin } from '@/services/admin/AdminUploadOrigin';

const invalid=()=>new ValidateException('上传资源域名维护请求无效');
async function target(req:Request) {
  if (/^application\/x-www-form-urlencoded(?:\s*;\s*charset=utf-8)?$/iu.test(req.headers.get('content-type')??'')) {
    const raw=await readBoundedUtf8Text(req,1024);
    if (!/^url=[^&]+$/u.test(raw)) throw invalid();
    return new URLSearchParams(raw).get('url');
  }
  const body=await legacyWriteBody(req,1024);
  if (Object.keys(body).length!==1 || typeof body.url!=='string') throw invalid();
  return body.url;
}

export async function replace(c:Context<AppHonoEnv>) {
  c.header('Referrer-Policy','no-referrer');
  const req=c.req.raw,h=req.headers,requestId=h.get('Idempotency-Key')??'';
  if (new URL(req.url).pathname!=='/adminapi/system/replace_site_url' || /[?#]/u.test(req.url) || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(requestId)
    || ['content-encoding','x-store-id','x-tenant-id','x-supplier-id','x-admin-id','x-merchant-id',
      'x-method-override','x-original-method','x-http-method','x-http-method-override'].some(key=>h.has(key))) throw invalid();
  const match=h.get('If-Match');
  if (match!==null && !/^"[a-f0-9]{64}"$/u.test(match)) throw invalid();
  const revision=match?.slice(1,-1);
  assertAdminConfirmation(req,'X-Admin-Confirmed',['upload-origin',revision??'preview',requestId].join(':'));
  const url=await target(req);
  if (!url) throw invalid();
  const actor={id:c.get('adminId')??0,authVersion:c.get('socketAuthVersion')??'',expiresAt:c.get('socketTokenExp')??0};
  const token=extractToken(c);
  if (!token || actor.id!==c.get('socketAuthId') || actor.id!==c.get('adminInfo')?.id) throw invalid();
  const session=createHmac('sha256',c.env.APP_KEY).update(token).digest('hex');
  return jsonOk(c,await changeUploadOrigin(c.get('container'),actor,c.env,{requestId,revision,url,session}));
}
