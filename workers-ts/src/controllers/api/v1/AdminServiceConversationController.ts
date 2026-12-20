import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { AdminServiceConversation } from '@/services/admin/AdminServiceConversation';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

function review(c: Context<AppHonoEnv>) {
  const headers = c.req.raw.headers;
  if (['x-supplier-id', 'x-store-id', 'x-merchant-id', 'x-tenant-id', 'x-http-method', 'x-http-method-override',
    'x-method-override', 'content-encoding'].some(name => headers.has(name)))
    throw new ValidateException('客服记录不接受主体或方法覆盖');
  return new AdminServiceConversation(c.get('container'), { id: c.get('adminId') ?? 0,
    authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 }, c.env.APP_KEY);
}

export async function records(c: Context<AppHonoEnv>) {
  return jsonOk(c, await review(c).records(c.req.param('id'), new URL(c.req.url).searchParams));
}

export async function dialogue(c: Context<AppHonoEnv>) {
  return jsonOk(c, await review(c).dialogue(new URL(c.req.url).searchParams, c.req.header('If-Match')));
}
