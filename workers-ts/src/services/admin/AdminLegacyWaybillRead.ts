import type { Env } from '@/env';
import type { Container, DbClient } from '@/lib/di';
import { checkedWaybillCatalog, readSheetDefaults, requestedCarrier, templateSource } from '@/services/waybill/LegacyWaybillRead';
import { ApiErrorCode, AuthException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

function snapshot<T>(container: Container, actor: AdminAuthorityActor, permission: string, read: (tx: DbClient) => Promise<T>) {
  return adminReadSnapshot(container, async ({ db }) => {
    const live = await loadAdminAuthorityReadActor(db, actor, permission);
    if (live.divisionId !== 0 || (live.level !== 0 && !['order.manage', 'waybill.manage'].every(k => hasAdminPermission(live.keys, k))))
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
