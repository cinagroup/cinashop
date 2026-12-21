import { createHmac } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { agentLevel as level, agentLevelTask as task, agentLevelTaskRecord as record,
  systemConfig, user } from '@/models/schema';
import { applyBrokerageUplift, parsePercentBasisPoints } from '@/services/order/OrderBrokerageService';
import { normalizeConfigScalar } from '@/utils/config';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { DISTRIBUTOR_CATALOG_LOCK_NAMESPACE, distributorId } from './AdminDistributorLevelInput';
import { distributorGraphIssues } from './AdminDistributorLevelService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { authorizeUserGrant } from './AdminLegacyUserGrant';
import { existingDirectoryUser } from './AdminLegacyUserReadService';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

const grant = 'agent_level_gift.manage';
// Match AgentLevelTaskService.evaluateAgentUsers: shared catalog, then user, then row.
const TASK_USER_LOCK_NAMESPACE = 731_628;
const conflict = () => new HttpApiException('推广员、分销配置或任务记录已变化，请重新核对', 409, 409);
const invalid = () => new ValidateException('请使用当前推广员表单中可赠送的等级');
function authorize(live: AdminAuthorityLiveActor) {
  authorizeUserGrant(live, 'agent_level.manage');
  if (live.level !== 0 && (!live.keys.has(grant) || !hasAdminPermission(live.keys, 'distribution.manage')))
    throw new AuthException('无权赠送分销等级', ApiErrorCode.ERR_AUTH);
}

function promoter(uid: number) {
  return and(eq(user.uid, uid), existingDirectoryUser(), eq(user.status, 1), eq(user.isPromoter, 1), eq(user.spreadOpen, 1),
    eq(user.adminid, 0), eq(user.partnerId, 0), eq(user.divisionType, 0), eq(user.divisionStatus, 0),
    eq(user.divisionId, 0), eq(user.agentId, 0), eq(user.staffId, 0));
}

async function source(tx: DbClient, uid: number, lock: boolean) {
  const configKeys = ['brokerage_func_status', 'store_brokerage_ratio', 'store_brokerage_two'];
  const settings = await tx.select({ name: systemConfig.menuName, value: systemConfig.value,
    id: systemConfig.id, status: systemConfig.status, version: sql<string>`xmin::text` }).from(systemConfig)
    .where(and(eq(systemConfig.isStore, 0), inArray(systemConfig.menuName, configKeys))).orderBy(systemConfig.id).limit(4);
  const values = new Map(settings.map(row => [row.name, normalizeConfigScalar(row.value)]));
  if (settings.length !== 3 || values.size !== 3 || settings.some(row => row.status !== 1)
      || values.get(configKeys[0]) !== '1') throw conflict();
  const rates = configKeys.slice(1).map(name => {
    const value = values.get(name);
    if (!value || !/^(?:0|[1-9]\d?|100)(?:\.\d{1,2})?$/u.test(value)) throw conflict();
    try { return parsePercentBasisPoints(value, name); } catch { throw conflict(); }
  });

  const levels = await tx.select({ id: level.id, name: level.name, grade: level.grade, status: level.status,
    one: level.oneBrokerage, two: level.twoBrokerage, isDel: level.isDel, version: sql<string>`xmin::text` })
    .from(level).where(eq(level.isDel, 0)).orderBy(level.grade, level.id).limit(201);
  const tasks = await tx.select({ id: task.id, levelId: task.levelId, status: task.status, type: task.type,
    number: task.number, isDel: task.isDel, version: sql<string>`xmin::text` })
    .from(task).where(eq(task.isDel, 0)).orderBy(task.id).limit(1001);
  if (levels.length > 200 || tasks.length > 1000 || distributorGraphIssues(levels, tasks).length
    || [...levels, ...tasks].some(row => row.id <= 0 || ![0, 1].includes(row.status))) throw conflict();
  const active = levels.filter(row => row.status === 1);
  if (active.some(row => !row.name.trim() || row.name.trim() !== row.name || /[<>\p{Cc}\p{Cf}]/u.test(row.name)
    || row.one < 0 || row.two < 0 || row.one > 1000 || row.two > 1000)) throw conflict();
  const maximum = applyBrokerageUplift(rates[0], Math.max(0, ...active.map(row => row.one)))
    + applyBrokerageUplift(rates[1], Math.max(0, ...active.map(row => row.two)));
  if (maximum > 10000) throw conflict();

  const target = tx.select({ current: user.agentLevel, version: sql<string>`xmin::text`,
    guard: sql<string>`encode(sha256(convert_to((to_jsonb(${user}) - 'agent_level')::text,'UTF8')),'hex')` })
    .from(user).where(promoter(uid));
  const [account] = await (lock ? target.for('update', { noWait: true }) : target);
  if (!account) throw new NotFoundException('未找到可赠送等级的平台推广员');
  const current = active.find(row => row.id === account.current);
  if (account.current !== 0 && !current) throw conflict();
  // Task evaluation locks this user before creating completion records. A
  // manual gift advances the assigned grade without manufacturing completions.
  const history = await tx.select({ id: record.id, version: sql<string>`xmin::text` })
    .from(record).where(eq(record.uid, uid)).orderBy(record.id).limit(2049);
  if (history.length > 2048) throw conflict();
  const options = active.filter(row => row.grade > (current?.grade ?? 0))
    .map(row => ({ label: row.name + '（等级 ' + row.grade + '）', value: row.id }));
  return { current: account.current, version: account.version, options,
    guard: JSON.stringify([settings, levels, tasks, account.guard, history]) };
}

export class AdminLegacyAgentLevelGift {
  constructor(private container: Container, private actor: AdminAuthorityActor, private key: string) {}

  private revision(uid: number, state: Awaited<ReturnType<typeof source>>) {
    const { id, authVersion, expiresAt } = this.actor;
    return createHmac('sha256', this.key).update(JSON.stringify(['agent.gift.v1', id, authVersion, expiresAt, uid, state])).digest('hex');
  }

  form(raw: unknown) {
    const uid = distributorId(raw);
    return adminReadSnapshot(this.container, async ({ db }) => {
      authorize(await loadAdminAuthorityReadActor(db, this.actor, grant));
      const state = await source(db, uid, false);
      if (!state.options.length) throw new ValidateException('当前没有可赠送的更高等级');
      await assertAdminLegacyProductReadDeadline(db, this.actor);
      return { title: '赠送分销等级', method: 'POST', action: 'agent/give_level', rules: [
        { type: 'hidden', field: 'uid', value: uid },
        { type: 'hidden', field: 'revision', value: this.revision(uid, state) },
        { type: 'select', field: 'level_id', title: '分销等级', value: '', options: state.options },
      ] };
    });
  }

  save(input: Record<string, unknown>) {
    const uid = distributorId(input.uid), id = distributorId(input.level_id);
    if (Object.keys(input).length !== 3 || typeof input.revision !== 'string' || !/^[a-f0-9]{64}$/u.test(input.revision))
      throw invalid();
    return withAdminAuthorityWriteTx(this.container, this.actor, grant, async (tx, live) => {
      authorize(live);
      await tx.execute(sql`LOCK TABLE ONLY public.system_config IN SHARE MODE NOWAIT`);
      await tx.execute(sql`SELECT pg_advisory_xact_lock_shared(${DISTRIBUTOR_CATALOG_LOCK_NAMESPACE},0)`);
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${TASK_USER_LOCK_NAMESPACE}, ${uid})`);
      const before = await source(tx, uid, true);
      if (input.revision !== this.revision(uid, before)) throw conflict();
      if (!before.options.some(option => option.value === id)) throw invalid();
      const rows = await tx.update(user).set({ agentLevel: id })
        .where(and(promoter(uid), eq(user.agentLevel, before.current), sql`xmin::text=${before.version}`))
        .returning({ uid: user.uid });
      if (rows.length !== 1 || rows[0].uid !== uid) throw conflict();
      await recordLegacyMutation(tx, { adminId: this.actor.id, page: '推广员管理', type: 'agent_level_gift',
        path: '/adminapi/agent/give_level', method: 'POST', action: JSON.stringify({ uid, from: before.current, to: id }) });
      const after = await source(tx, uid, true);
      if (after.current !== id || before.guard !== after.guard) throw conflict();
      authorize(await loadAdminAuthorityLiveActor(tx, this.actor, grant));
      await assertAdminLegacyProductReadDeadline(tx, this.actor);
      return { uid, level_id: id };
    });
  }
}
