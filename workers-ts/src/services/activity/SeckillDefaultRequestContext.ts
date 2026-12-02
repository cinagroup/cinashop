import { ValidateException } from '@/utils/errors';

/** Values AFTER the existing PHP-compatible request filtering step. Missing
 * request parameters must already have been filled with the controller's
 * defaults (integer zero). No raw Hono query or unproved filter can construct
 * an accepted production frame merely by calling this projection. */
export interface SeckillFilteredDisplayParameters {
  readonly time_id: unknown;
  readonly time: unknown;
  readonly status: unknown;
}

export interface SeckillDefaultRequestContext {
  readonly timeId: number;
  readonly time: string;
  readonly status: string;
  readonly isWechat: boolean;
  readonly isSsl: boolean;
}

const invalid = (): never => { throw new ValidateException('秒杀详情展示参数无效'); };
const keys = ['time_id', 'time', 'status'] as const;
const capacity = 256;

function values(input: SeckillFilteredDisplayParameters) {
  if (!input || typeof input !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(input))) return invalid();
  const own = Reflect.ownKeys(input);
  if (own.length !== keys.length || own.some(key => typeof key !== 'string' || !keys.includes(key as typeof keys[number]))) return invalid();
  const captured: Record<string, unknown> = Object.create(null);
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (!descriptor?.enumerable || !('value' in descriptor)) return invalid();
    captured[key] = descriptor.value;
  }
  return captured;
}

function checkedString(value: string): string {
  if (value.length > capacity || /[\u0000-\u001f\u007f\ud800-\udfff]/u.test(value)) return invalid();
  return value;
}

/** PHP `(int)` on the supported already-filtered scalar domain. PHP integer
 * width/overflow or non-scalar diagnostics outside this domain are not
 * approximated with a rounded JS number. */
function timeId(value: unknown): number {
  if (value === null || value === false) return 0;
  if (value === true) return 1;
  let parsed: number;
  if (typeof value === 'number') parsed = value;
  else if (typeof value === 'string') {
    // Numeric-leading PHP strings may contain ASCII whitespace, a decimal
    // point and exponent; a wholly nonnumeric string casts to zero.
    if (value.length > capacity || /[\u0000\ud800-\udfff]/u.test(value)) return invalid();
    const prefix = value.match(/^[\t\n\v\f\r ]*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/u);
    if (!prefix) return 0;
    parsed = Number(prefix[0]);
  } else return invalid();
  const integer = Math.trunc(parsed);
  if (!Number.isSafeInteger(integer)) return invalid();
  return integer === 0 ? 0 : integer;
}

/** PHP string concatenation for the bounded supported scalar values.
 * Other values such as arrays and floats need separate original Request /
 * PHP error-handler evidence. Preserve strings rather than reinterpreting
 * them as numbers; the QR destination must encode them as parameter values. */
function displayText(value: unknown): string {
  if (value === null || value === false) return '';
  if (value === true) return '1';
  if (typeof value === 'string') return checkedString(value);
  if (typeof value === 'number' && Number.isSafeInteger(value)) return String(value);
  return invalid();
}

/** The PHP terminal header selects only a display branch. SSL comes from a
 * separately trusted request transport observation, not a client-controlled
 * forwarded-proto header. Neither field authenticates a user or purchase. */
export function projectSeckillDefaultRequestContext(input: {
  filtered: SeckillFilteredDisplayParameters;
  formType: string | null;
  trustedTransportSsl: boolean;
}): SeckillDefaultRequestContext {
  if (typeof input.trustedTransportSsl !== 'boolean' ||
      input.formType !== null && typeof input.formType !== 'string') return invalid();
  const frame = values(input.filtered);
  const formType = input.formType === null ? '' : checkedString(input.formType);
  return Object.freeze({
    timeId: timeId(frame.time_id), time: displayText(frame.time), status: displayText(frame.status),
    isWechat: formType.toLowerCase() === 'wechat', isSsl: input.trustedTransportSsl,
  });
}

/** Think Request returns the integer default before filters when the key is absent.
 * An explicit string goes through configurable PHP filter_str before the integer cast.
 * PHP normalizes spaces and dots in parameter names and accepts array syntax. */
export function observedDefaultSeckillTimeId(requestUrl: string): 0 | null {
  const url = new URL(requestUrl);
  // A raw semicolon may separate parameters under the PHP input configuration.
  if (url.search.includes(';')) return null;
  for (const key of url.searchParams.keys()) {
    const name = key.split('\0', 1)[0].replace(/^ +/, '').replace(/[ .]/g, '_');
    const root = name.split('[', 1)[0];
    if (root === 'time_id' || name.replace(/\[/g, '_') === 'time_id') return null;
  }
  return 0;
}
