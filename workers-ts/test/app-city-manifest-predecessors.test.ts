import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  isAppObservedUnchangedHistoricalSource, projectAppObservedUnchangedDigest,
} from './helpers/appObservedUnchangedPredecessor';
import { readCheckpointAcceptedAuthorView } from './helpers/migrationMergeSourceBinding';

const root = resolve(import.meta.dirname, '../..');
const sha = (value: Uint8Array | string) => createHash('sha256').update(value).digest('hex');
const audit = readFileSync(resolve(root, 'workers-ts/audit/wechat-app-author-source-binding-20261028.json'));
const { observed_unchanged } = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(audit)) as {
  observed_unchanged: Record<string, string>;
};
const entries = Object.entries(observed_unchanged);
const version = new TextEncoder().encode('2026-08-11.58');
const previous = new TextEncoder().encode('2026-08-11.57');

describe('App direct migration tests after the city timestamp change', () => {
  it('retains the complete ordered App catalog', () => {
    expect(sha(audit)).toBe('2b7be99b30a9e637f93656e89cea53e7fde7c36c9c19dd626ec5b4259a323c8d');
    expect(entries).toHaveLength(5992);
    expect(sha(JSON.stringify(entries))).toBe('656234be3ca8bc4d45d9447b38525344288da204fa9d1e7427ad9d8253b97b2d');
  });

  it.each([
    [4273, 2529], [5339, 1494], [5378, 1281], [5440, 2367], [5445, 6445], [5696, 1966],
  ])('reconstructs only the exact original bytes at index %i', (index, offset) => {
    const [file, digest] = entries[index];
    const start = index - index % 32;
    const path = resolve(root, file);
    expect(lstatSync(path).isFile() && realpathSync(path) === path).toBe(true);
    const native = readFileSync(path);
    const checkpoint = readCheckpointAcceptedAuthorView(path);
    const project = (bytes: Uint8Array, view: Uint8Array, catalog = observed_unchanged) =>
      projectAppObservedUnchangedDigest(file, start, bytes, view, { observed_unchanged: catalog });

    expect(isAppObservedUnchangedHistoricalSource(file, start)).toBe(true);
    expect(isAppObservedUnchangedHistoricalSource(file + '.other', start)).toBe(false);
    expect(() => projectAppObservedUnchangedDigest(file, start + 32, native, checkpoint, { observed_unchanged }))
      .toThrow('file not in exact chunk scope');
    expect(Buffer.from(native).indexOf(version)).toBe(offset);
    const predecessor = new Uint8Array(native);
    predecessor.set(previous, offset);
    expect(sha(predecessor)).toBe(digest);
    expect(project(native, checkpoint)).toBe(digest);

    const shifted = new Uint8Array(predecessor);
    shifted.set(version, offset + 1);
    const changed = new Uint8Array(native);
    changed[0] ^= 1;
    for (const altered of [predecessor, shifted, changed, native.subarray(1)]) {
      expect(() => project(altered, altered)).toThrow('complete current source differs');
      expect(() => project(native, altered)).toThrow('native and checkpoint images differ');
    }

    const reordered = entries.slice();
    [reordered[index], reordered[index + 1]] = [entries[index + 1], entries[index]];
    const omitted = { ...observed_unchanged };
    delete omitted[file];
    for (const catalog of [
      omitted, Object.fromEntries(reordered),
      { ...observed_unchanged, [file]: sha(native) },
      { ...observed_unchanged, [entries[index + 1][0]]: '0'.repeat(64) },
      { ...observed_unchanged, [entries[0][0]]: '0'.repeat(64) },
    ]) expect(() => project(native, checkpoint, catalog)).toThrow('original proof inventory differs');
  });

  it('rejects the earlier lottery change even after restoring the manifest version', () => {
    const [file, digest] = entries[5273];
    expect(file).toBe('workers-ts/test/lottery-migration.test.ts');
    const native = readFileSync(resolve(root, file));
    const predecessor = new Uint8Array(native);
    expect(Buffer.from(native).indexOf(version)).toBe(2775);
    predecessor.set(previous, 2775);
    expect(sha(predecessor)).toBe('ca2948e74612fc702ab0d7c67efda5e36d755ae368bb7d9592a62dbac63269e4');
    expect(sha(predecessor)).not.toBe(digest);
    expect(isAppObservedUnchangedHistoricalSource(file, 5248)).toBe(false);
    expect(() => projectAppObservedUnchangedDigest(file, 5248, native, native, { observed_unchanged }))
      .toThrow('file not in exact chunk scope');
  });
});
