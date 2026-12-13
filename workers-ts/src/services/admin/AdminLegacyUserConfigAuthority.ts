import { and, eq, sql } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { systemLog } from '@/models/schema';
import { ApiErrorCode, AuthException } from '@/utils/errors';
import { acquireAdminAuthorityWriteBarrier, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor,
  type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';

const denied = () => new AuthException('无权访问平台用户设置', ApiErrorCode.ERR_AUTH);

export async function checkLegacyUserConfig(tx: DbClient, actor: AdminAuthorityActor, write: boolean) {
  const action = write ? 'manage' : 'view';
  const load = write ? loadAdminAuthorityLiveActor : loadAdminAuthorityReadActor;
  const live = await load(tx, actor, 'user_settings.' + action);
  if (live.divisionId !== 0 || (live.level !== 0 && !hasAdminPermission(live.keys, 'config.' + action))) throw denied();
  await assertAdminLegacyProductReadDeadline(tx, actor);
}

export async function startLegacyUserConfigWrite(tx: DbClient, actor: AdminAuthorityActor, adminId: number) {
  if (adminId !== actor.id) throw denied();
  await acquireAdminAuthorityWriteBarrier(tx);
  await checkLegacyUserConfig(tx, actor, true);
}

// These settings share the existing editor's operation UUID and journal.
// Check the actual receipt and recompute the committed version after triggers.
export async function verifyLegacyUserConfigWrite(tx: DbClient, actor: AdminAuthorityActor,
  receipt: { path: string; type: string; action: string; after: string }, reread: () => Promise<string>) {
  await tx.execute(sql`SET CONSTRAINTS ALL IMMEDIATE`);
  const logs = await tx.select({ action: systemLog.action, method: systemLog.method }).from(systemLog)
    .where(and(eq(systemLog.adminId, actor.id), eq(systemLog.type, receipt.type), eq(systemLog.path, receipt.path))).limit(2);
  if (logs.length !== 1 || logs[0].action !== receipt.action || logs[0].method !== 'POST' || await reread() !== receipt.after)
    throw Error('用户设置保存回执不完整');
  await checkLegacyUserConfig(tx, actor, true);
}
