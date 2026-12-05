/** This view exists solely for immutable historical source proofs. Runtime
 * code and present-day tests continue to read the actual source bytes. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

interface Edit { start: number; after: string[]; before: string[] }
interface Image { file: string; before_sha256: string; after_sha256: string; before_bytes: number; after_bytes: number; edits: Edit[] }
interface Proof { version: number; base_commit: string; sources: Image[] }
const root = resolve(import.meta.dirname, '../../..');
const proofPath = resolve(root, 'workers-ts/test/fixtures/bargain-detail-source-binding-20261201.json');
const hash = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');
const raw = readFileSync(proofPath);
if (hash(raw) !== 'f60a2af004a0f2a33b80f43eb0f483d061eb4a6f746a1689f92dbba0f6a1f4e4') throw Error('Bargain detail proof bytes differ');
const proof = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(raw)) as Proof;
if (proof.version !== 1 || proof.base_commit !== 'fbabf56ac3af969154406e73d5cfe4eb9f3ef5ea' || proof.sources.length !== 2
  || JSON.stringify(proof.sources.map(row => row.file)) !== JSON.stringify([
    'workers-ts/src/controllers/api/v1/UserActivityController.ts',
    'workers-ts/src/services/activity/ActivityService.ts',
  ])) throw Error('Bargain detail proof scope differs');

export function projectBargainDetailPredecessor(file: string, source: string): string {
  const image = proof.sources.find(row => row.file === file);
  if (!image) return source;
  if (Buffer.byteLength(source) !== image.after_bytes || hash(source) !== image.after_sha256) throw Error(`Bargain detail current source differs: ${file}`);
  const lines = source.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  let boundary = lines.length;
  for (const edit of [...image.edits].reverse()) {
    if (!Number.isSafeInteger(edit.start) || edit.start < 0 || edit.start + edit.after.length > boundary
      || JSON.stringify(lines.slice(edit.start, edit.start + edit.after.length)) !== JSON.stringify(edit.after))
      throw Error(`Bargain detail inverse edit differs: ${file}`);
    lines.splice(edit.start, edit.after.length, ...edit.before);
    boundary = edit.start;
  }
  const previous = lines.join('');
  if (Buffer.byteLength(previous) !== image.before_bytes || hash(previous) !== image.before_sha256) throw Error(`Bargain detail predecessor differs: ${file}`);
  return previous;
}
