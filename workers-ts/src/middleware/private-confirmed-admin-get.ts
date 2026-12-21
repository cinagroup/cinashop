import type { Context, MiddlewareHandler } from 'hono';
import type { AppVariables, Env } from '@/env';
import { ApiErrorCode, AuthException, ValidateException } from '@/utils/errors';

type Admin = { Bindings: Env; Variables: AppVariables };

/** Only for historic GET actions that mutate state. The route owns the exact
 * path, query and target binding. No ambient credential or navigation suffices. */
export function privateConfirmedAdminGet(
  header: 'X-Confirm-Promoter-Review' | 'X-Confirm-Marketing-Status' | 'X-Confirm-System-Form-Status' | 'X-Confirm-Membership-Status' | 'X-Admin-Confirmed',
  target: (c: Context<Admin>, url: URL) => string,
): MiddlewareHandler<Admin> {
  return async (c, next) => {
    c.header('Cache-Control', 'private, no-store');
    c.header('Pragma', 'no-cache');
    assertConfirmedGet(c.req.raw, header, url => target(c, url));
    await next();
  };
}

export function assertConfirmedGet(request: Request, header: string, target: (url: URL) => string) {
  const url = new URL(request.url), headers = request.headers;
  if (request.method !== 'GET' || request.body !== null || headers.has('transfer-encoding')
    || (headers.get('content-length') ?? '0') !== '0')
    throw new ValidateException('操作方式或请求正文无效');
  assertAdminConfirmation(request,header,target(url));
}

export function assertAdminConfirmation(request: Request, header: string, expected: string) {
  const url = new URL(request.url), headers = request.headers;
  const bearer = [headers.get('Authorization'), headers.get('Authori-zation')].filter(value => value !== null);
  if (bearer.length !== 1 || !/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u.test(bearer[0] ?? '')
    || headers.has('sec-websocket-protocol')) throw new AuthException('请使用管理员令牌', ApiErrorCode.ERR_LOGIN);
  if (headers.get(header) !== expected
    || ['purpose', 'sec-purpose', 'x-purpose', 'x-moz'].some(key => headers.has(key))
    || (headers.get('sec-fetch-site') ?? 'same-origin') !== 'same-origin'
    || (headers.get('sec-fetch-dest') ?? 'empty') !== 'empty'
    || !['same-origin', 'cors'].includes(headers.get('sec-fetch-mode') ?? 'same-origin')
    || (headers.get('origin') ?? url.origin) !== url.origin)
    throw new ValidateException('请在同源后台明确确认操作目标');
  const referrer = headers.get('referer');
  if (referrer !== null) {
    let origin: string;
    try { origin = new URL(referrer).origin; }
    catch { throw new ValidateException('操作请求来源无效'); }
    if (origin !== url.origin) throw new ValidateException('操作请求来源无效');
  }
}
