import { createHmac } from 'node:crypto';
import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { extractToken } from '@/middleware/auth';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { cityForm, removeCreatedCity, saveCity } from '@/services/admin/AdminCityDefinition';
import { canonicalGeographicParentId } from '@/services/admin/AdminLegacyGeographicDefinitionInput';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

export const privateRead: MiddlewareHandler<AppHonoEnv> = async (c, next) => {
  c.header('Cache-Control', 'private, no-store');
  c.header('Pragma', 'no-cache');
  const url = new URL(c.req.url);
  const add = c.req.param('parent_id') !== undefined;
  const id = canonicalGeographicParentId((add ? c.req.param('parent_id') : c.req.param('id')) ?? '');
  const path = '/adminapi/setting/city/' + (add ? 'add/' + id : id + '/edit');
  if (id === null || (!add && !id) || url.pathname !== path || url.href.includes('?') || url.hash
    || c.req.raw.body || c.req.raw.headers.has('transfer-encoding') || (c.req.header('content-length') ?? '0') !== '0')
    throw new ValidateException('地区表单路径或参数无效');
  await next();
};

function session(c: Context<AppHonoEnv>) {
  if (['x-store-id', 'x-supplier-id', 'x-merchant-id', 'x-tenant-id'].some(name => c.req.raw.headers.has(name))
    || c.req.url.includes('?')) throw new ValidateException('仅允许操作平台地区');
  const key = createHmac('sha256', c.env.APP_KEY).update(extractToken(c) ?? '').digest('hex');
  return [c.get('container'), { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '',
    expiresAt: c.get('socketTokenExp') ?? 0 }, key] as const;
}

export async function add(c: Context<AppHonoEnv>) {
  return jsonOk(c, await cityForm(...session(c), 0, Number(c.req.param('parent_id'))));
}
export async function edit(c: Context<AppHonoEnv>) {
  return jsonOk(c, await cityForm(...session(c), Number(c.req.param('id'))));
}
export async function save(c: Context<AppHonoEnv>) {
  return jsonOk(c, await saveCity(...session(c), await legacyWriteBody(c.req.raw, 4096)));
}

export async function remove(c: Context<AppHonoEnv>) {
  if (c.req.raw.body || (c.req.header('content-length') ?? '0') !== '0'
    || ['content-encoding','transfer-encoding','x-admin-id','x-http-method-override','x-method-override','x-original-method','x-http-method']
      .some(name => c.req.raw.headers.has(name))) throw new ValidateException('地区撤销请求无效');
  return jsonOk(c, await removeCreatedCity(...session(c), Number(c.req.param('city_id')),
    c.req.header('idempotency-key'), c.req.header('if-match')));
}
