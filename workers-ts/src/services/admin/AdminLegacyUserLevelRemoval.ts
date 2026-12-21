import { createHmac } from 'node:crypto';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { systemLog, user, userBill as bill, userLevel as history } from '@/models/schema';
import { ApiErrorCode, AuthException, HttpApiException, ServiceUnavailableException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { readLevelRemovalState } from './AdminLegacyUserLevelGrantService';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

const grant = 'user_level_remove.manage', type = 'user_level_remove', page = '清除普通会员等级';
const conflict = () => new HttpApiException('用户等级、经验记录或回执已变化，请重新确认', 409, 409);
function authorize(live: AdminAuthorityLiveActor) {
  if (live.divisionId || (live.level !== 0 && (!live.keys.has(grant) || !hasAdminPermission(live.keys, 'user.manage')
    || !hasAdminPermission(live.keys, 'level.manage'))))
    throw new AuthException('无权清除此用户等级', ApiErrorCode.ERR_AUTH);
}

async function read(db: DbClient, uid: number, lock: boolean, cleared: boolean) {
  const state = await readLevelRemovalState(db, uid, lock, cleared);
  const query = db.select({ id: bill.id, status: bill.status, revision: sql<string>`xmin::text`,
    guard: sql<string>`encode(sha256(convert_to((to_jsonb(${bill}) - 'status')::text,'UTF8')),'hex')`,
  }).from(bill).where(and(eq(bill.uid, uid), eq(bill.category, 'exp'))).orderBy(asc(bill.id)).limit(5001);
  const bills = await (lock ? query.for('update', { noWait: true }) : query);
  if (bills.length > 5000) throw new ServiceUnavailableException('用户经验账单超过完整核对容量');
  if (bills.some(row => row.status !== -1 && (cleared || row.status !== 1))) throw conflict();
  return { ...state, bills };
}
type State = Awaited<ReturnType<typeof read>>;

function verify(before: State, after: State) {
  // Only these explicit state transitions are permitted. Keep activation, wallet,
  // points, paid entitlements, original history and bill event keys untouched.
  const unchanged = (state: State) => JSON.stringify([state.account.guard, state.levels,
    state.records.map(({ status, isDel, revision, ...row }) => row),
    state.bills.map(({ status, revision, ...row }) => row)]);
  if (unchanged(before) !== unchanged(after)) throw conflict();
}

export class AdminLegacyUserLevelRemoval {
  constructor(private readonly container: Container, private readonly actor: AdminAuthorityActor,
    private readonly appKey: string, private readonly uid: number) {}

  private sign(value: unknown) {
    return createHmac('sha256', this.appKey).update(JSON.stringify([type, this.actor.id, this.actor.authVersion,
      this.actor.expiresAt, this.uid, value])).digest('hex');
  }

  preview() {
    return adminReadSnapshot(this.container, async ({ db }) => {
      authorize(await loadAdminAuthorityReadActor(db, this.actor, grant));
      const state = await read(db, this.uid, false, false);
      await assertAdminLegacyProductReadDeadline(db, this.actor);
      return { uid: this.uid, method: 'DELETE', action: 'user/del_level/' + this.uid,
        level_id: state.account.level, active_levels: state.records.filter(row => row.status === 1).length,
        exp: state.account.exp, exp_bill_count: state.bills.filter(b => b.status === 1).length,
        version: this.sign(['preview', state]) };
    }).catch(adminAuthorityWriteError);
  }

  clear(version: string, request: string) {
    const uid = this.uid, path = '/user/del_level/' + request;
    return withAdminAuthorityWriteTx(this.container, this.actor, grant, async (tx, live) => {
      authorize(live);
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${type}),hashtext(${path}))`);
      const prior = await tx.select().from(systemLog).where(and(eq(systemLog.type, type), eq(systemLog.path, path)))
        .limit(2).for('share', { noWait: true });
      // Neither history nor experience bills have a uniqueness boundary per UID.
      // Cover concurrent insertions while checking every affected row.
      await tx.execute(sql`LOCK TABLE ONLY public.system_user_level IN SHARE MODE NOWAIT`);
      await tx.execute(sql`LOCK TABLE ONLY public.user_level, ONLY public.user_bill IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
      const receipt = (state: State) => this.sign(['cleared', request, version, state]);
      if (prior.length) {
        const log = prior[0];
        if (prior.length !== 1 || log.adminId !== this.actor.id || log.storeId || log.merchantId
          || log.page !== page || log.method !== 'DELETE' || log.action !== receipt(await read(tx, uid, true, true)))
          throw conflict();
      } else {
        const before = await read(tx, uid, true, false);
        if (this.sign(['preview', before]) !== version) throw conflict();
        const removed = await tx.update(history).set({ status: 0, isDel: 1 }).where(and(eq(history.uid, uid),
          eq(history.status, 1), eq(history.isDel, 0))).returning({ id: history.id });
        if (removed.length !== before.records.filter(row => row.status === 1).length) throw conflict();
        const invalidated = await tx.update(bill).set({ status: -1 }).where(and(eq(bill.uid, uid),
          eq(bill.category, 'exp'), eq(bill.status, 1))).returning({ id: bill.id });
        if (invalidated.length !== before.bills.filter(b => b.status === 1).length) throw conflict();
        const accounts = await tx.update(user).set({ level: 0, exp: '0.00' }).where(and(eq(user.uid, uid),
          eq(user.level, before.account.level), eq(user.exp, before.account.exp), eq(user.levelStatus, 1))).returning({ uid: user.uid });
        if (accounts.length !== 1) throw conflict();
        const after = await read(tx, uid, true, true);
        verify(before, after);
        const action = receipt(after);
        await recordLegacyMutation(tx, { type, page, path, action, method: 'DELETE', adminId: this.actor.id });
        if (action !== receipt(await read(tx, uid, true, true))) throw conflict();
      }
      authorize(await loadAdminAuthorityLiveActor(tx, this.actor, grant));
      await assertAdminLegacyProductReadDeadline(tx, this.actor);
      return { uid, cleared: true, replayed: !!prior.length };
    });
  }
}
