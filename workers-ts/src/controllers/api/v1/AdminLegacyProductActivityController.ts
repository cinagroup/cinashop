import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { checkProductActivity } from '@/services/admin/AdminLegacyProductActivityService';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

export async function check(c: Context<AppHonoEnv>) {
  if (new URL(c.req.url).search) throw new ValidateException('活动关联检测不接受查询参数');
  const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
  return jsonOk(c, await checkProductActivity(c.get('container'), actor, Number(c.req.param('id'))));
}
