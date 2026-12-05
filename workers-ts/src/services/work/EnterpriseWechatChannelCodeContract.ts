import { ValidateException } from '@/utils/errors';

/** Pure author contract. Corp/current-member/tag/media ownership belongs to the
 * service; accepting a URL here neither fetches it nor authorizes its delivery. */
export const CHANNEL_CODE_TIME_ZONE = 'Asia/Shanghai';
export const MAX_CHANNEL_CODE_MEMBERS = 100;
export const MAX_CHANNEL_CODE_WELCOME_TEXT_BYTES = 3_000;
export const CHANNEL_CODE_AUTHOR_FIELDS = [
  'type', 'name', 'cate_id', 'label_id', 'reserve_userid', 'userids',
  'skip_verify', 'add_upper_limit', 'welcome_words', 'status', 'welcome_type',
  'cycle', 'useridLimit',
] as const;

export type ChannelCodeFlag = 0 | 1;
export type ChannelCodeWeekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export interface ChannelCodeCycle {
  userids: string[];
  /** Fixed PHP spelling; Sunday=0, Saturday=6. */
  wokr_time: ChannelCodeWeekday[];
  start_time: string;
  end_time: string;
}
export interface ChannelCodeUserLimit { userid: string; max: number }
export type ChannelCodeWelcomeAttachment =
  | { msgtype: 'image'; image: { pic_url: string; media_id?: string } }
  | { msgtype: 'link'; link: { title: string; url: string; desc?: string; picurl?: string } }
  | { msgtype: 'miniprogram'; miniprogram: {
    title: string; appid: string; page: string; pic_url: string; pic_media_id?: string;
  } }
  | { msgtype: 'video'; video: { url: string; media_id?: string } }
  | { msgtype: 'file'; file: { url: string; media_id?: string } };
export interface ChannelCodeWelcome {
  text: { content: string };
  attachments: ChannelCodeWelcomeAttachment[];
}
/** The PHP controller's omitted welcome_words default is the empty array. */
export type ChannelCodeWelcomeWords = ChannelCodeWelcome | [];
export interface ChannelCodeAuthor {
  type: ChannelCodeFlag;
  name: string;
  cate_id: number;
  label_id: string[];
  reserve_userid: string[];
  userids: string[];
  skip_verify: ChannelCodeFlag;
  add_upper_limit: ChannelCodeFlag;
  welcome_words: ChannelCodeWelcomeWords;
  status: ChannelCodeFlag;
  welcome_type: ChannelCodeFlag;
  cycle: ChannelCodeCycle[];
  useridLimit: ChannelCodeUserLimit[];
}
export interface ChannelCodeClock { weekday: ChannelCodeWeekday; time: string }
/** Already isolated by the caller to the channel's corp. Counts include all
 * days/channels and deleted legacy follow rows, matching the fixed DAO query. */
export type ChannelCodeCumulativeFollowCounts = ReadonlyMap<string, number>;

type RecordValue = Record<string, unknown>;
function invalid(field: string): never {
  throw new ValidateException(`渠道码字段无效: ${field}`);
}
function object(value: unknown, fields: readonly string[], field: string): RecordValue {
  if (value === null || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value) as object | null)
    || Object.keys(value).some(key => !fields.includes(key))) return invalid(field);
  return value as RecordValue;
}
function own(value: RecordValue, key: string, fallback: unknown): unknown {
  return Object.hasOwn(value, key) ? value[key] : fallback;
}
function string(value: unknown, field: string, empty = false): string {
  if (typeof value !== 'string' || /[\u0000\ud800-\udfff]/u.test(value)
    || (!empty && value.trim().length === 0)) return invalid(field);
  return value;
}
function identifier(value: unknown, field: string, empty = false): string {
  const result = string(value, field, empty);
  if (/[\s\u0000-\u001f\u007f\\]/u.test(result)) return invalid(field);
  return result;
}
function integer(value: unknown, field: string, min = 0, max = 2_147_483_647): number {
  const result = typeof value === 'string' && /^\d+$/u.test(value) ? Number(value) : value;
  if (typeof result !== 'number' || !Number.isSafeInteger(result) || result < min || result > max) return invalid(field);
  return result;
}
function flag(value: unknown, field: string): ChannelCodeFlag {
  return integer(value, field, 0, 1) as ChannelCodeFlag;
}
function list(value: unknown, field: string, memberLimit = false): string[] {
  if (!Array.isArray(value) || memberLimit && value.length > MAX_CHANNEL_CODE_MEMBERS) return invalid(field);
  return Array.from(value).map(item => identifier(item, field));
}
function time(value: unknown, field: string): string {
  if (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(value)) return invalid(field);
  return value;
}
function reference(value: unknown, field: string, absolute = false): string {
  const result = identifier(value, field);
  if (!absolute && result.startsWith('/') && !result.startsWith('//')) return result;
  let parsed: URL;
  try { parsed = new URL(result); } catch { return invalid(field); }
  if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password) return invalid(field);
  return result;
}
function welcomeRequired(value: unknown, field: string, opaque = false): string {
  const result = opaque ? identifier(value, field) : string(value, field);
  // PHP empty('0') is true in the fixed required welcome-field checks.
  if (result === '0') return invalid(field);
  return result;
}
function optionalId(value: RecordValue, key: string, field: string): Record<string, string> {
  return Object.hasOwn(value, key) ? { [key]: identifier(value[key], field, true) } : {};
}
function attachment(value: unknown): ChannelCodeWelcomeAttachment {
  const row = object(value, ['msgtype', 'image', 'link', 'miniprogram', 'video', 'file'], 'welcome_words.attachments');
  const type = row.msgtype;
  if (!['image', 'link', 'miniprogram', 'video', 'file'].includes(type as string)
    || Object.keys(row).some(key => key !== 'msgtype' && key !== type)) return invalid('attachments.msgtype');
  if (type === 'image') {
    const item = object(row.image, ['pic_url', 'media_id'], 'image');
    return { msgtype: type, image: {
      pic_url: reference(item.pic_url, 'image.pic_url'), ...optionalId(item, 'media_id', 'image.media_id'),
    } };
  }
  if (type === 'miniprogram') {
    const item = object(row.miniprogram, ['title', 'appid', 'page', 'pic_url', 'pic_media_id'], 'miniprogram');
    return { msgtype: type, miniprogram: {
      title: welcomeRequired(item.title, 'miniprogram.title'), appid: welcomeRequired(item.appid, 'miniprogram.appid', true),
      page: welcomeRequired(item.page, 'miniprogram.page', true), pic_url: reference(item.pic_url, 'miniprogram.pic_url'),
      ...optionalId(item, 'pic_media_id', 'miniprogram.pic_media_id'),
    } };
  }
  if (type === 'link') {
    const item = object(row.link, ['title', 'url', 'desc', 'picurl'], 'link');
    return { msgtype: type, link: {
      title: welcomeRequired(item.title, 'link.title'), url: reference(item.url, 'link.url', true),
      ...(Object.hasOwn(item, 'desc') ? { desc: string(item.desc, 'link.desc', true) } : {}),
      ...(Object.hasOwn(item, 'picurl') ? { picurl: item.picurl === '' ? '' : reference(item.picurl, 'link.picurl') } : {}),
    } };
  }
  if (type === 'video' || type === 'file') {
    const item = object(row[type], ['url', 'media_id'], type);
    const media = { url: reference(item.url, `${type}.url`), ...optionalId(item, 'media_id', `${type}.media_id`) };
    return type === 'video' ? { msgtype: type, video: media } : { msgtype: type, file: media };
  }
  return invalid('attachments.msgtype');
}

/** No attachment is silently removed, including PHP's previously dropped links.
 * This only validates author input; the service must materialize/authorize every
 * accepted media variant before making the operation deliverable. */
export function normalizeChannelCodeWelcome(value: unknown, welcomeType: ChannelCodeFlag): ChannelCodeWelcomeWords {
  if (Array.isArray(value)) {
    if (value.length !== 0 || welcomeType !== 1) return invalid('welcome_words');
    return [];
  }
  const row = object(value, ['text', 'attachments'], 'welcome_words');
  const text = object(own(row, 'text', {}), ['content'], 'welcome_words.text');
  const content = string(own(text, 'content', ''), 'welcome_words.text.content', true);
  if (new TextEncoder().encode(content).byteLength > MAX_CHANNEL_CODE_WELCOME_TEXT_BYTES) return invalid('welcome_words.text.content');
  const rawAttachments = own(row, 'attachments', []);
  if (!Array.isArray(rawAttachments)) return invalid('welcome_words.attachments');
  const attachments = Array.from(rawAttachments).map(attachment);
  if (welcomeType === 0 && (!content || content === '0') && attachments.length === 0) return invalid('welcome_words');
  return { text: { content }, attachments };
}
function cycle(value: unknown): ChannelCodeCycle {
  const row = object(value, ['userids', 'wokr_time', 'start_time', 'end_time'], 'cycle');
  if (!Array.isArray(row.wokr_time)) return invalid('cycle.wokr_time');
  return {
    userids: list(row.userids, 'cycle.userids', true),
    wokr_time: Array.from(row.wokr_time).map(day => integer(day, 'cycle.wokr_time', 0, 6) as ChannelCodeWeekday),
    start_time: time(row.start_time, 'cycle.start_time'), end_time: time(row.end_time, 'cycle.end_time'),
  };
}

/** Full replacement author contract, not PATCH. Defaults are the fixed PHP
 * controller's defaults; required fields and the selected branch still validate.
 * Intentional correction: inherited welcomes (welcome_type=1) may omit unused
 * welcome_words. The PHP validator's unconditional require is not reproduced.
 * All arrays retain order, duplicates and all accepted entries. */
export function normalizeChannelCodeAuthor(value: unknown): ChannelCodeAuthor {
  const row = object(value, CHANNEL_CODE_AUTHOR_FIELDS, 'body');
  const name = string(own(row, 'name', ''), 'name');
  if ([...name].length > 50 || /[\u0000-\u001f\u007f]/u.test(name)) return invalid('name');
  const type = flag(own(row, 'type', 0), 'type');
  const welcomeType = flag(own(row, 'welcome_type', 0), 'welcome_type');
  const userids = list(own(row, 'userids', []), 'userids', true);
  const reserve = list(own(row, 'reserve_userid', []), 'reserve_userid', true);
  const labels = list(own(row, 'label_id', []), 'label_id');
  const rawCycles = own(row, 'cycle', []), rawLimits = own(row, 'useridLimit', []);
  if (!Array.isArray(rawCycles) || !Array.isArray(rawLimits)) return invalid('cycle/useridLimit');
  const cycles = Array.from(rawCycles).map(cycle);
  const limits = Array.from(rawLimits).map(value => {
    const item = object(value, ['userid', 'max'], 'useridLimit');
    return { userid: identifier(item.userid, 'useridLimit.userid'), max: integer(item.max, 'useridLimit.max') };
  });
  const addUpperLimit = flag(own(row, 'add_upper_limit', 0), 'add_upper_limit');
  if (reserve.length === 0 || labels.length === 0 || type === 0 && userids.length === 0
    || type === 1 && cycles.length === 0 || addUpperLimit === 1 && limits.length === 0) return invalid('members/cycle/limits/labels');
  // PHP counts configured appearances per weekday before selecting/deduplicating.
  const daily = new Array<number>(7).fill(0);
  if (type === 1) for (const item of cycles) for (const day of item.wokr_time) {
    daily[day] += item.userids.length;
    if (daily[day] > MAX_CHANNEL_CODE_MEMBERS) return invalid('cycle.member_count');
  }
  return {
    type, name, cate_id: integer(own(row, 'cate_id', 0), 'cate_id', 1), label_id: labels,
    reserve_userid: reserve, userids, skip_verify: flag(own(row, 'skip_verify', 0), 'skip_verify'),
    add_upper_limit: addUpperLimit, welcome_words: normalizeChannelCodeWelcome(own(row, 'welcome_words', []), welcomeType),
    status: flag(own(row, 'status', 0), 'status'), welcome_type: welcomeType, cycle: cycles, useridLimit: limits,
  };
}

const shanghaiClock = new Intl.DateTimeFormat('en-US', {
  timeZone: CHANNEL_CODE_TIME_ZONE, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const weekdays: Readonly<Record<string, ChannelCodeWeekday>> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
export function channelCodeShanghaiClock(at: Date | number): ChannelCodeClock {
  const date = typeof at === 'number' ? new Date(at) : at;
  if (!(date instanceof Date) || !Number.isFinite(date.getTime())) return invalid('at');
  const parts = shanghaiClock.formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(item => item.type === type)?.value;
  const weekday = weekdays[part('weekday') ?? ''];
  if (weekday === undefined) return invalid('at.weekday');
  return { weekday, time: time(`${part('hour')}:${part('minute')}`, 'at.time') };
}

/** Missing counts are zero (the deliberate legacy zero-count bug fix). Missing
 * limits fail closed. Duplicate limit rows retain PHP's last-row-wins behavior. */
export function applyChannelCodeCumulativeLimits(
  userids: readonly string[], limits: readonly ChannelCodeUserLimit[], counts: ChannelCodeCumulativeFollowCounts,
): string[] {
  const maxima = new Map(limits.map(item => [item.userid, item.max]));
  return userids.filter(userid => {
    const count = counts.get(userid) ?? 0, max = maxima.get(userid);
    if (!Number.isSafeInteger(count) || count < 0) return invalid('cumulative_follow_count');
    return max !== undefined && max > count;
  });
}
export function selectChannelCodeMembersAtClock(
  author: ChannelCodeAuthor, clock: ChannelCodeClock, counts: ChannelCodeCumulativeFollowCounts = new Map(),
): string[] {
  integer(clock.weekday, 'clock.weekday', 0, 6); time(clock.time, 'clock.time');
  let selected = [...author.userids];
  if (author.type === 1) {
    const active: string[] = [];
    for (const item of author.cycle) {
      // An overnight start>end never matches PHP. Authors must split it into
      // two day segments; equal endpoints mean the entire specified weekday.
      if (item.wokr_time.includes(clock.weekday)
        && (item.start_time === item.end_time || item.start_time <= clock.time && clock.time <= item.end_time)) active.push(...item.userids);
    }
    selected = [...new Set(active)];
  }
  if (selected.length > MAX_CHANNEL_CODE_MEMBERS) selected = [];
  if (author.add_upper_limit === 1) selected = applyChannelCodeCumulativeLimits(selected, author.useridLimit, counts);
  // Reserve is the PHP final fallback; it is not subject to the primary limits.
  return selected.length > 0 ? selected : [...author.reserve_userid];
}
/** `at` is an instant (epoch milliseconds), not server-local wall time. */
export function selectChannelCodeMembers(
  author: ChannelCodeAuthor, at: Date | number, counts: ChannelCodeCumulativeFollowCounts = new Map(),
): string[] {
  return selectChannelCodeMembersAtClock(author, channelCodeShanghaiClock(at), counts);
}
/** For one batched authority lookup. Never use imported history as ownership. */
export function channelCodeReferencedMembers(author: ChannelCodeAuthor): string[] {
  return [...new Set([...author.userids, ...author.reserve_userid, ...author.cycle.flatMap(item => item.userids), ...author.useridLimit.map(item => item.userid)])];
}
