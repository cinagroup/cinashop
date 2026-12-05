import { URL } from 'node:url';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createPcre2Wasm, Pcre2Error, type Pcre2Pattern } from '../../src/services/work/Pcre2Wasm';
import { PCRE2_COMPILE } from '../../src/services/work/PhpPregPattern';
import { PhpPregUnsupportedSpanError, replacePhpPregEmpty as replaceWithLimit } from '../../src/services/work/PhpPregReplace';

const b = (s: string) => new TextEncoder().encode(s);
const str = (s: Uint8Array) => new TextDecoder().decode(s);
const wasm = new WebAssembly.Module(readFileSync(new URL('../../vendor/pcre2/pcre2-10.49.wasm', import.meta.url)));
const engine = createPcre2Wasm(wasm, { maxPatternBytes: 4096, maxSubjectBytes: 65536, matchLimit: 1000000, depthLimit: 1000, heapLimitKiB: 1024 });
const replacePhpPregEmpty = (subject: Uint8Array, patterns: readonly Pcre2Pattern[]) => replaceWithLimit(subject, patterns, 65536);

function withPatterns<T>(sources: readonly string[], run: (patterns: Pcre2Pattern[]) => T, options = 0): T {
  const patterns: Pcre2Pattern[] = [];
  try {
    for (const source of sources) patterns.push(engine.compile(b(source), options, 0));
    return run(patterns);
  } finally {
    for (const pattern of patterns) pattern.dispose();
  }
}

describe('PHP global empty replacement through real PCRE2 wasm', () => {
  it('retries a zero-width match at the same offset before advancing', () => {
    withPatterns(['(?:|a)'], patterns => expect(str(replacePhpPregEmpty(b('ab'), patterns))).toBe('b'));
  });
  it('preserves a consumed prefix reset by K during anchored empty retry', () => {
    withPatterns(['(?:|a\\Kb)'], patterns => expect(str(replacePhpPregEmpty(b('ab'), patterns))).toBe('a'));
    withPatterns(['(?:|a\\K)'], patterns => expect(str(replacePhpPregEmpty(b('ab'), patterns))).toBe('ab'));
  });
  it('advances one UTF-8 character after empty retry failure', () => {
    withPatterns(['(?:|雪)'], patterns => expect(str(replacePhpPregEmpty(b('a雪b'), patterns))).toBe('ab'), PCRE2_COMPILE.UTF | PCRE2_COMPILE.UCP);
  });
  it('does not skip both bytes of CRLF after a zero-width retry fails', () => {
    withPatterns(['(*CRLF)(?:|\\n)'], patterns => {
      expect(patterns[0]!.crlf).toBe(true);
      expect(str(replacePhpPregEmpty(b('\r\n'), patterns))).toBe('\r');
    });
  });
  it('keeps embedded NUL bytes except where actually matched', () => {
    withPatterns(['\\x00'], patterns => expect(Array.from(replacePhpPregEmpty(new Uint8Array([65, 0, 66]), patterns))).toEqual([65, 66]));
  });
  it('passes each result to the next pattern in order', () => {
    withPatterns(['b', 'ac'], patterns => expect(str(replacePhpPregEmpty(b('abc'), patterns))).toBe(''));
    withPatterns(['ac', 'b'], patterns => expect(str(replacePhpPregEmpty(b('abc'), patterns))).toBe('ac'));
  });
  it('uses PCRE2 lookbehind and backreferences, not JavaScript regex', () => {
    withPatterns(['(?<=a)b', '(a)\\1'], patterns => expect(str(replacePhpPregEmpty(b('abaab'), patterns))).toBe('a'));
  });
  it('propagates invalid UTF as an engine error', () => {
    withPatterns(['.'], patterns => expect(() => replacePhpPregEmpty(new Uint8Array([0xff]), patterns)).toThrow(Pcre2Error), PCRE2_COMPILE.UTF);
  });
  it('returns an owned copy, and leaves pattern disposal to caller', () => {
    const original = b('abc');
    withPatterns([], patterns => {
      const result = replacePhpPregEmpty(original, patterns);
      original[0] = 0;
      expect(str(result)).toBe('abc');
    });
    expect(engine.activeHandles()).toBe(0);
  });
  it('enforces subject budgets without patterns and without caller iteration', () => {
    const input = b('abc');
    Object.defineProperty(input, 'byteLength', { value: 0 });
    Object.defineProperty(input, Symbol.iterator, { get: () => { throw new Error('iterator must not run'); } });
    expect(() => replaceWithLimit(input, [], 2)).toThrow(RangeError);
    expect(str(replaceWithLimit(input, [], 3))).toBe('abc');
    expect(() => replaceWithLimit(new Uint8Array(new SharedArrayBuffer(1)), [], 1)).toThrow(TypeError);
    expect(() => replaceWithLimit(new Proxy(b('a'), {}), [], 1)).toThrow(TypeError);
    for (const limit of [-1, NaN, Infinity, 1.5, 0x100000000]) {
      expect(() => replaceWithLimit(input, [], limit)).toThrow();
    }
  });
});

describe('unsupported spans and error propagation', () => {
  function stub(match: Pcre2Pattern['match']): Pcre2Pattern {
    return { match, withSubject: (subject, operation) => operation((offset, options) => match(subject, offset, options)), test: () => false, utf: false, crlf: false, dispose: () => { throw new Error('caller owns disposal'); } };
  }
  it.each([{ start: 2, end: 1 }, { start: -1, end: 0 }, { start: 0, end: 4 }, { start: NaN, end: 1 }])('rejects invalid span %o', span => {
    expect(() => replacePhpPregEmpty(b('abc'), [stub(() => span)])).toThrow(PhpPregUnsupportedSpanError);
  });
  it('rejects a non-progressing empty retry', () => {
    let calls = 0;
    const pattern = stub(() => ++calls === 1 ? { start: 0, end: 0 } : { start: 0, end: 0 });
    expect(() => replacePhpPregEmpty(b('a'), [pattern])).toThrow(PhpPregUnsupportedSpanError);
  });
  it('opens one subject scope per pattern even across multiple matches', () => {
    let scopes = 0, calls = 0;
    const pattern: Pcre2Pattern = {
      match: () => { throw new Error('unscoped match must not be used'); },
      test: () => false,
      withSubject: (_subject, operation) => {
        scopes++;
        return operation(() => ++calls === 1 ? { start: 0, end: 1 } : calls === 2 ? { start: 1, end: 2 } : null);
      },
      utf: false, crlf: false,
      dispose: () => { throw new Error('caller owns disposal'); },
    };
    expect(str(replacePhpPregEmpty(b('abc'), [pattern]))).toBe('c');
    expect(scopes).toBe(1);
    expect(calls).toBe(3);
  });
  it('does not suppress an engine exception or dispose a caller-owned pattern', () => {
    const error = new Error('match failed');
    expect(() => replacePhpPregEmpty(b('a'), [stub(() => { throw error; })])).toThrow(error);
  });
});
