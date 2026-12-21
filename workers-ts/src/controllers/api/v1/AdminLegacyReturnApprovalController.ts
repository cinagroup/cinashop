import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyReturnApproval } from '@/services/admin/AdminLegacyReturnApproval';
import { normalizeOutRequestKey } from '@/services/out/OutIdempotency';
import { AuthException, HttpApiException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

export const privateResponse: MiddlewareHandler<AppHonoEnv> = async (c, next) => {
  c.header('Cache-Control', 'private, no-store, max-age=0');
  c.header('Pragma', 'no-cache');
  c.header('Referrer-Policy', 'no-referrer');
  const request = c.req.raw, number = c.req.param('order_id');
  if (request.method !== 'GET' || !number || !/^[\w-]{1,50}$/u.test(number) || number === '0'
    || new URL(request.url).pathname !== c.req.routePath.replace(':order_id', number) || /[?#]/u.test(request.url)
    || request.body !== null || (request.headers.get('content-length') ?? '0') !== '0'
    || ['transfer-encoding', 'content-encoding', 'x-http-method-override', 'x-method-override', 'x-http-method',
      'x-original-method', 'x-admin-id', 'x-supplier-id', 'x-tenant-id', 'x-store-id', 'x-merchant-id',
      'purpose', 'sec-purpose'].some(name => request.headers.has(name)))
    throw new ValidateException('请使用原售后单号，无正文、查询或身份覆盖');
  await next();
};

function approval(domain: 'platform' | 'supplier') {
  return async (c: Context<AppHonoEnv>) => {
    const id = c.get('adminId');
    if (!id || id !== c.get('adminInfo')?.id || id !== c.get('socketAuthId')) throw new AuthException('请重新登录');
    const actor = { id, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
    const tag = c.req.header('If-Match'), confirmation = c.req.header('X-Confirm-Return'), key = c.req.header('Idempotency-Key');
    const submit = [tag, confirmation, key].some(value => value !== undefined);
    if (c.req.header('X-Refund-Operation-Scope') !== 'v1:admin:' + id || (submit &&
      (!tag || !/^"[a-f0-9]{64}"$/u.test(tag) || !confirmation || !/^return:[012]:[a-f0-9]{64}$/u.test(confirmation))))
      throw new HttpApiException('请先核对退货申请、操作身份和版本', 412, 412);
    const command = submit ? { key: normalizeOutRequestKey(key), tag: tag!, confirmation: confirmation! } : undefined;
    const result = await legacyReturnApproval(c.get('container'), c.env, actor, domain, c.req.param('order_id')!, command);
    if ('tag' in result) {
      c.header('ETag', result.tag);
      return jsonOk(c, result.preview, '请确认是否同意买家寄回商品，尚未修改售后状态');
    }
    return jsonOk(c, result, '请按退货审批回执核对结果');
  };
}

export const platform = approval('platform');
export const supplier = approval('supplier');
