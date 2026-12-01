import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createPcre2Wasm } from '../../src/services/work/Pcre2Wasm';
import { createPhpPregByteFunctions } from '../../src/services/work/PhpPregFunctions';
import type { PhpPregProfile } from '../../src/services/work/PhpPregPattern';

interface Input { id: string; patternsHex: string[]; subjectHex: string }
interface NativeMatch { result: 0 | 1 | false; warnings: string[]; pregLastError: number }
interface NativeRow extends Input {
  matches: NativeMatch[];
  type2: {blocked: boolean; visited: Array<NativeMatch & {index: number}>};
  type3: {kind: 'bytes' | 'null'; resultHex: string | null; warnings: string[]; pregLastError: number};
}
const root = new NodeURL('../oracle/', import.meta.url);
const output = JSON.parse(readFileSync(new NodeURL('php-preg-oracle-output.json', root), 'utf8')) as {
  schema: string; runtime: Record<string, unknown>; cases: NativeRow[];
};
const input = JSON.parse(readFileSync(new NodeURL('php-preg-oracle-input.json', root), 'utf8')) as {cases: Input[]};
const provenance = JSON.parse(readFileSync(new NodeURL('php-preg-oracle-provenance.json', root), 'utf8')) as {
  schema: string; runtime: Record<string, unknown>; caseCount: number;
  files: Record<'input' | 'output' | 'harness', {path: string; bytes: number; sha256: string}>;
};
const wasm = new WebAssembly.Module(readFileSync(new NodeURL('../../vendor/pcre2/pcre2-10.49.wasm', import.meta.url)));
const engine = createPcre2Wasm(wasm, {maxPatternBytes: 4096, maxSubjectBytes: 4096,
  matchLimit: 100000, depthLimit: 1000, heapLimitKiB: 1024});
const profile: PhpPregProfile = {phpMinor: '8.3', locale: 'C', pcre2CaselessRestrict: true};
const limits = {maxPatternBytes: 4096, maxSubjectBytes: 4096, maxPatterns: 8};
const preg = createPhpPregByteFunctions(engine, profile, limits);
const bytes = (hex: string): Uint8Array => new Uint8Array(Buffer.from(hex, 'hex'));
const kind = (value: NativeMatch['result']): string => value === false ? 'error' : value === 1 ? 'match' : 'no_match';

describe('native PHP preg byte-domain comparison', () => {
  it('binds each captured native result to the exact harness, inputs and profile', () => {
    expect(output.schema).toBe('php-preg-oracle-output/v1');
    expect(provenance.schema).toBe('php-preg-oracle-provenance/v1');
    expect(output.runtime).toEqual(provenance.runtime);
    expect(output.runtime).toMatchObject({phpVersion: '8.3.36', pcreVersion: '10.42 2022-12-12', locale: 'C'});
    expect(provenance.caseCount).toBe(59);
    expect(output.cases).toHaveLength(59);
    expect(output.cases.map(({id, patternsHex, subjectHex}) => ({id, patternsHex, subjectHex}))).toEqual(input.cases);
    expect(new Set(input.cases.map(row => row.id)).size).toBe(input.cases.length);
    for (const key of ['harness', 'input', 'output'] as const) {
      const path = key === 'harness' ? 'php-preg-oracle.php' : `php-preg-oracle-${key}.json`;
      expect(provenance.files[key].path).toBe(path);
      const data = readFileSync(new NodeURL(path, root));
      expect(data.length).toBe(provenance.files[key].bytes);
      expect(createHash('sha256').update(data).digest('hex')).toBe(provenance.files[key].sha256);
    }
  });

  it.each(output.cases)('$id matches native success/false/null and ordered filter decisions', row => {
    const sources = row.patternsHex.map(bytes), subject = bytes(row.subjectHex);
    expect(row.matches).toHaveLength(sources.length);
    for (let i = 0; i < sources.length; i++) {
      expect(preg.match(sources[i]!, subject).kind).toBe(kind(row.matches[i]!.result));
    }
    const decision = preg.anyMatch(sources, subject);
    expect(decision.blocked).toBe(row.type2.blocked);
    expect(decision.visited.map(result => result.kind)).toEqual(row.type2.visited.map(result => kind(result.result)));
    const replaced = preg.replaceEmpty(sources, subject);
    if (row.type3.kind === 'null') expect(replaced.kind).toBe('error');
    else {
      expect(replaced.kind).toBe('bytes');
      if (replaced.kind !== 'bytes') throw new Error(`Unexpected ${replaced.stage} failure`);
      expect(Buffer.from(replaced.value).toString('hex')).toBe(row.type3.resultHex);
    }
    expect(engine.activeHandles()).toBe(0);
  });

  it('rejects invalid host profiles before any match decision can allow input', () => {
    for (const p of [{...profile, phpMinor: '7.4'}, {...profile, locale: 'en_US'}, {...profile, pcre2CaselessRestrict: 1}]) {
      expect(() => createPhpPregByteFunctions(engine, p as PhpPregProfile, limits)).toThrow(TypeError);
    }
  });

  it('retains application budgets and unexpected host exceptions as thrown failures', () => {
    const b = (s: string): Uint8Array => new TextEncoder().encode(s);
    const small = createPhpPregByteFunctions(engine, profile, {maxPatternBytes: 3, maxSubjectBytes: 2, maxPatterns: 1});
    expect(() => small.match(b('/a/'), b('abc'))).toThrow(RangeError);
    expect(() => small.anyMatch([b('/a/'), b('/b/')], b('a'))).toThrow(RangeError);
    expect(() => small.replaceEmpty([b('/abc/')], b('a'))).toThrow(RangeError);
    const patterns: Uint8Array[] = [];
    Object.defineProperty(patterns, '0', {get: () => {throw new Error('getter must not run');}});
    expect(() => preg.anyMatch(patterns, b('a'))).toThrow(TypeError);
    const failure = new Error('unexpected host failure');
    const broken = createPhpPregByteFunctions({...engine, compile: () => {throw failure;}}, profile, limits);
    expect(() => broken.anyMatch([b('/a/')], b('a'))).toThrow(failure);
    expect(() => broken.replaceEmpty([b('/a/')], b('a'))).toThrow(failure);
  });
});
