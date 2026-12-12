import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  isAppObservedUnchangedHistoricalSource, projectAppObservedUnchangedDigest,
} from './helpers/appObservedUnchangedPredecessor';
import { readCheckpointAcceptedAuthorView } from './helpers/migrationMergeSourceBinding';

const root = resolve(import.meta.dirname, '../..');
const audit = readFileSync(resolve(root, 'workers-ts/audit/wechat-app-author-source-binding-20261028.json'));
const { observed_unchanged } = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(audit)) as { observed_unchanged: Record<string, string> };
const entries = Object.entries(observed_unchanged);

describe('App source inventory for supplier picking and product/purchase declarations', () => {
  it('preserves the original catalog and its exact ordering', () => {
    expect(createHash('sha256').update(audit).digest('hex'))
      .toBe('2b7be99b30a9e637f93656e89cea53e7fde7c36c9c19dd626ec5b4259a323c8d');
    expect(entries).toHaveLength(5992);
  });

  // Run each member independently. A failed earlier check in the same App chunk
  // must not hide a new change to another file in that chunk.
  it.each([1061, 2723, 2724, 2726, 2728, 2730, 2748, 3657, 5717, 5718])('binds both source images at index %i', index => {
    const [file, expected] = entries[index];
    const start = index - index % 32;
    const path = resolve(root, file);
    const live = readFileSync(path);
    const checkpoint = readCheckpointAcceptedAuthorView(path);
    const project = (bytes: Uint8Array, view: Uint8Array, catalog = observed_unchanged) =>
      projectAppObservedUnchangedDigest(file, start, bytes, view, { observed_unchanged: catalog });
    expect(isAppObservedUnchangedHistoricalSource(file, start)).toBe(true);
    expect(isAppObservedUnchangedHistoricalSource(file, start + 32)).toBe(false);
    expect(isAppObservedUnchangedHistoricalSource(file + '.other', start)).toBe(false);
    expect(createHash('sha256').update(live).digest('hex')).not.toBe(expected);
    expect(project(live, checkpoint)).toBe(expected);
    const altered = Buffer.from(live);
    altered[0] ^= 1;
    expect(() => project(altered, altered)).toThrow('complete current source differs');
    expect(() => project(live, altered)).toThrow('native and checkpoint images differ');
    const changedNeighbor = { ...observed_unchanged, [entries[index + 1][0]]: '0'.repeat(64) };
    expect(() => project(live, checkpoint, changedNeighbor)).toThrow('original proof inventory differs');
  });
});
