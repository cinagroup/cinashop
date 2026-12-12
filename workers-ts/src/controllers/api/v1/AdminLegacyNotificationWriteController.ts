import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { writeNotification } from '@/services/admin/AdminLegacyNotificationWrite';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<AppHonoEnv>;

export const privateStatus: MiddlewareHandler<AppHonoEnv> = async (c, next) => {
  c.header('Cache-Control', 'private, no-store');
  c.header('Pragma', 'no-cache');
  const url = new URL(c.req.url);
  const id = c.req.param('id'), status = c.req.param('status');
  if (c.req.method !== 'PUT' || c.req.param('type') !== 'is_system' || !id || !/^[1-9][0-9]{0,9}$/u.test(id) ||
      Number(id) > 2147483647 || (status !== '0' && status !== '1') || url.search ||
      url.pathname !== '/adminapi/setting/notification/set_status/is_system/' + status + '/' + id)
    throw new ValidateException('站内信开关路径或参数无效');
  await next();
};

async function commit(c: C, action: Parameters<typeof writeNotification>[4]) {
  const result = await writeNotification(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, c.env.APP_KEY, c.req.raw.headers.get('If-Match'), action);
  c.header('ETag', result.tag);
  return jsonOk(c, result.data, '站内信配置已保存');
}

export async function save(c: C) {
  return commit(c, { save: await legacyWriteBody(c.req.raw, 16384) });
}

export async function setStatus(c: C) {
  const request = c.req.raw;
  if (request.body !== null ? Object.keys(await legacyWriteBody(request, 1024)).length
    : request.headers.has('content-encoding') || request.headers.has('transfer-encoding')
      || (request.headers.get('content-length') ?? '0') !== '0') throw new ValidateException('站内信开关不接受其他参数');
  return commit(c, { id: Number(c.req.param('id')), status: Number(c.req.param('status')) });
}
