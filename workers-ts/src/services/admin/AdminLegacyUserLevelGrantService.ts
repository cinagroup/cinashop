import { createHmac } from 'node:crypto';
import { and, asc, eq, getTableColumns, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { systemLog, systemUserLevel as definition, user, userLevel as history } from '@/models/schema';
import { outRequestHash } from '@/services/out/OutIdempotency';
import { applyMobileUserState, type MobileUserCoreExpectation } from '@/services/user/MobileUserManagementCore';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { existingDirectoryUser } from './AdminLegacyUserReadService';
import { hasAdminPermission } from './AdminPermissionService';
import { requireBatchAccess, type UserGrantSource } from './AdminLegacyUserGrant';
import { adminReadSnapshot } from './AdminReadSnapshot';

const permission = 'user.manage';
const conflict = () => new HttpApiException('用户等级或目录已变化，请重新核对', 409, 409);
const invalid = () => new ValidateException('请提交当前表单的等级和版本');
function authorize(live: AdminAuthorityLiveActor, source: UserGrantSource = 'direct') {
  requireBatchAccess(live, source);
  if (live.divisionId !== 0 || (live.level !== 0 && !hasAdminPermission(live.keys, 'level.manage')))
    throw new AuthException('无权赠送普通会员等级', ApiErrorCode.ERR_AUTH);
}
function id(value: unknown) {
  if ((typeof value !== 'number' && typeof value !== 'string') || !/^[1-9]\d{0,9}$/u.test(String(value))
    || Number(value) > 2147483647) throw invalid();
  return Number(value);
}

const levelFields = { id: definition.id, grade: definition.grade, name: definition.name, discount: definition.discount,
  expNum: definition.expNum, isShow: definition.isShow, merId: definition.merId, isPay: definition.isPay,
  isForever: definition.isForever, money: definition.money, validDate: definition.validDate, revision: sql<string>`xmin::text` };

async function readState(tx: DbClient, uid: number, lock: boolean, removal = false) {
  // The mobile transition sets level_status=1. Requiring it up front prevents
  // the grant from activating an account or replacing the activation rewards.
  const query = tx.select({ uid: user.uid, level: user.level, exp: user.exp, revision: sql<string>`xmin::text`,
    guard: sql<string>`encode(sha256(convert_to((to_jsonb(${user}) - 'level' - 'exp')::text,'UTF8')),'hex')`,
  }).from(user).where(and(eq(user.uid, uid), existingDirectoryUser(), eq(user.status, 1), eq(user.levelStatus, 1),
    eq(user.isMoneyLevel, 0), eq(user.isEverLevel, 0), eq(user.overdueTime, 0), eq(user.adminid, 0), eq(user.partnerId, 0),
    eq(user.divisionType, 0), eq(user.divisionStatus, 0), eq(user.divisionId, 0), eq(user.agentId, 0), eq(user.staffId, 0)));
  const [account] = await (lock ? query.for('update', { noWait: true }) : query);
  if (!account) throw new NotFoundException(removal ? '未找到可清除普通等级的用户' : '未找到可赠送等级的用户');
  const levels = await tx.select(levelFields).from(definition).where(eq(definition.isDel, 0))
    .orderBy(asc(definition.grade), asc(definition.id)).limit(5001);
  const userHistory = tx.select({ ...getTableColumns(history), revision: sql<string>`xmin::text` }).from(history)
    .where(eq(history.uid, uid)).orderBy(asc(history.id)).limit(5001);
  // A prior FOR UPDATE can coexist with the insertion barrier. Take the row
  // locks without waiting before the shared transition touches any history.
  const records = await (lock ? userHistory.for('update', { noWait: true }) : userHistory);
  if (levels.length > 5000 || records.length > 5000)
    throw new ServiceUnavailableException('等级目录或用户历史超过完整读取容量');
  return { account, levels, records };
}
type State = Awaited<ReturnType<typeof readState>>;
type Level = State['levels'][number];

function duplicates(values: (string | number)[]) {
  const seen = new Set<string | number>(), repeated = new Set<string | number>();
  for (const value of values) {
    if (seen.has(value)) repeated.add(value);
    seen.add(value);
  }
  return repeated;
}
const rate = (level: Level) => Number(level.discount) || 100;

function options({ account, levels, records }: State, removal = false) {
  const names = duplicates(levels.map(row => row.name.trim())), grades = duplicates(levels.map(row => row.grade));
  const thresholds = duplicates(levels.map(row => row.expNum));
  const ordinary = levels.filter(row => row.id > 0 && row.merId === 0 && row.isPay === 0 && row.money === '0.00'
    && row.validDate === 0 && row.isForever === 1 && row.isShow === 1 && row.grade > 0 && row.expNum > 0
    && row.name.trim() && row.name.length <= 220 && !/[<>\p{Cc}]/u.test(row.name)
    && /^\d{1,3}\.\d{2}$/u.test(row.discount) && Number(row.discount) <= 100
    && !names.has(row.name.trim()) && !grades.has(row.grade) && !thresholds.has(row.expNum));
  const byId = new Map(ordinary.map(row => [row.id, row])), current = byId.get(account.level);
  const seen = new Set<number>();
  if (!/^\d{1,10}\.\d{2}$/u.test(account.exp) || (account.level === 0 ? records.length !== 0 : !current)
    || (current && Number(account.exp) < current.expNum)) throw conflict();
  // The core replaces the active assignment and can revive old rows. Accept
  // only one consistent ordinary history and never reuse an earlier grant.
  for (const row of records) {
    const level = byId.get(row.levelId), active = account.level === row.levelId;
    // Order rewards retain earned lower tiers and truncate discounts. Manual
    // grants instead retire the previous tier and round its discount.
    const earned = removal && row.status === 1 && row.isDel === 0 && level && level.expNum <= Number(account.exp);
    if (!level || !current || seen.has(row.levelId) || row.merId !== 0 || row.validTime !== 0 || row.isForever !== 1
      || row.grade !== level.grade || (row.discount !== Math.round(Number(level.discount))
        && !(removal && row.discount === Math.trunc(Number(level.discount))))
      || (active ? row.status !== 1 || row.isDel !== 0 : row.grade >= current.grade || (!earned && (row.status !== 0 || row.isDel !== 1))))
      throw conflict();
    seen.add(row.levelId);
  }
  if (current && !seen.has(current.id)) throw conflict();
  return ordinary.filter(row => !seen.has(row.id) && row.expNum >= Number(account.exp)
    && (!current || (row.grade > current.grade && row.expNum > current.expNum && rate(row) <= rate(current))));
}

async function audit(tx: DbClient, actor: number, uid: number, previous: number, level: number, now: number, source: UserGrantSource) {
  const entry = { adminId: actor, type: 'user_level_grant', method: source === 'batch' ? 'POST' : 'PUT',
    path: source === 'batch' ? '/user/batch_process' : '/adminapi/user/save_give_level/:id',
    page: '用户管理', action: JSON.stringify({ target: await outRequestHash({ uid }), previous, level }), addTime: now,
    storeId: 0, merchantId: 0, ip: '', adminName: '' };
  const [saved] = await tx.insert(systemLog).values(entry).returning({ id: systemLog.id });
  if (!saved || saved.id < 1) throw Error('等级赠送审计写入失败');
  await tx.execute(sql`SET CONSTRAINTS ALL IMMEDIATE`);
  const [log] = await tx.select().from(systemLog).where(eq(systemLog.id, saved.id));
  if (!log || (Object.keys(entry) as (keyof typeof entry)[]).some(key => log[key] !== entry[key]))
    throw Error('等级赠送审计回执不完整');
}

function verify(before: State, after: State, target: Level, facts: MobileUserCoreExpectation | undefined) {
  const { uid } = before.account;
  const expected = facts?.levels?.[0];
  if (!expected || expected.uid !== uid || facts?.accounts.length !== 1 || facts.accounts[0].uid !== uid
    || after.account.guard !== before.account.guard || after.account.level !== target.id || after.account.exp !== target.expNum.toFixed(2)
    || JSON.stringify(before.levels) !== JSON.stringify(after.levels)
    || expected.rows.length !== before.records.length + 1 || after.records.length !== expected.rows.length) throw conflict();
  const actual = new Map(after.records.map(row => [row.id, row]));
  const columns = Object.keys(getTableColumns(history)) as (keyof typeof history.$inferSelect)[];
  for (const row of expected.rows) {
    const saved = actual.get(row.id);
    if (!saved || columns.some(key => saved[key] !== row[key])) throw conflict();
  }
  for (const row of before.records) {
    const saved = actual.get(row.id);
    if (!saved || saved.isDel !== 1 || saved.status !== 0 ||
      columns.some(key => key !== 'isDel' && key !== 'status' && saved[key] !== row[key])) throw conflict();
  }
  const fresh = after.records.filter(row => row.levelId === target.id);
  if (fresh.length !== 1 || fresh[0].status !== 1 || fresh[0].isDel !== 0 || fresh[0].id <= 0) throw conflict();
}

export class AdminLegacyUserLevelGrantService {
  constructor(private readonly container: Container, private readonly actor: AdminAuthorityActor, private readonly appKey: string) {}

  private version(state: State) {
    return createHmac('sha256', this.appKey).update('cinashop.admin-user-level-grant.v1\0')
      .update(JSON.stringify([this.actor.id, state])).digest('hex');
  }

  form(raw: string | undefined) {
    const uid = id(raw);
    return adminReadSnapshot(this.container, async ({ db }) => {
      authorize(await loadAdminAuthorityReadActor(db, this.actor, permission));
      const state = await readState(db, uid, false);
      const choices = options(state).map(row => ({ value: row.id, label: row.name }));
      if (!choices.length) throw new NotFoundException('暂无可赠送的更高普通等级');
      await assertAdminLegacyProductReadDeadline(db, this.actor);
      return { title: '赠送普通会员等级 #' + uid, action: 'user/save_give_level/' + uid, method: 'PUT',
        rules: [{ type: 'hidden', field: 'version', value: this.version(state) },
          { type: 'select', field: 'level', title: '会员等级', value: '', options: choices,
            validate: [{ required: true, message: '请选择要赠送的普通等级' }] }] };
    }).catch(adminAuthorityWriteError);
  }

  save(raw: string | undefined, body: Record<string, unknown>, source: UserGrantSource = 'direct') {
    const uid = id(raw);
    if (Object.keys(body).length !== 2 || !Object.hasOwn(body, 'version') || !Object.hasOwn(body, 'level')
      || typeof body.version !== 'string' || !/^[a-f0-9]{64}$/u.test(body.version)) throw invalid();
    const levelId = id(body.level);
    return withAdminAuthorityWriteTx(this.container, this.actor, permission, async (tx, live) => {
      authorize(live, source);
      // The history has no unique (uid,level_id) constraint. Cover insertions
      // as well as row changes, in the same order as the definition author.
      await tx.execute(sql`LOCK TABLE ONLY public.system_user_level IN SHARE MODE NOWAIT`);
      await tx.execute(sql`LOCK TABLE ONLY public.user_level IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
      const state = await readState(tx, uid, true);
      if (body.version !== this.version(state)) throw conflict();
      const target = options(state).find(row => row.id === levelId);
      if (!target) throw invalid();
      let facts: MobileUserCoreExpectation | undefined;
      const result = await applyMobileUserState(tx, { type: 1, uids: [uid], levelId }, async event => {
        if (event.operation !== 'level_replace' || event.evidence.userId !== uid || event.evidence.targetCount !== 1) throw conflict();
        await audit(tx, this.actor.id, uid, state.account.level, levelId, event.now, source);
      }, { catalogLocked: true, expected: value => { facts = value; } });
      if (result.changed !== 1) throw conflict();
      verify(state, await readState(tx, uid, false), target, facts);
      authorize(await loadAdminAuthorityLiveActor(tx, this.actor, permission), source);
      await assertAdminLegacyProductReadDeadline(tx, this.actor);
    });
  }
}

// Removal and grant must agree on the same ordinary account and membership history.
export async function readLevelRemovalState(tx: DbClient, uid: number, lock: boolean, cleared: boolean) {
  const state = await readState(tx, uid, lock, true);
  if (!cleared) {
    if (!state.account.level) throw new NotFoundException('用户尚无普通等级');
    options(state, true);
  } else if (state.account.level !== 0 || state.account.exp !== '0.00' || !state.records.length ||
    state.records.some(row => row.status !== 0 || row.isDel !== 1)) throw conflict();
  return state;
}
