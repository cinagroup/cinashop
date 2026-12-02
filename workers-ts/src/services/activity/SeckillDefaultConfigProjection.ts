import type { SystemConfigValueWithPresence } from '@/dao/system/SystemConfigDao';
import { legacyPhpJsonDecodeWire } from '@/utils/legacy-php-json';
import { ServiceUnavailableException } from '@/utils/errors';

export const SECKILL_DEFAULT_CONFIG_KEYS = [
  'site_url', 'routine_contact_type', 'site_name', 'share_qrcode',
  'store_self_mention', 'store_func_status', 'product_poster_title',
] as const;
type ConfigKey = typeof SECKILL_DEFAULT_CONFIG_KEYS[number];
export type SeckillDefaultConfigFrame = Readonly<Record<ConfigKey, Readonly<SystemConfigValueWithPresence>>>;
export interface SeckillDefaultConfigProjection {
  readonly topFields: Readonly<{
    routine_contact_type: unknown;
    store_func_status: number;
    store_self_mention: number;
    site_name: unknown;
    share_qrcode: unknown;
    product_poster_title: unknown;
  }>;
  readonly siteUrl: unknown;
  readonly shareQrcodeTruthy: boolean;
}

const invalidFrame = (): never => { throw new ServiceUnavailableException('秒杀配置来源不完整，请核对数据'); };
const unsafeCast = (): never => { throw new ServiceUnavailableException('秒杀配置整数无法安全精确表示，请核对数据'); };

function exactObject(input: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(input))) return invalidFrame();
  const ownKeys = Reflect.ownKeys(input);
  if (ownKeys.length !== keys.length || ownKeys.some(key => typeof key !== 'string' || !keys.includes(key))) return invalidFrame();
  const result: Record<string, unknown> = Object.create(null);
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (!descriptor?.enumerable || !('value' in descriptor)) return invalidFrame();
    result[key] = descriptor.value;
  }
  return result;
}

function captureFrame(input: unknown): SeckillDefaultConfigFrame {
  const source = exactObject(input, SECKILL_DEFAULT_CONFIG_KEYS);
  const frame = Object.create(null) as Record<ConfigKey, Readonly<SystemConfigValueWithPresence>>;
  for (const key of SECKILL_DEFAULT_CONFIG_KEYS) {
    const row = exactObject(source[key], ['exists', 'value']);
    if (typeof row.exists !== 'boolean' || typeof row.value !== 'string' || (!row.exists && row.value !== '')) return invalidFrame();
    frame[key] = Object.freeze({ exists: row.exists, value: row.value });
  }
  return Object.freeze(frame);
}

function decoded(row: Readonly<SystemConfigValueWithPresence>): unknown {
  // The target config value is varchar(5000): a Unicode scalar occupies at
  // most two UTF-16 units. This is a decode-capacity boundary, not a DB proof.
  // `more` fills missing/null ordinary keys with '', not its callers' ??0/1.
  return row.exists ? legacyPhpJsonDecodeWire(row.value, 10_000) ?? '' : '';
}

function phpTruthy(value: unknown): boolean {
  if (value === false || value === null || value === 0 || value === '' || value === '0') return false;
  if (Array.isArray(value)) return value.length !== 0;
  if (typeof value === 'object' && value !== null) return Object.keys(value).length !== 0;
  return true;
}

function phpInt(value: unknown): number {
  if (typeof value === 'boolean') return value ? 1 : 0;
  // json_decode(..., true) makes JSON objects PHP arrays as well as JSON lists.
  if (value !== null && typeof value === 'object') return phpTruthy(value) ? 1 : 0;
  if (value === null) return 0;
  let numeric: number;
  if (typeof value === 'number') numeric = value;
  else if (typeof value === 'string') {
    // PHP's numeric prefix accepts ASCII numeric whitespace, decimal and
    // exponent syntax. Nonnumeric strings cast to zero; no JS hex coercion.
    const prefix = value.match(/^[\t\n\v\f\r ]*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/u);
    if (!prefix) return 0;
    numeric = Number(prefix[0]);
  } else return unsafeCast();
  const result = Math.trunc(numeric);
  // PHP platform-width overflow and int64 values outside the exact JS range
  // are not approximated. Do not return the wrong integer to the assembler.
  if (!Number.isSafeInteger(result)) return unsafeCast();
  return result === 0 ? 0 : result;
}

/** Pure projection of the existing seven-key PHP `SystemConfigService::more`
 * caller. The exact supplied frame is mandatory. No configuration, database,
 * cache or permission access takes place here. The decoder preserves supported
 * PHP associative-array/list shapes but not original object key order, unsafe
 * integer tokens, or every PHP float JSON serialization spelling. siteUrl is
 * deliberately raw (no URL admission), and the QR flag is only PHP truthiness
 * (not WeChat request detection, provider/QR authorization or dispatch). */
export function projectSeckillDefaultConfig(input: unknown): SeckillDefaultConfigProjection {
  const frame = captureFrame(input);
  const storeFuncStatus = phpInt(decoded(frame.store_func_status));
  const shareQrcode = decoded(frame.share_qrcode);
  return Object.freeze({
    topFields: Object.freeze({
      routine_contact_type: decoded(frame.routine_contact_type),
      store_func_status: storeFuncStatus,
      store_self_mention: storeFuncStatus ? phpInt(decoded(frame.store_self_mention)) : 0,
      site_name: decoded(frame.site_name),
      share_qrcode: shareQrcode,
      product_poster_title: decoded(frame.product_poster_title),
    }),
    siteUrl: decoded(frame.site_url),
    shareQrcodeTruthy: phpTruthy(shareQrcode),
  });
}
