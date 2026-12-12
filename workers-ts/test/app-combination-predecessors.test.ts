import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { readCheckpointAcceptedAuthorView } from './helpers/migrationMergeSourceBinding';
import { projectAppObservedUnchangedDigest } from './helpers/appObservedUnchangedPredecessor';

const root = resolve(import.meta.dirname, '../..');
const raw = readFileSync(resolve(root, 'workers-ts/audit/wechat-app-author-source-binding-20261028.json'));
const { observed_unchanged } = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw)) as {
  observed_unchanged: Record<string, string>;
};
const entries = Object.entries(observed_unchanged);

it.each([
  [1791, 'workers-ts/docs/admin-combination-contract.md'],
  [2318, 'workers-ts/src/controllers/api/v1/AdminCombinationStatisticsController.ts'],
  [3114, 'workers-ts/src/services/admin/AdminCombinationStatisticsService.ts'],
] as const)('recovers unchanged App entry %i only from the exact combination input', (index, file) => {
  const start = index - index % 32, path = resolve(root, file);
  const current = readFileSync(path), checkpoint = readCheckpointAcceptedAuthorView(path);
  const [name, expected] = entries[index]!;
  expect(name).toBe(file);
  const project = (input: Uint8Array, accepted: Uint8Array, catalog = observed_unchanged, chunk = start) =>
    projectAppObservedUnchangedDigest(file, chunk, input, accepted, { observed_unchanged: catalog });
  expect(createHash('sha256').update(current).digest('hex')).not.toBe(expected);
  expect(project(current, checkpoint)).toBe(expected);
  const corrupt = new Uint8Array(current);
  corrupt[0] ^= 1;
  for (const altered of [corrupt, current.subarray(1), Buffer.concat([current, Buffer.from('\n')])])
    expect(() => project(altered, altered)).toThrow('complete current source differs');
  expect(() => project(current, corrupt)).toThrow('native and checkpoint images differ');
  expect(() => project(current, checkpoint, { ...observed_unchanged, [file]: '0'.repeat(64) })).toThrow('original proof inventory differs');
  expect(() => project(current, checkpoint, observed_unchanged, start + 32)).toThrow('file not in exact chunk scope');
});
