import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createPcre2Wasm } from '../../src/services/work/Pcre2Wasm';
import { createPhpFilterStringBytes } from '../../src/services/work/PhpFilterString';

interface Input {id: string; dataHex: string; type: number; subjectHex: string}
interface NativeResult {id: string; valueKind: 'bytes' | 'null' | 'blocked' | 'throwable'; resultHex: string | null; warnings: string[]}
const root = new NodeURL('../oracle/', import.meta.url);
const input = JSON.parse(readFileSync(new NodeURL('php-filter-string-oracle-input.json', root), 'utf8')) as {cases: Input[]};
const output = JSON.parse(readFileSync(new NodeURL('php-filter-string-oracle-output.json', root), 'utf8')) as {
  schema: string; runtime: Record<string, unknown>; cases: NativeResult[];
};
const provenance = JSON.parse(readFileSync(new NodeURL('php-filter-string-oracle-provenance.json', root), 'utf8')) as {
  schema: string; runtime: Record<string, unknown>; caseCount: number;
  files: Record<'input' | 'output' | 'harness', {path: string; bytes: number; sha256: string}>;
};
const wasm = new WebAssembly.Module(readFileSync(new NodeURL('../../vendor/pcre2/pcre2-10.49.wasm', import.meta.url)));
const engine = createPcre2Wasm(wasm, {maxPatternBytes: 4096, maxSubjectBytes: 4096,
  matchLimit: 100000, depthLimit: 1000, heapLimitKiB: 1024});
const profile = {phpMinor: '8.3', locale: 'C', pcre2CaselessRestrict: true} as const;
const limits = {maxEncodedBytes: 4096, maxDecodedBytes: 4096, maxRules: 64,
  maxPatternBytes: 4096, maxSubjectBytes: 4096, maxResultBytes: 8192};
const b = (hex: string): Uint8Array => new Uint8Array(Buffer.from(hex, 'hex'));

describe('PHP filter_str string-byte and integer-mode composition', () => {
  it('binds the native comparison to exact source inputs, harness and profile', () => {
    expect(output.schema).toBe('php-filter-string-oracle-output/v1');
    expect(provenance.schema).toBe('php-filter-string-oracle-provenance/v1');
    expect(output.runtime).toEqual(provenance.runtime);
    expect(output.runtime).toMatchObject({phpVersion: '8.3.36', pcreVersion: '10.42 2022-12-12', locale: 'C'});
    expect(input.cases).toHaveLength(93);
    expect(provenance.caseCount).toBe(93);
    expect(output.cases.map(row => row.id)).toEqual(input.cases.map(row => row.id));
    expect(new Set(input.cases.map(row => row.id)).size).toBe(input.cases.length);
    for (const key of ['harness', 'input', 'output'] as const) {
      const path = key === 'harness' ? 'php-filter-string-oracle.php' : `php-filter-string-oracle-${key}.json`;
      expect(provenance.files[key].path).toBe(path);
      const data = readFileSync(new NodeURL(path, root));
      expect(data.length).toBe(provenance.files[key].bytes);
      expect(createHash('sha256').update(data).digest('hex')).toBe(provenance.files[key].sha256);
    }
  });

  it.each(input.cases)('$id matches native bytes/null/block and warning severity classes', row => {
    const expected = output.cases.find(result => result.id === row.id)!;
    expect(expected.valueKind).not.toBe('throwable');
    const filter = createPhpFilterStringBytes({data: b(row.dataHex), type: row.type}, engine, profile, limits);
    const actual = filter.filter(b(row.subjectHex));
    expect(actual.kind).toBe(expected.valueKind);
    expect(actual.kind === 'bytes' ? Buffer.from(actual.value).toString('hex') : null).toBe(expected.resultHex);
    expect(actual.warnings).toEqual(expected.warnings);
    expect(engine.activeHandles()).toBe(0);
  });

  it('snapshots config and input, enforces application output budgets and rejects unsupported profiles', () => {
    const encoded = b('4c324976'); // L2Iv => /b/
    const filter = createPhpFilterStringBytes({data: encoded, type: 3}, engine, profile, limits);
    encoded.fill(0);
    const original = b('616263');
    const result = filter.filter(original);
    original.fill(0);
    expect(result.kind).toBe('bytes');
    if (result.kind === 'bytes') expect(Buffer.from(result.value).toString('hex')).toBe('6163');
    const disabled = createPhpFilterStringBytes({data: b(''), type: 3}, engine, profile, {...limits, maxResultBytes: 2});
    expect(() => disabled.filter(b('616263'))).toThrow(RangeError);
    expect(() => createPhpFilterStringBytes({data: b(''), type: 3}, engine, {...profile, phpMinor: '8.4'}, limits)).toThrow(TypeError);
    expect(() => createPhpFilterStringBytes({data: b(''), type: NaN}, engine, profile, limits)).toThrow(TypeError);
  });
});
