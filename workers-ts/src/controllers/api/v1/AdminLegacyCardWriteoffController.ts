import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { AdminLegacyCardWriteoff } from '@/services/admin/AdminLegacyCardWriteoff';
import { normalizeOutRequestKey } from '@/services/out/OutIdempotency';
import { AuthException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<AppHonoEnv>;
function service(c: C) {
  c.header('Referrer-Policy', 'no-referrer');
  const id = c.get('adminId');
  if (!id || id !== c.get('adminInfo')?.id || id !== c.get('socketAuthId')) throw new AuthException('请重新登录');
  if (new URL(c.req.url).search || ['x-supplier-id', 'x-store-id', 'x-tenant-id', 'x-admin-id', 'x-merchant-id',
    'x-http-method-override', 'x-method-override', 'x-http-method'].some(key => c.req.raw.headers.has(key)))
    throw new ValidateException('核销请求不允许附加参数或切换身份');
  return new AdminLegacyCardWriteoff(c.get('container'), c.env, { id, authVersion: c.get('socketAuthVersion') ?? '',
    expiresAt: c.get('socketTokenExp') ?? 0 }, Number(c.req.param('id')));
}

export async function form(c: C) {
  return jsonOk(c, await service(c).form());
}

export async function submit(c: C) {
  const writer = service(c);
  const request = normalizeOutRequestKey(c.req.raw.headers.get('Idempotency-Key'));
  const body = await legacyWriteBody(c.req.raw, 2048);
  const positive = (value: unknown) => {
    if (!['string', 'number'].includes(typeof value) || !/^[1-9]\d{0,9}$/u.test(String(value)) ||
      Number(value) > 2147483647) throw new ValidateException('请选择商品行和核销次数');
    return Number(value);
  };
  if (Object.keys(body).some(key => !['code', 'version', 'order_cart_id', 'quantity'].includes(key))
    || typeof body.code !== 'string' || !/^\d{12}$/u.test(body.code)
    || typeof body.version !== 'string' || !/^[0-9a-f]{64}$/u.test(body.version))
    throw new ValidateException('请核对最新表单和顾客出示的核销码');
  const result = await writer.submit({ request, code: body.code, version: body.version,
    line: positive(body.order_cart_id), quantity: positive(body.quantity) });
  return jsonOk(c, result, result.completed ? '核销完成' : '部分核销成功');
}
