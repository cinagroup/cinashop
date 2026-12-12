import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { AdminActivityBackgroundService } from '@/services/admin/AdminActivityBackgroundService';
import { AdminActivityFrameService } from '@/services/admin/AdminActivityFrameService';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

function mutation(Service: typeof AdminActivityFrameService, action: 'save' | 'delete') {
  return async (c: C) => {
    const actor = c.get('adminInfo');
    if (!actor) throw new ValidateException('管理员身份不存在');
    const id = c.req.param('id');
    const operation = action === 'delete' ? 'delete' : id === '0' ? 'create' : 'update';
    const body = await legacyWriteBody(c.req.raw, 768_000);
    for (const field of [body.name, body.image]) {
      if (typeof field === 'string' && /[\u0080-\u009f\ud800-\udfff]/u.test(field))
        throw new ValidateException('活动文字无效');
    }
    if (typeof body.image === 'string' && body.image.trim().startsWith('https://')) {
      let image: URL;
      try { image = new URL(body.image); }
      catch { throw new ValidateException('活动图地址无效'); }
      if (image.username || image.password) throw new ValidateException('活动图地址不得包含凭据');
    }
    const result = await new Service(c.get('container')).mutate(operation, id, body, { id: actor.id });
    return jsonOk(c, result, '操作成功');
  };
}

export const frameSave = mutation(AdminActivityFrameService, 'save');
export const frameDelete = mutation(AdminActivityFrameService, 'delete');
export const backgroundSave = mutation(AdminActivityBackgroundService, 'save');
export const backgroundDelete = mutation(AdminActivityBackgroundService, 'delete');
