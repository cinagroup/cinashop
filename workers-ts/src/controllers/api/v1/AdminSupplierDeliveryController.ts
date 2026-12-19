import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor } from '@/services/admin/AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { hasAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { requireActiveSupplier, supplierSelector } from '@/services/admin/AdminSupplierOrderScope';
import { deliveryPagination, supplierDeliveryRows } from '@/services/order/SupplierDeliveryDirectory';
import { ApiErrorCode, AuthException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

export async function list(c: Context<AppHonoEnv>) {
  c.header('Referrer-Policy', 'no-referrer');
  const url = new URL(c.req.url);
  if (url.search.length > 256 || ['x-supplier-id', 'x-store-id', 'x-merchant-id', 'x-tenant-id']
    .some(key => c.req.raw.headers.has(key))) throw new ValidateException('供应商配送员查询参数无效');
  const params = url.searchParams;
  const { supplierId } = supplierSelector(params);
  params.delete('supplier_id');
  const { page, limit } = deliveryPagination(params);
  const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '',
    expiresAt: c.get('socketTokenExp') ?? 0 };
  const result = await adminReadSnapshot(c.get('container'), async ({ db }) => {
    const live = await loadAdminAuthorityReadActor(db, actor, 'supplier_delivery.view');
    if (live.divisionId !== 0 || (live.level !== 0 && (!hasAdminPermission(live.keys, 'order.manage')
      || !hasAdminPermission(live.keys, 'supplier_directory.view'))))
      throw new AuthException('无权代查供应商配送员', ApiErrorCode.ERR_AUTH);
    await requireActiveSupplier(db, supplierId);
    const rows = await supplierDeliveryRows(db, supplierId, page, limit);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return rows;
  }).catch(adminAuthorityWriteError);
  return jsonOk(c, result);
}
