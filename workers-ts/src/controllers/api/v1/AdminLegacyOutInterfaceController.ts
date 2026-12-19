import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { renameOutInterface } from '@/services/admin/AdminLegacyOutInterfaceName';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

export async function rename(c: Context<AppHonoEnv>) {
  if (['x-store-id','x-supplier-id','x-merchant-id','x-tenant-id'].some(name => c.req.raw.headers.has(name)))
    throw new ValidateException('只有平台可修改接口显示名');
  return jsonOk(c, await renameOutInterface(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, c.env.APP_KEY, c.req.raw.headers.get('if-match'), await legacyWriteBody(c.req.raw,4096)));
}
