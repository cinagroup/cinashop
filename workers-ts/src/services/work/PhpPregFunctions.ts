import { copyPhpBytes, phpByteLimit } from './PhpByteString';
import { Pcre2Error, type Pcre2Pattern, type Pcre2Wasm } from './Pcre2Wasm';
import { parsePhpPregPattern, snapshotPhpPregProfile, type PhpPregProfile } from './PhpPregPattern';
import { replacePhpPregEmpty } from './PhpPregReplace';

export interface PhpPregByteLimits {
  readonly maxPatternBytes: number;
  readonly maxSubjectBytes: number;
  readonly maxPatterns: number;
}
export type PhpPregFailure = Readonly<{
  kind: 'error'; stage: 'parse' | 'compile' | 'match';
  reason?: string; code?: number; offset: number | null;
}>;
export type PhpPregMatchResult = Readonly<{kind: 'match' | 'no_match'}> | PhpPregFailure;
export type PhpPregReplaceResult = Readonly<{kind: 'bytes'; value: Uint8Array}> | PhpPregFailure;

/** PHP byte-domain false/null distinctions, using the explicitly supplied
 * PCRE engine and profile. This does not reproduce PHP warning text/error
 * numbers, coerce PHP values, or establish a production runtime/config policy.
 * Application limits and unexpected host failures throw; they are not silently
 * converted to PHP's false/null outcomes. */
export function createPhpPregByteFunctions(engine: Pcre2Wasm, profile: PhpPregProfile, limits: PhpPregByteLimits) {
  const maxPatternBytes = phpByteLimit(limits.maxPatternBytes);
  const maxSubjectBytes = phpByteLimit(limits.maxSubjectBytes);
  const maxPatterns = phpByteLimit(limits.maxPatterns);
  const capturedProfile = snapshotPhpPregProfile(profile);

  function patternsSnapshot(input: readonly Uint8Array[]): readonly Uint8Array[] {
    if (!Array.isArray(input)) throw new TypeError('PHP preg pattern array required');
    const length = Object.getOwnPropertyDescriptor(input, 'length')?.value as unknown;
    if (typeof length !== 'number' || !Number.isInteger(length) || length < 0 || length > maxPatterns)
      throw new RangeError('PHP preg pattern count limit exceeded');
    const result: Uint8Array[] = [];
    for (let i = 0; i < length; i++) {
      const item = Object.getOwnPropertyDescriptor(input, String(i));
      if (!item || !('value' in item)) throw new TypeError('PHP preg patterns must be own data');
      result.push(copyPhpBytes(item.value as Uint8Array, maxPatternBytes));
    }
    return Object.freeze(result);
  }
  function compile(source: Uint8Array): Pcre2Pattern | PhpPregFailure {
    const parsed = parsePhpPregPattern(source, capturedProfile, maxPatternBytes);
    if (!parsed.ok) return {kind: 'error', stage: 'parse', reason: parsed.reason, offset: parsed.offset};
    return engine.compile(parsed.body, parsed.compileOptions, parsed.extraCompileOptions);
  }
  function nativeFailure(error: unknown): PhpPregFailure {
    if (!(error instanceof Pcre2Error)) throw error;
    return {kind: 'error', stage: error.stage, code: error.code, offset: error.offset};
  }
  function matchOwned(source: Uint8Array, subject: Uint8Array): PhpPregMatchResult {
    let pattern: Pcre2Pattern | undefined;
    try {
      const compiled = compile(source);
      if ('kind' in compiled) return compiled;
      pattern = compiled;
      return {kind: pattern.test(subject, 0, 0) ? 'match' : 'no_match'};
    } catch (error) { return nativeFailure(error); }
    finally { pattern?.dispose(); }
  }

  return Object.freeze({
    match(source: Uint8Array, subject: Uint8Array): PhpPregMatchResult {
      const input = copyPhpBytes(source, maxPatternBytes);
      const bytes = copyPhpBytes(subject, maxSubjectBytes);
      return matchOwned(input, bytes);
    },
    /** filter_str type 2 tests each preg_match result in an if: errors are
     * false, and only a match stops the loop. No later pattern is compiled. */
    anyMatch(sources: readonly Uint8Array[], subject: Uint8Array): Readonly<{
      blocked: boolean; visited: readonly PhpPregMatchResult[];
    }> {
      const inputs = patternsSnapshot(sources);
      const bytes = copyPhpBytes(subject, maxSubjectBytes);
      const visited: PhpPregMatchResult[] = [];
      for (const source of inputs) {
        const result = matchOwned(source, bytes);
        visited.push(result);
        if (result.kind === 'match') return {blocked: true, visited: Object.freeze(visited)};
      }
      return {blocked: false, visited: Object.freeze(visited)};
    },
    /** A failed preg_replace yields null; the tagged error is its byte-domain
     * equivalent here. Successful results feed the next pattern in order. */
    replaceEmpty(sources: readonly Uint8Array[], subject: Uint8Array): PhpPregReplaceResult {
      const inputs = patternsSnapshot(sources);
      let current = copyPhpBytes(subject, maxSubjectBytes);
      for (const source of inputs) {
        let pattern: Pcre2Pattern | undefined;
        try {
          const compiled = compile(source);
          if ('kind' in compiled) return compiled;
          pattern = compiled;
          current = replacePhpPregEmpty(current, [pattern], maxSubjectBytes);
        } catch (error) { return nativeFailure(error); }
        finally { pattern?.dispose(); }
      }
      return {kind: 'bytes', value: current};
    },
  });
}
