import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { agreement, systemAttachment, systemLog } from '@/models/schema';
import { publicDiyPresentationImages, publicDiyPresentationVideos } from '@/services/content/DiyPresentationVideoPolicy';
import { themeHash } from '@/services/content/ThemeReadService';
import { parseCanonicalAttachmentId } from '@/services/system/AttachmentService';
import { HttpApiException, ValidateException } from '@/utils/errors';
import { withAdminAuthorityWriteTx, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { diyPresentationHtmlMediaReferences, sanitizeDiyPresentationHtml } from '../../../../view/common/diyPresentationHtml';

type Terms = typeof agreement.$inferSelect;
export function membershipAgreementRevision(row: Terms | null) {
  return themeHash(row
    ? ['membership-agreement-v1', row.id, row.type, row.title, row.content, row.sort, row.status, row.addTime]
    : ['membership-agreement-v1', null]);
}
function invalid(message: string): never { throw new ValidateException(message); }
function stale(): never { throw new HttpApiException('会员协议已变化，请重新读取并确认', 409, 409); }
function input(id: number, data: Record<string, unknown>) {
  const { title, content, sort, status } = data;
  if (Object.keys(data).some(key => !['id', 'title', 'content', 'sort', 'status'].includes(key))
    || (data.id !== undefined && data.id !== id && data.id !== String(id))) invalid('会员协议字段或编号无效');
  if (typeof title !== 'string' || !title.trim() || title.length > 200 || /[<>\p{Cc}]/u.test(title)
    || typeof content !== 'string' || !content.trim() || content.length > 200000 || content.includes('\0'))
    invalid('会员协议标题或正文无效');
  if (status !== 0 && status !== 1) invalid('会员协议状态无效');
  if (typeof sort !== 'number' || !Number.isInteger(sort) || sort < -2147483648 || sort > 2147483647)
    invalid('会员协议排序无效');
  // Never silently strip or rewrite terms before publication. Use the same
  // canonical HTML grammar as the membership clause on the customer side.
  let sanitized: string;
  try { sanitized = sanitizeDiyPresentationHtml(content); }
  catch { invalid('协议正文格式无效'); }
  if (sanitized !== content) invalid('请使用安全且规范的协议正文');
  return { title, content, sort, status };
}

async function verifyMedia(tx: DbClient, content: string) {
  const slots = diyPresentationHtmlMediaReferences(content);
  if (slots.length > 9999) invalid('协议媒体数量超出预览范围');
  const ids = [...new Set(slots.map(slot => parseCanonicalAttachmentId(slot.value)).filter((id): id is number => id !== null))];
  if (ids.length) await tx.select({ id: systemAttachment.attId }).from(systemAttachment)
    .where(inArray(systemAttachment.attId, ids)).orderBy(systemAttachment.attId).for('share');
  const images = slots.filter(slot => slot.kind === 'image').map(slot => slot.value);
  const videos = slots.filter(slot => slot.kind === 'video').map(slot => slot.value);
  const approvedImages = await publicDiyPresentationImages(tx, images);
  const approvedVideos = await publicDiyPresentationVideos(tx, videos);
  if (images.some((value, i) => !value || value !== approvedImages[i])
    || videos.some((value, i) => !value || value !== approvedVideos[i])) invalid('协议包含不可用的媒体');
}

export async function saveMembershipAgreement(container: Container, actor: AdminAuthorityActor,
  id: number, data: Record<string, unknown>, revision: string) {
  if (!/^[a-f0-9]{64}$/u.test(revision)) invalid('缺少有效的会员协议版本');
  const fields = input(id, data);
  return withAdminAuthorityWriteTx(container, actor, 'paid_membership.manage', async tx => {
    // The singleton may not exist yet. Serialize initialization as well as
    // edits with concurrent agreement writers, without modifying type 2.
    await tx.execute(sql`LOCK TABLE ONLY public.agreement IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
    const rows = await tx.select({ id: agreement.id, bytes: sql<number>`COALESCE(octet_length(${agreement.content}),0)` })
      .from(agreement).where(eq(agreement.type, 1)).limit(2);
    if (rows.length > 1 || (rows[0]?.id ?? 0) !== id || (rows[0]?.bytes ?? 0) > 1048576) stale();
    const target = and(eq(agreement.type, 1), eq(agreement.id, id));
    const previous = id ? (await tx.select().from(agreement).where(target).for('update'))[0] : null;
    if ((id && !previous) || await membershipAgreementRevision(previous) !== revision) stale();
    await verifyMedia(tx, fields.content);
    const now = Math.floor(Date.now() / 1000);
    const [saved] = id ? await tx.update(agreement).set(fields).where(target).returning()
      : await tx.insert(agreement).values({ ...fields, type: 1, addTime: now }).returning();
    if (!saved || (id && saved.id !== id) || saved.type !== 1 || saved.content !== fields.content
      || saved.title !== fields.title || saved.status !== fields.status || saved.sort !== fields.sort)
      throw Error('会员协议保存结果不一致');
    await tx.insert(systemLog).values({
      adminId: actor.id, path: '/adminapi/user/member_agreement/save/' + id, type: 'membership_agreement',
      action: 'save;id=' + saved.id + ';status=' + saved.status, method: 'POST', addTime: now,
    });
    return { id: saved.id, revision: await membershipAgreementRevision(saved) };
  });
}
