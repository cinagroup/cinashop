import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { readOrderTracking } from '@/services/admin/AdminLegacyOrderTrackingService';
import { adminOrderHistoryId } from '@/services/admin/AdminOrderHistoryService';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

export async function express(c: Context<AppHonoEnv>) {
  c.header('Referrer-Policy', 'no-referrer');
  if (new URL(c.req.url).search || ['x-supplier-id', 'x-store-id', 'x-merchant-id'].some(key => c.req.raw.headers.has(key)))
    throw new ValidateException('平台运单查询不接受附加参数或指定其他主体');
  const configured = c.env.ADMIN_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined
    || c.env.MANAGER_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined;
  return jsonOk(c, await readOrderTracking(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, adminOrderHistoryId(c.req.param('id')), configured));
}
