import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { StoreAdministrator } from '@/services/admin/AdminStoreAdministrator';
import { AuthException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

function account(c: Context<AppHonoEnv>) {
  const id = c.get('adminId');
  if (!id || id !== c.get('socketAuthId') || id !== c.get('adminInfo')?.id) throw new AuthException('请重新登录');
  if (new URL(c.req.url).search || ['x-store-id', 'x-supplier-id', 'x-merchant-id', 'x-tenant-id', 'x-admin-id']
    .some(key => c.req.raw.headers.has(key))) throw new ValidateException('门店仅由路径指定');
  return new StoreAdministrator(c.get('container'), c.env.APP_KEY, Number(c.req.param('id')),
    { id, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 });
}

export async function form(c: Context<AppHonoEnv>) {
  return jsonOk(c, await account(c).form());
}

export async function reset(c: Context<AppHonoEnv>) {
  const service = account(c);
  const result = await service.reset(await legacyWriteBody(c.req.raw, 4096));
  return jsonOk(c, result, '操作成功!');
}
