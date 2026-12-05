import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { decodePhpBase64NonStrict } from '../../src/services/work/PhpBase64';
import { decodePhpFilterRules, splitPhpFilterRuleLines } from '../../src/services/work/PhpFilterRules';

interface InputRow { id: string; inputHex: string }
interface SplitRow extends InputRow { rulesHex: string[] }
interface Base64Row extends SplitRow { decodedHex: string }
interface OracleOutput {
  schema: string;
  runtime: Record<string, unknown>;
  base64: Base64Row[];
  split: SplitRow[];
}
interface Provenance {
  schema: string;
  phpSource: { version: string; archiveSha256: string };
  files: Record<'harness' | 'input' | 'output', { path: string; sha256: string; bytes: number }>;
  runtime: Record<string, unknown>;
  counts: { base64: number; split: number; total: number };
}
const root = new NodeURL('../oracle/', import.meta.url);
const outputBytes = readFileSync(new NodeURL('php-byte-oracle-output.json', root));
const output = JSON.parse(outputBytes.toString('utf8')) as OracleOutput;
const provenance = JSON.parse(readFileSync(new NodeURL('php-byte-oracle-provenance.json', root), 'utf8')) as Provenance;
const input = JSON.parse(readFileSync(new NodeURL('php-byte-oracle-input.json', root), 'utf8')) as { base64: InputRow[]; split: InputRow[] };
const bytes = (hex: string): Uint8Array => new Uint8Array(Buffer.from(hex, 'hex'));
const hex = (value: Uint8Array): string => Buffer.from(value).toString('hex');
const limits = { maxEncodedBytes: 4096, maxDecodedBytes: 4096, maxRules: 4097 };

describe('fixed PHP 8.3.36 native byte oracle', () => {
  it('binds the captured native output to its harness, inputs and recorded profile', () => {
    expect(output.schema).toBe('php-byte-oracle-output/v1');
    expect(provenance.schema).toBe('php-byte-oracle-provenance/v1');
    expect(provenance.phpSource.version).toBe('8.3.36');
    expect(provenance.phpSource.archiveSha256).toBe('dd54693aa334c5c4d72e9aee96b082c2473750a18a6c1d105789c93a3b1692fd');
    const paths = { harness: 'php-byte-oracle.php', input: 'php-byte-oracle-input.json', output: 'php-byte-oracle-output.json' };
    for (const key of ['harness', 'input', 'output'] as const) {
      expect(provenance.files[key].path).toBe(paths[key]);
      const content = readFileSync(new NodeURL(paths[key], root));
      expect(content.length).toBe(provenance.files[key].bytes);
      expect(createHash('sha256').update(content).digest('hex')).toBe(provenance.files[key].sha256);
    }
    expect(output.runtime).toEqual(provenance.runtime);
    expect(output.runtime).toMatchObject({ phpVersion: '8.3.36', phpVersionId: 80336,
      phpIntSize: 8, pcreVersion: '10.42 2022-12-12', locale: 'C', pcreJit: false });
    expect(provenance.counts).toEqual({ base64: 274, split: 264, total: 538 });
    for (const key of ['base64', 'split'] as const) {
      expect(output[key].map(({ id, inputHex }) => ({ id, inputHex }))).toEqual(input[key]);
      expect(output[key]).toHaveLength(provenance.counts[key]);
      expect(new Set(output[key].map(row => row.id)).size).toBe(output[key].length);
    }
  });

  it('matches every native non-strict Base64 output and composed rule list', () => {
    for (const row of output.base64) {
      const source = bytes(row.inputHex);
      expect(hex(decodePhpBase64NonStrict(source, limits)), row.id).toBe(row.decodedHex);
      expect(decodePhpFilterRules(source, limits).map(hex), row.id).toEqual(row.rulesHex);
    }
  });

  it('matches every native fixed CRLF, CR or LF split without UTF conversion', () => {
    for (const row of output.split) {
      expect(splitPhpFilterRuleLines(bytes(row.inputHex), limits).map(hex), row.id).toEqual(row.rulesHex);
    }
  });
});
