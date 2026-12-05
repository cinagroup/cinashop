import { URL } from 'node:url';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { createPcre2Wasm, Pcre2Error, type Pcre2Limits, type Pcre2Match } from '../../src/services/work/Pcre2Wasm';

const encoder = new TextEncoder();
const bytes = (value: string): Uint8Array => encoder.encode(value);
const limits: Pcre2Limits = Object.freeze({ maxPatternBytes: 1024, maxSubjectBytes: 4096,
  matchLimit: 100000, depthLimit: 1000, heapLimitKiB: 1024 });
let module: WebAssembly.Module;
beforeAll(() => {
  const binary = readFileSync(new URL('../../vendor/pcre2/pcre2-10.49.wasm', import.meta.url));
  module = new WebAssembly.Module(new Uint8Array(binary));
});

describe('real PCRE2 Wasm adapter', () => {
  it('requires exactly the reviewed random_get import', () => {
    expect(WebAssembly.Module.imports(module)).toEqual([{module: 'wasi_snapshot_preview1', name: 'random_get', kind: 'function'}]);
    const empty = new WebAssembly.Module(new Uint8Array([0,97,115,109,1,0,0,0]));
    expect(() => createPcre2Wasm(empty, limits)).toThrow(/unexpected import/);
  });
  it('matches lookbehind, backreferences and recursive subpatterns as byte spans', () => {
    const engine = createPcre2Wasm(module, limits);
    for (const [source, subject, expected] of [
      ['(?<=foo)bar', 'foobar', { start: 3, end: 6 }],
      ['^(a+)\\1$', 'aaaa', { start: 0, end: 4 }],
      ['^(a(?1)?b)$', 'aaabbb', { start: 0, end: 6 }],
    ] as const) {
      const p = engine.compile(bytes(source), 0, 0);
      try { expect(p.match(bytes(subject), 0, 0)).toEqual(expected); }
      finally { p.dispose(); }
    }
    expect(engine.activeHandles()).toBe(0);
  });

  it('keeps embedded NUL bytes and snapshots pattern bytes', () => {
    const engine = createPcre2Wasm(module, limits), source = new Uint8Array([97, 0, 98]);
    const p = engine.compile(source, 0, 0);
    source.fill(120);
    try {
      expect(p.match(new Uint8Array([120, 97, 0, 98, 120]), 0, 0)).toEqual({start: 1, end: 4});
      expect(p.test(new Uint8Array([120, 120, 120]), 0, 0)).toBe(false);
    } finally { p.dispose(); }
    expect(engine.activeHandles()).toBe(0);
  });

  it('scopes one immutable subject copy and invalidates escaped match callbacks', () => {
    const engine = createPcre2Wasm(module, limits), p = engine.compile(bytes('a'), 0, 0);
    let escaped: ((offset: number, options: number) => Pcre2Match | null) | undefined;
    const source = bytes('aXa');
    try {
      const value = p.withSubject(source, run => {
        escaped = run; source.fill(120);
        expect(() => p.dispose()).toThrow(/scope active/);
        expect(run(0, 0)).toEqual({start: 0, end: 1});
        expect(run(2, 0)).toEqual({start: 2, end: 3});
        return 'done';
      });
      expect(value).toBe('done');
      expect(() => escaped!(0, 0)).toThrow(/scope closed/);
      expect(() => p.withSubject(bytes('a'), run => { escaped = run; throw Error('expected'); })).toThrow('expected');
      expect(() => escaped!(0, 0)).toThrow(/scope closed/);
      expect(() => p.withSubject(bytes('a'), () => Promise.resolve(1))).toThrow(/synchronous/);
      expect(p.test(bytes('a'), 0, 0)).toBe(true);
    } finally { p.dispose(); }
    expect(engine.activeHandles()).toBe(0);
  });

  it('uses native UTF and newline options and rejects invalid UTF as an error', () => {
    const engine = createPcre2Wasm(module, limits);
    const p = engine.compile(bytes('(*UTF)(*CRLF).'), 0, 0);
    try {
      expect(p.utf).toBe(true); expect(p.crlf).toBe(true);
      expect(p.match(bytes('中'), 0, 0)).toEqual({start: 0, end: 3});
      expect(() => p.match(new Uint8Array([0xff]), 0, 0)).toThrow(Pcre2Error);
    } finally { p.dispose(); }
    expect(engine.activeHandles()).toBe(0);
  });

  it('raises compile errors, frees failed handles and rejects reuse or double disposal', () => {
    const engine = createPcre2Wasm(module, limits);
    expect(() => engine.compile(bytes('('), 0, 0)).toThrow(Pcre2Error);
    expect(engine.activeHandles()).toBe(0);
    const p = engine.compile(bytes('a'), 0, 0);
    expect(engine.activeHandles()).toBe(1);
    p.dispose(); expect(engine.activeHandles()).toBe(0);
    expect(() => p.dispose()).toThrow(/disposed/);
    expect(() => p.match(bytes('a'), 0, 0)).toThrow(/disposed/);
    expect(() => p.utf).toThrow(/disposed/);
    expect(engine.activeHandles()).toBe(0);
  });

  it('propagates match and depth limit errors instead of reporting no match', () => {
    const matchBound = createPcre2Wasm(module, { ...limits, matchLimit: 1 });
    const a = matchBound.compile(bytes('^(a+)+$'), 0, 0);
    try { expect(() => a.test(bytes('aaaaaaaaab'), 0, 0)).toThrow(Pcre2Error); }
    finally { a.dispose(); }
    const depthBound = createPcre2Wasm(module, { ...limits, matchLimit: 100000, depthLimit: 1 });
    const b = depthBound.compile(bytes('^(a(?1)?b)$'), 0, 0);
    try { expect(() => b.test(bytes('aaabbb'), 0, 0)).toThrow(Pcre2Error); }
    finally { b.dispose(); }
    expect(matchBound.activeHandles()).toBe(0); expect(depthBound.activeHandles()).toBe(0);
  });

  it('uses real typed-array slots when own fields or shared-buffer tags are spoofed', () => {
    const engine = createPcre2Wasm(module, { ...limits, maxPatternBytes: 1, maxSubjectBytes: 1 });
    const tooLong = bytes('ab');
    Object.defineProperties(tooLong, { byteLength: {value: 0}, buffer: {value: new ArrayBuffer(0)} });
    expect(() => engine.compile(tooLong, 0, 0)).toThrow(RangeError);
    const p = engine.compile(bytes('a'), 0, 0);
    try {
      expect(() => p.test(tooLong, 0, 0)).toThrow(RangeError);
      if (typeof SharedArrayBuffer !== 'undefined') {
        const shared = new SharedArrayBuffer(1);
        Object.defineProperty(shared, Symbol.toStringTag, {value: 'ArrayBuffer'});
        const view = new Uint8Array(shared);
        Object.defineProperty(view, 'buffer', {value: new ArrayBuffer(1)});
        expect(() => p.test(view, 0, 0)).toThrow(TypeError);
      }
      expect(() => p.test(new Proxy(bytes('a'), {}), 0, 0)).toThrow(TypeError);
    } finally { p.dispose(); }
    expect(engine.activeHandles()).toBe(0);
  });

  it('requires explicit uint limits and rejects oversize or shared input before compiling', () => {
    const engine = createPcre2Wasm(module, { ...limits, maxPatternBytes: 2, maxSubjectBytes: 1 });
    expect(() => engine.compile(bytes('abc'), 0, 0)).toThrow(RangeError);
    expect(() => createPcre2Wasm(module, { ...limits, depthLimit: -1 })).toThrow(TypeError);
    const p = engine.compile(bytes('a'), 0, 0);
    try {
      expect(() => p.match(bytes('aa'), 0, 0)).toThrow(RangeError);
      expect(() => p.match(bytes('a'), 2, 0)).toThrow(RangeError);
      if (typeof SharedArrayBuffer !== 'undefined')
        expect(() => p.match(new Uint8Array(new SharedArrayBuffer(1)), 0, 0)).toThrow(TypeError);
    } finally { p.dispose(); }
    expect(engine.activeHandles()).toBe(0);
  });
});
