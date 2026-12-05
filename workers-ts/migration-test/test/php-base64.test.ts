import { describe, expect, it } from 'vitest';
import { decodePhpBase64NonStrict } from '../../src/services/work/PhpBase64';

const text = (value: string): Uint8Array => new TextEncoder().encode(value);
const decode = (value: string): number[] => [...decodePhpBase64NonStrict(text(value), { maxEncodedBytes: 100, maxDecodedBytes: 100 })];

describe('PHP non-strict Base64 byte primitive', () => {
  it('preserves completed bytes and discards one trailing sextet', () => {
    expect(decode('')).toEqual([]);
    expect(decode('T')).toEqual([]);
    expect(decode('TQ')).toEqual([77]);
    expect(decode('TWE')).toEqual([77, 97]);
    expect(decode('TWFu')).toEqual([77, 97, 110]);
    expect(decode('TWFuT')).toEqual([77, 97, 110]);
  });

  it('ignores padding and arbitrary invalid bytes even in the middle', () => {
    expect(decode('=T= W$F=u===TQ')).toEqual([77, 97, 110, 77]);
    expect([...decodePhpBase64NonStrict(new Uint8Array([84, 0, 255, 87, 61, 70, 117]), { maxEncodedBytes: 7, maxDecodedBytes: 3 })]).toEqual([77, 97, 110]);
    expect(decode('====')).toEqual([]);
  });

  it('uses the standard alphabet, not URL-safe Base64', () => {
    expect(decode('+/8=')).toEqual([251, 255]);
    expect(decode('-_8=')).toEqual([]);
    expect(decode('AA-A_')).toEqual([0, 0]);
  });

  it('checks real encoded and decoded sizes independently', () => {
    expect([...decodePhpBase64NonStrict(text('TQ=='), { maxEncodedBytes: 4, maxDecodedBytes: 1 })]).toEqual([77]);
    expect(() => decodePhpBase64NonStrict(text('TQ=='), { maxEncodedBytes: 3, maxDecodedBytes: 100 })).toThrow();
    expect(() => decodePhpBase64NonStrict(text('TWFu'), { maxEncodedBytes: 4, maxDecodedBytes: 2 })).toThrow();
    expect(decodePhpBase64NonStrict(text('T'), { maxEncodedBytes: 1, maxDecodedBytes: 0 })).toEqual(new Uint8Array());
    for (const limit of [-1, 1.5, NaN, Infinity, 0x100000000]) {
      expect(() => decodePhpBase64NonStrict(text(''), { maxEncodedBytes: limit, maxDecodedBytes: 0 })).toThrow();
      expect(() => decodePhpBase64NonStrict(text(''), { maxEncodedBytes: 0, maxDecodedBytes: limit })).toThrow();
    }
  });

  it('takes an owned snapshot without trusting shadowed view metadata', () => {
    const source = text('TQ');
    Object.defineProperty(source, 'byteLength', { value: 0 });
    Object.defineProperty(source, 'buffer', { value: new ArrayBuffer(0) });
    expect(() => decodePhpBase64NonStrict(source, { maxEncodedBytes: 1, maxDecodedBytes: 1 })).toThrow();
    const result = decodePhpBase64NonStrict(source, { maxEncodedBytes: 2, maxDecodedBytes: 1 });
    source[0] = 65;
    expect([...result]).toEqual([77]);
    expect(() => decodePhpBase64NonStrict(new Uint8Array(new SharedArrayBuffer(2)), { maxEncodedBytes: 2, maxDecodedBytes: 2 })).toThrow();
    expect(() => decodePhpBase64NonStrict(new Proxy(text('TQ'), {}), { maxEncodedBytes: 2, maxDecodedBytes: 1 })).toThrow();
    const disguised = new Uint16Array([0x5154]);
    Object.setPrototypeOf(disguised, Uint8Array.prototype);
    expect(() => decodePhpBase64NonStrict(disguised as unknown as Uint8Array, { maxEncodedBytes: 2, maxDecodedBytes: 1 })).toThrow();
  });
});
