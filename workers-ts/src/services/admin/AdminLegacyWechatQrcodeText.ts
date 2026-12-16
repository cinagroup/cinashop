import { and, eq, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { wechatQrcode as channels } from '@/models/schema';
import { normalizeChannelInput } from '@/services/wechat/WechatQrcodeAdminService';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { loadAdminAuthorityLiveActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { contentId } from './AdminLegacyWechatContentInput';
import { channelProjection, channelTextState, plainChannelText } from './AdminLegacyWechatQrcodeInfoService';
import { hasAdminPermission } from './AdminPermissionService';

const action = 'wechat_channel_text.manage';
const invalid = () => new ValidateException('仅可修改永久渠道码的名称和纯文字回复');
const missing = () => new NotFoundException('渠道码不存在或无法安全编辑');
const conflict = () => new HttpApiException('渠道码已变化，请刷新后重试', 409, 409);
function authorize(live: AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 && !hasAdminPermission(live.keys, 'wechat_qrcode.manage')))
    throw new AuthException('无权编辑平台渠道码', ApiErrorCode.ERR_AUTH);
}

function parse(input: Record<string, unknown>) {
  const fields = ['version', 'name', 'uid', 'cate_id', 'label_id', 'type', 'content', 'time', 'status'];
  const { name, content, version, label_id: labels, time, status } = input;
  if (Object.keys(input).length !== fields.length || fields.some(k => !Object.hasOwn(input, k))
    || typeof version !== 'string' || !/^[0-9a-f]{64}$/u.test(version) || input.type !== 'text'
    || typeof name !== 'string' || !name.trim() || name.trim() !== name || /\p{Cc}/u.test(name)
    || !content || typeof content !== 'object' || Array.isArray(content) || Object.keys(content).length !== 1
    || !Object.hasOwn(content, 'content') || !Array.isArray(labels) || labels.length < 1 || labels.length > 20
    || (time !== 0 && time !== '0') || ![0, 1, '0', '1'].includes(status as string | number)) throw invalid();
  const text = (content as Record<string, unknown>).content;
  if (typeof text !== 'string' || !text.trim() || text.trim() !== text) throw invalid();
  const ids = labels.map(value => contentId(value));
  if (new Set(ids).size !== ids.length) throw invalid();
  try { plainChannelText(name); plainChannelText(text); } catch { throw invalid(); }
  const item = normalizeChannelInput({ ...input, uid: contentId(input.uid), cate_id: contentId(input.cate_id), label_id: ids });
  if (item.name !== name || item.data.content !== text) throw invalid();
  return { version, item, text };
}

async function lockedInfo(tx: DbClient, id: number) {
  try { return (await channelProjection(tx, id, false, true)).info; }
  catch (error) {
    if (error instanceof NotFoundException || error instanceof ValidateException) throw missing();
    throw error;
  }
}

export function saveChannelText(container: Container, actor: AdminAuthorityActor, rawId: string | undefined,
  input: Record<string, unknown>, key: string) {
  const id = contentId(rawId), { item, version, text } = parse(input);
  return withAdminAuthorityWriteTx(container, actor, action, async (tx, live) => {
    authorize(live);
    // Same channel lock as WechatQrcodeAdminService.saveChannel and category deletion.
    const [lock] = await tx.execute(sql`SELECT pg_try_advisory_xact_lock(47202) AS acquired`);
    if (!lock?.acquired) throw conflict();
    const before = await channelTextState(tx, id, actor.id, key, true);
    if (!before) throw missing();
    if (version !== before.version) throw conflict();
    const info = await lockedInfo(tx, id);
    if (item.uid !== info.uid || item.cateId !== info.cate_id || item.status !== info.status
      || item.labelIds.join(',') !== info.labelIds.join(',')) throw invalid();
    const changed = info.name !== item.name || info.data.content !== text;
    if (changed) {
      const rows = await tx.update(channels).set({ name: item.name, content: JSON.stringify(item.content), data: JSON.stringify(item.data) })
        .where(and(eq(channels.id, id), sql`xmin::text=${before.revision}`)).returning({ id: channels.id });
      if (rows.length !== 1 || rows[0].id !== id) throw conflict();
      await recordLegacyMutation(tx, { adminId: actor.id, path: '/adminapi/app/wechat_qrcode/save/:id', method: 'POST',
        type: 'channel_text', page: '公众号渠道码', action: JSON.stringify({ id }) });
    }
    const after = await channelTextState(tx, id, actor.id, key, true);
    if (!after || before.guard !== after.guard) throw conflict();
    const saved = await lockedInfo(tx, id);
    if (saved.name !== item.name || saved.data.content !== text) throw conflict();
    authorize(await loadAdminAuthorityLiveActor(tx, actor, action));
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return { id, version: after.version, changed, queued: false };
  });
}
