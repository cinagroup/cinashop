import type { DbClient } from '@/lib/di';
import { loadAdminAuthorityLiveActor, type AdminAuthorityActor } from '@/services/admin/AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { ApiErrorCode, AuthException } from '@/utils/errors';

// Called under the existing authority and menu locks, before and after each read.
export async function assertWelcomePlatformRead(tx: DbClient, actor: AdminAuthorityActor) {
  const live = await loadAdminAuthorityLiveActor(tx, actor, 'work_welcome_detail.view');
  if (live.id !== actor.id || live.divisionId !== 0)
    throw new AuthException('无权读取平台企微欢迎语', ApiErrorCode.ERR_AUTH);
  await assertAdminLegacyProductReadDeadline(tx, actor);
}
