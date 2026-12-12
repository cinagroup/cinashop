import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { AdminLegacyUserProfileService } from '@/services/admin/AdminLegacyUserProfileService';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

function service(c: Context<AppHonoEnv>) {
  return new AdminLegacyUserProfileService(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, c.env.APP_KEY);
}

export async function edit(c: Context<AppHonoEnv>) {
  if (new URL(c.req.url).search) throw new ValidateException('用户资料表单不接受查询参数');
  return jsonOk(c, await service(c).edit(c.req.param('id')));
}

export async function update(c: Context<AppHonoEnv>) {
  await service(c).update(c.req.param('id'), await legacyWriteBody(c.req.raw, 1024));
  return jsonOk(c, null, '修改成功');
}
