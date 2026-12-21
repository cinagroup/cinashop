import { createHmac } from 'node:crypto';
import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { extractToken } from '@/middleware/auth';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import type { OutPushEnv } from '@/services/admin/OutPushTarget';
import { configurePush } from '@/services/admin/AdminOutPush';
import { AuthException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

export function pushContext(c: Context<AppHonoEnv>) {
  const id = c.get('adminId'), token = extractToken(c);
  if (!id || !token || id !== c.get('socketAuthId') || id !== c.get('adminInfo')?.id) throw new AuthException('请重新登录');
  return { key: createHmac('sha256', c.env.APP_KEY).update('out-push:' + token).digest('hex'),
    targets: (c.env as OutPushEnv).OUT_PUSH_TARGETS };
}

async function handle(c: Context<AppHonoEnv>, id?: number) {
  const request = c.req.raw, origin = new URL(request.url).origin;
  if (/[?#]/u.test(request.url) || (request.headers.get('origin') ?? origin) !== origin
    || (request.headers.get('sec-fetch-site') ?? 'same-origin') !== 'same-origin'
    || ['x-admin-id','x-store-id','x-supplier-id','x-merchant-id','x-tenant-id','x-http-method',
      'x-http-method-override','x-method-override','x-original-method','if-match','idempotency-key','purpose','sec-purpose']
      .some(name => request.headers.has(name))) throw new ValidateException('推送设置请求无效');
  const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
  return jsonOk(c, await configurePush(c.get('container'), actor, pushContext(c), await legacyWriteBody(request, 2048), id));
}
export const save = (c: Context<AppHonoEnv>) => handle(c, Number(c.req.param('id')));
export const probe = (c: Context<AppHonoEnv>) => handle(c);
