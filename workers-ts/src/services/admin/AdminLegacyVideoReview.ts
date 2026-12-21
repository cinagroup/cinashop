import { createHmac } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { systemConfig, userRelation, video, videoComment } from '@/models/schema';
import { signAttachmentReferences } from '@/services/system/AttachmentService';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { canCurate, checkMedia, videoEnabled } from './AdminLegacyShortVideoCuration';
import { adminReadSnapshot } from './AdminReadSnapshot';
import { shortVideoText } from './AdminShortVideoText';

const grant = 'short_video_review.manage';
const missing = () => new NotFoundException('没有可审核的平台视频');
const conflict = () => new HttpApiException('视频或素材已变化，请重新审核', 409, 409);
function authorize(live: AdminAuthorityLiveActor) {
  if (!canCurate(live) || (live.level !== 0 && !live.keys.has(grant)))
    throw new AuthException('无权审核平台视频', ApiErrorCode.ERR_AUTH);
}

// Only a hidden standalone platform draft without interactions can acquire an approval.
// Keep all public and recommendation switches off throughout the transition.
function scope(id: number, verified: 0 | 1) {
  return and(eq(video.id, id), eq(video.type, 0), eq(video.relationId, 0), eq(video.productId, ''),
    eq(video.isVerify, verified), eq(video.isDel, 0), eq(video.isShow, 0), eq(video.isRecommend, 0),
    eq(video.playNum, 0), eq(video.shareNum, 0), eq(video.commentNum, 0), eq(video.collectNum, 0), eq(video.likeNum, 0),
    sql`octet_length(${video.desc}) BETWEEN 1 AND 4096`,
    sql`NOT EXISTS (SELECT 1 FROM ${videoComment} c WHERE c.video_id=${video.id})`,
    sql`NOT EXISTS (SELECT 1 FROM ${userRelation} r WHERE r.category='video' AND r.relation_id=${video.id})`);
}

async function reviewState(tx: DbClient, id: number, lock: boolean, verified: 0 | 1 = 0) {
  if (!await videoEnabled(tx)) throw missing();
  const query = tx.select({ id: video.id, desc: video.desc, image: video.image, clip: video.videoUrl,
    version: sql<string>`xmin::text`,
    guard: sql<string>`encode(sha256(convert_to((to_jsonb(${video})-'is_verify')::text,'UTF8')),'hex')`,
  }).from(video).where(scope(id, verified));
  const [row] = await (lock ? query.for('update', { noWait: true }) : query);
  if (!row || !row.desc.trim() || !shortVideoText(row.desc)) throw missing();
  const media = await checkMedia(tx, { ...row, standalone: true }, lock);
  return { ...row, media };
}
function proof(actor: AdminAuthorityActor, key: string, row: Awaited<ReturnType<typeof reviewState>>) {
  return createHmac('sha256', key).update(JSON.stringify(['video.review.v1', actor.id, actor.authVersion,
    actor.expiresAt, row])).digest('hex');
}

export async function previewVideoReview(container: Container, actor: AdminAuthorityActor, key: string, id: number) {
  const row = await adminReadSnapshot(container, async ({ db }) => {
    authorize(await loadAdminAuthorityReadActor(db, actor, grant));
    const current = await reviewState(db, id, false);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return current;
  });
  const [image, video_url] = await signAttachmentReferences(key, [row.image, row.clip]);
  if (!image || !video_url) throw missing();
  return { id, desc: row.desc, image, video_url, is_verify: 0, is_show: 0, is_recommend: 0,
    revision: proof(actor, key, row), action: 'marketing/video/verify/' + id + '/1', method: 'GET' };
}

export function approveVideo(container: Container, actor: AdminAuthorityActor, key: string, id: number,
  revision: string | undefined) {
  if (!revision || !/^[a-f0-9]{64}$/u.test(revision)) throw new ValidateException('请先预览待审核视频');
  return withAdminAuthorityWriteTx(container, actor, grant, async (tx, live) => {
    authorize(live);
    await tx.select({ id: systemConfig.id }).from(systemConfig).where(and(eq(systemConfig.menuName, 'video_func_status'),
      eq(systemConfig.isStore, 0))).orderBy(systemConfig.id).for('share', { noWait: true });
    const before = await reviewState(tx, id, true);
    if (proof(actor, key, before) !== revision) throw conflict();
    const updated = await tx.update(video).set({ isVerify: 1 })
      .where(and(scope(id, 0), sql`xmin::text=${before.version}`)).returning({ id: video.id });
    if (updated.length !== 1 || updated[0].id !== id) throw conflict();
    await recordLegacyMutation(tx, { adminId: actor.id, type: 'video_review', page: '短视频审核', method: 'GET',
      path: '/adminapi/marketing/video/verify/:id/:verify', action: JSON.stringify({ id, from: 0, to: 1 }) });
    const after = await reviewState(tx, id, true, 1);
    if (after.guard !== before.guard || JSON.stringify(after.media) !== JSON.stringify(before.media)) throw conflict();
    authorize(await loadAdminAuthorityLiveActor(tx, actor, grant));
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return { id, is_verify: 1, is_show: 0, is_recommend: 0 };
  });
}
