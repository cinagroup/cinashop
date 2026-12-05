import type { Pcre2Pattern, Pcre2Match } from './Pcre2Wasm';
import { copyPhpBytes } from './PhpByteString';

// PHP php-8.0.0..php-8.5.0 ext/pcre/php_pcre.c: php_pcre_replace_impl
// and calculate_unit_length. No special two-byte CRLF advancement occurs.
// https://github.com/php/php-src/blob/php-8.3.0/ext/pcre/php_pcre.c#L1636-L1662
// https://github.com/PCRE2Project/pcre2/blob/pcre2-10.49/src/pcre2.h.generic#L91-L93
// https://github.com/PCRE2Project/pcre2/blob/pcre2-10.49/src/pcre2.h.generic#L160-L163
const EMPTY_RETRY = 0x80000008; // PCRE2_ANCHORED | PCRE2_NOTEMPTY_ATSTART

/** Invalid or non-monotonic spans, including unsupported special \\K cases. */
export class PhpPregUnsupportedSpanError extends Error {
  readonly reason = 'unsupported_match_span' as const;
  constructor() { super('PCRE2 returned an unsupported match span'); this.name = 'PhpPregUnsupportedSpanError'; }
}

function checkedSpan(match: Pcre2Match, length: number, consumed: number, offset: number, retry: boolean): void {
  const { start, end } = match;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < consumed || start < offset || end < start || end > length ||
      (retry && end <= offset)) throw new PhpPregUnsupportedSpanError();
}

function replaceOne(subject: Uint8Array, pattern: Pcre2Pattern): Uint8Array {
  return pattern.withSubject(subject, run => {
    const result = new Uint8Array(subject.length);
    let outputLength = 0, consumed = 0, offset = 0;
    let match = run(offset, 0);
    while (match !== null) {
      checkedSpan(match, subject.length, consumed, offset, false);
      result.set(subject.subarray(consumed, match.start), outputLength);
      outputLength += match.start - consumed;
      consumed = match.end;
      offset = match.end;
      if (match.start === match.end) {
        const retry = run(offset, EMPTY_RETRY);
        if (retry !== null) {
          checkedSpan(retry, subject.length, consumed, offset, true);
          match = retry;
          continue;
        }
        if (offset === subject.length) break;
        offset++;
        if (pattern.utf) while (offset < subject.length && (subject[offset]! & 0xc0) === 0x80) offset++;
      }
      match = run(offset, 0);
    }
    result.set(subject.subarray(consumed), outputLength);
    outputLength += subject.length - consumed;
    return result.slice(0, outputLength);
  });
}

/** Sequential, global preg_replace with the literal empty replacement only.
 * Input is bounded before copying, even with no patterns. Input/output are
 * owned snapshots. Engine errors propagate; caller owns
 * and disposes compiled patterns. This is not a general PHP preg adapter. */
export function replacePhpPregEmpty(subject: Uint8Array, patterns: readonly Pcre2Pattern[], maxSubjectBytes: number): Uint8Array {
  let current: Uint8Array = copyPhpBytes(subject, maxSubjectBytes);
  for (const pattern of patterns) current = replaceOne(current, pattern);
  return current;
}
