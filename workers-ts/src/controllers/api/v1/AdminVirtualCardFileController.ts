import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { extractToken } from '@/middleware/auth';
import { AdminVirtualCardFile, maxSheetBytes } from '@/services/admin/AdminVirtualCardFile';
import { AuthException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { readBoundedUtf8Text } from '@/utils/request-body';

function service(c: Context<AppHonoEnv>) {
  const id = c.get('adminId'), token = extractToken(c);
  if (!id || !token || id !== c.get('socketAuthId') || id !== c.get('adminInfo')?.id) throw new AuthException('请重新登录');
  const headers = c.req.raw.headers;
  if (['authorization', 'authori-zation'].filter(h => headers.has(h)).length !== 1 ||
    ['sec-websocket-protocol', 'x-store-id', 'x-supplier-id', 'x-merchant-id', 'x-tenant-id', 'x-admin-id']
      .some(h => headers.has(h))) throw new ValidateException('请使用平台管理员会话');
  c.header('Referrer-Policy', 'no-referrer');
  c.header('X-Content-Type-Options', 'nosniff');
  return new AdminVirtualCardFile(c.get('container'), c.env, {
    id, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, token, c.get('socketTokenKey') ?? '');
}

export async function upload(c: Context<AppHonoEnv>) {
  const headers = c.req.raw.headers;
  if (headers.has('content-encoding') || !/^(?:application\/xml|application\/vnd\.ms-excel|text\/tab-separated-values)(?:\s*;\s*charset=utf-8)?$/iu.test(headers.get('content-type') ?? ''))
    throw new ValidateException('请上传 UTF-8 Excel XML 或制表符文本');
  return jsonOk(c, await service(c).stage(() => readBoundedUtf8Text(c.req.raw, maxSheetBytes)));
}

export async function read(c: Context<AppHonoEnv>) {
  return jsonOk(c, await service(c).read(new URL(c.req.url).searchParams));
}
