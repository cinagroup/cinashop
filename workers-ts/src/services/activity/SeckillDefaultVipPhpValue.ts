import { ValidateException } from '@/utils/errors';

const NUMERIC = /^[\t\n\v\f\r ]*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?[\t\n\v\f\r ]*$/u;
const invalid = (): never => { throw new ValidateException('秒杀会员价或缩略图配置来源无效'); };

/** Values observed after the original single/batch call and PHP JSON decode,
 * never a read of configuration or an inferred default. Reject absent/invalid
 * JS values rather than using PHP null as a stand-in for unknown source data. */
export function seckillObservedPhpTruthy(value: unknown): boolean {
  if (value === null || value === false || value === '' || value === '0' || value === 0) return false;
  if (typeof value === 'number') return Number.isFinite(value) ? true : invalid();
  if (typeof value === 'string' || typeof value === 'boolean') return true;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'object' && value !== null && [null, Object.prototype].includes(Object.getPrototypeOf(value))) {
    // sys_config json_decode(..., true) treats JSON objects as PHP arrays.
    const keys = Reflect.ownKeys(value);
    if (keys.some(key => typeof key !== 'string' ||
        !Object.getOwnPropertyDescriptor(value, key)?.enumerable ||
        !('value' in Object.getOwnPropertyDescriptor(value, key)!))) return invalid();
    return keys.length > 0;
  }
  return invalid();
}

/** MemberCardServices compares its third argument loosely to integer -1
 * before deciding whether to make another sys_config call. In particular,
 * boolean true loosely compares equal to -1 but string "true" does not. */
export function seckillObservedPhpEqualsMinusOne(value: unknown): boolean {
  seckillObservedPhpTruthy(value); // reject unsupported observations
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value === -1;
  return typeof value === 'string' && NUMERIC.test(value) && Number(value) === -1;
}

/** Only the integer dimension subset supported by the actual target image
 * transform. No clamping or guessing a provider failure for other values. */
export function seckillObservedPositiveImageDimension(value: unknown): number {
  const numeric = typeof value === 'number' ? value
    : typeof value === 'string' && NUMERIC.test(value) ? Number(value) : NaN;
  if (!Number.isSafeInteger(numeric) || numeric <= 0) return invalid();
  return numeric;
}
