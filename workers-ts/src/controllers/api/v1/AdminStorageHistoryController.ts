import { createHmac } from 'node:crypto';
import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { extractToken } from '@/middleware/auth';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { changeStorage, storageDomainForm } from '@/services/admin/AdminStorageHistory';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

function session(c: Context<AppHonoEnv>) {
  if (c.req.url.includes('?') || ['x-store-id','x-supplier-id','x-merchant-id','x-tenant-id','x-http-method-override']
    .some(name => c.req.raw.headers.has(name))) throw new ValidateException('仅允许维护平台历史存储');
  const key = createHmac('sha256', c.env.APP_KEY).update(extractToken(c) ?? '').digest('hex');
  return [c.get('container'), { id:c.get('adminId') ?? 0, authVersion:c.get('socketAuthVersion') ?? '',
    expiresAt:c.get('socketTokenExp') ?? 0 }, key, Number(c.req.param('id'))] as const;
}

export async function form(c: Context<AppHonoEnv>) {
  return jsonOk(c, await storageDomainForm(...session(c)));
}

export async function update(c: Context<AppHonoEnv>) {
  if (c.req.raw.headers.has('if-match') || c.req.raw.headers.has('idempotency-key'))
    throw new ValidateException('域名提交仅接受表单中的版本及请求号');
  return jsonOk(c, await changeStorage(...session(c), c.env.APP_KEY, 'domain', await legacyWriteBody(c.req.raw, 2048)));
}

export async function remove(c: Context<AppHonoEnv>) {
  const req = c.req.raw;
  const etag = req.headers.get('if-match') ?? '';
  if (req.body !== null || req.headers.has('transfer-encoding') || req.headers.has('content-encoding')
    || (req.headers.get('content-length') ?? '0') !== '0' || !/^"[a-f0-9]{64}"$/u.test(etag))
    throw new ValidateException('请核对删除版本并使用无正文请求');
  return jsonOk(c, await changeStorage(...session(c), c.env.APP_KEY, 'delete', {
    request_id:req.headers.get('idempotency-key'), revision:etag.slice(1,-1),
  }));
}
