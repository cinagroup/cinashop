import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { readOrderTracking, readSupplierOrderTracking } from '@/services/admin/AdminLegacyOrderTrackingService';
import { adminOrderHistoryId } from '@/services/admin/AdminOrderHistoryService';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

async function read(c: Context<AppHonoEnv>, supplier: boolean) {
  c.header('Referrer-Policy', 'no-referrer');
  const query = new URL(c.req.url).searchParams;
  if ((query.size && (!supplier || query.size !== 1 || !query.has('supplier_id'))) ||
      ['x-supplier-id', 'x-store-id', 'x-merchant-id'].some(key => c.req.raw.headers.has(key)))
    throw new ValidateException('平台运单查询不接受附加参数或指定其他主体');
  const configured = c.env.ADMIN_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined
    || c.env.MANAGER_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined;
  const actor = {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  };
  const id = adminOrderHistoryId(c.req.param('id'));
  return jsonOk(c, supplier
    ? await readSupplierOrderTracking(c.get('container'), actor, id, configured,
      query.has('supplier_id') ? adminOrderHistoryId(query.get('supplier_id')) : undefined)
    : await readOrderTracking(c.get('container'), actor, id, configured));
}

export const express = (c: Context<AppHonoEnv>) => read(c, false);
export const supplierExpress = (c: Context<AppHonoEnv>) => read(c, true);
