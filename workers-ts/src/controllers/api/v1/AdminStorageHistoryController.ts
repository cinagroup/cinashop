import { createHmac } from 'node:crypto';
import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { extractToken } from '@/middleware/auth';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { changeStorage, storageDomainForm, storageStatusList, changeStorageStatus } from '@/services/admin/AdminStorageHistory';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

function session(c: Context<AppHonoEnv>, allowQuery = false) {
  if ((!allowQuery && c.req.url.includes('?')) || ['x-admin-id','x-http-method','x-method-override','x-original-method','x-store-id','x-supplier-id','x-merchant-id','x-tenant-id','x-http-method-override']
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

export async function prepareStatus(c:Context<AppHonoEnv>) {
  const params = new URL(c.req.url).searchParams;
  const page = params.get('page') ?? '1';
  if (params.get('prepare_status') !== '1' || !/^[1-9]\d{0,2}$/u.test(page) || Number(page)>501
    || [...params.keys()].some(key=>key!=='prepare_status' && key!=='page')) throw new ValidateException('历史存储状态分页无效');
  const [container,actor,key] = session(c,true);
  return jsonOk(c,await storageStatusList(container,actor,key,Number(page)));
}

export async function status(c:Context<AppHonoEnv>) {
  const req = c.req.raw;
  const etag = req.headers.get('if-match') ?? '';
  const requestId = req.headers.get('idempotency-key') ?? '';
  const confirmed = req.headers.get('x-admin-confirmed') ?? '';
  const next = confirmed.endsWith(':1') ? 1 : 0;
  if (req.body !== null || req.headers.has('transfer-encoding') || req.headers.has('content-encoding')
    || (req.headers.get('content-length') ?? '0') !== '0' || !/^"[a-f0-9]{64}"$/u.test(etag)
    || confirmed !== 'storage-status:'+c.req.param('id')+':'+next
    || (req.headers.get('origin') ?? new URL(req.url).origin)!==new URL(req.url).origin
    || (req.headers.get('sec-fetch-site') ?? 'same-origin')!=='same-origin')
    throw new ValidateException('请核对历史存储状态、版本并使用无正文请求');
  return jsonOk(c,await changeStorageStatus(...session(c),requestId,etag.slice(1,-1),next));
}
