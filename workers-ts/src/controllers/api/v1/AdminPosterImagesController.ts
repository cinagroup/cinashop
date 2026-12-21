import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { AdminPosterImages, type PosterOperation } from '@/services/admin/AdminPosterImages';
import { jsonOk } from '@/utils/json';

type C = Context<AppHonoEnv>;
function service(c: C) {
  return new AdminPosterImages(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, c.env.APP_KEY);
}

export async function createForm(c: C) {
  return jsonOk(c, await service(c).form(0, new URL(c.req.url).searchParams));
}
export async function editForm(c: C) {
  return jsonOk(c, await service(c).form(Number(c.req.param('id')), new URL(c.req.url).searchParams));
}
function write(operation: PosterOperation, message: string) {
  return async (c: C) => {
    const id = operation === 'create' ? 0 : Number(c.req.param('id'));
    const result = await service(c).mutate(operation, id, c.req.param('status'), await legacyWriteBody(c.req.raw, 4096));
    return jsonOk(c, result, message);
  };
}
export const create = write('create', '添加数据成功!');
export const update = write('update', '修改成功!');
export const status = write('status', '状态已更新');
export const remove = write('delete', '删除成功!');