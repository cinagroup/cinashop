import { createHmac } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { SystemConfigDao } from '@/dao/system/SystemConfigDao';
import type { Container, DbClient } from '@/lib/di';
import { systemAttachment, systemConfig, video } from '@/models/schema';
import { publicProductPictures } from '@/services/activity/ProductAssetPolicy';
import { legacyConfigEnabledWithPresence } from '@/services/activity/ShortVideoService';
import { publicDiyPresentationVideos } from '@/services/content/DiyPresentationVideoPolicy';
import { parseCanonicalAttachmentId } from '@/services/system/AttachmentService';
import { normalizeConfigScalar } from '@/utils/config';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx, type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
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

async function checkMedia(tx: DbClient, row: State) {
  const ids = [row.image, row.clip].map(value => parseCanonicalAttachmentId(value));
  if (!row.standalone || ids.some((id, i) => !id || id > 2147483647 || [row.image, row.clip][i] !== '/api/assets/' + id))
    throw new ValidateException('仅支持平台本地素材且无商品关联的视频');
  await tx.select({ id: systemAttachment.attId }).from(systemAttachment)
    .where(inArray(systemAttachment.attId, ids as number[])).orderBy(systemAttachment.attId).for('share', { noWait: true });
  const [cover] = await publicProductPictures(tx, [{ image: row.image, type: 0, relationId: 0 }]);
  const [clip] = await publicDiyPresentationVideos(tx, [row.clip]);
  if (cover !== row.image || clip !== row.clip) throw new ValidateException('短视频素材不可用');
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
