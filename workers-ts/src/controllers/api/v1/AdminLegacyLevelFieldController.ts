import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { levelId } from '@/services/admin/AdminLevelAuthorInput';
import { AdminLevelAuthorService } from '@/services/admin/AdminLevelAuthorService';
import { normalizeOutRequestKey } from '@/services/out/OutIdempotency';
import { AuthException, HttpApiException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

export async function save(c: Context<AppHonoEnv>) {
  c.header('Referrer-Policy', 'no-referrer');
  const id = c.get('adminId');
  if (!id || id !== c.get('adminInfo')?.id || id !== c.get('socketAuthId')) throw new AuthException('请重新登录');
  if (['x-admin-id', 'x-merchant-id', 'x-supplier-id', 'x-store-id', 'x-tenant-id', 'x-user-id',
    'x-http-method-override', 'x-original-method', 'x-method-override', 'x-http-method'].some(k => c.req.raw.headers.has(k)))
    throw new ValidateException('不接受主体或方法覆盖');
  const match = /^"([a-f0-9]{64})"$/u.exec(c.req.header('If-Match') ?? '');
  if (!match) throw new HttpApiException('请先确认等级目录版本', 412, 412);
  const operationId = normalizeOutRequestKey(c.req.header('Idempotency-Key'));
  const actor = { id, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
  const service = new AdminLevelAuthorService(c.get('container'), c.env);
  const receipt = await service.editField(levelId(c.req.param('id')), actor, operationId, match[1],
    await legacyWriteBody(c.req.raw, 32768));
  return jsonOk(c, receipt, '保存成功');
}
