import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { routineDownload, routineDownloadInfo } from '@/services/admin/AdminRoutinePackage';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { routineFilename } from '../../../../../view/common/routinePackage';

function context(c:Context<AppHonoEnv>) {
  c.header('Referrer-Policy','no-referrer');
  const headers = c.req.raw.headers;
  if (/[?#]/u.test(c.req.url) || ['x-store-id','x-admin-id','x-supplier-id','x-merchant-id','x-tenant-id','x-method-override',
    'x-http-method-override','x-original-method','x-http-method','purpose','sec-purpose','x-moz','x-purpose','range','content-encoding']
    .some(key=>headers.has(key)) || (headers.get('sec-fetch-site') ?? 'same-origin') !== 'same-origin'
    || (headers.get('sec-fetch-dest') ?? 'empty') !== 'empty'
    || (headers.has('origin') && headers.get('origin') !== new URL(c.req.url).origin))
    throw new ValidateException('小程序下载请求无效');
  return [c.get('container'),c.env,{id:c.get('adminId') ?? 0,authVersion:c.get('socketAuthVersion') ?? '',
    expiresAt:c.get('socketTokenExp') ?? 0}] as const;
}

export async function info(c:Context<AppHonoEnv>) {
  return jsonOk(c,await routineDownloadInfo(...context(c)));
}

export async function download(c:Context<AppHonoEnv>) {
  const result = await routineDownload(...context(c),await legacyWriteBody(c.req.raw,512));
  c.header('X-Content-Type-Options','nosniff');
  c.header('Content-Type','application/zip');
  c.header('Content-Disposition','attachment; filename="' + routineFilename(result.version,result.live) + '"');
  return c.body(result.bytes);
}
