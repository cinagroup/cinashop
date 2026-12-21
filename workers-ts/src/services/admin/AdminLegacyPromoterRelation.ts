import { createHmac } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { user, userFriends, userSpread } from '@/models/schema';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { distributorId } from './AdminDistributorLevelInput';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

const change = 'promoter_parent.manage', clear = 'promoter_unlink.manage';
const target = '/adminapi/agent/stair/delete_spread/:uid';
const invalid = () => new ValidateException('请核对用户和上级推广人');
const conflict = () => new HttpApiException('推广关系已变化或存在异常，请重新核对', 409, 409);
function authorize(live: AdminAuthorityLiveActor, grant: string) {
  if (live.divisionId !== 0 || (live.level !== 0 && ![grant, 'promoter_directory.view', 'distribution.manage', 'user.manage']
      .every(key => hasAdminPermission(live.keys, key))))
    throw new AuthException('无权修改平台推广关系', ApiErrorCode.ERR_AUTH);
}

type Link = { uid: number; parent: number; bound: number; children: number; status: number; promoter: number;
  enabled: number; revision: string; guard: string };
const absent = () => new NotFoundException('未找到可操作的平台推广关系');

// Walk only the proposed ancestry, then lock the affected accounts (including
// both parents) in UID order. Check the actual locked links, not CTE depth.
async function readLinks(db: DbClient, uid: number, old: number, next: number, lock: boolean) {
  const rows = await db.execute<Link>(sql`with recursive chain(id, depth) as (
    select ${next}::int, 0
    union all
    select p.spread_uid, c.depth+1 from chain c join "user" p on p.uid=c.id
      where c.id>0 and c.depth<100 and p.spread_uid>0
  )
  select u.uid, u.spread_uid as parent, u.spread_time as bound, u.spread_count as children, u.status,
    u.is_promoter as promoter, u.spread_open as enabled, u.xmin::text as revision,
    encode(sha256(convert_to((to_jsonb(u) - 'spread_uid' - 'spread_time' - 'spread_count')::text,'UTF8')),'hex') as guard
  from "user" u where (u.uid in (${uid},${old}) or u.uid in (select id from chain))
    and u.uid>0 and u.is_del=0 and u.delete_time is null and u.division_type=0 and u.division_status=0
    and u.division_id=0 and u.agent_id=0 and u.staff_id=0 and u.adminid=0 and u.partner_id=0
  order by u.uid ${lock ? sql`for update of u nowait` : sql.empty()}`);
  const byId = new Map(rows.map(row => [row.uid, row]));
  const child = byId.get(uid), parent = byId.get(next);
  if (!child || child.status !== 1 || (old && !byId.has(old))) throw absent();
  if (next && (!parent || parent.status !== 1 || parent.promoter !== 1 || parent.enabled !== 1)) throw absent();
  const seen = new Set([uid]);
  for (let cursor = next; cursor !== 0;) {
    if (seen.has(cursor) || seen.size > 100) throw invalid();
    const entry = byId.get(cursor);
    if (!entry) throw absent();
    seen.add(cursor);
    cursor = entry.parent;
  }
  return rows.map(row => ({ ...row }));
}

async function source(db: DbClient, uid: number, next: number, lock: boolean) {
  if (uid === next) throw invalid();
  const [current] = await db.select({ old: user.spreadUid }).from(user).where(eq(user.uid, uid));
  if (!current) throw absent();
  const { old } = current;
  if (old < 0 || old === uid) throw conflict();
  const rows = await readLinks(db, uid, old, next, lock);
  if (rows.find(r => r.uid === uid)?.parent !== old || next === old) throw conflict();
  if (rows.some(r => (r.uid === old && r.children < 1)
    || (r.uid === next && (r.children < 0 || r.children >= 2147483647)))) throw conflict();
  return { old, rows };
}

async function recordBinding(tx: DbClient, uid: number, next: number, now: number, adminId: number) {
  const [record] = await tx.insert(userSpread).values({ uid, spreadUid: next, spreadTime: now, adminId })
    .returning({ id: userSpread.id });
  if (!record || record.id <= 0) throw conflict();
  const pair = and(eq(userFriends.uid, uid), eq(userFriends.friendsUid, next));
  const [existing] = await tx.select({ id: userFriends.id }).from(userFriends).where(pair).limit(1).for('share');
  if (!existing) await tx.insert(userFriends).values({ uid, friendsUid: next, addTime: now });
  return async () => {
    const [link] = await tx.select().from(userSpread).where(eq(userSpread.id, record.id));
    const [friend] = await tx.select({ id: userFriends.id }).from(userFriends).where(pair).limit(1);
    if (!link || link.uid !== uid || link.spreadUid !== next || link.adminId !== adminId || link.spreadTime !== now
      || link.storeId !== 0 || link.staffId !== 0 || !friend) throw conflict();
  };
}

export class AdminLegacyPromoterRelation {
  constructor(private container: Container, private actor: AdminAuthorityActor, private key: string) {}

  private version(uid: number, next: number, current: Awaited<ReturnType<typeof source>>) {
    const { id, authVersion, expiresAt } = this.actor;
    return createHmac('sha256', this.key)
      .update(JSON.stringify(['agent.parent.v1', id, authVersion, expiresAt, uid, next, current])).digest('hex');
  }

  preview(params: URLSearchParams) {
    const setting = params.get('action') === 'parent', grant = setting ? change : clear;
    if (params.size !== (setting ? 3 : 2) || (!setting && params.get('action') !== 'unlink')) throw invalid();
    const uid = distributorId(params.get('uid')), next = setting ? distributorId(params.get('spread_uid')) : 0;
    return adminReadSnapshot(this.container, async ({ db }) => {
      authorize(await loadAdminAuthorityReadActor(db, this.actor, grant), grant);
      const current = await source(db, uid, next, false);
      await assertAdminLegacyProductReadDeadline(db, this.actor);
      return { method: 'PUT', action: setting ? 'agent/spread' : 'agent/stair/delete_spread/' + uid,
        uid, previous_uid: current.old, spread_uid: next, revision: this.version(uid, next, current) };
    }).catch(adminAuthorityWriteError);
  }

  set(input: Record<string, unknown>) {
    if (Object.keys(input).length !== 3) throw invalid();
    return this.write(distributorId(input.uid), distributorId(input.spread_uid), input.revision);
  }

  unlink(raw: unknown, input: Record<string, unknown>) {
    if (Object.keys(input).length !== 1) throw invalid();
    return this.write(distributorId(raw), 0, input.revision);
  }

  private write(uid: number, next: number, revision: unknown) {
    const grant = next ? change : clear;
    if (typeof revision !== 'string' || !/^[a-f0-9]{64}$/u.test(revision)) throw invalid();
    return withAdminAuthorityWriteTx(this.container, this.actor, grant, async (tx, live) => {
      authorize(live, grant);
      // Serialize with both customer registration and OutUserService corrections.
      await tx.execute(sql`select pg_advisory_xact_lock(505602, 0)`);
      await tx.execute(sql`select pg_advisory_xact_lock(744240003, 0)`);
      const before = await source(tx, uid, next, true);
      if (this.version(uid, next, before) !== revision) throw conflict();
      const now = Math.floor(Date.now() / 1000);
      const expected = before.rows.map(({ revision: _version, ...row }) => {
        if (row.uid === uid) return { ...row, parent: next, bound: next ? now : 0 };
        if (row.uid === before.old) row.children--;
        if (row.uid === next) row.children++;
        return row;
      });
      for (const row of expected) {
        if (row.uid !== uid && row.uid !== before.old && row.uid !== next) continue;
        const patch = row.uid === uid ? { spreadUid: next, spreadTime: row.bound } : { spreadCount: row.children };
        const updated = await tx.update(user).set(patch).where(eq(user.uid, row.uid)).returning({ uid: user.uid });
        if (updated.length !== 1 || updated[0].uid !== row.uid) throw conflict();
      }
      const verify = next && await recordBinding(tx, uid, next, now, this.actor.id);
      await recordLegacyMutation(tx, { adminId: this.actor.id, type: next ? 'promoter_parent' : 'promoter_unlink',
        page: '推广员管理', method: 'PUT', path: next ? '/adminapi/agent/spread' : target,
        action: JSON.stringify({ uid, from: before.old, to: next }) });
      const after = await readLinks(tx, uid, before.old, next, true);
      if (JSON.stringify(after.map(({ revision: _version, ...row }) => row)) !== JSON.stringify(expected)) throw conflict();
      if (verify) await verify();
      authorize(await loadAdminAuthorityLiveActor(tx, this.actor, grant), grant);
      await assertAdminLegacyProductReadDeadline(tx, this.actor);
    });
  }
}
