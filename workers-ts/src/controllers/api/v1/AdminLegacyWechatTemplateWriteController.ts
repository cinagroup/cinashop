import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { writeWechatTemplate } from '@/services/admin/AdminLegacyWechatTemplateWrite';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<AppHonoEnv>;
type Channel = 'routine' | 'wechat';
function actor(c: C) {
  return { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
}

function create(channel: Channel) {
  return async (c: C) => {
    const body = await legacyWriteBody(c.req.raw, 96 * 1024);
    return jsonOk(c, await writeWechatTemplate(c.get('container'), actor(c), channel, { body }), '模板已保存');
  };
}

function update(channel: Channel) {
  return async (c: C) => {
    const edit = await legacyWriteBody(c.req.raw, 96 * 1024);
    const result = await writeWechatTemplate(c.get('container'), actor(c), channel, { edit, id: Number(c.req.param('id')) });
    return jsonOk(c, result, '模板已保存');
  };
}

function status(channel: Channel) {
  return async (c: C) => {
    const request = c.req.raw;
    if (request.body !== null ? Object.keys(await legacyWriteBody(request, 1024)).length
      : request.headers.has('content-encoding') || request.headers.has('transfer-encoding')
        || (request.headers.get('content-length') ?? '0') !== '0') throw new ValidateException('启停操作不接受其他参数');
    await writeWechatTemplate(c.get('container'), actor(c), channel,
      { id: Number(c.req.param('id')), status: Number(c.req.param('status')) });
    return jsonOk(c, null, '设置成功');
  };
}

export const createRoutine = create('routine');
export const createWechat = create('wechat');
export const routineStatus = status('routine');
export const wechatStatus = status('wechat');
export const updateRoutine = update('routine');
export const updateWechat = update('wechat');
