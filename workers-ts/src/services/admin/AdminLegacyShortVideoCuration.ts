import { createHmac } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { SystemConfigDao } from '@/dao/system/SystemConfigDao';
import type { Container, DbClient } from '@/lib/di';
import { systemAttachment, systemConfig, userRelation, video, videoComment } from '@/models/schema';
import { publicProductPictures } from '@/services/activity/ProductAssetPolicy';
import { legacyConfigEnabledWithPresence } from '@/services/activity/ShortVideoService';
import { publicDiyPresentationVideos } from '@/services/content/DiyPresentationVideoPolicy';
import { parseCanonicalAttachmentId } from '@/services/system/AttachmentService';
import { normalizeConfigScalar } from '@/utils/config';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx, type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { shortVideoText } from './AdminShortVideoText';
import { hasAdminPermission } from './AdminPermissionService';

const grant = 'short_video_curate.manage';
const conflict = () => new HttpApiException('短视频状态或版本已变化', 409, 409);
export type VideoSwitch = 'recommend' | 'status';
export function canCurate(actor: AdminAuthorityLiveActor) {
  return actor.divisionId === 0 && (actor.level === 0 ||
    [grant, 'short_video.view', 'activity.manage'].every(key => hasAdminPermission(actor.keys, key)));
}

export async function videoEnabled(db: DbClient) {
  const config = await new SystemConfigDao(db).getValuesWithPresence(['video_func_status']);
  const setting = config.video_func_status;
  return legacyConfigEnabledWithPresence(setting) &&
    (!setting?.exists || ['1', 'true'].includes(normalizeConfigScalar(setting.value)));
}

function scope(id: number) {
  return and(eq(video.id, id), eq(video.type, 0), eq(video.relationId, 0), eq(video.isDel, 0),
    eq(video.isVerify, 1), inArray(video.isShow, [0, 1]), inArray(video.isRecommend, [0, 1]));
}

async function state(db: DbClient, id: number, lock: boolean) {
  const query = db.select({ id: video.id, show: video.isShow, recommend: video.isRecommend,
    image: video.image, clip: video.videoUrl, standalone: sql<boolean>`${video.productId} = ''`,
    revision: sql<string>`xmin::text`,
    guard: sql<string>`encode(sha256(convert_to((to_jsonb(${video}) - 'is_show' - 'is_recommend')::text,'UTF8')),'hex')`,
  }).from(video).where(scope(id));
  const [row] = await (lock ? query.for('update', { noWait: true }) : query);
  if (!row) throw new NotFoundException('未找到可操作的平台视频');
  return row;
}

type State = Awaited<ReturnType<typeof state>>;
function version(key: string, admin: number, row: State) {
  // A hidden version is only issued after a successful hide, never by a read.
  return createHmac('sha256', key).update('cinashop.admin-video.v1\0')
    .update(JSON.stringify([admin, row.id, row.revision, row.guard, row.show, row.recommend])).digest('hex');
}

export async function visibleVideoVersion(db: DbClient, id: number, admin: number, key: string) {
  const row = await state(db, id, false);
  if (row.show !== 1) throw conflict();
  return version(key, admin, row);
}

export async function checkMedia(tx: DbClient, row: Pick<State, 'image' | 'clip' | 'standalone'>, lock = true) {
  const ids = [row.image, row.clip].map(value => parseCanonicalAttachmentId(value));
  if (!row.standalone || ids.some((id, i) => !id || id > 2147483647 || [row.image, row.clip][i] !== '/api/assets/' + id))
    throw new ValidateException('仅支持平台本地素材且无商品关联的视频');
  const query = tx.select({ id: systemAttachment.attId, version: sql<string>`xmin::text` }).from(systemAttachment)
    .where(inArray(systemAttachment.attId, ids as number[])).orderBy(systemAttachment.attId);
  const media = await (lock ? query.for('share', { noWait: true }) : query);
  const [cover] = await publicProductPictures(tx, [{ image: row.image, type: 0, relationId: 0 }]);
  const [clip] = await publicDiyPresentationVideos(tx, [row.clip]);
  if (media.length !== 2 || cover !== row.image || clip !== row.clip) throw new ValidateException('短视频素材不可用');
  return media;
}

export function curateVideo(container: Container, actor: AdminAuthorityActor, key: string, kind: VideoSwitch,
  id: number, value: number, revision?: string) {
  if (!Number.isInteger(id) || id < 1 || id > 2147483647 || ![0, 1].includes(value)
    || !revision || !/^[a-f0-9]{64}$/u.test(revision)) throw new ValidateException('短视频操作参数或版本无效');
  return withAdminAuthorityWriteTx(container, actor, grant, async (tx, live) => {
    const denied = () => new AuthException('无权管理平台视频', ApiErrorCode.ERR_AUTH);
    if (!canCurate(live)) throw denied();
    await tx.select({ id: systemConfig.id }).from(systemConfig).where(and(eq(systemConfig.menuName, 'video_func_status'),
      eq(systemConfig.isStore, 0))).orderBy(systemConfig.id).for('share', { noWait: true });
    if (!await videoEnabled(tx)) throw new NotFoundException('短视频功能不可用');
    const before = await state(tx, id, true);
    const toggle = kind === 'status';
    if (revision !== version(key, actor.id, before) || (!toggle && before.show !== 1)) throw conflict();
    const previous = toggle ? before.show : before.recommend;
    if (toggle || value === 1) await checkMedia(tx, before);
    let result = before;
    if (previous !== value) {
      const changed = await tx.update(video).set(toggle ? { isShow: value } : { isRecommend: value })
        .where(and(scope(id), sql`xmin::text = ${before.revision}`)).returning({ id: video.id });
      if (changed.length !== 1 || changed[0].id !== id) throw conflict();
      await recordLegacyMutation(tx, { adminId: actor.id, path: '/adminapi/marketing/video/set_' + kind + '/:id/:' + kind,
        method: 'GET', type: 'video_' + kind, page: '短视频管理', action: JSON.stringify({ id, from: previous, to: value }) });
      result = await state(tx, id, true);
      if (result.guard !== before.guard || result.show !== (toggle ? value : before.show)
        || result.recommend !== (toggle ? before.recommend : value) || !await videoEnabled(tx)) throw conflict();
      if (toggle || value === 1) await checkMedia(tx, result);
    }
    if (!canCurate(await loadAdminAuthorityLiveActor(tx, actor, grant))) throw denied();
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return { id, is_show: result.show, is_recommend: result.recommend, revision: version(key, actor.id, result) };
  });
}

const takeDown = 'short_video_takedown.manage', remove = 'short_video_delete.manage';
const retirementGuard = sql<string>`encode(sha256(convert_to(
  (to_jsonb(${video})-'is_show'-'is_recommend'-'is_del')::text,'UTF8')),'hex')`;

async function removalState(tx: DbClient, id: number) {
  const [row] = await tx.select({ guard: retirementGuard, show: video.isShow, recommend: video.isRecommend,
    deleted: video.isDel, comments: video.commentNum, likes: video.likeNum, collections: video.collectNum,
    shares: video.shareNum, revision: sql<string>`xmin::text`,
  }).from(video).where(eq(video.id, id));
  if (!row) throw conflict();
  return row;
}

async function requireUnlinked(tx: DbClient, id: number, row: Awaited<ReturnType<typeof removalState>>) {
  if (row.comments || row.likes || row.collections || row.shares
    || (await tx.select({ id: videoComment.id }).from(videoComment).where(eq(videoComment.videoId, id)).limit(1)).length
    || (await tx.select({ id: userRelation.id }).from(userRelation)
      .where(and(eq(userRelation.category, 'video'), eq(userRelation.relationId, id))).limit(1)).length)
    throw new HttpApiException('视频仍有关联记录，请保留下架历史', 409, 409);
}

// This token cannot restore a forced takedown through the ordinary visibility switch.
function deletionVersion(key: string, actor: AdminAuthorityActor, id: number, row: Awaited<ReturnType<typeof removalState>>) {
  return createHmac('sha256', key).update(JSON.stringify(['video.takedown.delete.v1', actor.id, actor.authVersion,
    actor.expiresAt, id, row])).digest('hex');
}

export function removeVideo(container: Container, actor: AdminAuthorityActor, key: string, id: number,
  deletion: boolean, revision: unknown) {
  if (!Number.isInteger(id) || id < 1 || id > 2147483647 || typeof revision !== 'string' || !/^[a-f0-9]{64}$/u.test(revision))
    throw new ValidateException('短视频编号或版本无效');
  const required = deletion ? remove : takeDown;
  const authorize = (live: AdminAuthorityLiveActor) => {
    if (!canCurate(live)) throw new AuthException('无权管理平台视频', ApiErrorCode.ERR_AUTH);
  };
  return withAdminAuthorityWriteTx(container, actor, required, async (tx, live) => {
    authorize(live);
    await tx.execute(sql`LOCK TABLE ONLY public.system_config IN SHARE MODE NOWAIT`);
    if (!await videoEnabled(tx)) throw new NotFoundException('短视频功能不可用');
    // Storefront relation and comment creators also lock this video before insertion.
    const current = await state(tx, id, true);
    const before = await removalState(tx, id);
    if (before.show === 1) {
      if (version(key, actor.id, current) !== revision) throw conflict();
    } else if (!deletion || before.recommend !== 0 || deletionVersion(key, actor, id, before) !== revision) throw conflict();
    await checkMedia(tx, current);
    if (deletion) await requireUnlinked(tx, id, before);
    const updated = await tx.update(video).set({ isShow: 0, isRecommend: 0, ...(deletion ? { isDel: 1 } : {}) })
      .where(and(scope(id), sql`xmin::text=${before.revision}`)).returning({ id: video.id });
    if (updated.length !== 1 || updated[0].id !== id) throw conflict();
    await recordLegacyMutation(tx, { adminId: actor.id,
      path: '/adminapi/marketing/video/' + (deletion ? 'del' : 'take_down') + '/:id',
      type: deletion ? 'video_delete' : 'video_take_down', method: deletion ? 'DELETE' : 'GET',
      page: deletion ? '删除短视频' : '强制下架短视频',
      action: JSON.stringify({ id, show: before.show, recommend: before.recommend }) });
    const after = await removalState(tx, id);
    if (after.guard !== before.guard || after.show !== 0 || after.recommend !== 0 || after.deleted !== Number(deletion)
      || !await videoEnabled(tx)) throw conflict();
    if (deletion) await requireUnlinked(tx, id, after);
    const final = await loadAdminAuthorityLiveActor(tx, actor, required);
    authorize(final);
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return { id, is_show: 0, is_recommend: 0, is_del: after.deleted,
      ...(!deletion && (final.level === 0 || final.keys.has(remove)) ? { deletion_revision: deletionVersion(key, actor, id, after) } : {}) };
  });
}

const editGrant = 'short_video_edit.manage';
const invalidEdit = () => new ValidateException('请核对短视频描述、排序和版本');

function videoEdit(body: Record<string, unknown>) {
  const { revision, desc, sort } = body;
  if (typeof revision !== 'string' || !/^[0-9a-f]{64}$/u.test(revision)
    || Object.keys(body).some(key => !['revision', 'desc', 'sort'].includes(key))
    || (desc === undefined && sort === undefined)
    || (desc !== undefined && (typeof desc !== 'string' || desc !== desc.trim() || new TextEncoder().encode(desc).length > 4096
      || shortVideoText(desc) === null || /[\p{Cs}]/u.test(desc)))
    || (sort !== undefined && (typeof sort !== 'number' || !Number.isInteger(sort) || sort < 0 || sort > 2147483647))) throw invalidEdit();
  return { revision, desc, sort };
}
async function editableText(tx: DbClient, id: number) {
  const [row] = await tx.select({ sort: video.sort,
    desc: sql<string | null>`CASE WHEN octet_length(${video.desc})<=4096 THEN ${video.desc} END`,
    guard: sql<string>`encode(sha256(convert_to((to_jsonb(${video})-'desc'-'sort')::text,'UTF8')),'hex')`,
  }).from(video).where(and(scope(id), eq(video.isShow, 1)));
  if (!row || row.desc === null || shortVideoText(row.desc) === null) throw conflict();
  return { ...row, desc: row.desc };
}

export function saveVideo(container: Container, actor: AdminAuthorityActor, key: string, id: number, body: Record<string, unknown>) {
  const input = videoEdit(body);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) throw invalidEdit();
  return withAdminAuthorityWriteTx(container, actor, editGrant, async (tx, live) => {
    const denied = () => new AuthException('无权编辑平台视频', ApiErrorCode.ERR_AUTH);
    if (!canCurate(live)) throw denied();
    await tx.execute(sql`LOCK TABLE ONLY public.system_config IN SHARE MODE NOWAIT`);
    if (!await videoEnabled(tx)) throw new NotFoundException('短视频功能不可用');
    const before = await state(tx, id, true);
    if (!before.show || input.revision !== version(key, actor.id, before)) throw conflict();
    await checkMedia(tx, before);
    // Never replace a filtered description with the redacted empty string from the report.
    const prior = await editableText(tx, id);
    const desc = input.desc ?? prior.desc, sort = input.sort ?? prior.sort;
    const changed = desc !== prior.desc || sort !== prior.sort;
    let after = before;
    if (changed) {
      const saved = await tx.update(video).set({ desc, sort })
        .where(and(scope(id), eq(video.isShow, 1), sql`xmin::text=${before.revision}`)).returning({ id: video.id });
      if (saved.length !== 1 || saved[0].id !== id) throw conflict();
      await recordLegacyMutation(tx, { adminId: actor.id, path: '/adminapi/marketing/video/save/:id', type: 'video_edit',
        method: 'POST', page: '编辑短视频描述与排序',
        action: JSON.stringify({ id, desc: desc !== prior.desc, sort: sort !== prior.sort }) });
      const result = await editableText(tx, id);
      if (result.desc !== desc || result.sort !== sort || result.guard !== prior.guard || !await videoEnabled(tx)) throw conflict();
      after = await state(tx, id, true);
      await checkMedia(tx, after);
    }
    if (!canCurate(await loadAdminAuthorityLiveActor(tx, actor, editGrant))) throw denied();
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return { id, changed, revision: version(key, actor.id, after) };
  });
}
