import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { divisionOrderExport } from '@/services/admin/AdminDivisionOrderExportService';
import { ApiErrorCode, AuthException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

export async function manifest(c: Context<AppHonoEnv>) {
  const initial = c.get('adminInfo');
  if (!initial || initial.id !== c.get('adminId')) throw new AuthException('管理员身份无效', ApiErrorCode.ERR_AUTH);
  c.header('Referrer-Policy', 'no-referrer');
  return jsonOk(c, await divisionOrderExport(c.get('container'), {
    id: initial.id, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, initial, new URL(c.req.url).searchParams));
}
