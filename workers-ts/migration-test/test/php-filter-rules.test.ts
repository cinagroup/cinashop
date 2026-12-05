import { describe, expect, it } from 'vitest';
import { copyPhpBytes } from '../../src/services/work/PhpByteString';
import { decodePhpFilterRules, splitPhpFilterRuleLines } from '../../src/services/work/PhpFilterRules';

const bytes = (value: string): Uint8Array => new TextEncoder().encode(value);
const limits = { maxEncodedBytes: 128, maxDecodedBytes: 64, maxRules: 16 };
const arrays = (rules: readonly Uint8Array[]) => rules.map(rule => Array.from(rule));

describe('PHP filter_str binary rule preparation', () => {
  it.each([
    [[], [[]]],
    [[13, 10], [[], []]],
    [[97, 13, 10, 10, 98, 13, 99, 10], [[97], [], [98], [99], []]],
    [[13, 13, 10, 10], [[], [], [], []]],
    [[97, 0, 98, 255], [[97, 0, 98, 255]]],
  ])('keeps empty fields and splits only CRLF, CR and LF: %j', (source, expected) => {
    expect(arrays(splitPhpFilterRuleLines(new Uint8Array(source), limits))).toEqual(expected);
  });

  it('decodes non-strict Base64 then splits, without pruning invalid empty patterns', () => {
    expect(arrays(decodePhpFilterRules(bytes('L2Ev DQovYi8=@@'), limits))).toEqual([[47, 97, 47], [47, 98, 47]]);
    expect(arrays(decodePhpFilterRules(bytes('%%%='), limits))).toEqual([[]]);
  });

  it('returns independent byte slices and a fixed rule list', () => {
    const source = bytes('a\nb'), result = splitPhpFilterRuleLines(source, limits);
    source.fill(120);
    expect(arrays(result)).toEqual([[97], [98]]);
    result[0]![0] = 122;
    expect(arrays(result)).toEqual([[122], [98]]);
    expect(Object.isFrozen(result)).toBe(true);
  });

  it('applies explicit byte and rule budgets, including the one empty-input rule', () => {
    expect(() => splitPhpFilterRuleLines(bytes('a'), { maxDecodedBytes: 0, maxRules: 1 })).toThrow(RangeError);
    expect(() => splitPhpFilterRuleLines(bytes(''), { maxDecodedBytes: 0, maxRules: 0 })).toThrow(RangeError);
    expect(() => splitPhpFilterRuleLines(bytes('a\nb'), { maxDecodedBytes: 3, maxRules: 1 })).toThrow(RangeError);
    expect(() => splitPhpFilterRuleLines(bytes(''), { maxDecodedBytes: 0, maxRules: -1 })).toThrow(TypeError);
  });

  it('copies real typed-array slots within the byte budget', () => {
    const source = new Uint8Array([1, 2, 3]);
    Object.defineProperties(source, { byteLength: { value: 0 }, buffer: { value: new ArrayBuffer(0) } });
    expect(() => copyPhpBytes(source, 2)).toThrow(RangeError);
    expect(Array.from(copyPhpBytes(source, 3))).toEqual([1, 2, 3]);
    expect(() => copyPhpBytes(new Proxy(source, {}), 3)).toThrow(TypeError);
    if (typeof SharedArrayBuffer !== 'undefined') {
      const shared = new SharedArrayBuffer(1);
      Object.defineProperty(shared, Symbol.toStringTag, { value: 'ArrayBuffer' });
      const view = new Uint8Array(shared);
      Object.defineProperty(view, 'buffer', { value: new ArrayBuffer(1) });
      expect(() => copyPhpBytes(view, 1)).toThrow(TypeError);
    }
  });
});
