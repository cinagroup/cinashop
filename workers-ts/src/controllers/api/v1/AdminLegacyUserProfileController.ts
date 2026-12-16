import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { AdminLegacyUserChoices } from '@/services/admin/AdminLegacyUserChoices';
import { AdminLegacyUserProfileService } from '@/services/admin/AdminLegacyUserProfileService';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

function actor(c: Context<AppHonoEnv>) {
  return {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  };
}

export async function edit(c: Context<AppHonoEnv>) {
  if (new URL(c.req.url).search) throw new ValidateException('用户资料表单不接受查询参数');
  return jsonOk(c, await new AdminLegacyUserProfileService(c.get('container'), actor(c), c.env.APP_KEY).edit(c.req.param('id')));
}

export async function update(c: Context<AppHonoEnv>) {
  await new AdminLegacyUserProfileService(c.get('container'), actor(c), c.env.APP_KEY).update(c.req.param('id'), await legacyWriteBody(c.req.raw, 1024));
  return jsonOk(c, null, '修改成功');
}

export async function choices(c: Context<AppHonoEnv>) {
  if (new URL(c.req.url).search) throw new ValidateException('用户补充表单不接受查询参数');
  const service = new AdminLegacyUserChoices(c.get('container'), actor(c), c.env.APP_KEY);
  return jsonOk(c, await service.form(c.req.param('id')));
}

export async function saveChoices(c: Context<AppHonoEnv>) {
  const service = new AdminLegacyUserChoices(c.get('container'), actor(c), c.env.APP_KEY);
  await service.save(c.req.param('id'), await legacyWriteBody(c.req.raw, 4096));
  return jsonOk(c, null, '修改成功');
}
