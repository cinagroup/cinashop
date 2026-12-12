import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { changeWorkChannels, channelCategoryForm } from '@/services/admin/AdminLegacyWorkChannelCategory';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<AppHonoEnv>;
function actor(c: C) {
  return { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
}

export async function form(c: C) {
  if (new URL(c.req.url).search) throw new ValidateException('渠道分类表单不接受查询参数');
  return jsonOk(c, await channelCategoryForm(c.get('container'), actor(c), c.req.param('id')));
}
function write(action: 'add' | 'edit' | 'remove' | 'move') {
  return async (c: C) => jsonOk(c, await changeWorkChannels(c.get('container'), actor(c), action,
    await legacyWriteBody(c.req.raw, 8192), c.req.param('id')));
}
export const add = write('add'), edit = write('edit'), remove = write('remove'), move = write('move');
