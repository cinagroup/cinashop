import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { saveOutCatalog } from '@/services/admin/AdminLegacyOutCatalog';
import { renameOutInterface } from '@/services/admin/AdminLegacyOutInterfaceName';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

function platform(c: Context<AppHonoEnv>) {
  if (['x-store-id','x-supplier-id','x-merchant-id','x-tenant-id'].some(name => c.req.raw.headers.has(name)))
    throw new ValidateException('只有平台可维护接口目录');
  return [c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, c.env.APP_KEY] as const;
}

export async function rename(c: Context<AppHonoEnv>) {
  return jsonOk(c, await renameOutInterface(...platform(c), c.req.raw.headers.get('if-match'), await legacyWriteBody(c.req.raw,4096)));
}

export async function save(c: Context<AppHonoEnv>) {
  return jsonOk(c, await saveOutCatalog(...platform(c), Number(c.req.param('id')), false,
    c.req.raw.headers.get('if-match'), await legacyWriteBody(c.req.raw, 65536)));
}

export async function remove(c: Context<AppHonoEnv>) {
  const request = c.req.raw;
  if (request.body !== null || request.headers.has('transfer-encoding') || (request.headers.get('content-length') ?? '0') !== '0')
    throw new ValidateException('删除接口不接收正文');
  return jsonOk(c, await saveOutCatalog(...platform(c), Number(c.req.param('id')), true, request.headers.get('if-match'),
    { request_id: request.headers.get('idempotency-key') }));
}
