import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { AdminLegacyUserLevelGrantService } from '@/services/admin/AdminLegacyUserLevelGrantService';
import { AdminLegacyUserLevelRemoval } from '@/services/admin/AdminLegacyUserLevelRemoval';
import { normalizeOutRequestKey } from '@/services/out/OutIdempotency';
import { AuthException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

function service(c: Context<AppHonoEnv>) {
  return new AdminLegacyUserLevelGrantService(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, c.env.APP_KEY);
}

export async function form(c: Context<AppHonoEnv>) {
  if (new URL(c.req.url).search === '?action=remove') return jsonOk(c, await removal(c).preview());
  if (new URL(c.req.url).search) throw new ValidateException('赠送等级表单不接受查询参数');
  return jsonOk(c, await service(c).form(c.req.param('id')));
}

export async function save(c: Context<AppHonoEnv>) {
  await service(c).save(c.req.param('id'), await legacyWriteBody(c.req.raw, 1024));
  return jsonOk(c, null, '赠送成功');
}

function removal(c: Context<AppHonoEnv>) {
  c.header('Referrer-Policy', 'no-referrer');
  const id = c.get('adminId'), request = c.req.raw;
  if (!id || id !== c.get('adminInfo')?.id || id !== c.get('socketAuthId')) throw new AuthException('请重新登录');
  if (['x-admin-id', 'x-store-id', 'x-supplier-id', 'x-tenant-id', 'x-user-id', 'x-merchant-id',
    'x-http-method-override', 'x-method-override', 'x-http-method'].some(key => request.headers.has(key)))
    throw new ValidateException('请勿覆盖操作身份或方法');
  return new AdminLegacyUserLevelRemoval(c.get('container'), {
    id, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, c.env.APP_KEY, Number(c.req.param('id')));
}

export async function remove(c: Context<AppHonoEnv>) {
  const writer = removal(c), request = c.req.raw;
  const version = /^"([a-f0-9]{64})"$/u.exec(request.headers.get('If-Match') ?? '');
  if (!version || request.body !== null || request.headers.has('transfer-encoding') ||
    request.headers.has('content-encoding') || (request.headers.get('content-length') ?? '0') !== '0')
    throw new ValidateException('请先确认最新普通等级，清除操作不接受正文');
  return jsonOk(c, await writer.clear(version[1], normalizeOutRequestKey(request.headers.get('Idempotency-Key'))), '普通等级已清除');
}
