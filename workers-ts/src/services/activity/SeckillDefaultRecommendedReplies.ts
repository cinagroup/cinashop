import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { storeProductReply } from '@/models/schema/reply';
import { systemAttachment } from '@/models/schema/attachment';
import { user } from '@/models/schema/user';
import { systemUserLevel } from '@/models/schema/user_level';
import { buyerReplyImageColumns, ownedBuyerReplyImage } from '@/services/product/ProductReplyMediaPolicy';
import { parseCanonicalAttachmentId } from '@/services/system/AttachmentService';
import { legacyPhpJsonDecodeWire } from '@/utils/legacy-php-json';
import { ValidateException } from '@/utils/errors';
import { publicProductPictures, renderProductPictures } from './ProductAssetPolicy';
import { seckillTimePicture } from './SeckillTimeAssetPolicy';

const MAX_ROWS = 100, MAX_PICTURES = 9;
const validId = (value: number, min = 1) => Number.isInteger(value) && value >= min && value <= 2_147_483_647;
const invalid = (): never => { throw new ValidateException('秒杀推荐评价来源无效或超过完整读取容量'); };

/** These flags are independent, already admitted PHP single-config truth
 * observations for UserServices::checkIsVip, not the checkout price policy. */
export type SeckillRecommendedReplyConfig = Readonly<{ memberCardTruthy: boolean; memberLevelTruthy: boolean }>;

const fields = {
  id: storeProductReply.id, product_id: storeProductReply.productId, uid: storeProductReply.uid,
  type: storeProductReply.type, relation_id: storeProductReply.relationId,
  nickname: storeProductReply.nickname, avatar: storeProductReply.avatar, comment: storeProductReply.comment,
  sku: storeProductReply.sku, product_score: storeProductReply.productScore, service_score: storeProductReply.serviceScore,
  delivery_score: storeProductReply.deliveryScore, pics: storeProductReply.pics, merchant_reply: storeProductReply.merchantReply,
  merchant_reply_content: storeProductReply.merchantReplyContent, merchant_reply_time: storeProductReply.merchantReplyTime,
  add_time: storeProductReply.addTime, praise: storeProductReply.praise, reply_type: storeProductReply.replyType,
  reply_score: storeProductReply.replyScore, is_reply: storeProductReply.isReply, views_num: storeProductReply.viewsNum,
};
type PublicFields = Pick<typeof storeProductReply.$inferSelect, 'uid' | 'type' | 'relationId'>;

const visibleText = (value: string) => value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/gu, '');
/** Existing target pseudonym policy; the definition of the original
 * anonymity() helper is not present in the admitted source files. */
function nickname(value: string) {
  const chars = Array.from(visibleText(value).trim());
  if (!chars.length) return '用户';
  return chars.length === 1 ? `${chars[0]}***` : `${chars[0]}***${chars.at(-1)}`;
}

function legacyTime(seconds: number, now: number): string | null {
  if (!validId(seconds, 0)) return invalid();
  for (const [size, label] of [[31536000, '年'], [2592000, '个月'], [604800, '星期'], [86400, '天'],
    [3600, '小时'], [60, '分钟'], [1, '秒']] as const) {
    const count = Math.floor((now - seconds) / size);
    if (count !== 0) return `${count}${label}前`;
  }
  return null; // PHP time_tran falls through at exactly zero seconds.
}

const clock = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit',
  day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function formattedTime(seconds: number): string {
  if (!validId(seconds, 0)) return invalid();
  const parts = Object.fromEntries(clock.formatToParts(new Date(seconds * 1000)).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

const phpTruthy = (value: unknown) => value !== null && value !== undefined && value !== false && value !== 0 && value !== '' && value !== '0' &&
  (!Array.isArray(value) || value.length !== 0) && (typeof value !== 'object' || !value || Object.keys(value).length !== 0);
function pictures(raw: string | null): string[] {
  let value = legacyPhpJsonDecodeWire(raw);
  if (!phpTruthy(value)) return [];
  if (typeof value === 'string') value = legacyPhpJsonDecodeWire(value);
  // Do not turn an unproved associative/object or nested value into an image
  // or silently truncate a historical list.
  if (!Array.isArray(value) || value.length > MAX_PICTURES || value.some(item => typeof item !== 'string')) return invalid();
  return value;
}

function reference(raw: string): string {
  try {
    const ref = seckillTimePicture(raw, 256);
    if (ref.startsWith('/')) {
      let path = ref.split(/[?#]/, 1)[0];
      for (let i = 0; i < 2; i++) {
        const decoded = decodeURIComponent(path);
        if (decoded === path) break;
        path = decoded;
      }
      if (/%[0-9a-f]{2}/iu.test(path)) return '';
      path = new URL(path.replaceAll('\\', '/'), 'https://reply.invalid').pathname;
      if (/^\/(?:api\/assets|attachments)(?:\/|$)/iu.test(path) && parseCanonicalAttachmentId(ref) === null) return '';
    }
    return ref;
  } catch { return ''; }
}

/** Admit only persisted published reviewer references; static references
 * never perform a fetch, and private paths need their exact owner proof. */
async function admitMedia(tx: DbClient, slots: readonly { owner: PublicFields; ref: string }[]) {
  const refs = slots.map(slot => reference(slot.ref));
  const platform = slots.map(({ owner }, index) => owner.uid === 0 && owner.type === 0 && owner.relationId === 0 ? refs[index] : '');
  const safePlatform = await publicProductPictures(tx, platform.map(image => ({ type: 0, relationId: 0, image })), 256);
  const buyerIds = [...new Set(refs.map((ref, index) => slots[index].owner.uid > 0 ? parseCanonicalAttachmentId(ref) : null)
    .filter((id): id is number => id !== null))];
  const buyers = buyerIds.length ? await tx.select(buyerReplyImageColumns).from(systemAttachment)
    .where(inArray(buyerReplyImageColumns.attId, buyerIds)) : [];
  const byId = new Map(buyers.map(row => [row.attId, row]));
  return refs.map((ref, index) => {
    const id = parseCanonicalAttachmentId(ref), owner = slots[index].owner;
    if (id === null) return ref;
    if (owner.uid > 0) return ownedBuyerReplyImage(byId.get(id), owner.uid) ? ref : '';
    return safePlatform[index];
  });
}

function exactCount(value: unknown) {
  if (typeof value !== 'string' || !/^(?:0|[1-9][0-9]{0,18})$/u.test(value)) return invalid();
  const number = Number(value);
  if (!Number.isSafeInteger(number) || String(number) !== value) return invalid();
  return number;
}

/** Source-specific recommended rows, not the general review-page list.
 * Caller must already have an authorized source product and a same-snapshot
 * admitted DIY setting. Keep the target's existing status=1 protection on
 * both rows and counts; PHP's is_del-only behavior must be separately
 * accepted rather than exposing unapproved reviews. No visitor UID/like
 * lookup, no private order/unique/audit fields or unproved cache emulation.
 * Config is required only if real positive reviewer UIDs exist. */
export async function readSeckillDefaultRecommendedReplies(tx: DbClient, input: {
  baseProductId: number; enabled: boolean; replyNum: number; now: Date; config?: SeckillRecommendedReplyConfig;
}) {
  if (!validId(input.baseProductId) || typeof input.enabled !== 'boolean' ||
      !Number.isInteger(input.replyNum) || input.replyNum < 0 || input.replyNum > MAX_ROWS || !Number.isFinite(input.now.getTime())) return invalid();
  if (!input.enabled) return { reply: [], replyChance: 0, replyCount: 0, pictureSourceQuestions: [] as boolean[][] };
  const now = Math.floor(input.now.getTime() / 1000);
  const conditions = and(eq(storeProductReply.productId, input.baseProductId), eq(storeProductReply.isDel, 0), eq(storeProductReply.status, 1));
  const [rows, counts] = await Promise.all([
    tx.select(fields).from(storeProductReply).where(conditions)
      // PHP specifies no identity tie-break. The repeated final add_time key
      // is redundant; use the same three meaningful primary sort keys.
      .orderBy(desc(storeProductReply.addTime), desc(storeProductReply.productScore), desc(storeProductReply.serviceScore))
      .limit(input.replyNum === 0 ? MAX_ROWS + 1 : input.replyNum),
    tx.select({ total: sql<string>`COUNT(*)::text`,
      good: sql<string>`COUNT(*) FILTER (WHERE ${storeProductReply.productScore}=5 AND ${storeProductReply.serviceScore}=5 AND ${storeProductReply.deliveryScore}=5)::text` })
      .from(storeProductReply).where(conditions),
  ]);
  if (rows.length > (input.replyNum || MAX_ROWS) || counts.length !== 1) return invalid();
  const replyCount = exactCount(counts[0].total), good = exactCount(counts[0].good);
  if (good > replyCount || rows.length !== Math.min(replyCount, input.replyNum || MAX_ROWS)) return invalid();
  const replyChance = replyCount === 0 ? 100 : good === 0 ? 0 : String(BigInt(good) * 100n / BigInt(replyCount));
  const ids = new Set<number>(), uids = new Set<number>();
  for (const row of rows) {
    if (!validId(row.id) || ids.has(row.id) || row.product_id !== input.baseProductId || !validId(row.uid, 0) ||
      ![row.product_score, row.service_score, row.delivery_score].every(score => Number.isInteger(score) && score >= 1 && score <= 5)) return invalid();
    ids.add(row.id); if (row.uid) uids.add(row.uid);
  }
  if (uids.size && (typeof input.config?.memberCardTruthy !== 'boolean' || typeof input.config?.memberLevelTruthy !== 'boolean')) return invalid();
  // Only public display facts about actual returned reviewers are needed.
  // Removed/disabled identities cannot obtain a public membership badge.
  const users = uids.size ? await tx.select({ uid: user.uid, isMoneyLevel: user.isMoneyLevel, overdueTime: user.overdueTime, level: user.level })
    .from(user).where(and(inArray(user.uid, [...uids]), eq(user.status, 1), eq(user.isDel, 0), isNull(user.deleteTime))) : [];
  const userRows = new Map(users.map(row => [row.uid, row]));
  const levelIds = [...new Set(users.map(row => row.level).filter(level => validId(level)))];
  const levels = input.config?.memberLevelTruthy && levelIds.length ? await tx.select({ id: systemUserLevel.id, grade: systemUserLevel.grade })
    .from(systemUserLevel).where(and(inArray(systemUserLevel.id, levelIds), eq(systemUserLevel.isShow, 1), eq(systemUserLevel.isDel, 0))) : [];
  const levelRows = new Map(levels.map(row => [row.id, row.grade]));
  if (userRows.size !== users.length || users.some(row => !uids.has(row.uid)) ||
      levelRows.size !== levels.length || levels.some(row => !levelIds.includes(row.id))) return invalid();

  const rowPictures = rows.map(row => pictures(row.pics));
  const media = await admitMedia(tx, rows.flatMap((row, index) => {
    const owner = { uid: row.uid, type: row.type, relationId: row.relation_id };
    return [row.avatar, ...rowPictures[index]].map(ref => ({ owner, ref }));
  }));
  let cursor = 0;
  const reply = rows.map((row, index) => {
    const reviewer = userRows.get(row.uid), avatar = media[cursor++];
    const pics = rowPictures[index].map(() => media[cursor++]);
    return { ...row, avatar, pics, nickname: nickname(row.nickname), suk: visibleText(row.sku), sku: visibleText(row.sku),
      comment: !phpTruthy(row.comment) ? '此用户没有填写评价' : visibleText(row.comment),
      merchant_reply: visibleText(row.merchant_reply), merchant_reply_content: visibleText(row.merchant_reply_content),
      merchant_reply_time: formattedTime(row.merchant_reply_time), add_time: legacyTime(row.add_time, now),
      star: String(Math.trunc((row.product_score + row.service_score + row.delivery_score) / 3)),
      ...(reviewer ? { is_money_level: reviewer.isMoneyLevel } : {}),
      level_name: reviewer && input.config?.memberLevelTruthy ? levelRows.get(reviewer.level) ?? '' : '',
      vip_status: reviewer ? (input.config?.memberCardTruthy && reviewer.isMoneyLevel > 0 && reviewer.overdueTime > now ? 1 : 0) : '',
    };
  });
  return { reply, replyChance, replyCount, pictureSourceQuestions: rowPictures.map(pics => pics.map(pic => pic.includes('?'))) };
}

/** Signs only references admitted by the reader. Source thumbnail transform
 * is a separate policy; this function does not fake the small image branch. */
export async function renderSeckillDefaultRecommendedReplies(appKey: string | undefined,
  candidate: Awaited<ReturnType<typeof readSeckillDefaultRecommendedReplies>>) {
  const pictures = await renderProductPictures(appKey, candidate.reply.flatMap(row => [row.avatar, ...row.pics]));
  let cursor = 0;
  return { replyChance: candidate.replyChance, replyCount: candidate.replyCount,
    reply: candidate.reply.map(row => ({ ...row, avatar: pictures[cursor++], pics: row.pics.map(() => pictures[cursor++]) })) };
}
