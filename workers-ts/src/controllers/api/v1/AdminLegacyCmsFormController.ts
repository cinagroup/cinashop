import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { cmsEditor } from '@/services/admin/AdminLegacyCmsForm';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<AppHonoEnv>;

async function read(c: C, resource: 'cms' | 'category' | 'category_list', editing = false) {
  if (new URL(c.req.url).search) throw new ValidateException('文章编辑器不接受查询参数');
  const id = editing ? Number(c.req.param('id')) : undefined;
  if (editing && (!id || !Number.isInteger(id) || id < 1 || id > 2_147_483_647)) throw new ValidateException('记录 ID 无效');
  return jsonOk(c, await cmsEditor(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, resource, id));
}

export const options = (c: C) => read(c, 'category_list');
export const createCategory = (c: C) => read(c, 'category');
export const editCategory = (c: C) => read(c, 'category', true);
export const createArticle = (c: C) => read(c, 'cms');
export const editArticle = (c: C) => read(c, 'cms', true);
