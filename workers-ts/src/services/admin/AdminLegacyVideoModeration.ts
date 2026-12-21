import { createHmac } from 'node:crypto';
import { and, eq, gt, inArray, or, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { systemConfig, video, videoComment as comment } from '@/models/schema';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx, type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { authoredVideoComment } from './AdminLegacyVideoComment';
import { videoEnabled } from './AdminLegacyShortVideoCuration';
import { hasAdminPermission } from './AdminPermissionService';

const grant = 'short_video_moderate.manage';
const conflict = () => new HttpApiException('视频评论、回复或计数已变化', 409, 409);
const missing = () => new NotFoundException('未找到可操作的平台评论');
const denied = () => new AuthException('无权管理平台短视频评论', ApiErrorCode.ERR_AUTH);

export function canModerateVideo(live: AdminAuthorityLiveActor) {
  return live.divisionId === 0 && (live.level === 0 ||
    [grant, 'activity.manage', 'short_video.view', 'short_video_comment.view'].every(key => hasAdminPermission(live.keys, key)));
}

const projection = {
  id: comment.id, videoId: comment.videoId, pid: comment.pid, deleted: comment.isDel,
  revision: sql<string>`xmin::text`,
  guard: sql<string>`encode(sha256(convert_to((to_jsonb(${comment}) - 'is_del')::text,'UTF8')),'hex')`,
};
const eligible = and(eq(comment.type, 0), eq(comment.relationId, 0), or(gt(comment.uid, 0), authoredVideoComment),
  sql`((${comment.pid} = 0 and ${comment.isReply} = 0) or (${comment.pid} > 0 and ${comment.isReply} = 1))`);

function version(key: string, actor: AdminAuthorityActor, row: {
  id: number; videoId: number; pid: number; guard: string; revision: string;
}) {
  return createHmac('sha256', key).update('cinashop.admin-video-comment.v1\0').update(JSON.stringify([
    actor.id, actor.authVersion, actor.expiresAt, row.id, row.videoId, row.pid, row.revision, row.guard,
  ])).digest('hex');
}

// Only issue a proof for text that was actually presented to the moderator.
// No raw identity, location, row digest or transaction id goes to the client.
export async function addCommentRevisions(db: DbClient, key: string, actor: AdminAuthorityActor,
  rows: Array<{ id: number; content: string; content_hidden: boolean; reply_count: number }>) {
  const ids = rows.filter(row => !row.content_hidden && row.content.trim() && row.reply_count === 0).map(row => row.id);
  if (!ids.length) return;
  const candidates = await db.select(projection).from(comment).where(and(eligible, eq(comment.isDel, 0),
    inArray(comment.id, ids), sql`exists(select 1 from public.video v where v.id=${comment.videoId} and v.product_id='')`));
  const byId = new Map(candidates.map(row => [row.id, version(key, actor, row)]));
  for (const row of rows) {
    const revision = byId.get(row.id);
    if (revision) Object.assign(row, { revision });
  }
}

async function clipState(tx: DbClient, videoId: number) {
  const [row] = await tx.select({ total: video.commentNum,
    guard: sql<string>`encode(sha256(convert_to((to_jsonb(${video}) - 'comment_num')::text,'UTF8')),'hex')`,
  }).from(video).where(and(eq(video.id, videoId), eq(video.type, 0), eq(video.relationId, 0), eq(video.isShow, 1),
    eq(video.isDel, 0), eq(video.isVerify, 1), eq(video.productId, ''))).for('update', { noWait: true });
  if (!row) throw missing();
  return row;
}

async function checkThread(tx: DbClient, videoId: number, id: number, pid: number, total: number) {
  if (pid) {
    const [parent] = await tx.select({ id: comment.id }).from(comment)
      .where(and(eligible, eq(comment.id, pid), eq(comment.videoId, videoId), eq(comment.pid, 0), eq(comment.isDel, 0)))
      .for('share', { noWait: true });
    if (!parent) throw missing();
  }
  // Do not trust the filtered reply count from the public list. An anomalous
  // live child, even outside this video's scope, must never be orphaned.
  const [child] = await tx.select({ id: comment.id }).from(comment).where(and(eq(comment.pid, id), eq(comment.isDel, 0))).limit(1);
  if (child) throw conflict();
  const [counts] = await tx.select({ count: sql<string>`count(*)::text`,
    mixed: sql<boolean>`coalesce(bool_or(${comment.type} <> 0 or ${comment.relationId} <> 0),false)` })
    .from(comment).where(and(eq(comment.videoId, videoId), eq(comment.isDel, 0)));
  if (counts.mixed || counts.count !== String(total)) throw conflict();
}

export async function removeVideoComment(container: Container, actor: AdminAuthorityActor, key: string, id: number,
  body: Record<string, unknown>) {
  const { video_id: videoId, revision } = body;
  if (Object.keys(body).length !== 2 || !Number.isInteger(id) || id < 1 || id > 2147483647
      || typeof videoId !== 'number' || !Number.isInteger(videoId) || videoId < 1 || videoId > 2147483647
      || typeof revision !== 'string' || !/^[a-f0-9]{64}$/u.test(revision))
    throw new ValidateException('请确认视频编号和评论版本');
  return withAdminAuthorityWriteTx(container, actor, grant, async (tx, live) => {
    if (!canModerateVideo(live)) throw denied();
    await tx.select({ id: systemConfig.id }).from(systemConfig).where(and(eq(systemConfig.menuName, 'video_func_status'),
      eq(systemConfig.isStore, 0))).orderBy(systemConfig.id).for('share', { noWait: true });
    if (!await videoEnabled(tx)) throw missing();
    // ShortVideoService.saveComment locks this same video before attaching a
    // reply. Never wait on the reverse comment -> video order of user deletion.
    const before = await clipState(tx, videoId);
    const target = and(eligible, eq(comment.id, id), eq(comment.videoId, videoId));
    const [row] = await tx.select(projection).from(comment).where(and(target, eq(comment.isDel, 0)))
      .for('update', { noWait: true });
    if (!row) throw missing();
    if (revision !== version(key, actor, row) || before.total <= 0) throw conflict();
    await checkThread(tx, videoId, id, row.pid, before.total);
    const updated = await tx.update(comment).set({ isDel: 1 }).where(and(target, eq(comment.isDel, 0),
      sql`xmin::text=${row.revision}`)).returning({ id: comment.id });
    if (updated.length !== 1 || updated[0].id !== id) throw conflict();
    const counts = await tx.update(video).set({ commentNum: before.total - 1 })
      .where(and(eq(video.id, videoId), eq(video.commentNum, before.total))).returning({ id: video.id });
    if (counts.length !== 1 || counts[0].id !== videoId) throw conflict();
    await recordLegacyMutation(tx, { adminId: actor.id, path: '/adminapi/marketing/video/comment/:id', method: 'DELETE',
      type: 'video_comment_delete', page: '短视频评论', action: JSON.stringify({ id, video_id: videoId, pid: row.pid }) });
    const after = await clipState(tx, videoId);
    const [saved] = await tx.select(projection).from(comment).where(target);
    if (after.total !== before.total - 1 || after.guard !== before.guard || !saved || saved.deleted !== 1
      || saved.guard !== row.guard || !await videoEnabled(tx)) throw conflict();
    await checkThread(tx, videoId, id, row.pid, after.total);
    if (!canModerateVideo(await loadAdminAuthorityLiveActor(tx, actor, grant))) throw denied();
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return { id, video_id: videoId, pid: row.pid, comment_num: after.total };
  });
}
