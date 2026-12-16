import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { processUserBatch } from '@/services/admin/AdminLegacyUserBatch';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

export async function processSelection(c: Context<AppHonoEnv>) {
  if (['x-store-id', 'x-merchant-id', 'x-supplier-id', 'idempotency-key'].some(k => c.req.raw.headers.has(k)))
    throw new ValidateException('用户批量操作不接受其他主体或额外请求键');
  const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
  const body = await legacyWriteBody(c.req.raw, 4096);
  return jsonOk(c, await processUserBatch(c.get('container'), actor, c.env.APP_KEY, body));
}
