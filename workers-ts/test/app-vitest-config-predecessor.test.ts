import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { readCheckpointAcceptedAuthorView } from './helpers/migrationMergeSourceBinding';
import { projectAppObservedUnchangedDigest } from './helpers/appObservedUnchangedPredecessor';
import { decodeMembershipAuditBytes } from './helpers/membershipAuditReaderSourceBinding';

it('binds the distinct live, checkpoint and App versions of the test runner configuration', () => {
  const root = resolve(import.meta.dirname, '../..');
  const audit = readFileSync(resolve(root, 'workers-ts/audit/wechat-app-author-source-binding-20261028.json'));
  const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
  expect(sha(audit)).toBe('2b7be99b30a9e637f93656e89cea53e7fde7c36c9c19dd626ec5b4259a323c8d');
  const { observed_unchanged } = JSON.parse(decodeMembershipAuditBytes(audit)) as { observed_unchanged: Record<string, string> };
  const [file, digest] = Object.entries(observed_unchanged)[5923];
  expect(file).toBe('workers-ts/vitest.config.ts');
  const path = resolve(root, file);
  const native = readFileSync(path);
  const checkpoint = readCheckpointAcceptedAuthorView(path);
  const project = (live: Uint8Array, accepted: Uint8Array, entries = observed_unchanged, start = 5920) =>
    projectAppObservedUnchangedDigest(file, start, live, accepted, { observed_unchanged: entries });
  expect([sha(native), sha(checkpoint), project(native, checkpoint)]).toEqual([
    'd02332818aefb724c00e07e60f4ad77580d94fab97e7bc7426ac75c7d36f4690',
    '2c1ce0ce62e40942adf8d1cae2818e734bf1bb9a2724f452b22cc42d99bbcd6c',
    digest,
  ]);
  expect(() => project(checkpoint, checkpoint)).toThrow('complete native image differs');
  expect(() => project(native, native)).toThrow('checkpoint complete current source differs');
  const corrupt = new Uint8Array(checkpoint);
  corrupt[1145] ^= 1;
  expect(() => project(native, corrupt)).toThrow('checkpoint complete current source differs');
  expect(() => project(native, checkpoint, { ...observed_unchanged, [file]: sha(native) })).toThrow('original proof inventory differs');
  expect(() => project(native, checkpoint, observed_unchanged, 5952)).toThrow('file not in exact chunk scope');
});
