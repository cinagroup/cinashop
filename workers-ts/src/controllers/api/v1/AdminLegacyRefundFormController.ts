import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyRefundForm, type RefundFormDomain } from '@/services/admin/AdminLegacyRefundForm';
import { AuthException, HttpApiException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

function form(domain: RefundFormDomain) {
  return async (c: Context<AppHonoEnv>) => {
    c.header('Referrer-Policy', 'no-referrer');
    const id = c.get('adminId');
    if (!id || id !== c.get('adminInfo')?.id || id !== c.get('socketAuthId')) throw new AuthException('请重新登录');
    if (c.req.header('X-Refund-Operation-Scope') !== 'v1:admin:' + id)
      throw new HttpApiException('退款报价身份已变化或缺失', 412, 412);
    if (new URL(c.req.url).search || ['idempotency-key', 'x-http-method-override', 'x-method-override', 'x-http-method',
      'x-supplier-id', 'x-store-id', 'x-tenant-id', 'x-merchant-id'].some(name => c.req.raw.headers.has(name)))
      throw new ValidateException('主动退款表单不接受附加参数、身份、方法覆盖或资金操作键');
    const result = await legacyRefundForm(c.get('container'), c.env, {
      id, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
    }, Number(c.req.param('id')), domain);
    return jsonOk(c, result, '已核对剩余可退商品，尚未创建申请');
  };
}

export const platform = form('platform');
export const supplier = form('supplier');
