import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { deleteWechatTemplate } from '@/services/admin/AdminLegacyWechatTemplateDelete';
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

function remove(channel: 0 | 1) {
  return async (c: C) => {
    const { headers, body } = c.req.raw;
    if (body !== null || (headers.get('content-length') ?? '0') !== '0'
      || ['transfer-encoding', 'content-encoding', 'x-store-id', 'x-supplier-id', 'x-merchant-id'].some(k => headers.has(k)))
      throw new ValidateException('模板删除不接受正文或租户参数');
    const result = await deleteWechatTemplate(c.get('container'), actor(c), c.env.APP_KEY, channel,
      Number(c.req.param('id')), headers.get('if-match') ?? '', headers.get('idempotency-key') ?? '');
    return jsonOk(c, result, '本地消息模板已删除');
  };
}

export const deleteRoutine = remove(0);
export const deleteWechat = remove(1);
