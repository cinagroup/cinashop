// Test-only adapters for source contracts that predate the release changes.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { applyObservedInverse } from './adminStoreCheckpointSourceBinding';

const require = createRequire(import.meta.url);
export const { projectReleaseDependencyPredecessor } = require('./releaseDependencyHistoricalInput.cjs') as {
  projectReleaseDependencyPredecessor(file: string, source: string): string;
};
const images = new Map([
  ['workers-ts/scripts/admin-setting-frontend-parity-audit.ts', '925dac2e7ee5b539815eca52075ac99907517b3f7b5abe0cef580112181c132f'],
  ['workers-ts/src/services/admin/AdminProfileSmsService.ts', 'bd00e74ed9e837cd6113591bb2cd253c9ee96fb5e6b448508ef8f03ea4d5122f'],
]);
export function projectReleaseAppPredecessor(file: string, source: Buffer): Buffer {
  const pin = images.get(file);
  if (!pin) return source;
  type Member = Parameters<typeof applyObservedInverse>[1] & {file: string};
  const proof = JSON.parse(readFileSync(resolve(import.meta.dirname,
    '../fixtures/app-legacy-operations-predecessors-20261211.json'), 'utf8')) as {members: Member[]};
  const [row, extra] = proof.members.filter(item => item.file === file);
  if (!row || extra || createHash('sha256').update(JSON.stringify(row)).digest('hex') !== pin)
    throw Error('App predecessor evidence differs for ' + file);
  return applyObservedInverse(source, row, file);
}
