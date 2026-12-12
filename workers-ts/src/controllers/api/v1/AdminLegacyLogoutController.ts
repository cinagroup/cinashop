import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { withTx } from '@/lib/di';
import { privateConfirmedAdminGet } from '@/middleware/private-confirmed-admin-get';
import { loadAdminProfileActor } from '@/services/admin/AdminProfileService';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { clearToken } from '@/utils/cache';
import { ApiErrorCode, AuthException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { sql } from 'drizzle-orm';

export const confirm = privateConfirmedAdminGet('X-Admin-Confirmed', (_c, url) => {
  if (url.pathname !== '/adminapi/setting/admin/logout' || url.search)
    throw new ValidateException('退出只能针对当前管理员会话');
  return 'logout-current-admin';
});

export async function logout(c: Context<{ Bindings: Env; Variables: AppVariables }>) {
  const key = c.get('socketTokenKey');
  const actor = {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  };
  if (!key || actor.id !== c.get('socketAuthId')) throw new AuthException('请登录', ApiErrorCode.ERR_LOGIN);
  // Without a bucket, local JWT-only mode cannot revoke a live token.
  if (!c.env.UPSTASH_REDIS_URL || !c.env.UPSTASH_REDIS_TOKEN) throw new ServiceUnavailableException('令牌状态存储不可用');
  await withTx(c.get('container'), async tx => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
    await tx.execute(sql`SET LOCAL statement_timeout = '5s'`);
    await loadAdminProfileActor(tx, actor);
    await assertAdminLegacyProductReadDeadline(tx, actor);
  });
  // The auth middleware validated the exact bearer, type and bucket owner.
  // Revoke only its server-computed key, outside the database transaction.
  if (!await clearToken(key, c.env)) throw new AuthException('登录已过期', ApiErrorCode.ERR_EXPIRED);
  return jsonOk(c, null, '退出成功');
}
