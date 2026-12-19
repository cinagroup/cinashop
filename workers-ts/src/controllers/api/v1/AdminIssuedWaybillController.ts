import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { loadAdminAuthorityReadActor, adminAuthorityWriteError } from '@/services/admin/AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { hasAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { issuedWaybillLabel, labelReference } from '@/services/waybill/IssuedWaybillLabel';
import { ApiErrorCode, AuthException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

export const privateResponse: MiddlewareHandler<AppHonoEnv> = async (c,next) => {
  c.header('Cache-Control', 'private, no-store');
  c.header('Pragma', 'no-cache');
  c.header('Referrer-Policy', 'no-referrer');
  await next();
};

async function read(c: Context<AppHonoEnv>, managed: boolean) {
  const prefix = managed ? '/adminapi/supplier/order/order_dump/' : '/adminapi/order/order_dump/';
  const reference = labelReference(c.req.raw, prefix, c.req.param('order_id'));
  const grant = managed ? 'supplier_waybill_label.view' : 'waybill_label.view';
  const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
  const result = await adminReadSnapshot(c.get('container'), async ({ db }) => {
    const live = await loadAdminAuthorityReadActor(db, actor, grant);
    if (live.divisionId !== 0 || (live.level !== 0 && !['order.manage','waybill.manage',grant]
      .every(key => hasAdminPermission(live.keys,key)))) throw new AuthException('无权读取电子面单', ApiErrorCode.ERR_AUTH);
    const data = await issuedWaybillLabel(db, { type: managed ? 'managed' : 'self' }, reference,
      c.env.ADMIN_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined || c.env.MANAGER_FULFILLMENT_ASSIGNMENT_RUNTIME !== undefined);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return data;
  }).catch(adminAuthorityWriteError);
  return jsonOk(c, result);
}

export const self = (c: Context<AppHonoEnv>) => read(c,false);
export const managed = (c: Context<AppHonoEnv>) => read(c,true);
