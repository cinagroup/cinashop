import { normalizeChannelCodeAuthor, normalizeChannelCodeWelcome, type ChannelCodeAuthor, type ChannelCodeWelcomeAttachment } from '@/services/work/EnterpriseWechatChannelCodeContract';
import { normalizeEnterpriseWechatWelcomeAttachments, normalizeEnterpriseWechatWelcomeMessage, type EnterpriseWechatWelcomeAttachment, type EnterpriseWechatWelcomeMessage } from '@/services/work/EnterpriseWechatWelcomeProtocol';

type MediaKind = 'image' | 'video' | 'file' | 'miniprogram';
/** Trusted caller-supplied lookup, not evidence of tenant authorization. */
export interface WelcomeMediaMapping { index: number; kind: MediaKind; sourceRef: string; mediaId: string }
/** The caller selects and verifies the inherited welcome and parses attachments. */
export interface SelectedInheritedWelcome { content: string; attachments: EnterpriseWechatWelcomeAttachment[] }
export interface CompileWelcomeInput {
  author: ChannelCodeAuthor;
  inherited?: SelectedInheritedWelcome;
  customerName: string;
  media: WelcomeMediaMapping[];
}
export type CompileWelcomeResult =
  | { kind: 'skipped'; payloadSizeNeedsDbValidation: true }
  | { kind: 'message'; message: EnterpriseWechatWelcomeMessage; payloadSizeNeedsDbValidation: true };

function fail(reason: string): never { throw new Error(`channel_welcome_compile:${reason}`); }
/** Bound ordinary input before normalizers parse or copy its strings. This is
 * not a boundary against Proxy traps or other adversarial JavaScript objects. */
function boundInput(input: unknown): void {
  let nodes = 1, units = 0;
  const pending: {value: unknown; depth: number}[] = [{value: input, depth: 0}];
  const count = (text: string) => {
    units += text.length;
    if (text.length > 65_536 || units > 262_144) fail('input_limit');
  };
  const add = (value: unknown, depth: number) => {
    if (++nodes > 20_000 || depth > 20) fail('input_limit');
    pending.push({value, depth});
  };
  while (pending.length) {
    const {value, depth} = pending.pop()!;
    if (typeof value === 'string') { count(value); continue; }
    if (value === null || value === undefined || typeof value === 'boolean' || typeof value === 'number') continue;
    if (typeof value !== 'object') return fail('input_invalid');
    if (Array.isArray(value)) {
      if (value.length > 5_000) return fail('input_limit');
      for (let i = 0; i < value.length; i++) {
        const descriptor = Object.getOwnPropertyDescriptor(value, String(i));
        if (!descriptor || !Object.hasOwn(descriptor, 'value')) return fail('input_invalid');
        add(descriptor.value, depth + 1);
      }
    } else {
      for (const key in value) {
        if (!Object.hasOwn(value, key)) continue;
        count(key);
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        if (!descriptor || !Object.hasOwn(descriptor, 'value')) return fail('input_invalid');
        add(descriptor.value, depth + 1);
      }
    }
  }
}
const customerToken = '##客户名称##';
/** Literal token expansion without building an unbounded intermediate string. */
function* expanded(content: string, name: string): Generator<string> {
  let offset = 0;
  while (true) {
    const next = content.indexOf(customerToken, offset);
    const end = next < 0 ? content.length : next;
    while (offset < end) {
      const codepoint = content.codePointAt(offset)!;
      yield String.fromCodePoint(codepoint);
      offset += codepoint > 0xffff ? 2 : 1;
    }
    if (next < 0) return;
    yield* name;
    offset = next + customerToken.length;
  }
}
function substitutedText(content: string, name: string): string {
  if (content.length > 65_536) return fail('content_input_limit');
  if (/[\u0000\ud800-\udfff]/u.test(content)) return fail('content_invalid');
  // PHP replaces the token without trimming whitespace, including space-only text.
  let size = 0;
  const output: string[] = [];
  for (const char of expanded(content, name)) {
    const cp = char.codePointAt(0)!;
    const bytes = cp <= 0x7f ? 1 : cp <= 0x7ff ? 2 : cp <= 0xffff ? 3 : 4;
    if (size + bytes > 4_000) return fail('welcome_text_too_large');
    output.push(char); size += bytes;
  }
  return output.join('');
}
function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}
/** Lower bound only: string values remain present in the eventual JSON payload. */
function rawStringBytes(value: unknown): number {
  if (typeof value === 'string') return new TextEncoder().encode(value).byteLength;
  if (value && typeof value === 'object') return Object.values(value).reduce<number>((sum, child) => sum + rawStringBytes(child), 0);
  return 0;
}

/**
 * Pure per-callback transformation of trusted ordinary data. The caller must
 * authorize every mapped asset and bind the selected inherited welcome, tenant,
 * customer, event, expiry and eventual send. This is not an authorization or
 * malicious-JavaScript-object boundary and performs no IO or database checks.
 */
export function compileChannelWelcome(input: CompileWelcomeInput): CompileWelcomeResult {
  boundInput(input);
  const author = normalizeChannelCodeAuthor(input.author);
  // workClient.name is varchar(50); the preliminary UTF-16 bound avoids
  // materializing an arbitrarily large codepoint array from untrusted data.
  if (typeof input.customerName !== 'string' || input.customerName.length > 100
    || /[\u0000\ud800-\udfff]/u.test(input.customerName) || Array.from(input.customerName).length > 50) return fail('customer_name_invalid');
  if (!Array.isArray(input.media) || input.media.length > 9) return fail('media_invalid');
  const mappings = new Map<number, WelcomeMediaMapping>();
  for (const item of input.media) {
    if (!item || !Number.isSafeInteger(item.index) || item.index < 0 || mappings.has(item.index)
      || !['image', 'video', 'file', 'miniprogram'].includes(item.kind)
      || typeof item.sourceRef !== 'string' || typeof item.mediaId !== 'string') return fail('media_invalid');
    mappings.set(item.index, item);
  }
  const use = (index: number, kind: MediaKind, sourceRef: string, suppliedId?: string): string => {
    const item = mappings.get(index);
    if (!item || item.kind !== kind || item.sourceRef !== sourceRef
      || suppliedId !== undefined && item.mediaId !== suppliedId) return fail('media_mismatch');
    mappings.delete(index);
    return item.mediaId;
  };
  let content: string;
  let attachments: EnterpriseWechatWelcomeAttachment[];
  if (author.welcome_type === 0) {
    if (input.inherited !== undefined) return fail('unexpected_inherited');
    const welcome = normalizeChannelCodeWelcome(author.welcome_words, 0);
    if (Array.isArray(welcome)) return fail('inline_missing');
    content = welcome.text.content;
    // PHP resolvingWelcome overwrites prior IDs using the raw URL lookup.
    // Scoped source/media provenance must be verified by the server assembler.
    attachments = welcome.attachments.map((item: ChannelCodeWelcomeAttachment, index): EnterpriseWechatWelcomeAttachment => {
      switch (item.msgtype) {
        case 'image': return { msgtype: 'image', image: { media_id: use(index, 'image', item.image.pic_url) } };
        case 'video': return { msgtype: 'video', video: { media_id: use(index, 'video', item.video.url) } };
        case 'file': return { msgtype: 'file', file: { media_id: use(index, 'file', item.file.url) } };
        case 'miniprogram': return { msgtype: 'miniprogram', miniprogram: { title: item.miniprogram.title,
          appid: item.miniprogram.appid, page: item.miniprogram.page,
          pic_media_id: use(index, 'miniprogram', item.miniprogram.pic_url) } };
        case 'link': return { msgtype: 'link', link: { ...item.link } };
      }
    });
  } else {
    if (!input.inherited || typeof input.inherited.content !== 'string') return fail('inherited_missing');
    content = input.inherited.content;
    attachments = normalizeEnterpriseWechatWelcomeAttachments(input.inherited.attachments);
    attachments.forEach((item, index) => {
      if (item.msgtype === 'link') return;
      const id = item.msgtype === 'miniprogram' ? item.miniprogram.pic_media_id
        : item.msgtype === 'image' ? item.image.media_id
          : item.msgtype === 'video' ? item.video.media_id : item.file.media_id;
      use(index, item.msgtype, id, id);
    });
  }
  if (mappings.size) return fail('media_unused');
  const replaced = substitutedText(content, input.customerName);
  if (!replaced && !attachments.length) return freeze({ kind: 'skipped', payloadSizeNeedsDbValidation: true });
  const message = normalizeEnterpriseWechatWelcomeMessage({
    ...(replaced ? { text: { content: replaced } } : {}),
    ...(attachments.length ? { attachments } : {}),
  });
  if (rawStringBytes(message) > 65_536) return fail('payload_definitely_too_large');
  return freeze({ kind: 'message', message, payloadSizeNeedsDbValidation: true });
}
