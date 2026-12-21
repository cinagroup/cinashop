import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { listChannelClients } from '@/services/admin/AdminLegacyWorkChannelClients';
import { countWorkClients } from '@/services/admin/AdminLegacyWorkClientCount';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

export async function count(c: Context<AppHonoEnv>) {
  if (['x-store-id', 'x-supplier-id', 'x-tenant-id', 'x-merchant-id', 'x-corp-id'].some(key => c.req.raw.headers.has(key)))
    throw new ValidateException('企业主体由平台配置确定');
  const body = await legacyWriteBody(c.req.raw, 4096);
  return jsonOk(c, await countWorkClients(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, c.env, body));
}

export async function channelClients(c: Context<AppHonoEnv>) {
  if (['x-store-id', 'x-supplier-id', 'x-tenant-id', 'x-merchant-id', 'x-corp-id',
    'x-http-method-override', 'x-method-override', 'x-original-method'].some(key => c.req.raw.headers.has(key)))
    throw new ValidateException('渠道客户查询不接受主体或方法覆盖');
  return jsonOk(c, await listChannelClients(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, c.env, new URL(c.req.url).searchParams));
}
