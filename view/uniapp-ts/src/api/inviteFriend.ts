import { createUserCenterRequests } from '@/api/userCenter';
import { memberLevelImage } from '@/api/memberLevels';
import { classifyProductMediaReference } from '../../../common/productMediaReference';
import { memberRightResolvedMedia } from '../../../common/memberRightMedia';
import { decodeDiyPresentationAttribute, diyPresentationHtmlTree, type DiyPresentationHtmlNode } from '../../../common/diyPresentationHtml';

export type InviteFriendTab = 0 | 1;
export const INVITE_FRIEND_LIMIT = 5, INVITE_FRIEND_MAX_PAGE = 1000;
export interface InviteFriendQuery { tab: InviteFriendTab; page: number; limit: 5 }
export interface InvitedFriend {
  uid: number; nickname: string; spread_time: string;
  avatar: string; avatarExpiresAt: number | null;
}
export interface InviteFriendPage {
  owner_uid: number; query: InviteFriendQuery; price: string; agreement: string; ruleText: string;
  list: InvitedFriend[]; count: number;
}
const invalid = (): never => { throw Error('邀请成果响应无效，请重新读取'); };
const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : invalid();
function keys(value: Record<string, unknown>, expected: string) { if (Object.keys(value).sort().join(',') !== expected) invalid(); }
const integer = (v: unknown, min = 0, max = 2147483647): number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max ? v : invalid();
const text = (v: unknown, max: number): string => typeof v === 'string' && [...v].length <= max ? v : invalid();
const decimal = (v: unknown): string => typeof v === 'string' && /^(?:0|[1-9]\d{0,11})\.\d{2}$/u.test(v) && v === v.trim() ? v : invalid();
function inviteTime(value: unknown): string {
  const s = text(value, 16);
  if (!s) return '';
  const match = /^(\d{4})\.(\d{2})\.(\d{2}) (\d{2}):(\d{2})$/u.exec(s);
  if (!match || s.length !== 16) return invalid();
  const [, year, month, day, hour, minute] = match.map(Number);
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute));
  if (year < 1970 || date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day
    || date.getUTCHours() !== hour || date.getUTCMinutes() !== minute) return invalid();
  return s;
}
const block = new Set(['address','article','aside','blockquote','caption','center','dd','div','dl','dt','fieldset','footer','h1','h2','h3','h4','h5','h6','header','li','nav','ol','p','pre','section','table','tbody','td','th','tr','ul']);
/** Rules are information, not an interactive campaign or a media feed. Keep
 * the configured readable text and paragraph/list structure; do not execute
 * HTML, apply author CSS, navigate rule links or load embedded rule media. */
export function inviteRuleText(html: string): string {
  const out: string[] = [];
  function visit(node: DiyPresentationHtmlNode) {
    if (node.type === 'text') { out.push(decodeDiyPresentationAttribute(node.text)); return; }
    if (node.name === 'br' || node.name === 'hr') { out.push('\n'); return; }
    if (node.name === 'img' || node.name === 'video') {
      out.push(node.name === 'img' ? '[规则图片略]' : '[规则视频略]'); return;
    }
    if (block.has(node.name)) out.push('\n');
    if (node.name === 'li') out.push('• ');
    node.children.forEach(visit);
    if (block.has(node.name)) out.push('\n');
  }
  diyPresentationHtmlTree(html).forEach(visit);
  return out.join('').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/gu, '')
    .replace(/\r\n?/gu, '\n').replace(/[ \t\u00a0]+/gu, ' ').replace(/ *\n */gu, '\n').replace(/\n{3,}/gu, '\n\n').trim();
}
function decodeAvatar(value: unknown): Pick<InvitedFriend, 'avatar' | 'avatarExpiresAt'> {
  const source = text(value, 8192), empty = { avatar: '', avatarExpiresAt: null };
  if (!source || source !== source.trim()) return empty;
  const classified = classifyProductMediaReference(source);
  if (classified.kind === 'invalid') return empty;
  if (classified.kind === 'public') return { avatar: classified.reference, avatarExpiresAt: null };
  // The API resolves each avatar against its own persisted direct child and
  // issues a canonical relative capability only. Never render other private
  // URL aliases, a bare reference, or a capability on an arbitrary origin.
  if (!source.startsWith(classified.reference + '?') || !memberRightResolvedMedia(source, 0)) return empty;
  try {
    const expiresAt = Number(new URL(source, 'https://invite.invalid').searchParams.get('expires')) * 1000;
    return Number.isSafeInteger(expiresAt) && expiresAt > 0 ? { avatar: source, avatarExpiresAt: expiresAt } : empty;
  } catch { return empty; }
}
export function inviteFriendAvatar(row: InvitedFriend, now = Date.now()): string {
  if (row.avatarExpiresAt !== null && (row.avatarExpiresAt <= now || !memberRightResolvedMedia(row.avatar, now))) return '';
  return memberLevelImage(row.avatar);
}
export function decodeInviteFriend(value: unknown, owner: number, query: InviteFriendQuery): InviteFriendPage {
  const v = object(value);
  keys(v, 'agreement,count,limit,list,owner_uid,page,price,tab,version');
  if (v.version !== 1 || integer(v.owner_uid, 1) !== owner || v.tab !== query.tab || v.page !== query.page || v.limit !== query.limit
    || (query.tab !== 0 && query.tab !== 1) || integer(query.page, 1, INVITE_FRIEND_MAX_PAGE) !== query.page || query.limit !== INVITE_FRIEND_LIMIT
    || !Array.isArray(v.list)) return invalid();
  const count = integer(v.count), price = decimal(v.price), agreement = text(v.agreement, 200000);
  if (agreement.length > 200000) return invalid();
  if (v.list.length !== Math.min(INVITE_FRIEND_LIMIT, Math.max(0, count - (query.page - 1) * INVITE_FRIEND_LIMIT))) return invalid();
  const list = Array.from(v.list, value => {
    const row = object(value); keys(row, 'avatar,nickname,spread_time,uid');
    const uid = integer(row.uid, 1), nickname = text(row.nickname, 60);
    if (uid === owner || /[\u0000-\u001f\u007f]/u.test(nickname) || nickname !== nickname.trim()) return invalid();
    return { uid, nickname, spread_time: inviteTime(row.spread_time), ...decodeAvatar(row.avatar) };
  });
  if (list.some((row, index) => index > 0 && list[index - 1].uid <= row.uid)) return invalid();
  return { owner_uid: owner, query: { ...query }, price, agreement, ruleText: inviteRuleText(agreement), count, list };
}
export function createInviteFriendRequests(current: () => boolean, query: InviteFriendQuery) {
  const scope = createUserCenterRequests(current);
  return { ...scope, read: async () => decodeInviteFriend(await scope.request('v2/agent/invite_dashboard', 'GET', { ...query }, true), scope.owner.uid, query) };
}
export type InviteFriendRequests = ReturnType<typeof createInviteFriendRequests>;
