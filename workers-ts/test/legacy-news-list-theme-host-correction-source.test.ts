import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TextDecoder } from 'node:util';
import { describe, expect, it } from 'vitest';
import { projectAdminReadLegacyEntryHistoricalInput } from './helpers/adminReadLegacyEntryHistoricalInput';

const root = resolve(import.meta.dirname, '../..');
const physical = (file: string) => readFileSync(resolve(root, file));
const image = (value: Buffer) => ({
  bytes: value.length,
  sha256: createHash('sha256').update(value).digest('hex'),
  gitBlobSha1: createHash('sha1').update('blob ' + value.length + '\0').update(value).digest('hex'),
});
type Image = ReturnType<typeof image>;
interface Row { file: string; current: Image; predecessor: Image; inverseEdits: Array<{ start: number; removeBytes: number; restoreUtf8: string }> }
interface Fixture {
  schema: string; predecessorCommit: string; predecessorTree: string; correctionSourceHead: string;
  correctionSourceTree: string; sources: Row[]; protectedUnchangedInputs: Record<string, Image>;
  priorFailureGatePreserved: boolean; noBusinessLogicOrApiSourceChanged: boolean;
}
const raw = physical('workers-ts/test/fixtures/legacy-news-list-theme-host-correction-predecessors-20261207.json');
const proof: Fixture = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
const reconstruct = (row: Row, current: Buffer): Buffer => {
  if (JSON.stringify(image(current)) !== JSON.stringify(row.current)) throw Error('Complete current corrected source differs');
  const parts: Buffer[] = [];
  let cursor = 0;
  for (const edit of row.inverseEdits) {
    if (!Number.isSafeInteger(edit.start) || !Number.isSafeInteger(edit.removeBytes) ||
      edit.start < cursor || edit.removeBytes < 0 || edit.start + edit.removeBytes > current.length ||
      typeof edit.restoreUtf8 !== 'string') throw Error('Invalid exact correction inverse');
    parts.push(current.subarray(cursor, edit.start), Buffer.from(edit.restoreUtf8, 'utf8'));
    cursor = edit.start + edit.removeBytes;
  }
  parts.push(current.subarray(cursor));
  const old = Buffer.concat(parts);
  if (JSON.stringify(image(old)) !== JSON.stringify(row.predecessor)) throw Error('Complete prior source differs');
  return old;
};

describe('D307 real ThemePage host corrective source history, not a deployment acceptance', () => {
  it('binds the exact previously failed source predecessor and keeps the actual theme gate, canonical page, route and actor implementation unchanged', () => {
    expect(image(raw).sha256).toBe('acc62be342025a5d6d3aaf57fefabdbb817c70aacd8758cbab8f65c05c9e54d5');
    expect(proof.schema).toBe('legacy-news-list-theme-host-correction-predecessors/v1');
    expect(proof.predecessorCommit).toBe('7644bfdc805cef48957ded42f883abe12e59625a');
    expect(proof.predecessorTree).toBe('4ec37cd12439e95571ebd0441e951c95d90e0d4e');
    expect(proof.correctionSourceHead).toBe('4e52cad612e088d29386dd3119e7561846669f04');
    expect(proof.correctionSourceTree).toBe('8e0c5f35cd0a11f076399ec739d35d4a9a710cfa');
    expect(proof.sources.map(row => row.file)).toEqual([
      'view/uniapp-ts/scripts/legacy-news-list-entry-runtime.test.cjs',
      'view/uniapp-ts/src/pages/extension/news_list/index.vue',
    ]);
    expect(proof.priorFailureGatePreserved).toBe(true);
    expect(proof.noBusinessLogicOrApiSourceChanged).toBe(true);
    expect(Object.keys(proof.protectedUnchangedInputs)).toHaveLength(13);
    for (const [file, expected] of Object.entries(proof.protectedUnchangedInputs)) {
      // The later approved dependency repair changes just the exact partition
      // input digest. Retain this dated ThemePage guard observation unchanged.
      const actual = physical(file);
      const dated = file === 'view/uniapp-ts/scripts/uni-runtime-ci-partition.cjs'
        ? Buffer.from(projectAdminReadLegacyEntryHistoricalInput(file, new TextDecoder('utf-8', { fatal: true }).decode(actual)), 'utf8') : actual;
      expect(image(dated)).toEqual(expected);
    }
  });
  it.each(proof.sources)('reconstructs exact prior failed-source bytes for $file and rejects corrupt or already-projected images', row => {
    const now = physical(row.file);
    expect(image(now)).toEqual(row.current);
    const prior = reconstruct(row, now);
    expect(image(prior)).toEqual(row.predecessor);
    expect(now.length === prior.length && now.every((value, index) => value === prior[index])).toBe(false);
    for (const broken of [prior, Buffer.concat([now, Buffer.from('\n')]), now.subarray(1), Buffer.concat([Buffer.from('x'), now.subarray(1)])])
      expect(() => reconstruct(row, broken)).toThrow('Complete current corrected source differs');
  });
});
