import { describe, expect, it } from 'vitest';
import { parsePhpPregPattern, PCRE2_COMPILE, PCRE2_EXTRA_CASELESS_RESTRICT, type PhpPregProfile } from '../../src/services/work/PhpPregPattern';

const profile: PhpPregProfile = { phpMinor: '8.3', locale: 'C', pcre2CaselessRestrict: true };
const bytes = (s: string) => new TextEncoder().encode(s);
const parse = (s: string, p: PhpPregProfile = profile) => parsePhpPregPattern(bytes(s), p, 4096);
const body = (s: string) => {
  const result = parse(s);
  if (!result.ok) throw new Error(result.reason);
  return Array.from(result.body);
};

describe('PHP preg byte delimiter and option parser', () => {
  it('distinguishes no pattern from a valid delimited empty body', () => {
    expect(parse(' \t\n')).toMatchObject({ ok: false, reason: 'empty_pattern' });
    expect(parse('//')).toEqual({ ok: true, body: new Uint8Array(), compileOptions: 0, extraCompileOptions: 0 });
  });
  it('preserves nested paired bytes, escaped delimiters and other delimiter pairs', () => {
    expect(body('(a(b)c)')).toEqual(Array.from(bytes('a(b)c')));
    expect(body('[a[b]c]')).toEqual(Array.from(bytes('a[b]c')));
    expect(body('{a\\}b}')).toEqual(Array.from(bytes('a\\}b')));
    expect(body('<x<y>z>')).toEqual(Array.from(bytes('x<y>z')));
    expect(body('#a\\#b#')).toEqual(Array.from(bytes('a\\#b')));
    expect(body(')a)')).toEqual(Array.from(bytes('a')));
  });
  it('scans escaped bytes and delimiters without interpreting PCRE character classes', () => {
    expect(parse('#a\\#')).toMatchObject({ ok: false, reason: 'unterminated_delimiter' });
    expect(parse('/[/]/')).toMatchObject({ ok: false, reason: 'unknown_modifier', offset: 3 });
    expect(body('/a\\\\/')).toEqual(Array.from(bytes('a\\\\')));
  });
  it('distinguishes leading C whitespace and the much smaller trailing set', () => {
    expect(parse('\t\v\f /x/ \r\n')).toMatchObject({ ok: true });
    for (const suffix of ['\t', '\v', '\f', '\0']) expect(parse('/x/' + suffix)).toMatchObject({ ok: false, reason: 'unknown_modifier' });
    for (const initial of ['a', '9', '\\', '\0']) expect(parse(initial)).toMatchObject({ ok: false, reason: 'invalid_delimiter' });
  });
  it('maps all normal flags and keeps unsigned anchored bit separate from extra options', () => {
    const result = parse('/x/imsxADUJnuSX');
    expect(result).toEqual({ ok: true, body: bytes('x'), compileOptions: 0x800e24f8, extraCompileOptions: 0 });
    expect(PCRE2_COMPILE.UTF | PCRE2_COMPILE.UCP).toBe(0x000a0000);
  });
  it('requires explicit PHP version, C locale and r capability', () => {
    expect(parsePhpPregPattern(bytes('/x/'), {} as PhpPregProfile, 4096)).toMatchObject({ ok: false, reason: 'invalid_profile' });
    for (const minor of ['8.0', '8.1'] as const) expect(parse('/x/n', { ...profile, phpMinor: minor })).toMatchObject({ ok: false, reason: 'unknown_modifier' });
    for (const minor of ['8.2', '8.3', '8.4', '8.5'] as const) expect(parse('/x/n', { ...profile, phpMinor: minor })).toMatchObject({ ok: true, compileOptions: PCRE2_COMPILE.NO_AUTO_CAPTURE });
    expect(parse('/x/r', profile)).toMatchObject({ ok: false, reason: 'unknown_modifier' });
    for (const minor of ['8.4', '8.5'] as const) {
      expect(parse('/x/r', { ...profile, phpMinor: minor })).toMatchObject({ ok: true, extraCompileOptions: PCRE2_EXTRA_CASELESS_RESTRICT });
      expect(parse('/x/r', { ...profile, phpMinor: minor, pcre2CaselessRestrict: false })).toMatchObject({ ok: false, reason: 'unknown_modifier' });
    }
  });
  it('rejects the removed eval modifier with version-appropriate scan order', () => {
    expect(parse('/x/e')).toMatchObject({ ok: false, reason: 'unsupported_eval' });
    expect(parse('/x/eZ')).toMatchObject({ ok: false, reason: 'unknown_modifier', offset: 4 });
    expect(parse('/x/eZ', { ...profile, phpMinor: '8.4' })).toMatchObject({ ok: false, reason: 'unknown_modifier', offset: 3 });
  });
  it('retains arbitrary bytes including body NUL and returns an owned snapshot', () => {
    const input = new Uint8Array([47, 0, 255, 47]);
    const result = parsePhpPregPattern(input, profile, 4096);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.reason);
    input[1] = 99;
    expect(Array.from(result.body)).toEqual([0, 255]);
  });
  it('bounds real input slots before parsing and never invokes a caller iterator', () => {
    const input = bytes('/x/');
    Object.defineProperty(input, 'byteLength', { value: 0 });
    Object.defineProperty(input, Symbol.iterator, { get: () => { throw new Error('iterator must not run'); } });
    expect(() => parsePhpPregPattern(input, profile, 2)).toThrow(RangeError);
    expect(parsePhpPregPattern(input, profile, 3)).toMatchObject({ ok: true });
    expect(() => parsePhpPregPattern(new Uint8Array(new SharedArrayBuffer(3)), profile, 3)).toThrow(TypeError);
    expect(() => parsePhpPregPattern(new Proxy(bytes('/x/'), {}), profile, 3)).toThrow(TypeError);
    for (const limit of [-1, NaN, Infinity, 1.5, 0x100000000]) {
      expect(() => parsePhpPregPattern(input, profile, limit)).toThrow();
    }
  });
});
