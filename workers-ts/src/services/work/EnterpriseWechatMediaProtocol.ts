/** Temporary media for channel welcome attachments. Bytes must come from an
 * approved stored asset; this module never fetches an author-supplied URL.
 * Official upload limits: path/90253 (2024-07-22), media IDs live three days. */
export type EnterpriseWechatTemporaryMediaType = 'image' | 'video' | 'file';
export interface EnterpriseWechatTemporaryMediaInput {
  type: EnterpriseWechatTemporaryMediaType;
  filename: string;
  contentType: string;
  bytes: Uint8Array;
}
export interface EnterpriseWechatTemporaryMedia {
  type: EnterpriseWechatTemporaryMediaType;
  filename: string;
  contentType: string;
  bytes: ArrayBuffer;
}
export interface EnterpriseWechatTemporaryMediaReceipt {
  type: EnterpriseWechatTemporaryMediaType;
  mediaId: string;
  createdAt: number;
}
export const ENTERPRISE_WECHAT_TEMPORARY_MEDIA_LIMITS = {
  image: 10 * 1024 * 1024,
  video: 10 * 1024 * 1024,
  file: 20 * 1024 * 1024,
} as const;
const encoder = new TextEncoder();
const MAX_PG_INTEGER = 2_147_483_647;
function typedArrayGetter(name: 'byteLength' | 'buffer' | typeof Symbol.toStringTag) {
  const get = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype), name)?.get;
  if (!get) throw Error('enterprise_wechat_typed_array_intrinsic_unavailable');
  return get;
}
const typedArrayByteLength = typedArrayGetter('byteLength');
const typedArrayBuffer = typedArrayGetter('buffer');
const typedArrayBrand = typedArrayGetter(Symbol.toStringTag);
const arrayBufferByteLength = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'byteLength')!.get!;
const copyTypedArray = Uint8Array.prototype.set;
function invalid(): never { throw new TypeError('enterprise_wechat_temporary_media_invalid'); }
function fields(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid();
  const descriptors = Object.getOwnPropertyDescriptors(value);
  if (Object.getOwnPropertySymbols(value).length || Object.values(descriptors).some(d => !Object.hasOwn(d, 'value'))) invalid();
  return Object.fromEntries(Object.entries(descriptors).map(([key, d]) => [key, d.value]));
}
function mediaType(value: unknown): EnterpriseWechatTemporaryMediaType {
  if (value !== 'image' && value !== 'video' && value !== 'file') invalid();
  return value;
}
/** Returns a private byte copy so a caller cannot alter a validated request
 * while credential lookup or a provider retry is in flight. The signatures
 * below check container identity only; the provider validates the full media. */
export function normalizeEnterpriseWechatTemporaryMedia(value: unknown): EnterpriseWechatTemporaryMedia {
  const row = fields(value);
  if (Object.keys(row).length !== 4 || !['type', 'filename', 'contentType', 'bytes'].every(k => Object.hasOwn(row, k))) invalid();
  const type = mediaType(row.type), filename = row.filename, contentType = row.contentType;
  if (typeof filename !== 'string' || !filename || filename !== filename.trim()
    || encoder.encode(filename).byteLength > 255 || /[\p{Cc}\u2028\u2029\ud800-\udfff"\\/]/u.test(filename)
    || filename === '.' || filename === '..') invalid();
  if (typeof contentType !== 'string' || contentType.length > 127
    || !/^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/.test(contentType)) invalid();
  // Typed-array instances can shadow .byteLength, .buffer and .set. Read the
  // actual internal slots once, without consulting any caller-owned getter.
  // A shared buffer is refused so another agent cannot change bytes while
  // they are being validated/copied. Proxies fail this intrinsic brand check.
  let byteLength: number;
  try {
    if (typedArrayBrand.call(row.bytes) !== 'Uint8Array') invalid();
    byteLength = typedArrayByteLength.call(row.bytes) as number;
    arrayBufferByteLength.call(typedArrayBuffer.call(row.bytes));
  } catch { invalid(); }
  if (byteLength <= 5 || byteLength > ENTERPRISE_WECHAT_TEMPORARY_MEDIA_LIMITS[type]) invalid();
  const bytes = new Uint8Array(byteLength);
  try { copyTypedArray.call(bytes, row.bytes as Uint8Array); } catch { invalid(); }
  if (type === 'image') {
    const png = [137,80,78,71,13,10,26,10].every((b, i) => bytes[i] === b);
    const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    if (!((png && contentType === 'image/png' && /\.png$/i.test(filename))
      || (jpeg && contentType === 'image/jpeg' && /\.(?:jpg|jpeg)$/i.test(filename)))) invalid();
  }
  if (type === 'video' && (contentType !== 'video/mp4' || !/\.mp4$/i.test(filename)
    || bytes.byteLength < 12 || ![102,116,121,112].every((b, i) => bytes[i + 4] === b))) invalid();
  return { type, filename, contentType, bytes: bytes.buffer };
}

/** A partial acknowledgement must never fabricate a media ID or lifetime. */
export function readEnterpriseWechatTemporaryMediaReceipt(value: unknown, expected: EnterpriseWechatTemporaryMediaType): EnterpriseWechatTemporaryMediaReceipt {
  const row = fields(value), type = mediaType(row.type);
  if (row.errcode !== 0 || type !== expected || typeof row.media_id !== 'string'
    || !/^[A-Za-z0-9_@.-]{1,512}$/.test(row.media_id)) invalid();
  const createdAt = typeof row.created_at === 'string' && /^[1-9][0-9]{0,9}$/.test(row.created_at)
    ? Number(row.created_at) : row.created_at;
  if (typeof createdAt !== 'number' || !Number.isSafeInteger(createdAt) || createdAt <= 0 || createdAt > MAX_PG_INTEGER) invalid();
  return { type, mediaId: row.media_id, createdAt };
}

/** Cache expiry includes a five-minute safety margin, never a new three-day
 * lifetime calculated from the time an old ACK happens to be consumed. */
export function enterpriseWechatTemporaryMediaExpiresAt(createdAt: number, now: number): number {
  if (![createdAt, now].every(n => Number.isSafeInteger(n) && n > 0 && n <= MAX_PG_INTEGER)
    || createdAt > now + 60) invalid();
  const expiresAt = createdAt + 3 * 86_400 - 300;
  if (expiresAt <= now || expiresAt > MAX_PG_INTEGER) invalid();
  return expiresAt;
}
