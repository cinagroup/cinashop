import { and, asc, desc, eq, gt, inArray, ne, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { legacyCategory, systemLog, user, userGroup, userLabel, userLabelRelation } from '@/models/schema';
import { outRequestHash } from '@/services/out/OutIdempotency';
import { normalizeSegmentationIds } from '@/services/user/UserSegmentationService';
import { ApiErrorCode, AuthException, NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { adminReadSnapshot } from './AdminReadSnapshot';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx, loadAdminAuthorityLiveActor,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { hasAdminPermission } from './AdminPermissionService';
import { existingDirectoryUser, visibleDirectoryLabels } from './AdminLegacyUserReadService';

type Body = Record<string, unknown>;
type Assignment =
  | { kind: 'group'; users: number[]; groupId: number }
  | { kind: 'labels' | 'addLabels'; users: number[]; add: number[]; remove: number[] };

const invalid = () => new ValidateException('用户分组或标签参数无效');
function id(value: unknown, zero = false) {
  if (zero && (value === '0' || value === 0)) return 0;
  if ((typeof value !== 'string' && typeof value !== 'number') ||
    !/^[1-9][0-9]{0,9}$/u.test(String(value)) || Number(value) > 2_147_483_647) throw invalid();
  return Number(value);
}
function ids(value: unknown, maximum: number) {
  if (value === undefined) return [];
  const raw = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [value];
  if (raw.length > maximum) throw invalid();
  return normalizeSegmentationIds(raw.map(item => id(item)), '编号', maximum);
}
function parse(kind: Assignment['kind'], uid: string | undefined, body: Body): Assignment {
  const allowed = kind === 'group' ? ['uid', 'uids', 'group_id'] : kind === 'labels'
    ? ['label_id', 'label_ids', 'un_label_ids'] : ['uid', 'uids', 'label_id', 'label_ids'];
  if (Object.keys(body).some(key => !allowed.includes(key)) ||
      (body.uid !== undefined && body.uids !== undefined) ||
      (body.label_id !== undefined && body.label_ids !== undefined)) throw invalid();
  const users = kind === 'labels' ? [id(uid)] : ids(body.uid === undefined ? body.uids : body.uid, 500);
  if (!users.length) throw invalid();
  if (kind === 'group') return { kind, users, groupId: id(body.group_id, true) };
  const add = ids(body.label_id === undefined ? body.label_ids : body.label_id, 200);
  const remove = ids(body.un_label_ids, 200);
  if ((!add.length && !remove.length) || add.some(label => remove.includes(label))) throw invalid();
  return { kind, users, add, remove };
}

function authorize(live: AdminAuthorityLiveActor, kind: Assignment['kind']) {
  if (kind !== 'group' && live.level !== 0 && !hasAdminPermission(live.keys, 'label.manage'))
    throw new AuthException('缺少用户标签管理权限', ApiErrorCode.ERR_AUTH);
}

async function lockTargets(tx: DbClient, change: Assignment) {
  if (change.kind === 'group' && change.groupId) {
    const [group] = await tx.select({ id: userGroup.id }).from(userGroup).where(eq(userGroup.id, change.groupId))
      .for('key share', { noWait: true });
    if (!group) throw new NotFoundException('用户分组不存在');
  }
  // Existing segmentation writes also acquire target user rows in ascending order.
  const users = await tx.select({ id: user.uid }).from(user)
    .where(and(inArray(user.uid, change.users), existingDirectoryUser())).orderBy(asc(user.uid))
    .for('update', { noWait: true });
  if (users.length !== change.users.length) throw new NotFoundException('部分用户不存在');
  if (change.kind !== 'group') {
    const requested = [...change.add, ...change.remove];
    const labels = await tx.select({ id: userLabel.id }).from(userLabel)
      .innerJoin(legacyCategory, eq(legacyCategory.id, userLabel.labelCate))
      .where(and(visibleDirectoryLabels(), inArray(userLabel.id, requested))).orderBy(asc(userLabel.id))
      .for('share', { noWait: true });
    if (labels.length !== requested.length) throw new NotFoundException('部分用户标签不存在或不可用');
  }
}

async function apply(tx: DbClient, change: Assignment) {
  if (change.kind === 'group') {
    const where = and(inArray(user.uid, change.users), existingDirectoryUser());
    const rows = await tx.update(user).set({ groupId: change.groupId })
      .where(and(where, ne(user.groupId, change.groupId))).returning({ uid: user.uid });
    const [saved] = await tx.select({ count: sql<number>`count(*)::int` }).from(user)
      .where(and(where, eq(user.groupId, change.groupId)));
    if (saved.count !== change.users.length) throw Error('用户分组回读不完整');
    return rows.length;
  }

  const relation = userLabelRelation;
  const scope = and(eq(relation.type, 0), eq(relation.relationId, 0), inArray(relation.uid, change.users));
  let changed = 0;
  if (change.remove.length) {
    const target = and(scope, inArray(relation.labelId, change.remove));
    const removed = await tx.delete(relation).where(target).returning({ id: relation.id });
    if ((await tx.select({ id: relation.id }).from(relation).where(target).limit(1)).length)
      throw Error('取消用户标签回读不完整');
    changed += removed.length;
  }
  if (change.add.length) {
    // The legacy table deliberately has no unique pair key. Keep historical
    // duplicates and add only missing pairs while the users remain locked.
    const [added] = await tx.execute(sql`WITH added AS (
      INSERT INTO user_label_relation (uid, type, relation_id, label_id)
      SELECT u.uid, 0, 0, t.id FROM unnest(ARRAY[${sql.join(change.users.map(uid => sql`${uid}`), sql`,`)}]::int[]) AS u(uid)
      CROSS JOIN unnest(ARRAY[${sql.join(change.add.map(label => sql`${label}`), sql`,`)}]::int[]) AS t(id)
      WHERE NOT EXISTS (SELECT 1 FROM user_label_relation r
        WHERE r.uid=u.uid AND r.type=0 AND r.relation_id=0 AND r.label_id=t.id)
      ORDER BY u.uid, t.id RETURNING 1
    ) SELECT count(*)::int AS count FROM added`);
    const [saved] = await tx.select({ count: sql<number>`count(distinct (${relation.uid},${relation.labelId}))::int` })
      .from(relation).where(and(scope, inArray(relation.labelId, change.add)));
    if (saved.count !== change.users.length * change.add.length) throw Error('设置用户标签回读不完整');
    changed += Number(added.count);
  }
  return changed;
}

type FormKind = 'group' | 'addLabels';

async function assignmentField(db: DbClient, kind: FormKind) {
  const group = kind === 'group';
  const rows = group
    ? await db.select({ value: userGroup.id, label: userGroup.groupName }).from(userGroup)
      .where(gt(userGroup.id, 0)).orderBy(asc(userGroup.id)).limit(5001)
    : await db.select({ value: userLabel.id, label: userLabel.name }).from(userLabel)
      .innerJoin(legacyCategory, eq(legacyCategory.id, userLabel.labelCate))
      .where(and(gt(userLabel.id, 0), visibleDirectoryLabels()))
      .orderBy(desc(legacyCategory.sort), asc(legacyCategory.id), desc(userLabel.sort), asc(userLabel.id)).limit(5001);
  if (rows.length > 5000) throw new ServiceUnavailableException('用户分组或标签超过选择器容量');
  if (!group && !rows.length) throw new NotFoundException('暂无可用用户标签');
  const title = group ? '用户分组' : '用户标签';
  const options = rows.map(({ value, label }) => ({ value, label: label?.trim() || title + ' #' + value }));
  if (group) options.unshift({ value: 0, label: '取消分组' });
  // The initial selection is deliberately invalid. Only an explicit 0 clears a group.
  return { type: 'select', field: group ? 'group_id' : 'label_ids', title, value: group ? '' : [],
    options, props: group ? { multiple: false } : { multiple: true, multipleLimit: 200 } };
}

export class AdminLegacyUserAssignmentService {
  constructor(private readonly container: Container, private readonly actor: AdminAuthorityActor) {}

  form(kind: FormKind, body: Body) {
    const keys = Object.keys(body);
    if (keys.length !== 1 || !['uid', 'uids'].includes(keys[0])) throw invalid();
    const users = ids(body[keys[0]], 500);
    if (!users.length) throw invalid();
    return adminReadSnapshot(this.container, async ({ db }) => {
      authorize(await loadAdminAuthorityReadActor(db, this.actor, 'user.manage'), kind);
      const found = await db.select({ uid: user.uid }).from(user)
        .where(and(inArray(user.uid, users), existingDirectoryUser()));
      if (found.length !== users.length) throw new NotFoundException('部分用户不存在');
      const field = await assignmentField(db, kind);
      await assertAdminLegacyProductReadDeadline(db, this.actor);
      return {
        title: kind === 'group' ? '设置用户分组' : '追加用户标签', method: 'PUT',
        action: kind === 'group' ? 'user/save_set_group' : 'user/save_set_label',
        rules: [{ type: 'hidden', field: 'uids', value: users }, field],
      };
    }).catch(adminAuthorityWriteError);
  }

  assign(kind: Assignment['kind'], uid: string | undefined, body: Body) {
    const change = parse(kind, uid, body);
    return withAdminAuthorityWriteTx(this.container, this.actor, 'user.manage', async (tx, live) => {
      authorize(live, kind);
      await lockTargets(tx, change);
      const changed = await apply(tx, change);
      if (changed) {
        const path = kind === 'group' ? 'save_set_group' : kind === 'labels' ? 'label/:uid' : 'save_set_label';
        const action = JSON.stringify({ users: change.users.length, changed, sha256: await outRequestHash(change) });
        const [audit] = await tx.insert(systemLog).values({ adminId: this.actor.id, type: 'user_assignment',
          path: '/adminapi/user/' + path, page: '用户管理', method: kind === 'labels' ? 'POST' : 'PUT',
          action, addTime: Math.floor(Date.now() / 1000) }).returning({ action: systemLog.action });
        if (audit?.action !== action) throw Error('用户分组或标签审计回执不完整');
      }
      authorize(await loadAdminAuthorityLiveActor(tx, this.actor, 'user.manage'), kind);
    });
  }
}
