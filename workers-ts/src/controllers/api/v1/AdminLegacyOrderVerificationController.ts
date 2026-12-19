import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { parseLevelActivationJson } from '@/services/admin/AdminLevelActivationInput';
import { readBoundedUtf8Text } from '@/utils/request-body';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { verifyOrder } from '@/services/admin/AdminLegacyOrderVerification';
import { verificationInput } from '@/services/admin/AdminLegacyOrderVerificationInput';
import { AuthException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

export const privateResponse: MiddlewareHandler<AppHonoEnv> = async (c, next) => {
  c.header('Cache-Control', 'private, no-store');
  c.header('Pragma', 'no-cache');
  c.header('Referrer-Policy', 'no-referrer');
  const url = new URL(c.req.url), number = c.req.param('order_id');
  if (!number || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/u.test(number) || /^0[0-9]*$/u.test(number)
    || url.pathname !== c.req.routePath.replace(':order_id', number) || url.search || c.req.method !== 'PUT')
    throw new ValidateException('核销路径或订单编号无效');
  await next();
};

async function scanBody(request: Request) {
  const content = request.headers.get('content-type') ?? '';
  const raw = await readBoundedUtf8Text(request, 2048);
  if (/^text\/plain(?:\s*;\s*charset=utf-8)?$/iu.test(content)) return { code: raw };
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/iu.test(content))
    throw new ValidateException('请提交核销码或 JSON 对象');
  let parsed: unknown;
  try { parsed = parseLevelActivationJson(raw); } catch { throw new ValidateException('核销内容无效'); }
  if (typeof parsed === 'string') return { code: parsed };
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)
    || !Object.keys(parsed).some(key => ['code', 'verify_code', 'verifyCode'].includes(key)))
    throw new ValidateException('请出示订单核销码');
  return parsed as Record<string, unknown>;
}

function update(supplier: boolean, method: 'PUT' | 'POST' = 'PUT') {
  return async (c: Context<AppHonoEnv>) => {
    const id = c.get('adminId'), request = c.req.raw;
    if (!id || id !== c.get('adminInfo')?.id || id !== c.get('socketAuthId')) throw new AuthException('请重新登录');
    if (['x-supplier-id', 'x-tenant-id', 'x-store-id', 'x-admin-id', 'x-merchant-id', 'x-method-override',
      'x-http-method-override', 'x-http-method', 'content-encoding'].some(key => request.headers.has(key)))
      throw new ValidateException('请勿覆盖核销身份或操作');
    const body = method === 'POST' ? await scanBody(request)
      : request.body === null ? {} : await legacyWriteBody(request, 32768);
    const input = verificationInput(body, request.headers, c.req.param('order_id') ?? '', supplier);
    const actor = { id, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
    const result = await verifyOrder(c.get('container'), c.env, actor, input, method);
    return jsonOk(c, result, result.completed ? '核销完成' : '部分核销成功');
  };
}

export const self = update(false);
export const managed = update(true);
export const scan = update(false, 'POST');
export const supplierScan = update(true, 'POST');
