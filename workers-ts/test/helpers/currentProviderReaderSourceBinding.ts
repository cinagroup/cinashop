/** Exact pre-successor reader-test view for older source proofs only. */
import { projectProviderReaderWiring } from './providerHistoricalInputs';
import { projectApprovedDependencyPredecessor } from './approvedDependencySourceBinding';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

interface Image { bytes: number; sha256: string }
interface Edit { start: number; after: string[]; before: string[] }
interface Row { file: string; current: Image; predecessor: Image; inverseEdits: Edit[] }
interface Proof { version: number; base_commit: string; sources: Row[] }
const root = resolve(import.meta.dirname, '../../..');
const targets = ['workers-ts/test/recharge-refund-source-continuity.test.ts', 'workers-ts/test/helpers/rechargeRefundSourceContinuity.ts'];
const sha = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');
const raw = readFileSync(resolve(root, 'workers-ts/test/fixtures/current-provider-reader-source-binding-20261201.json'));
if (sha(raw) !== '8e969a79149a5b2108c538b50d82a40ab6193378c0de5d58a980412a60e57020') throw Error('Current provider reader proof differs');
const proof = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(raw)) as Proof;
if (proof.version !== 1 || JSON.stringify(proof.sources.map(row => row.file)) !== JSON.stringify(targets) || proof.base_commit !== '416921f484e6799fae323e7c3e9334d76dff8eb1'
  || proof.sources.some(row => !row.inverseEdits.length)) throw Error('Current provider reader proof scope differs');
export const isCurrentProviderReaderSource = (file: string) => targets.includes(file);

export function projectCurrentProviderReaderPredecessor(file: string, source: string): string {
  // This named physical readport owns the exact D310 selector change; peels
  // once before the older provider/reader wiring layers, never on arbitrary files.
  if (file === 'workers-ts/test/helpers/rechargeRefundSourceContinuity.ts')
    source = projectApprovedDependencyPredecessor(file, source);
  source = projectProviderReaderWiring(file, source);
  const row = proof.sources.find(item => item.file === file);
  if (!row) return source;
  if (Buffer.byteLength(source) !== row.current.bytes || sha(source) !== row.current.sha256)
    throw Error('Current provider reader source differs');
  const lines = source.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  let boundary = lines.length;
  for (const edit of [...row.inverseEdits].reverse()) {
    if (!Number.isSafeInteger(edit.start) || edit.start < 0 || edit.start + edit.after.length > boundary
      || JSON.stringify(lines.slice(edit.start, edit.start + edit.after.length)) !== JSON.stringify(edit.after))
      throw Error('Current provider reader inverse differs');
    lines.splice(edit.start, edit.after.length, ...edit.before); boundary = edit.start;
  }
  const previous = lines.join('');
  if (Buffer.byteLength(previous) !== row.predecessor.bytes || sha(previous) !== row.predecessor.sha256)
    throw Error('Current provider reader predecessor differs');
  return previous;
}
