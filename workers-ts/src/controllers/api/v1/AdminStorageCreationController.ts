import { createHmac } from 'node:crypto';
import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { extractToken } from '@/middleware/auth';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { storageCreationForm, createStorageRecord } from '@/services/admin/AdminStorageCreation';
import { AuthException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

const base = '/adminapi/setting/config/storage/';
const invalid = () => new ValidateException('仅允许登记平台历史云存储空间');
export const privateSave: MiddlewareHandler<AppHonoEnv> = async (c, next) => {
  c.header('Cache-Control', 'private, no-store');
  c.header('Pragma', 'no-cache');
  // The separate literal saveConfig action must never be interpreted as a bucket type.
  const pathname = new URL(c.req.url).pathname;
  if (pathname === base + 'config')
    return c.json({ status: 501, msg: `接口 ${c.req.path} 尚未迁移到 Workers`, data: null });
  const suffix = c.req.param('type');
  if (!suffix || !/^[1-9]$/u.test(suffix) || pathname !== base + suffix) throw invalid();
  await next();
};

function context(c: Context<AppHonoEnv>) {
  const id = c.get('adminId'), token = extractToken(c), request = c.req.raw;
  if (!id || !token || id !== c.get('socketAuthId') || id !== c.get('adminInfo')?.id) throw new AuthException('请重新登录');
  const type = c.req.param('type');
  if (!type || !/^[234]$/u.test(type) || /[?#]/u.test(request.url)
    || ['x-admin-id','x-method-override','x-http-method','x-http-method-override','x-original-method',
      'x-store-id','x-supplier-id','x-tenant-id','x-merchant-id','if-match','idempotency-key'].some(name => request.headers.has(name)))
    throw invalid();
  const key = createHmac('sha256', c.env.APP_KEY).update(token).digest('hex');
  return [c.get('container'), { id, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 },
    key, Number(type)] as const;
}

export async function form(c: Context<AppHonoEnv>) {
  return jsonOk(c, await storageCreationForm(...context(c)));
}

export async function save(c: Context<AppHonoEnv>) {
  const headers = c.req.raw.headers, origin = new URL(c.req.url).origin;
  if ((headers.get('origin') ?? origin) !== origin || (headers.get('sec-fetch-site') ?? 'same-origin') !== 'same-origin')
    throw invalid();
  return jsonOk(c, await createStorageRecord(...context(c), await legacyWriteBody(c.req.raw, 2048)), '已登记历史空间');
}
