import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { AdminLegacyServiceDirectory } from '@/services/admin/AdminLegacyServiceDirectory';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

function service(c: Context<AppHonoEnv>) {
  return new AdminLegacyServiceDirectory(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, c.env.APP_KEY);
}

export async function list(c: Context<AppHonoEnv>) {
  return jsonOk(c, await service(c).page(new URL(c.req.url).searchParams, false));
}

export async function candidates(c: Context<AppHonoEnv>) {
  return jsonOk(c, await service(c).page(new URL(c.req.url).searchParams, true));
}

export async function edit(c: Context<AppHonoEnv>) {
  if (new URL(c.req.url).search) throw new ValidateException('客服编辑表单不接受查询参数');
  return jsonOk(c, await service(c).form(c.req.param('id')));
}

export async function update(c: Context<AppHonoEnv>) {
  await service(c).update(c.req.param('id'), await legacyWriteBody(c.req.raw, 1024));
  return jsonOk(c, null, '修改成功');
}
