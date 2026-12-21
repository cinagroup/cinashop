import { createHmac } from 'node:crypto';
import { and, eq, gt, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { video, videoComment as comment } from '@/models/schema';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { videoEnabled } from './AdminLegacyShortVideoCuration';
import { shortVideoText } from './AdminShortVideoText';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

const replyGrant = 'short_video_reply.manage', sampleGrant = 'short_video_sample.manage';
const replyPath = '/adminapi/marketing/video/comment/reply/:id';
const samplePath = '/adminapi/marketing/video/comment/save_fictitious';
const conflict = () => new HttpApiException('评论、平台回复或视频状态已变化，请重新核对', 409, 409);
const missing = () => new NotFoundException('未找到可操作的视频或评论');
const invalid = () => new ValidateException('请核对视频编号、版本和内容');
function authorize(live: AdminAuthorityLiveActor, grant: string) {
  if (live.divisionId !== 0 || (live.level !== 0 && ![grant, 'short_video.view', 'short_video_comment.view', 'activity.manage']
    .every(key => hasAdminPermission(live.keys, key)))) throw new AuthException('无权发布平台评论', ApiErrorCode.ERR_AUTH);
}

// A legacy zero UID alone cannot establish that a comment was authored here.
// Match the creation receipt, including the video, parent and creation time.
// Edits leave that receipt and the public creation time intact.
export const authoredVideoComment = sql<boolean>`${comment.uid}=0 and ${comment.avatar}='' and ${comment.ip}=''
  and ${comment.city}='' and ${comment.nickname}=case when ${comment.pid}=0 then '平台示例' else '平台回复' end
  and exists (select 1 from system_log evidence where evidence.admin_id>0 and evidence.store_id=0
    and evidence.merchant_id=0 and evidence.method='POST'
    and evidence.path=case when video_comment.pid=0 then ${samplePath}::text else ${replyPath}::text end
    and evidence.type=case when video_comment.pid=0 then 'video_sample' else 'video_reply' end
    and evidence.action=concat('{"id":',video_comment.id,',"video_id":',video_comment.video_id,
      ',"pid":',video_comment.pid,',"add_time":',video_comment.add_time,'}'))`;

const active = and(gt(comment.id, 0), eq(comment.type, 0), eq(comment.relationId, 0), eq(comment.isDel, 0));
const fields = { id: comment.id, videoId: comment.videoId, version: sql<string>`xmin::text`,
  content: sql<string | null>`case when octet_length(${comment.content})<=4096 then ${comment.content} end`,
  guard: sql<string>`encode(sha256(convert_to((to_jsonb(${comment}) - 'content')::text,'UTF8')),'hex')` };

async function inspect(db: DbClient, rootId: number, id: number, lock: boolean) {
  if (!await videoEnabled(db)) throw missing();
  const clipQuery = db.select({ count: video.commentNum, revision: sql<string>`xmin::text`,
    guard: sql<string>`encode(sha256(convert_to((to_jsonb(${video}) - 'comment_num')::text,'UTF8')),'hex')` })
    .from(video).where(and(eq(video.id, id), eq(video.isVerify, 1), eq(video.isShow, 1), eq(video.isDel, 0),
      eq(video.type, 0), eq(video.relationId, 0), eq(video.productId, '')));
  const [clip] = await (lock ? clipQuery.for('update', { noWait: true }) : clipQuery);
  if (!clip) throw missing();
  const [counts] = await db.select({ total: sql<string>`count(*)::text`,
    mixed: sql<boolean>`coalesce(bool_or(type<>0 or relation_id<>0),false)` }).from(comment)
    .where(and(eq(comment.videoId, id), eq(comment.isDel, 0)));
  if (counts.total !== String(clip.count) || counts.mixed) throw conflict();
  if (!rootId) return { clip, root: null, reply: null };
  const rootQuery = db.select(fields).from(comment).where(and(active, eq(comment.id, rootId), eq(comment.pid, 0),
    eq(comment.videoId, id), eq(comment.isReply, 0), gt(comment.uid, 0)));
  const [root] = await (lock ? rootQuery.for('update', { noWait: true }) : rootQuery);
  if (!root) throw missing();
  if (!shortVideoText(root.content)?.trim()) throw conflict();
  const candidates = db.select({ ...fields, owned: authoredVideoComment, kind: comment.isReply,
    type: comment.type, relation: comment.relationId }).from(comment)
    .where(and(eq(comment.pid, rootId), eq(comment.isDel, 0), eq(comment.uid, 0))).orderBy(comment.id).limit(2);
  const rows = await (lock ? candidates.for('update', { noWait: true }) : candidates);
  const reply = rows[0] ?? null;
  if (rows.length > 1 || (reply && (!reply.owned || reply.kind !== 1 || reply.type !== 0 || reply.relation !== 0
    || reply.videoId !== id || !shortVideoText(reply.content)?.trim()))) throw conflict();
  return { clip, root, reply };
}

export class AdminLegacyVideoComment {
  constructor(private container: Container, private actor: AdminAuthorityActor, private key: string) {}

  private version(id: number, state: Awaited<ReturnType<typeof inspect>>) {
    return createHmac('sha256', this.key).update('video.publish.v1\0')
      .update(JSON.stringify([this.actor.id, this.actor.authVersion, this.actor.expiresAt, id, state])).digest('hex');
  }

  preview(target: number, sample: boolean) {
    const grant = sample ? sampleGrant : replyGrant;
    return adminReadSnapshot(this.container, async ({ db }) => {
      authorize(await loadAdminAuthorityReadActor(db, this.actor, grant), grant);
      let videoId = target;
      if (!sample) {
        const [row] = await db.select({ id: comment.videoId }).from(comment)
          .where(and(active, eq(comment.id, target), eq(comment.pid, 0), gt(comment.uid, 0)));
        if (!row || row.id <= 0) throw missing();
        videoId = row.id;
      }
      const state = await inspect(db, sample ? 0 : target, videoId, false);
      const revision = this.version(videoId, state);
      await assertAdminLegacyProductReadDeadline(db, this.actor);
      if (!sample) return { video_id: videoId, pid: target, question: state.root!.content,
        id: state.reply?.id ?? 0, content: state.reply?.content ?? '', revision };
      return { title: '添加平台示例评论', method: 'POST', action: 'marketing/video/comment/save_fictitious', rules: [
        { type: 'hidden', field: 'video_id', value: videoId }, { type: 'hidden', field: 'revision', value: revision },
        { type: 'textarea', field: 'content', title: '示例内容（公开标注为平台示例）', required: true, maxlength: 500 },
      ] };
    }).catch(adminAuthorityWriteError);
  }

  publish(rootId: number, input: Record<string, unknown>) {
    const { video_id: id, content, revision } = input;
    if (Object.keys(input).length !== 3 || typeof id !== 'number' || !Number.isInteger(id) || id < 1 || id > 2147483647
      || typeof revision !== 'string' || !/^[0-9a-f]{64}$/u.test(revision)
      || typeof content !== 'string' || !content || content.trim() !== content || /[\p{Cs}]/u.test(content)
      || [...content].length > 500 || !shortVideoText(content)) throw invalid();
    const grant = rootId ? replyGrant : sampleGrant;
    return withAdminAuthorityWriteTx(this.container, this.actor, grant, async (tx, live) => {
      authorize(live, grant);
      await tx.execute(sql`LOCK TABLE ONLY public.system_config IN SHARE MODE NOWAIT`);
      await tx.execute(sql`select pg_advisory_xact_lock(505634, hashtext(${'video-comment:' + id}))`);
      const before = await inspect(tx, rootId, id, true);
      if (this.version(id, before) !== revision) throw conflict();
      const update = before.reply;
      if (update?.content === content) throw conflict();
      const addTime = Math.floor(Date.now() / 1000);
      const values = { type: 0, relationId: 0, videoId: id, pid: rootId, uid: 0, isReply: rootId ? 1 : 0, isDel: 0,
        nickname: rootId ? '平台回复' : '平台示例', content, addTime, avatar: '', ip: '', city: '', likeNum: 0, collectNum: 0, shareNum: 0 };
      const [saved] = update
        ? await tx.update(comment).set({ content }).where(and(active, eq(comment.id, update.id), eq(comment.videoId, id),
            eq(comment.pid, rootId), sql`xmin::text=${update.version}`)).returning({ id: comment.id })
        : await tx.insert(comment).values(values).returning({ id: comment.id });
      if (!saved || saved.id < 1 || (update && saved.id !== update.id)) throw conflict();
      const total = before.clip.count + (update ? 0 : 1);
      if (!update) {
        const [changed] = await tx.update(video).set({ commentNum: total })
          .where(and(eq(video.id, id), eq(video.commentNum, before.clip.count))).returning({ id: video.id });
        if (!changed || changed.id !== id) throw conflict();
      }
      await recordLegacyMutation(tx, { adminId: this.actor.id, page: '短视频评论', method: 'POST',
        path: rootId ? replyPath : samplePath, type: update ? 'video_reply_edit' : rootId ? 'video_reply' : 'video_sample',
        action: JSON.stringify({ id: saved.id, video_id: id, pid: rootId, ...(!update ? { add_time: addTime } : {}) }) });
      const after = await inspect(tx, rootId, id, true);
      if (after.clip.guard !== before.clip.guard || after.clip.count !== total
        || JSON.stringify(after.root) !== JSON.stringify(before.root)) throw conflict();
      if (rootId && (after.reply?.id !== saved.id || after.reply.content !== content)) throw conflict();
      if (update) {
        if (after.reply?.guard !== update.guard) throw conflict();
      } else {
        const [row] = await tx.select().from(comment).where(and(eq(comment.id, saved.id), authoredVideoComment));
        if (!row || (Object.keys(values) as (keyof typeof values)[]).some(k => row[k] !== values[k])) throw conflict();
      }
      authorize(await loadAdminAuthorityLiveActor(tx, this.actor, grant), grant);
      await assertAdminLegacyProductReadDeadline(tx, this.actor);
      return { id: saved.id, video_id: id, pid: rootId, comment_num: total };
    });
  }
}
