import { createHmac } from 'node:crypto';
import { and, eq, isNull, ne, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { legacyCategory as category, workChannelCode as code, workClientFollow, workClientFollowCurrent } from '@/models/schema';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { historyLabel } from './AdminLegacyWorkHistoryRead';
import { hasAdminPermission } from './AdminPermissionService';

const conflict = () => new HttpApiException('渠道码已变化或存在关联，请刷新后核对', 409, 409);
const missing = () => new NotFoundException('企微渠道码不存在');
function authorize(live: AdminAuthorityLiveActor) {
  if (live.divisionId || (live.level !== 0 && (!hasAdminPermission(live.keys, 'enterprise_wechat.manage')
    || !hasAdminPermission(live.keys, 'work_history.view'))))
    throw new AuthException('无权管理平台历史渠道码', ApiErrorCode.ERR_AUTH);
}

export const channelVersion = {
  channelVersion: sql<string>`work_channel_code.xmin::text`,
  categoryVersion: sql<string>`category.xmin::text`,
};
export function channelTag(key: string, actor: AdminAuthorityActor, id: number, row: { channelVersion: string; categoryVersion: string }) {
  return createHmac('sha256', key).update(JSON.stringify(['work.channel.v1', actor.id, actor.authVersion, actor.expiresAt,
    id, row.channelVersion, row.categoryVersion])).digest('hex');
}

async function noLinks(tx: DbClient, id: number) {
  const state = 'channelCode-' + id;
  if ((await tx.select({ state: workClientFollow.state }).from(workClientFollow).where(eq(workClientFollow.state, state)).limit(1)).length ||
    (await tx.select({ state: workClientFollowCurrent.state }).from(workClientFollowCurrent)
      .where(eq(workClientFollowCurrent.state, state)).limit(1)).length) throw conflict();
}

export function channelName(body: Record<string, unknown>) {
  const { name } = body;
  if (Object.keys(body).length !== 1 || typeof name !== 'string' || !name || name.length > 50 || name !== historyLabel(name))
    throw new ValidateException('只接受非空的本地渠道名称');
  return name;
}

export function writeChannel(container: Container, actor: AdminAuthorityActor, key: string, id: number, revision: string,
  name: string | null) {
  const archive = name === null, grant = archive ? 'work_channel_archive.manage' : 'work_channel_name.manage';
  return withAdminAuthorityWriteTx(container, actor, grant, async (tx, live) => {
    authorize(live);
    await tx.execute(sql`LOCK TABLE public.work_channel_code IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
    const [item] = await tx.select({ row: code, ...channelVersion }).from(code)
      .innerJoin(category, and(eq(category.id, code.cateId), eq(category.group, 4), eq(category.type, 0),
        eq(category.ownerId, 0), eq(category.relationId, 0), eq(category.pid, 0)))
      .where(and(eq(code.id, id), isNull(code.deleteTime))).for('update', { noWait: true });
    if (!item || item.row.cateId < 1) throw missing();
    const { row } = item;
    if (revision !== channelTag(key, actor, id, item) || ![0, 1].includes(row.status) || ![0, 1].includes(row.type)
      || row.createTime < 0 || row.updateTime < 0 || row.clientNum < 0) throw conflict();
    const now = Math.floor(Date.now() / 1000);
    if (Math.max(row.createTime, row.updateTime) > now) throw conflict();
    const unique = async () => {
      if (name !== null && (await tx.select({ id: code.id }).from(code)
        .where(and(ne(code.id, id), eq(code.name, name), isNull(code.deleteTime))).limit(1)).length) throw conflict();
    };
    if (archive) {
      // This endpoint only retires unused local headers. No remote delete,
      // rotation or member assignment can be inferred from the historical row.
      if (row.status || row.type || row.clientNum || row.configId || row.qrcodeUrl || row.userids || row.reserveUserid
        || row.addUpperLimit || row.welcomeType || row.welcomeWords || row.labelId) throw conflict();
      await tx.execute(sql`LOCK TABLE public.work_client_follow, public.work_client_follow_current IN SHARE MODE NOWAIT`);
      await noLinks(tx, id);
    } else await unique();
    const changed = archive || name !== row.name;
    if (changed) {
      const patch = name === null ? { deleteTime: now, updateTime: now } : { name, updateTime: now };
      const updated = await tx.update(code).set(patch).where(and(eq(code.id, id), isNull(code.deleteTime))).returning({ id: code.id });
      if (updated.length !== 1 || updated[0].id !== id) throw conflict();
      await recordLegacyMutation(tx, { adminId: actor.id, type: 'work_channel', path: '/work/channel/code/' + id,
        method: archive ? 'DELETE' : 'PUT', page: '企微渠道码', action: (archive ? 'archive:' : 'rename:') + id });
      const [after] = await tx.select().from(code).where(eq(code.id, id));
      const expected = { ...row, ...patch };
      const [parent] = await tx.select({ version: channelVersion.categoryVersion }).from(category).where(eq(category.id, row.cateId));
      if (!after || parent?.version !== item.categoryVersion
        || (Object.keys(row) as (keyof typeof row)[]).some(field => after[field] !== expected[field])) throw conflict();
      if (archive) await noLinks(tx, id);
      else await unique();
    }
    authorize(await loadAdminAuthorityLiveActor(tx, actor, grant));
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return { id, changed, archived: archive, remote_modified: false };
  });
}
