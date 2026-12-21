import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { assertAdminConfirmation } from '@/middleware/private-confirmed-admin-get';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { warmMarketingStock } from '@/services/admin/AdminMarketingStockWarm';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

export async function warm(c: Context<AppHonoEnv>) {
  const req=c.req.raw;
  assertAdminConfirmation(req,'X-Admin-Confirmed','warm-marketing-stock');
  if (/[?#]/u.test(req.url) || ['x-store-id','x-supplier-id','x-merchant-id','x-tenant-id','x-user-id','x-admin-id',
      'x-method-override','x-http-method-override','x-http-method','x-original-method','content-encoding']
    .some(key=>req.headers.has(key)) || (req.body!==null && Object.keys(await legacyWriteBody(req,64)).length))
    throw new ValidateException('营销库存预热不接受参数');
  const actor={id:c.get('adminId')??0,authVersion:c.get('socketAuthVersion')??'',expiresAt:c.get('socketTokenExp')??0};
  return jsonOk(c,await warmMarketingStock(c.get('container'),actor));
}
