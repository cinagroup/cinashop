import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { saveLegacyRemark, type RemarkTarget } from '@/services/admin/AdminLegacyRemarkService';
import { jsonOk } from '@/utils/json';

async function write(c: Context<AppHonoEnv>, kind: RemarkTarget) {
  const configured = c.env.ADMIN_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined
    || c.env.MANAGER_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined;
  await saveLegacyRemark(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  }, kind, c.req.param('id') ?? '', await legacyWriteBody(c.req.raw, 8192), configured);
  return jsonOk(c, null, '备注成功');
}

export const refund = (c: Context<AppHonoEnv>) => write(c, 'refund');
export const supplierRefund = (c: Context<AppHonoEnv>) => write(c, 'supplierRefund');
export const supplierOrder = (c: Context<AppHonoEnv>) => write(c, 'supplierOrder');
