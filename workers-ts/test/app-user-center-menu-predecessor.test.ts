import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { readCheckpointAcceptedAuthorView } from './helpers/migrationMergeSourceBinding';
import { projectAppObservedUnchangedDigest } from './helpers/appObservedUnchangedPredecessor';

it('binds the menu service to its complete historical App image even if a prior chunk member fails', () => {
  const root = resolve(import.meta.dirname, '../..');
  const audit = readFileSync(resolve(root, 'workers-ts/audit/wechat-app-author-source-binding-20261028.json'));
  expect(createHash('sha256').update(audit).digest('hex')).toBe('2b7be99b30a9e637f93656e89cea53e7fde7c36c9c19dd626ec5b4259a323c8d');
  const { observed_unchanged } = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(audit)) as { observed_unchanged: Record<string, string> };
  const [file, expected] = Object.entries(observed_unchanged)[3323];
  expect(file).toBe('workers-ts/src/services/content/UserCenterDesignReadService.ts');
  const path = resolve(root, file);
  const current = readFileSync(path);
  const checkpoint = readCheckpointAcceptedAuthorView(path);
  const project = (input: Uint8Array, accepted: Uint8Array, catalog = observed_unchanged, chunk = 3296) =>
    projectAppObservedUnchangedDigest(file, chunk, input, accepted, { observed_unchanged: catalog });
  expect(createHash('sha256').update(current).digest('hex')).not.toBe(expected);
  expect(project(current, checkpoint)).toBe(expected);
  const corrupt = new Uint8Array(current);
  corrupt[0] ^= 1;
  expect(() => project(corrupt, corrupt)).toThrow('complete current source differs');
  expect(() => project(current, corrupt)).toThrow('native and checkpoint images differ');
  expect(() => project(current, checkpoint, { ...observed_unchanged, [file]: '0'.repeat(64) })).toThrow('original proof inventory differs');
  expect(() => project(current, checkpoint, observed_unchanged, 3328)).toThrow('file not in exact chunk scope');
});
