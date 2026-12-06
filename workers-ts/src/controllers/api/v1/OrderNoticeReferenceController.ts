import type { Context, Next } from 'hono';
import type { AppVariables, Env } from '@/env';
import { authMiddleware } from '@/middleware/auth';
import { CustomerOrderNoticeReferenceService } from '@/services/order/CustomerOrderNoticeReferenceService';
import { AuthException, ApiErrorCode } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;

/** Privacy applies to initial auth errors and every lookup outcome. The
 * isolated HTTP route takes exactly one shopper bearer, never a UID input. */
export async function privateOrderNoticeReferenceResponse(c: C, next: Next) {
  c.header('Cache-Control', 'private, no-store');
  c.header('Pragma', 'no-cache');
  c.header('Referrer-Policy', 'no-referrer');
  const headers = [c.req.header('Authori-zation'), c.req.header('Authorization')].filter(value => value !== undefined);
  const token = headers[0];
  if (headers.length !== 1 || typeof token !== 'string' || token.length > 8199 || !/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u.test(token)
      || token.trim() !== token || c.req.header('Sec-WebSocket-Protocol') !== undefined) {
    throw new AuthException('请登录', ApiErrorCode.ERR_LOGIN);
  }
  await next();
}

export async function read(c: C) {
  const actor = { uid: c.get('uid') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
  const authorize = async () => {
    await authMiddleware({ force: true, readOnly: true })(c, async () => {});
    if (c.get('uid') !== actor.uid || c.get('socketAuthVersion') !== actor.authVersion || c.get('socketTokenExp') !== actor.expiresAt) {
      throw new AuthException('登录状态已变化，请重新登录', ApiErrorCode.ERR_EXPIRED);
    }
  };
  return jsonOk(c, await new CustomerOrderNoticeReferenceService(c.get('container'), actor, authorize)
    .read(new URL(c.req.url).search));
}
