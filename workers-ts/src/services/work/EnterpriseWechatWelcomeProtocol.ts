/** Pure send_welcome_msg body contract after media materialization. Upload
 * ownership/expiry, associated miniapps, the welcome_code deadline and customer
 * name substitution are service responsibilities. This module performs no IO. */
export const MAX_ENTERPRISE_WECHAT_WELCOME_TEXT_BYTES = 4_000;
export const MAX_ENTERPRISE_WECHAT_WELCOME_ATTACHMENTS = 9;
export const MAX_ENTERPRISE_WECHAT_WELCOME_LINK_TITLE_BYTES = 128;
export const MAX_ENTERPRISE_WECHAT_WELCOME_LINK_DESCRIPTION_BYTES = 512;
export const MAX_ENTERPRISE_WECHAT_WELCOME_MINIPROGRAM_TITLE_BYTES = 64;
export const MAX_ENTERPRISE_WECHAT_WELCOME_MEDIA_ID_LENGTH = 512;

export interface EnterpriseWechatWelcomeImage { media_id: string }
export interface EnterpriseWechatWelcomeLink {
  title: string;
  url: string;
  desc?: string;
  picurl?: string;
}
export interface EnterpriseWechatWelcomeMiniprogram {
  title: string;
  pic_media_id: string;
  appid: string;
  page: string;
}
export interface EnterpriseWechatWelcomeMedia { media_id: string }
export type EnterpriseWechatWelcomeAttachment =
  | { msgtype: 'image'; image: EnterpriseWechatWelcomeImage }
  | { msgtype: 'link'; link: EnterpriseWechatWelcomeLink }
  | { msgtype: 'miniprogram'; miniprogram: EnterpriseWechatWelcomeMiniprogram }
  | { msgtype: 'video'; video: EnterpriseWechatWelcomeMedia }
  | { msgtype: 'file'; file: EnterpriseWechatWelcomeMedia };
export interface EnterpriseWechatWelcomeMessage {
  text?: { content: string };
  attachments?: EnterpriseWechatWelcomeAttachment[];
}

type JsonRecord = Record<string, unknown>;
const encoder = new TextEncoder();
function invalid(): never { throw new Error('enterprise_wechat_welcome_contract_invalid'); }

/** Inspect data properties, so unknown/accessor fields cannot be dropped or
 * execute user code while the output is being constructed. */
function record(value: unknown, allowed: readonly string[]): JsonRecord {
  try {
    if (value === null || typeof value !== 'object' || Array.isArray(value)
      || ![Object.prototype, null].includes(Object.getPrototypeOf(value) as object | null)) return invalid();
    const output: JsonRecord = {};
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== 'string' || !allowed.includes(key)) return invalid();
      const property = Object.getOwnPropertyDescriptor(value, key);
      if (!property || !Object.hasOwn(property, 'value') || !property.enumerable) return invalid();
      output[key] = property.value;
    }
    return output;
  } catch { return invalid(); }
}

function string(value: unknown, allowEmpty = false, maxBytes?: number): string {
  // In Unicode mode paired surrogates form one astral code point and remain
  // valid; only isolated surrogate code units match this range.
  if (typeof value !== 'string' || /[\u0000\ud800-\udfff]/u.test(value)
    || !allowEmpty && value.length === 0
    || maxBytes !== undefined && encoder.encode(value).byteLength > maxBytes) return invalid();
  return value;
}

function mediaId(value: unknown): string {
  const result = string(value);
  if (result.length > MAX_ENTERPRISE_WECHAT_WELCOME_MEDIA_ID_LENGTH
    || !/^[A-Za-z0-9_@.-]+$/u.test(result)) return invalid();
  return result;
}

function opaque(value: unknown): string {
  const result = string(value);
  if (/[\u0000-\u001f\u007f-\u009f\s\\]/u.test(result)) return invalid();
  return result;
}

/** Preserve accepted URL bytes and fragments. URL parsing may otherwise repair
 * relative schemes, whitespace or backslashes. Encoded controls/backslashes
 * are rejected too; ordinary percent-encoded spaces remain valid URL data. */
function absoluteHttpUrl(value: unknown): string {
  const result = string(value);
  if (!/^https?:\/\/[^/?#]+/iu.test(result)
    || /^https?:\/\/[^/?#]*@/iu.test(result)
    || /[\u0000-\u001f\u007f-\u009f\s\\]/u.test(result)) return invalid();
  let parsed: URL;
  let decoded: string;
  try {
    parsed = new URL(result);
    decoded = decodeURIComponent(result);
  } catch { return invalid(); }
  if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname
    || parsed.username || parsed.password
    || /[\u0000-\u001f\u007f-\u009f\u2028\u2029\\]/u.test(decoded)) return invalid();
  return result;
}

function attachment(value: unknown): EnterpriseWechatWelcomeAttachment {
  const row = record(value, ['msgtype', 'image', 'link', 'miniprogram', 'video', 'file']);
  const type = row.msgtype;
  if (!['image', 'link', 'miniprogram', 'video', 'file'].includes(type as string)
    || Object.keys(row).some(key => key !== 'msgtype' && key !== type)) return invalid();
  if (type === 'image') {
    // Even the official pic_url variant requires upload-image provenance.
    // This materialized contract accepts media_id only, never author URLs.
    const image = record(row.image, ['media_id']);
    return { msgtype: type, image: { media_id: mediaId(image.media_id) } };
  }
  if (type === 'link') {
    const link = record(row.link, ['title', 'url', 'desc', 'picurl']);
    return { msgtype: type, link: {
      title: string(link.title, false, MAX_ENTERPRISE_WECHAT_WELCOME_LINK_TITLE_BYTES),
      url: absoluteHttpUrl(link.url),
      ...(Object.hasOwn(link, 'desc')
        ? { desc: string(link.desc, true, MAX_ENTERPRISE_WECHAT_WELCOME_LINK_DESCRIPTION_BYTES) } : {}),
      ...(Object.hasOwn(link, 'picurl')
        ? { picurl: link.picurl === '' ? '' : absoluteHttpUrl(link.picurl) } : {}),
    } };
  }
  if (type === 'miniprogram') {
    const mini = record(row.miniprogram, ['title', 'pic_media_id', 'appid', 'page']);
    return { msgtype: type, miniprogram: {
      title: string(mini.title, false, MAX_ENTERPRISE_WECHAT_WELCOME_MINIPROGRAM_TITLE_BYTES),
      pic_media_id: mediaId(mini.pic_media_id),
      appid: opaque(mini.appid),
      page: opaque(mini.page),
    } };
  }
  if (type === 'video' || type === 'file') {
    const media = record(row[type], ['media_id']);
    return type === 'video'
      ? { msgtype: type, video: { media_id: mediaId(media.media_id) } }
      : { msgtype: type, file: { media_id: mediaId(media.media_id) } };
  }
  return invalid();
}

/** All five variants retain order and duplicates. Sparse arrays and unknown
 * array properties are rejected, rather than silently reducing the payload. */
export function normalizeEnterpriseWechatWelcomeAttachments(value: unknown): EnterpriseWechatWelcomeAttachment[] {
  let items: unknown[];
  try {
    if (!Array.isArray(value) || value.length > MAX_ENTERPRISE_WECHAT_WELCOME_ATTACHMENTS) return invalid();
    const keys = Reflect.ownKeys(value);
    if (keys.length !== value.length + 1
      || keys.some(key => key !== 'length' && (typeof key !== 'string' || !/^(?:0|[1-9]\d*)$/u.test(key)
        || Number(key) >= value.length))) return invalid();
    items = Array.from({ length: value.length }, (_, index) => {
      const property = Object.getOwnPropertyDescriptor(value, String(index));
      if (!property || !Object.hasOwn(property, 'value') || !property.enumerable) return invalid();
      return property.value as unknown;
    });
  } catch { return invalid(); }
  return items.map(attachment);
}

/** Omitted fields stay omitted, explicit empty text/attachment arrays stay
 * present, and at least one nonempty content/attachment is required. The
 * 4000-byte ceiling applies after the caller's customer-name substitution. */
export function normalizeEnterpriseWechatWelcomeMessage(value: unknown): EnterpriseWechatWelcomeMessage {
  const row = record(value, ['text', 'attachments']);
  const output: EnterpriseWechatWelcomeMessage = {};
  if (Object.hasOwn(row, 'text')) {
    const text = record(row.text, ['content']);
    output.text = { content: string(text.content, true, MAX_ENTERPRISE_WECHAT_WELCOME_TEXT_BYTES) };
  }
  if (Object.hasOwn(row, 'attachments')) {
    output.attachments = normalizeEnterpriseWechatWelcomeAttachments(row.attachments);
  }
  if (!output.text?.content && !output.attachments?.length) return invalid();
  return output;
}
