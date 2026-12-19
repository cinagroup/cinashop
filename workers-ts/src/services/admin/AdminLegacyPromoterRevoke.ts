import { createHmac } from 'node:crypto';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { systemConfig, user } from '@/models/schema';
import { normalizeConfigScalar } from '@/utils/config';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { distributorId } from './AdminDistributorLevelInput';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

const grant = 'promoter_revoke.manage';
const conflict = () => new HttpApiException('推广资格、关联业务或分销模式不允许本次取消', 409, 409);
function authorize(live: AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 && !['user.manage', 'distribution.manage', 'promoter_directory.view',
    'user.view', 'distribution.view', grant].every(key => hasAdminPermission(live.keys, key))))
    throw new AuthException('无权取消平台推广资格', ApiErrorCode.ERR_AUTH);
}

// Only a designated promoter can lose qualification by clearing is_promoter.
// In universal and threshold modes that flag is not the eligibility decision.
async function state(db: DbClient, uid: number, lock: boolean, expected: 0 | 1) {
  const settings = await db.select({ id: systemConfig.id, name: systemConfig.menuName, status: systemConfig.status,
    value: systemConfig.value, revision: sql<string>`xmin::text` }).from(systemConfig)
    .where(and(eq(systemConfig.isStore, 0), inArray(systemConfig.menuName, ['brokerage_func_status', 'store_brokerage_statu'])))
    .orderBy(systemConfig.id).limit(3);
  if (settings.length !== 2 || settings[0].name === settings[1].name
    || settings.some(row => row.status !== 1 || normalizeConfigScalar(row.value) !== '1')) throw conflict();
  const target = db.select({ revision: sql<string>`xmin::text`,
    guard: sql<string>`encode(sha256(convert_to((to_jsonb(${user}) - 'is_promoter')::text,'UTF8')),'hex')`,
    level: user.agentLevel, count: user.spreadCount, balance: user.brokeragePrice,
  }).from(user).where(and(eq(user.uid, uid), eq(user.status, 1), eq(user.isDel, 0), isNull(user.deleteTime),
    eq(user.isPromoter, expected), eq(user.spreadOpen, 1), eq(user.divisionId, 0), eq(user.divisionType, 0),
    eq(user.divisionStatus, 0), eq(user.agentId, 0), eq(user.staffId, 0), eq(user.adminid, 0), eq(user.partnerId, 0)));
  const [account] = await (lock ? target.for('update', { noWait: true }) : target);
  if (!account) throw new NotFoundException('未找到可取消资格的平台推广员');
  if (account.level !== 0 || account.count !== 0 || !/^0(?:\.0+)?$/u.test(account.balance)) throw conflict();
  // Current links, immutable referral history and attribution on existing
  // orders must all agree that this promoter has not acquired a downline.
  const [allowed] = await db.execute(sql`select 1 as ready
    where not exists (select 1 from "user" where spread_uid=${uid})
      and not exists (select 1 from user_spread where spread_uid=${uid})
      and not exists (select 1 from store_order where spread_uid=${uid} or spread_two_uid=${uid})
      and not exists (select 1 from user_brokerage where uid=${uid})
      and not exists (select 1 from agent_level_task_record where uid=${uid})
      and not exists (select 1 from promoter_apply where uid=${uid} and is_del=0)`);
  if (!allowed) throw conflict();
  return { revision: account.revision, guard: JSON.stringify([settings, account.guard]) };
}

export class AdminLegacyPromoterRevoke {
  constructor(private container: Container, private actor: AdminAuthorityActor, private key: string) {}

  private version(uid: number, source: Awaited<ReturnType<typeof state>>) {
    const { id, authVersion, expiresAt } = this.actor;
    return createHmac('sha256', this.key).update(JSON.stringify(['agent.revoke.v1', id, authVersion, expiresAt, uid, source])).digest('hex');
  }

  preview(params: URLSearchParams) {
    if (params.size !== 2 || params.get('action') !== 'revoke' || !params.has('uid'))
      throw new ValidateException('请选择单个推广员');
    const uid = distributorId(params.get('uid'));
    return adminReadSnapshot(this.container, async ({ db }) => {
      authorize(await loadAdminAuthorityReadActor(db, this.actor, grant));
      const current = await state(db, uid, false, 1);
      await assertAdminLegacyProductReadDeadline(db, this.actor);
      return { uid, action: 'agent/stair/delete_system_spread/' + uid, method: 'PUT',
        revision: this.version(uid, current), confirm: '取消推广资格' };
    }).catch(adminAuthorityWriteError);
  }

  revoke(raw: unknown, input: Record<string, unknown>) {
    const uid = distributorId(raw);
    if (Object.keys(input).length !== 2 || input.confirm !== '取消推广资格' || typeof input.revision !== 'string'
      || !/^[a-f0-9]{64}$/u.test(input.revision)) throw new ValidateException('请核对推广员后确认取消资格');
    return withAdminAuthorityWriteTx(this.container, this.actor, grant, async (tx, live) => {
      authorize(live);
      await tx.execute(sql`LOCK TABLE ONLY public.system_config IN SHARE MODE NOWAIT`);
      // Same namespaces as promoter application, referral binding and task evaluation.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(505601, ${uid})`);
      await tx.execute(sql`SELECT pg_advisory_xact_lock(505602, 0)`);
      await tx.execute(sql`SELECT pg_advisory_xact_lock(731628, ${uid})`);
      const before = await state(tx, uid, true, 1);
      if (this.version(uid, before) !== input.revision) throw conflict();
      const saved = await tx.update(user).set({ isPromoter: 0 }).where(and(eq(user.uid, uid),
        eq(user.isPromoter, 1), sql`xmin::text=${before.revision}`)).returning({ uid: user.uid });
      if (saved.length !== 1 || saved[0].uid !== uid) throw conflict();
      await recordLegacyMutation(tx, { adminId: this.actor.id, type: 'promoter_revoke', page: '推广员管理',
        method: 'PUT', path: '/adminapi/agent/stair/delete_system_spread/:uid', action: JSON.stringify({ uid, is_promoter: 0 }) });
      if ((await state(tx, uid, true, 0)).guard !== before.guard) throw conflict();
      authorize(await loadAdminAuthorityLiveActor(tx, this.actor, grant));
      await assertAdminLegacyProductReadDeadline(tx, this.actor);
    });
  }
}
