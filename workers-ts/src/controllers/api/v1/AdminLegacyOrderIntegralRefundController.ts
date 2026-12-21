import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { confirmIntegralRefund, integralForm, type IntegralDomain } from '@/services/admin/AdminLegacyOrderIntegralRefund';
import { AuthException, HttpApiException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

function handler(domain: IntegralDomain, write: boolean) {
  return async (c: Context<AppHonoEnv>) => {
    const admin = c.get('adminId');
    if (!admin || admin !== c.get('socketAuthId') || admin !== c.get('adminInfo')?.id) throw new AuthException('请重新登录');
    if (new URL(c.req.url).search || ['x-supplier-id', 'x-store-id', 'x-merchant-id', 'x-tenant-id', 'x-admin-id',
      'x-http-method-override'].some(key => c.req.raw.headers.has(key))) throw new ValidateException('退积分不接受查询或身份选择');
    const actor = { id: admin, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
    const id = Number(c.req.param('id'));
    if (!write) return jsonOk(c, await integralForm(c.get('container'), actor, c.env, id, domain));
    if (c.req.header('X-Refund-Operation-Scope') !== 'v1:admin:' + admin)
      throw new HttpApiException('请核对退款操作身份', 412, 412);
    return jsonOk(c, await confirmIntegralRefund(c.get('container'), actor, c.env, id, domain,
      c.req.header('Idempotency-Key'), await legacyWriteBody(c.req.raw, 512)), '已补退抵扣积分');
  };
}
export const form = handler('platform', false);
export const save = handler('platform', true);
export const supplierForm = handler('supplier', false);
export const supplierSave = handler('supplier', true);
