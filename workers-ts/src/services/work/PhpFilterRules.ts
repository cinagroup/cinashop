import { decodePhpBase64NonStrict } from './PhpBase64';
import { copyPhpBytes, phpByteLimit } from './PhpByteString';

export interface PhpFilterRuleLimits {
  readonly maxEncodedBytes: number;
  readonly maxDecodedBytes: number;
  readonly maxRules: number;
}

/** app/common.php::filter_str uses preg_split('/\r\n|\r|\n/', bytes)
 * without UTF or NO_EMPTY. Empty input therefore yields one empty rule.
 * This does not validate patterns, coerce PHP values, or test config truthiness. */
export function splitPhpFilterRuleLines(decoded: Uint8Array,
  limits: Pick<PhpFilterRuleLimits, 'maxDecodedBytes' | 'maxRules'>): readonly Uint8Array[] {
  const maximum = phpByteLimit(limits.maxRules);
  const bytes = copyPhpBytes(decoded, limits.maxDecodedBytes);
  let count = 1;
  if (count > maximum) throw new RangeError('PHP filter rule limit exceeded');
  for (let pos = 0; pos < bytes.length; pos++) {
    if (bytes[pos] !== 13 && bytes[pos] !== 10) continue;
    if (++count > maximum) throw new RangeError('PHP filter rule limit exceeded');
    if (bytes[pos] === 13 && bytes[pos + 1] === 10) pos++;
  }
  const rules: Uint8Array[] = [];
  let start = 0;
  for (let pos = 0; pos < bytes.length; pos++) {
    if (bytes[pos] !== 13 && bytes[pos] !== 10) continue;
    rules.push(bytes.slice(start, pos));
    if (bytes[pos] === 13 && bytes[pos + 1] === 10) pos++;
    start = pos + 1;
  }
  rules.push(bytes.slice(start));
  return Object.freeze(rules);
}

/** The binary decoding/splitting stage runs before filter_str's if(data).
 * Its result cannot establish sys_config defaults, authorization or PHP errors. */
export function decodePhpFilterRules(encoded: Uint8Array, limits: PhpFilterRuleLimits): readonly Uint8Array[] {
  const maxEncodedBytes = phpByteLimit(limits.maxEncodedBytes);
  const maxDecodedBytes = phpByteLimit(limits.maxDecodedBytes);
  const maxRules = phpByteLimit(limits.maxRules);
  const decoded = decodePhpBase64NonStrict(encoded, { maxEncodedBytes, maxDecodedBytes });
  return splitPhpFilterRuleLines(decoded, { maxDecodedBytes, maxRules });
}
