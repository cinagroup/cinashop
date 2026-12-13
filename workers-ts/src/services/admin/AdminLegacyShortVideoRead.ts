import { and, desc, eq, gt, inArray, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { storeProduct as product, video, videoComment } from '@/models/schema';
import { publicProductPictures } from '@/services/activity/ProductAssetPolicy';
import { legacyVideoProductIds } from '@/services/activity/ShortVideoService';
import { publicDiyPresentationVideos } from '@/services/content/DiyPresentationVideoPolicy';
import { parseCanonicalAttachmentId, signAttachmentReferences } from '@/services/system/AttachmentService';
import { addCommentRevisions, canModerateVideo } from './AdminLegacyVideoModeration';
import { canCurate, videoEnabled, visibleVideoVersion } from './AdminLegacyShortVideoCuration';
import { ApiErrorCode, AuthException, NotFoundException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

export type VideoReport = 'list' | 'info' | 'comments' | 'replies';
const invalid = () => new ValidateException('短视频查询参数无效');
const missing = () => new NotFoundException('未找到可查看的短视频或评论');
function id(value: string | null | undefined, max = 2147483647) {
  if (!value || !/^[1-9][0-9]{0,9}$/u.test(value) || Number(value) > max) throw invalid();
  return Number(value);
}
function parse(kind: VideoReport, params: URLSearchParams, pathId?: string) {
  const discussion = kind === 'comments' || kind === 'replies';
  const allowed = kind === 'info' ? [] : ['page', 'limit', discussion ? 'video_id' : 'order_type'];
  for (const key of params.keys()) if (!allowed.includes(key) || params.getAll(key).length !== 1) throw invalid();
  const mode = params.get('order_type') ?? '0';
  if (!/^[012]$/u.test(mode)) throw invalid();
  const cap = discussion ? 20 : 10;
  const page = id(params.get('page') ?? '1', 10001), limit = id(params.get('limit') ?? String(cap), cap);
  const offset = (page - 1) * limit;
  if (offset > 10000) throw invalid();
  const videoId = kind === 'info' ? id(pathId) : kind === 'comments' || params.has('video_id') ? id(params.get('video_id')) : 0;
  return { kind, discussion, videoId, parent: kind === 'replies' ? id(pathId) : 0, mode, page, limit, offset };
}
type Query = ReturnType<typeof parse>;

// Do not infer rights to a merchant, a draft or an unreviewed clip. These
// reads never use the storefront play recorder or its random recommendation.
const visible = and(gt(video.id, 0), eq(video.type, 0), eq(video.relationId, 0),
  eq(video.isShow, 1), eq(video.isDel, 0), eq(video.isVerify, 1));
const comments = and(gt(videoComment.id, 0), eq(videoComment.type, 0), eq(videoComment.relationId, 0), eq(videoComment.isDel, 0));
// The source is free text. These checks suppress common contact patterns,
// not a guarantee that an author never included personal information.
function text(value: string | null) {
  if (value === null) return null;
  const check = value.normalize('NFKC');
  if (/[<>@\p{Cc}\p{Cf}]|\/\/|www\.|(?:联系电话|手机号?|电话|微信|邮箱|加我|地址|微[信号]|\b(?:qq|vx|wechat|tel|email)\b)/iu.test(check)
      || (check.match(/[\p{Nd}零〇一二三四五六七八九幺]/gu)?.length ?? 0) >= 7) return null;
  return value;
}
const timestamp = (epoch: number) => epoch > 0 ? new Date((epoch + 28800) * 1000).toISOString().slice(0, 19).replace('T', ' ') : '';

async function discussion(db: DbClient, q: Query) {
  let videoId = q.videoId, root = 0;
  if (q.parent) {
    const [parent] = await db.select({ pid: videoComment.pid, videoId: videoComment.videoId }).from(videoComment)
      .where(and(comments, eq(videoComment.id, q.parent)));
    if (!parent || parent.pid < 0 || (videoId && parent.videoId !== videoId)) throw missing();
    videoId = parent.videoId;
    root = parent.pid || q.parent;
    if (parent.pid) {
      const [owner] = await db.select({ id: videoComment.id }).from(videoComment).where(and(comments,
        eq(videoComment.videoId, videoId), eq(videoComment.id, root), eq(videoComment.pid, 0)));
      if (!owner) throw missing();
    }
  }
  const [scope] = await db.select({ id: video.id }).from(video).where(and(visible, eq(video.id, videoId)));
  if (!scope) throw missing();
  const where = and(comments, eq(videoComment.videoId, scope.id), eq(videoComment.pid, root));
  const [total] = await db.select({ count: sql<number>`count(*)::int` }).from(videoComment).where(where);
  const rows = await db.select({ id: videoComment.id, pid: videoComment.pid, video_id: videoComment.videoId,
    content: sql<string | null>`case when octet_length(${videoComment.content})<=4096 then ${videoComment.content} end`,
    like_num: videoComment.likeNum, add_time: videoComment.addTime,
  }).from(videoComment).where(where).orderBy(desc(videoComment.id)).limit(q.limit).offset(q.offset);
  const counts = !root && rows.length ? await db.select({ pid: videoComment.pid, n: sql<number>`count(*)::int` }).from(videoComment)
    .where(and(comments, eq(videoComment.videoId, scope.id), inArray(videoComment.pid, rows.map(row => row.id))))
    .groupBy(videoComment.pid) : [];
  const replies = new Map(counts.map(row => [row.pid, row.n]));
  return { video_id: scope.id, pid: root, count: total.count, page: q.page, limit: q.limit,
    list: rows.map(row => {
      const content = text(row.content);
      return { ...row, content: content ?? '', content_hidden: content === null, add_time: timestamp(row.add_time),
        reply_count: replies.get(row.id) ?? 0 };
    }) };
}

function ids(raw: string | null) {
  if (raw === null) throw new ValidateException('短视频商品关联超出读取范围');
  const tokens = legacyVideoProductIds(raw);
  if (tokens.length > 100) throw new ValidateException('短视频关联商品超过100项');
  return [...new Set(tokens.map(value => value.trim()).filter(value => /^[1-9][0-9]{0,9}$/u.test(value)
    && Number(value) <= 2147483647).map(Number))];
}

async function catalogue(db: DbClient, q: Query) {
  const where = and(visible, q.videoId ? eq(video.id, q.videoId) : undefined, q.mode === '2' ? eq(video.isRecommend, 1) : undefined);
  const [total] = await db.select({ count: sql<number>`count(*)::int` }).from(video).where(where);
  const rows = await db.select({
    id: video.id, image: video.image, video_url: video.videoUrl, sort: video.sort, is_recommend: video.isRecommend,
    is_show: video.isShow, is_verify: video.isVerify, play_num: video.playNum, like_num: video.likeNum,
    collect_num: video.collectNum, share_num: video.shareNum, add_time: video.addTime,
    desc: sql<string | null>`case when octet_length(${video.desc})<=4096 then ${video.desc} end`,
    products: sql<string | null>`case when octet_length(${video.productId})<=2048 then ${video.productId} end`,
  }).from(video).where(where).orderBy(...(q.mode === '1' ? [desc(video.id)] : [desc(video.sort), desc(video.id)]))
    .limit(q.limit).offset(q.offset);
  if (q.videoId && !rows.length) throw missing();
  const links = rows.map(row => ids(row.products));
  const all = [...new Set(links.flat())];
  const products = all.length ? await db.select({ id: product.id, store_name: product.storeName, price: product.price })
    .from(product).where(and(inArray(product.id, all), eq(product.type, 0), eq(product.relationId, 0), eq(product.merId, 0),
      eq(product.pid, 0), inArray(product.productType, [0, 1, 2, 3, 4]), eq(product.isDel, 0), eq(product.isShow, 1), eq(product.isVerify, 1))) : [];
  const byId = new Map(products.filter(row => text(row.store_name) && /^\d+\.\d{2}$/u.test(row.price)).map(row => [row.id, row]));
  // Product media may allow external references. Never sign or echo them
  // here, and never turn copied preview query strings into new grants.
  const local = (value: string) => {
    const key = parseCanonicalAttachmentId(value);
    return key && key <= 2147483647 ? value : '';
  };
  const images = await publicProductPictures(db, rows.map(row => ({ image: local(row.image), type: 0, relationId: 0 })));
  const clips = await publicDiyPresentationVideos(db, rows.map(row => local(row.video_url)));
  return { count: total.count, page: q.page, limit: q.limit, list: rows.map(({ products: _, ...row }, i) => {
    const product_info = links[i].flatMap(value => byId.get(value) ?? []);
    const description = text(row.desc);
    return { ...row, desc: description ?? '', desc_hidden: description === null, image: images[i], video_url: clips[i],
      add_time: timestamp(row.add_time), product_info, product_num: product_info.length,
      product_id: product_info.map(item => String(item.id)) };
  }) };
}

export async function readShortVideo(container: Container, actor: AdminAuthorityActor, appKey: string, kind: VideoReport,
  params: URLSearchParams, pathId?: string) {
  const q = parse(kind, params, pathId);
  const result = await adminReadSnapshot(container, async ({ db }) => {
    const live = await loadAdminAuthorityReadActor(db, actor, 'short_video.view');
    if (live.divisionId !== 0 || (live.level !== 0 && (!hasAdminPermission(live.keys, 'activity.view')
      || (q.discussion && !hasAdminPermission(live.keys, 'short_video_comment.view')))))
      throw new AuthException('无权查看平台短视频或评论', ApiErrorCode.ERR_AUTH);
    const active = await videoEnabled(db);
    if (!active && kind !== 'list') throw missing();
    const page = q.discussion ? await discussion(db, q) : active ? await catalogue(db, q) :
      { count: 0, list: [], page: q.page, limit: q.limit };
    if ('pid' in page && canModerateVideo(live)) await addCommentRevisions(db, appKey, actor, page.list);
    if (kind === 'info' && canCurate(live)) {
      const revision = await visibleVideoVersion(db, q.videoId, actor.id, appKey);
      Object.assign(page.list[0], { revision });
    }
    await assertAdminLegacyProductReadDeadline(db, actor);
    return page;
  }).catch(adminAuthorityWriteError);
  if ('pid' in result) return result;
  const urls = await signAttachmentReferences(appKey, result.list.flatMap(row => [row.image, row.video_url]));
  const list = result.list.map((row, i) => ({ ...row, image: urls[2 * i], video_url: urls[2 * i + 1] }));
  return kind === 'info' ? list[0] : { ...result, list };
}
