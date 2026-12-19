import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { createUser, userCreateForm } from '@/services/admin/AdminLegacyUserCreate';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

function context(c: Context<AppHonoEnv>, expectedSearch = '') {
  if (new URL(c.req.url).search !== expectedSearch || ['x-store-id', 'x-merchant-id', 'x-supplier-id', 'idempotency-key'].some(k => c.req.raw.headers.has(k)))
    throw new ValidateException('请仅提交平台用户建档表单');
  return [c.get('container'), { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '',
    expiresAt: c.get('socketTokenExp') ?? 0 }, c.env.APP_KEY] as const;
}

export async function form(c: Context<AppHonoEnv>) {
  const selector = '?target=save_info';
  if (new URL(c.req.url).search === selector)
    return jsonOk(c, await userCreateForm(...context(c, selector), 'save_info'));
  return jsonOk(c, await userCreateForm(...context(c)));
}
export async function save(c: Context<AppHonoEnv>) {
  return jsonOk(c, await createUser(...context(c), await legacyWriteBody(c.req.raw, 1024)), '添加成功');
}

export async function saveInfo(c: Context<AppHonoEnv>) {
  return jsonOk(c, await createUser(...context(c), await legacyWriteBody(c.req.raw, 1024), 'save_info'), '添加成功');
}
