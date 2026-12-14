import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { grantCoupon } from '@/services/admin/AdminLegacyCouponGrant';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

export async function grant(c: Context<AppHonoEnv>) {
  if (['x-store-id', 'x-merchant-id', 'x-supplier-id', 'idempotency-key'].some(k => c.req.raw.headers.has(k)))
    throw new ValidateException('赠券不接受额外租户或请求号');
  const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
  const result = await grantCoupon(c.get('container'), actor, c.env.APP_KEY, await legacyWriteBody(c.req.raw, 4096));
  return jsonOk(c, result, '赠送成功');
}
