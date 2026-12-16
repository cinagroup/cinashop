import { and, asc, eq, inArray, isNull, or } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { divisionApply, systemAdmin, systemRole, user } from '@/models/schema';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor, normalizeAdminAuthorityRules, parseAdminAuthorityRoleIds,
  type AdminAuthorityLiveActor } from '@/services/admin/AdminAuthorityWriteService';
import { AdminPermissionService, assertDelegablePermissions, hasAdminPermission } from '@/services/admin/AdminPermissionService';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { ApiErrorCode, AuthException, NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { roleFields, validRoleIdentity } from './AdminDivisionRoleScope';
import type { DivisionAdminWriteScope, DivisionRoleType } from './DivisionManagementService';

type Role = Pick<typeof user.$inferSelect, keyof typeof roleFields>;
const missing = () => new NotFoundException('事业部角色不存在或不在可操作范围内');
const limit = 1000;
const currentUser = and(eq(user.status, 1), eq(user.isDel, 0), isNull(user.deleteTime));
const owner = (row: Role) => row.divisionType === 1 ? row.uid : row.divisionId;
const activeParent = (row: Role | undefined, type: 1 | 2, division: number): row is Role =>
  !!row && validRoleIdentity(row) && row.divisionType === type && owner(row) === division && row.divisionStatus === 1;

// The first live platform relationship is exactly the one saveRole edits.
// Never pick a second account to get around a protected first one.
async function administrator(container: Container, live: AdminAuthorityLiveActor, uid: number, form: boolean) {
  if (live.level !== 0 && !hasAdminPermission(live.keys, 'division.manage')) return null;
  const db = container.db;
  const [first] = await db.select({ id: systemAdmin.id, roles: systemAdmin.roles,
    level: systemAdmin.level, status: systemAdmin.status }).from(systemAdmin)
    .where(and(eq(systemAdmin.divisionId, uid), eq(systemAdmin.adminType, 1), eq(systemAdmin.relationId, 0), eq(systemAdmin.isDel, 0)))
    .orderBy(asc(systemAdmin.id)).limit(1);
  if (!first && !form) return null;
  if (!first || first.status !== 1 || (first.level === 0 && live.level !== 0)) throw missing();
  try {
    const ids = parseAdminAuthorityRoleIds(first.roles);
    // Resolution alone can drop unrecognized or overlong rule lists. Never
    // disclose the account if delegation cannot be proved for every rule.
    if (ids.length) {
      const roles = await db.select({ rules: systemRole.rules }).from(systemRole).where(and(
        inArray(systemRole.id, ids), inArray(systemRole.type, [0, 1]), eq(systemRole.relationId, 0), eq(systemRole.status, 1)));
      if (roles.length !== ids.length) throw missing();
      for (const role of roles) normalizeAdminAuthorityRules(role.rules);
    }
    const assignment = await new AdminPermissionService(container).resolveRoleAssignment(first.roles);
    if (assignment.missingRoleIds.length || (live.level !== 0 && assignment.legacyRuleIds.length)) throw missing();
    if (live.level !== 0) assertDelegablePermissions(live.keys, assignment.keys);
  } catch (error) {
    if (error instanceof ValidateException) throw missing();
    throw error;
  }
  if (form) return null;
  // The existing desktop account editor needs these three fields. The old
  // role forms never read login names, phone numbers or any credentials.
  const [account] = await db.select({ account: systemAdmin.account, phone: systemAdmin.phone, roles: systemAdmin.roles })
    .from(systemAdmin).where(eq(systemAdmin.id, first.id));
  return account;
}

async function read<T>(container: Container, uid: number, type: DivisionRoleType | undefined, scope: DivisionAdminWriteScope,
  select: (snapshot: Container, role: Role, live: AdminAuthorityLiveActor) => Promise<T>) {
  if (!Number.isSafeInteger(uid) || uid < 1 || uid > 2147483647) throw new ValidateException('用户 UID 无效');
  const permission = type ? 'division.manage' : 'division.view';
  return adminReadSnapshot(container, async snapshot => {
    const live = await loadAdminAuthorityReadActor(snapshot.db, scope.actor, permission);
    if (scope.level !== live.level || scope.divisionId !== live.divisionId)
      throw new AuthException('事业部权限已变化', ApiErrorCode.ERR_AUTH);
    if (live.level !== 0 && live.divisionId <= 0) throw missing();
    const [role] = await snapshot.db.select(roleFields).from(user).where(and(currentUser, eq(user.uid, uid),
      type ? eq(user.divisionType, type) : inArray(user.divisionType, [1, 2, 3]),
      live.level === 0 ? undefined : or(and(eq(user.divisionType, 1), eq(user.uid, live.divisionId)),
        and(inArray(user.divisionType, [2, 3]), eq(user.divisionId, live.divisionId)))));
    if (!role || !validRoleIdentity(role) || ![0, 1].includes(role.divisionStatus)) throw missing();
    if (role.divisionType === 3) {
      const [agent] = await snapshot.db.select(roleFields).from(user).where(eq(user.uid, role.agentId));
      if (!agent || !validRoleIdentity(agent) || agent.divisionType !== 2 || agent.divisionId !== role.divisionId) throw missing();
    }
    const result = await select(snapshot, role, live);
    await assertAdminLegacyProductReadDeadline(snapshot.db, scope.actor);
    return result;
  }).catch(adminAuthorityWriteError);
}

export function divisionRoleDetail(container: Container, uid: number, scope: DivisionAdminWriteScope) {
  return read(container, uid, undefined, scope, async (snapshot, row, live) => {
    const { uid, divisionName, divisionType, divisionStatus, divisionPercent, divisionEndTime, divisionId, agentId, staffId } = row;
    return {
      role: { uid, divisionName, divisionType, divisionStatus, divisionPercent, divisionEndTime, divisionId, agentId, staffId },
      admin: divisionType === 1 ? await administrator(snapshot, live, uid, false) : null,
    };
  });
}

const option = (row: Role) => ({ label: row.divisionName || '#' + row.uid, value: row.uid });
async function parentOptions(db: DbClient, row: Role) {
  const [division] = await db.select(roleFields).from(user).where(eq(user.uid, row.divisionId));
  if (!activeParent(division, 1, row.divisionId)) throw missing();
  if (row.divisionType === 2) return [option(division)];
  const rows = await db.select(roleFields).from(user).where(and(currentUser,
    eq(user.divisionType, 2), eq(user.divisionStatus, 1), eq(user.divisionId, row.divisionId)))
    .orderBy(asc(user.divisionName), asc(user.uid)).limit(limit + 1);
  if (rows.length > limit) throw new ServiceUnavailableException('代理商选项过多，无法生成完整表单');
  const options = rows.filter(validRoleIdentity).map(option);
  if (!options.some(item => item.value === row.agentId)) throw missing();
  return options;
}

function expiration(value: number) {
  const field = 'division_end_time';
  // The desktop picker posts a Beijing calendar date. Preserve imported
  // instants which are not a day boundary instead of extending their validity.
  if (value && (value + 8 * 3600) % 86400 !== 86399) return {
    type: 'inputNumber', field, title: '到期时间（Unix 秒）', value, props: { min: 0, max: 2147483647, precision: 0 },
  };
  return { type: 'datePicker', field, title: '到期时间',
    value: value ? new Date((value + 8 * 3600) * 1000).toISOString().slice(0, 10) : '',
    props: { type: 'date', valueFormat: 'YYYY-MM-DD' } };
}

export function divisionRoleForm(container: Container, uid: number, type: DivisionRoleType, scope: DivisionAdminWriteScope) {
  return read(container, uid, type, scope, async (snapshot, row, live) => {
    if (row.divisionPercent < 0 || row.divisionPercent > 100 || row.divisionEndTime < 0) throw missing();
    if (type === 1) await administrator(snapshot, live, uid, true);
    const names = ['事业部', '代理商', '员工'], paths = ['division', 'division_agent', 'division_staff'];
    const rules: Record<string, unknown>[] = [{ type: 'hidden', field: 'uid', value: uid }];
    if (type !== 1) rules.push({ type: 'select', field: type === 2 ? 'division_id' : 'agent_id',
      title: type === 2 ? '上级事业部' : '上级代理商', value: type === 2 ? row.divisionId : row.agentId,
      options: await parentOptions(snapshot.db, row), props: { filterable: true, disabled: type === 2 } });
    if (type !== 3) rules.push({ type: 'input', field: 'division_name', title: '名称', value: row.divisionName,
      props: { maxlength: 32 }, validate: [{ required: true, whitespace: true, message: '请填写名称' }] });
    rules.push({ type: 'inputNumber', field: 'division_percent', title: '佣金比例（%）', value: row.divisionPercent,
      props: { min: 0, max: 100, precision: 0 } });
    if (type !== 3) rules.push(expiration(row.divisionEndTime));
    rules.push({ type: 'switch', field: 'division_status', title: '状态', value: row.divisionStatus,
      props: { activeValue: 1, inactiveValue: 0 } });
    return { title: '编辑' + names[type - 1], action: 'agent/' + paths[type - 1] + '/save', method: 'POST', rules };
  });
}

// The GET only prepares inputs for the existing reviewApplication transaction.
// The stored rejection status is 2, while the desktop review command uses 0.
export function divisionApplicationForm(container: Container, id: number, type: number, scope: DivisionAdminWriteScope) {
  if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647 || ![0, 1].includes(type))
    throw new ValidateException('代理商申请编号或审核类型无效');
  return adminReadSnapshot(container, async ({ db }) => {
    const live = await loadAdminAuthorityReadActor(db, scope.actor, 'division.manage');
    if (scope.level !== live.level || scope.divisionId !== live.divisionId)
      throw new AuthException('事业部权限已变化', ApiErrorCode.ERR_AUTH);
    const absent = () => new NotFoundException('未找到可审核的代理商申请');
    if (live.level !== 0 && live.divisionId <= 0) throw absent();
    const [app] = await db.select({ uid: divisionApply.uid, divisionId: divisionApply.divisionId,
      name: divisionApply.divisionName }).from(divisionApply).where(and(eq(divisionApply.id, id),
      eq(divisionApply.isDel, 0), eq(divisionApply.status, 0),
      live.level === 0 ? undefined : eq(divisionApply.divisionId, live.divisionId)));
    if (!app || app.divisionId <= 0 || app.uid <= 0 || app.uid === app.divisionId) throw absent();
    const rules: Record<string, unknown>[] = [{ type: 'hidden', field: 'id', value: id }, { type: 'hidden', field: 'type', value: type }];
    if (type === 1) {
      const users = await db.select(roleFields).from(user).where(inArray(user.uid, [app.uid, app.divisionId]));
      const parent = users.find(row => row.uid === app.divisionId), target = users.find(row => row.uid === app.uid);
      if (!target || !validRoleIdentity(target) || !(target.divisionType === 0 ||
        (target.divisionType === 2 && target.divisionId === app.divisionId)) || !activeParent(parent, 1, app.divisionId)
        || parent.divisionPercent < 0 || parent.divisionPercent > 100 ||
        (parent.divisionEndTime !== 0 && parent.divisionEndTime <= Math.floor(Date.now() / 1000))
        || !app.name.trim() || [...app.name].length > 32 || /[<>\p{Cc}\p{Cf}]/u.test(app.name)) throw absent();
      rules.push({ type: 'inputNumber', field: 'division_percent', title: '佣金比例（%）', value: 0,
        props: { min: 0, max: parent.divisionPercent, precision: 0 } }, expiration(parent.divisionEndTime),
        { type: 'switch', field: 'division_status', title: '状态', value: 1, props: { activeValue: 1, inactiveValue: 0 } });
    } else {
      rules.push({ type: 'textarea', field: 'refusal_reason', title: '拒绝原因', value: '', props: { maxlength: 1000 } });
    }
    await assertAdminLegacyProductReadDeadline(db, scope.actor);
    return { title: (type === 1 ? '通过' : '拒绝') + '代理商申请 #' + id,
      action: 'agent/division/apply/examine/save', method: 'POST', rules };
  }).catch(adminAuthorityWriteError);
}
