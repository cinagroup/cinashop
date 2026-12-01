import { copyPhpBytes, phpByteLimit } from './PhpByteString';
import { decodePhpFilterRules, type PhpFilterRuleLimits } from './PhpFilterRules';
import { createPhpPregByteFunctions, type PhpPregFailure } from './PhpPregFunctions';
import { snapshotPhpPregProfile, type PhpPregProfile } from './PhpPregPattern';
import { validatePhpUrl } from './PhpUrl';
import type { Pcre2Wasm } from './Pcre2Wasm';

export interface PhpFilterStringLimits extends PhpFilterRuleLimits {
  readonly maxPatternBytes: number;
  readonly maxSubjectBytes: number;
  readonly maxResultBytes: number;
}
export type PhpFilterDiagnostic = Readonly<{kind: 'missing_url_host'}> |
  Readonly<{kind: 'preg_error'; failure: PhpPregFailure}>;
interface Details {
  readonly diagnostics: readonly PhpFilterDiagnostic[];
  /** Severity classes only; neither warning text nor framework handlers. */
  readonly warnings: readonly 'warning'[];
}
export type PhpFilterStringResult = (Readonly<{kind: 'bytes'; value: Uint8Array}> |
  Readonly<{kind: 'null'}> | Readonly<{kind: 'blocked'; ruleIndex: number}>) & Details;

/** Global, non-overlapping literal str_replace(needle, '', subject) on bytes. */
function removeLiteral(subject: Uint8Array, needle: Uint8Array): Uint8Array {
  const result = new Uint8Array(subject.length);
  let output = 0;
  for (let pos = 0; pos < subject.length;) {
    let matched = needle.length > 0 && needle.length <= subject.length - pos;
    for (let i = 0; matched && i < needle.length; i++) if (subject[pos + i] !== needle[i]) matched = false;
    if (matched) pos += needle.length;
    else result[output++] = subject[pos++]!;
  }
  return result.slice(0, output);
}
function concatenate(parts: readonly Uint8Array[], maximum: number): Uint8Array {
  let length = 0;
  for (const part of parts) {
    if (part.length > maximum - length) throw new RangeError('PHP filter result byte limit exceeded');
    length += part.length;
  }
  const result = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) { result.set(part, offset); offset += part.length; }
  return result;
}

/** The string-byte/integer-type domain of app/common.php::filter_str.
 * Config must already be resolved: this does not decode sys_config storage,
 * supply defaults, coerce arbitrary PHP values, establish config authority or
 * reproduce var_dump/exception/warning handlers. It is not a production policy.
 * The supported URL profile is explicitly PHP8.3/C; PCRE comes from the caller.
 */
export function createPhpFilterStringBytes(source: Readonly<{data: Uint8Array; type: number}>,
  engine: Pcre2Wasm, rawProfile: PhpPregProfile, limits: PhpFilterStringLimits) {
  const profile = snapshotPhpPregProfile(rawProfile);
  if (profile.phpMinor !== '8.3') throw new TypeError('Unsupported PHP filter URL profile');
  const maxEncodedBytes = phpByteLimit(limits.maxEncodedBytes);
  const maxDecodedBytes = phpByteLimit(limits.maxDecodedBytes);
  const maxRules = phpByteLimit(limits.maxRules);
  const maxPatternBytes = phpByteLimit(limits.maxPatternBytes);
  const maxSubjectBytes = phpByteLimit(limits.maxSubjectBytes);
  const maxResultBytes = phpByteLimit(limits.maxResultBytes);
  const data = copyPhpBytes(source.data, maxEncodedBytes);
  const type = source.type;
  if (!Number.isSafeInteger(type)) throw new TypeError('Resolved PHP filter integer type required');
  // The source decodes/splits before testing the ORIGINAL configured string.
  const rules = decodePhpFilterRules(data, {maxEncodedBytes, maxDecodedBytes, maxRules});
  const enabled = data.length !== 0 && !(data.length === 1 && data[0] === 48);
  const preg = createPhpPregByteFunctions(engine, profile, {maxPatternBytes, maxSubjectBytes, maxPatterns: maxRules});
  const separator = new Uint8Array([58, 47, 47]);
  return Object.freeze({
    filter(subject: Uint8Array): PhpFilterStringResult {
      const input = copyPhpBytes(subject, maxSubjectBytes);
      const diagnostics: PhpFilterDiagnostic[] = [];
      const warnings: 'warning'[] = [];
      function record(failure: PhpPregFailure): void {
        diagnostics.push({kind: 'preg_error', failure});
        if (failure.stage === 'parse' || failure.stage === 'compile') warnings.push('warning');
      }
      function result(value: {kind: 'bytes'; value: Uint8Array} | {kind: 'null'} |
        {kind: 'blocked'; ruleIndex: number}): PhpFilterStringResult {
        if (value.kind === 'bytes' && value.value.length > maxResultBytes)
          throw new RangeError('PHP filter result byte limit exceeded');
        return {...value, diagnostics: Object.freeze(diagnostics), warnings: Object.freeze(warnings)};
      }
      if (!enabled || (type !== 2 && type !== 3)) return result({kind: 'bytes', value: input});
      if (type === 2) {
        const decision = preg.anyMatch(rules, input);
        for (const step of decision.visited) if (step.kind === 'error') record(step);
        return decision.blocked ? result({kind: 'blocked', ruleIndex: decision.visited.length - 1}) : result({kind: 'bytes', value: input});
      }
      const url = validatePhpUrl(input, {phpMinor: '8.3', locale: 'C', maxUrlBytes: maxSubjectBytes});
      if (!url.valid) {
        const replaced = preg.replaceEmpty(rules, input);
        if (replaced.kind === 'error') { record(replaced); return result({kind: 'null'}); }
        return result({kind: 'bytes', value: replaced.value});
      }
      if (url.scheme === undefined) return result({kind: 'bytes', value: input});
      if (url.host === undefined) { diagnostics.push({kind: 'missing_url_host'}); warnings.push('warning'); }
      // The PHP source omits port/userinfo here and removes EVERY occurrence of
      // this literal prefix, rather than removing only the URL authority.
      const host = concatenate([url.scheme, separator, url.host ?? new Uint8Array()], maxResultBytes);
      const replaced = preg.replaceEmpty(rules, removeLiteral(input, host));
      // PHP string concatenation turns preg_replace's null into an empty string.
      if (replaced.kind === 'error') { record(replaced); return result({kind: 'bytes', value: host}); }
      return result({kind: 'bytes', value: concatenate([host, replaced.value], maxResultBytes)});
    },
  });
}
