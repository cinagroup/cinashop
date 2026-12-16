import { and, eq, sql } from 'drizzle-orm';
import { systemSupplier } from '@/models/schema';
import type { Env } from '@/env';
import type { Container, DbClient } from '@/lib/di';
import { checkedWaybillCatalog, readSheetDefaults, requestedCarrier, templateSource } from '@/services/waybill/LegacyWaybillRead';
import { ApiErrorCode, AuthException, NotFoundException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

function snapshot<T>(container: Container, actor: AdminAuthorityActor, permission: string, read: (tx: DbClient) => Promise<T>,
  required = ['order.manage', 'waybill.manage']) {
  return adminReadSnapshot(container, async ({ db }) => {
    const live = await loadAdminAuthorityReadActor(db, actor, permission);
    if (live.divisionId !== 0 || (live.level !== 0 && !required.every(k => hasAdminPermission(live.keys, k))))
      throw new AuthException('无权查询平台发货设置', ApiErrorCode.ERR_AUTH);
    const result = await read(db);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return result;
  }).catch(adminAuthorityWriteError);
}

export function platformSheetInfo(container: Container, actor: AdminAuthorityActor, query: URLSearchParams) {
  if (query.size) throw new ValidateException('电子面单查询参数无效');
  return snapshot(container, actor, 'waybill_sender.view', tx => readSheetDefaults(tx, { type: 'platform' }));
}

export async function platformWaybillTemplates(container: Container, actor: AdminAuthorityActor, env: Env, query: URLSearchParams) {
  const code = requestedCarrier(query);
  return checkedWaybillCatalog(env, () => snapshot(container, actor, 'waybill_templates.view',
    tx => templateSource(tx, { type: 'platform' }, code)));
}

// A platform user must deliberately choose a single active supplier. An absent
// selector never reads the platform's settings, even on a shared carrier.
const delegated = ['order.manage', 'waybill.manage', 'supplier_directory.view'];
function supplierSelector(query: URLSearchParams) {
  const id = query.get('supplier_id');
  if (!id || query.getAll('supplier_id').length !== 1 || !/^[1-9]\d{0,9}$/u.test(id) || Number(id) > 2147483647)
    throw new ValidateException('请选择供应商');
  return { type: 'supplier' as const, supplierId: Number(id) };
}
async function owner(tx: DbClient, id: number) {
  const [row] = await tx.select({ id: systemSupplier.id, version: sql<string>`xmin::text` }).from(systemSupplier)
    .where(and(eq(systemSupplier.id, id), eq(systemSupplier.isDel, 0), eq(systemSupplier.isShow, 1),
      sql`btrim(${systemSupplier.supplierName})<>''`));
  if (!row) throw new NotFoundException('供应商不可用');
  return row;
}

export function supplierSheetInfo(container: Container, actor: AdminAuthorityActor, query: URLSearchParams) {
  const scope = supplierSelector(query);
  if (query.size !== 1) throw new ValidateException('供应商发件查询参数无效');
  return snapshot(container, actor, 'supplier_waybill_sender.view', async tx => {
    await owner(tx, scope.supplierId);
    return readSheetDefaults(tx, scope);
  }, delegated);
}

export async function supplierWaybillTemplates(container: Container, actor: AdminAuthorityActor, env: Env, query: URLSearchParams) {
  const scope = supplierSelector(query);
  const params = new URLSearchParams(query);
  params.delete('supplier_id');
  const code = requestedCarrier(params);
  return checkedWaybillCatalog(env, () => snapshot(container, actor, 'supplier_waybill_templates.view', async tx => {
    const supplier = await owner(tx, scope.supplierId);
    return { ...await templateSource(tx, scope, code), supplier };
  }, delegated));
}
