import { createHmac } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { legacyCategory, user, userGroup, userLabel, userLabelRelation as relation } from '@/models/schema';
import { outRequestHash } from '@/services/out/OutIdempotency';
import { applyMobileUserState } from '@/services/user/MobileUserManagementCore';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { grantCoupon } from './AdminLegacyCouponGrant';
import { giveMembershipDuration } from './AdminLegacyMembershipDuration';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { AdminLegacyUserLevelGrantService } from './AdminLegacyUserLevelGrantService';
import { existingDirectoryUser, visibleDirectoryLabels } from './AdminLegacyUserReadService';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

const permission = 'user_batch.manage';
const invalid = () => new ValidateException('请明确选择用户、操作类型和本次提交字段');
const conflict = () => new HttpApiException('用户或分组标签已变化，请重新预览', 409, 409);
const positive = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0 && v <= 2147483647;
function ids(value: unknown) {
  if (!Array.isArray(value) || !value.length || value.length > 100 || !value.every(positive)
    || new Set(value).size !== value.length) throw invalid();
  return [...value].sort((a, b) => a - b);
}
type Replacement = { type: 4; uids: number[]; groupId: number } | { type: 5; uids: number[]; labelIds: number[] };
function authorize(live: AdminAuthorityLiveActor, input: Replacement) {
  if (live.divisionId || (live.level && (!hasAdminPermission(live.keys, 'user.manage')
    || (input.type === 5 && !hasAdminPermission(live.keys, 'label.manage')))))
    throw new AuthException('无权批量更改用户分组或标签', ApiErrorCode.ERR_AUTH);
}

async function state(tx: DbClient, input: Replacement, lock: boolean) {
  const query = tx.select({ uid: user.uid, groupId: user.groupId, revision: sql<string>`xmin::text`,
    fixed: sql<string>`encode(sha256(convert_to((to_jsonb(${user})-'group_id')::text,'UTF8')),'hex')`,
  }).from(user).where(and(inArray(user.uid, input.uids), existingDirectoryUser(), eq(user.status, 1),
    eq(user.adminid, 0), eq(user.partnerId, 0), eq(user.divisionType, 0), eq(user.divisionStatus, 0),
    eq(user.divisionId, 0), eq(user.agentId, 0), eq(user.staffId, 0))).orderBy(user.uid);
  const users = await (lock ? query.for('update', { noWait: true }) : query);
  if (users.length !== input.uids.length) throw new NotFoundException('部分平台用户不存在或不可用');
  const links = await tx.select().from(relation).where(inArray(relation.uid, input.uids)).orderBy(relation.id).limit(10001);
  if (links.length > 10000) throw conflict();
  const external = links.filter(row => input.type === 4 || row.type !== 0 || row.relationId !== 0);
  const labels = new Map<number, number[]>(input.uids.map(uid => [uid, []]));
  if (input.type === 5) {
    for (const row of links) {
      if (row.type !== 0 || row.relationId !== 0) continue;
      const selected = labels.get(row.uid)!;
      if (!positive(row.labelId) || selected.includes(row.labelId) || selected.length >= 100) throw conflict();
      selected.push(row.labelId);
    }
  }
  const current = users.map(row => ({ uid: row.uid, values: input.type === 4 ? [row.groupId]
    : labels.get(row.uid)!.sort((a, b) => a - b) }));
  const target = input.type === 4 ? [input.groupId] : input.labelIds;
  const relevant = [...new Set([...target, ...current.flatMap(row => row.values.filter(Boolean))])].sort((a, b) => a - b);
  if (relevant.length > 500 || relevant.some(id => !positive(id))) throw conflict();
  const groups = tx.select({ id: userGroup.id, name: userGroup.groupName, version: sql<string>`xmin::text` })
    .from(userGroup).where(inArray(userGroup.id, relevant)).orderBy(userGroup.id);
  const tags = tx.select({ id: userLabel.id, name: userLabel.name, category: userLabel.labelCate,
    version: sql<string>`${userLabel}.xmin::text || '.' || ${legacyCategory}.xmin::text` })
    .from(userLabel).innerJoin(legacyCategory, eq(legacyCategory.id, userLabel.labelCate))
    .where(and(visibleDirectoryLabels(), inArray(userLabel.id, relevant))).orderBy(userLabel.id);
  const catalog = input.type === 4 ? await (lock ? groups.for('share', { noWait: true }) : groups)
    : await (lock ? tags.for('share', { noWait: true }) : tags);
  if (catalog.length !== relevant.length || catalog.some(row => !row.name.trim() || /[<>\p{Cc}\p{Cf}]/u.test(row.name)))
    throw new NotFoundException('现有或目标分组标签不可用');
  const changed = current.filter(row => row.values.join() !== target.join()).map(row => row.uid);
  return { users, links, external, current, target, changed, catalog };
}

type State = Awaited<ReturnType<typeof state>>;
function version(actor: AdminAuthorityActor, key: string, input: Replacement, snapshot: State) {
  return createHmac('sha256', key).update(JSON.stringify(['admin.user.batch.v1', actor.id, actor.authVersion,
    actor.expiresAt, input, snapshot.users, snapshot.links, snapshot.catalog])).digest('hex');
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
function verify(input: Replacement, before: State, after: State) {
  if (after.changed.length || !same(before.external, after.external) ||
    !same(before.catalog.filter(row => before.target.includes(row.id)), after.catalog)) throw conflict();
  for (const [i, row] of after.users.entries()) {
    const prior = before.users[i];
    if (row.uid !== prior.uid || row.fixed !== prior.fixed || row.groupId !== (input.type === 4 ? input.groupId : prior.groupId))
      throw conflict();
  }
  if (input.type === 5) {
    const untouched = (row: State['links'][number]) => !before.changed.includes(row.uid);
    if (!same(before.links.filter(untouched), after.links.filter(untouched))) throw conflict();
  }
}

async function replace(container: Container, actor: AdminAuthorityActor, key: string, input: Replacement,
  body: Record<string, unknown>) {
  const { mode, revision } = body;
  const allowed = [input.type === 4 ? 'group_id' : 'label_id', 'mode', ...(mode === 'commit' ? ['revision', 'confirm_replace'] : [])];
  if (Object.keys(body).length !== allowed.length || !allowed.every(k => Object.hasOwn(body, k))) throw invalid();
  if (mode === 'preview') {
    return adminReadSnapshot(container, async ({ db }) => {
      authorize(await loadAdminAuthorityReadActor(db, actor, permission), input);
      const snapshot = await state(db, input, false);
      await assertAdminLegacyProductReadDeadline(db, actor);
      return { mode, type: input.type, revision: version(actor, key, input, snapshot), selected: input.uids.length,
        changed: snapshot.changed.length, current: snapshot.current, replace_with: snapshot.target,
        options: snapshot.catalog.map(row => ({ id: row.id, name: row.name })) };
    });
  }
  if (mode !== 'commit' || body.confirm_replace !== true || typeof revision !== 'string' || !/^[a-f0-9]{64}$/u.test(revision))
    throw invalid();
  return withAdminAuthorityWriteTx(container, actor, permission, async (tx, live) => {
    authorize(live, input);
    // No unique constraint exists on user/label pairs. Prevent concurrent inserts during replacement.
    if (input.type === 5) await tx.execute(sql`LOCK TABLE ONLY public.user_label_relation IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
    const before = await state(tx, input, true);
    if (version(actor, key, input, before) !== revision) throw conflict();
    if (before.changed.length) {
      const expected = input.type === 4 ? 'group_replace' : 'label_replace';
      const result = await applyMobileUserState(tx, input, async event => {
        if (event.operation !== expected || !same(input.uids, event.uids)) throw conflict();
        await recordLegacyMutation(tx, { adminId: actor.id, type: 'user_batch_replace', path: '/user/batch_process',
          method: 'POST', page: '平台用户分组和标签', action: [expected, input.uids.length, before.changed.length,
            await outRequestHash([input, revision])].join(':') });
      }, { catalogLocked: true, semanticNoop: true });
      if (result.changed !== before.changed.length) throw conflict();
      verify(input, before, await state(tx, input, false));
    }
    authorize(await loadAdminAuthorityLiveActor(tx, actor, permission), input);
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return { mode, type: input.type, selected: input.uids.length, changed: before.changed.length };
  });
}

export async function processUserBatch(container: Container, actor: AdminAuthorityActor, key: string, value: Record<string, unknown>) {
  const { uid, type, ...body } = value;
  const uids = ids(uid);
  if ((type === 1 || type === 2) && uids.length !== 1) throw invalid();
  switch (type) {
    case 1:
      await new AdminLegacyUserLevelGrantService(container, actor, key).save(String(uids[0]), body, 'batch');
      return { type, changed: 1 };
    case 2: {
      const { days_status, ...gift } = body;
      if (days_status !== 1) throw invalid();
      return { type, ...await giveMembershipDuration(container, actor, key, uids[0], gift, 'batch') };
    }
    case 3:
      return { type, ...await grantCoupon(container, actor, key, { ...body, uid: uids }, 'batch') };
    case 4:
      if (!positive(body.group_id)) throw invalid();
      return replace(container, actor, key, { type, uids, groupId: body.group_id }, body);
    case 5:
      return replace(container, actor, key, { type, uids, labelIds: ids(body.label_id) }, body);
    default: throw invalid();
  }
}
