import { createHmac } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { legacyCategory, user, userLabel, wechatQrcode as channels, wechatQrcodeCate as categories } from '@/models/schema';
import { normalizeChannelInput } from '@/services/wechat/WechatQrcodeAdminService';
import { ApiErrorCode, AuthException, NotFoundException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, assertAdminAuthoritySession, loadAdminAuthorityReadActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { existingDirectoryUser, visibleDirectoryLabels } from './AdminLegacyUserReadService';
import { contentId, publicWechatReference, replyInput } from './AdminLegacyWechatContentInput';
import { verifyLocalWechatReplyInSnapshot } from './AdminLegacyWechatContentService';
import { parseLevelActivationJson } from './AdminLevelActivationInput';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

const unavailable = () => new NotFoundException('渠道码不存在或无法安全编辑');
const limit = 128 * 1024;

// Never send a stored JSON object to the client. Require both copies to match
// the source-shaped result of the actual channel writer, ignoring key order.
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((v, i) => sameValue(v, b[i]));
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(b)) return false;
  const entries = Object.entries(a);
  return entries.length === Object.keys(b).length && entries.every(([key, value]) =>
    Object.hasOwn(b, key) && sameValue(value, (b as Record<string, unknown>)[key]));
}

export function plainChannelText(value: unknown) {
  // The text editor does not need HTML, embedded provider links or access parameters.
  if (typeof value !== 'string' || /[<>\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\uD800-\uDFFF]|:\/\/|(?:ticket|token|signature|credential|authorization)\s*[:=]|\/(?:api|adminapi|supplierapi|kefuapi|r2|attachments|private)\//iu.test(value))
    throw unavailable();
  return value;
}

function publicPath(value: unknown, absolute = false) {
  if (typeof value !== 'string' || (absolute && !value.startsWith('https://'))) throw unavailable();
  publicWechatReference(value);
  const url = new URL(value, 'https://public.invalid');
  if (url.port || /(?:^|\.)(?:r2\.cloudflarestorage\.com|localhost|local|internal)\.?$/iu.test(url.hostname)
    || !url.hostname.includes('.') || /(?:\d+\.){3}\d+$/u.test(url.hostname)
    || /^\/(?:r2|storage|cgi-bin\/showqrcode)(?:\/|$)/iu.test(url.pathname)) throw unavailable();
  return value;
}

function publicAvatar(value: string) {
  try { return publicPath(value); } catch { return ''; }
}

export async function channelProjection(tx: DbClient, id: number, contentAccess: boolean, lock = false) {
  // Deliberately omit channel image, provider state, ticket cache and raw user fields.
  const query = tx.select({
    id: channels.id, name: channels.name, uid: channels.uid, cateId: channels.cateId, labelId: channels.labelId,
    type: channels.type, time: channels.continueTime, status: channels.status,
    data: sql<string | null>`CASE WHEN octet_length(${channels.data}) <= ${limit} THEN ${channels.data} END`,
    content: sql<string | null>`CASE WHEN octet_length(${channels.content}) <= ${limit} THEN ${channels.content} END`,
    nickname: user.nickname, avatar: user.avatar,
  }).from(channels)
    .innerJoin(categories, and(eq(categories.id, channels.cateId), eq(categories.isDel, 0)))
    .innerJoin(user, and(eq(user.uid, channels.uid), existingDirectoryUser(), eq(user.status, 1)))
    .where(and(eq(channels.id, id), eq(channels.isDel, 0))).limit(1);
  const [row] = await (lock ? query.for('share', { noWait: true }) : query);
  if (!row || !row.content || !row.data || !/^[1-9][0-9]{0,9}(?:,[1-9][0-9]{0,9}){0,19}$/u.test(row.labelId))
    throw unavailable();
  if (['image', 'voice', 'news'].includes(row.type) && !contentAccess)
    throw new AuthException('无权查看渠道回复素材', ApiErrorCode.ERR_AUTH);
  const labelIds = row.labelId.split(',').map(value => contentId(value));
  if (new Set(labelIds).size !== labelIds.length) throw unavailable();
  const labelQuery = tx.select({ id: userLabel.id }).from(userLabel)
    .innerJoin(legacyCategory, eq(legacyCategory.id, userLabel.labelCate))
    .where(and(visibleDirectoryLabels(), inArray(userLabel.id, labelIds)));
  const labels = await (lock ? labelQuery.for('share', { noWait: true }) : labelQuery);
  if (labels.length !== labelIds.length) throw unavailable();

  const content = parseLevelActivationJson(row.content), data = parseLevelActivationJson(row.data);
  const item = normalizeChannelInput({ uid: row.uid, name: row.name, cate_id: row.cateId, label_id: labelIds,
    type: row.type, time: row.time, status: row.status, content });
  if (item.type !== row.type || item.name !== row.name || !sameValue(item.content, content) || !sameValue(item.data, data))
    throw unavailable();

  if (item.type === 'text') plainChannelText(item.data.content);
  else if (item.type === 'url') publicPath(item.data.content, true);
  else {
    const reply = replyInput({ key: '__channel__', type: item.type, status: 1, data: item.data });
    if (reply.type === 'news') {
      plainChannelText(reply.data.title); plainChannelText(reply.data.synopsis);
      if (reply.data.image) publicPath(reply.data.image);
      if (reply.data.url !== '/pages/extension/news_details/index?id=' + reply.data.id) publicPath(reply.data.url);
    } else publicPath(reply.data.src);
    await verifyLocalWechatReplyInSnapshot(tx, reply);
  }
  return { info: { id: row.id, name: plainChannelText(row.name), uid: row.uid, cate_id: row.cateId, labelIds,
    time: row.time, status: row.status, nickname: plainChannelText(row.nickname), avatar: publicAvatar(row.avatar),
    type: item.type, data: item.data } };
}

export async function channelTextState(tx: DbClient, id: number, actorId: number, key: string, lock: boolean) {
  // Only the image presence and an opaque row digest are needed. Never
  // consult the ticket table, provisioning status or a provider.
  const query = tx.select({
    revision: sql<string>`xmin::text`,
    guard: sql<string>`encode(sha256(convert_to((to_jsonb(${channels})-'name'-'content'-'data')::text,'UTF8')),'hex')`,
    digest: sql<string>`encode(sha256(convert_to(jsonb_build_array(${channels.name},${channels.content},${channels.data})::text,'UTF8')),'hex')`,
  }).from(channels).where(and(eq(channels.id, id), eq(channels.isDel, 0), eq(channels.type, 'text'),
    eq(channels.continueTime, 0), eq(channels.endTime, 0), inArray(channels.status, [0, 1]),
    sql`btrim(${channels.image})<>'' AND octet_length(${channels.content})<=${limit} AND octet_length(${channels.data})<=${limit}`));
  const [row] = await (lock ? query.for('update', { noWait: true }) : query);
  if (!row) return null;
  const version = createHmac('sha256', key).update('cinashop.admin-channel-text.v1\0')
    .update(JSON.stringify([actorId, id, row.revision, row.guard, row.digest])).digest('hex');
  return { version, guard: row.guard, revision: row.revision };
}

export function channelEditInfo(container: Container, actor: AdminAuthorityActor, rawId: string | undefined, key: string) {
  const id = contentId(rawId);
  assertAdminAuthoritySession(actor);
  return adminReadSnapshot(container, async scoped => {
    const tx = scoped.db;
    const live = await loadAdminAuthorityReadActor(tx, actor, 'wechat_qrcode.manage');
    const result = await channelProjection(tx, id, live.level === 0 || hasAdminPermission(live.keys, 'wechat_content.view'))
      .catch(error => {
        // Neither raw validation text nor cross-catalog existence belongs in the response.
        if (error instanceof ValidateException || error instanceof NotFoundException) throw unavailable();
        throw error;
      });
    const eligible = live.divisionId === 0 && (live.level === 0 || hasAdminPermission(live.keys, 'wechat_channel_text.manage'));
    const state = eligible && result.info.type === 'text' && result.info.time === 0
      ? await channelTextState(tx, id, actor.id, key, false) : null;
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return state ? { ...result, version: state.version } : result;
  }).catch(adminAuthorityWriteError);
}
