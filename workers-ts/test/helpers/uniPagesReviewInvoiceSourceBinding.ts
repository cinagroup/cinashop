/** Exact historical page-manifest view only; never used by runtime navigation. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { projectInviteDashboardHistoricalInput } from './inviteDashboardHistoricalInput';

interface Image { bytes: number; sha256: string }
interface Edit { start: number; after: string[]; before: string[] }
interface Layer { current: Image; predecessor: Image; edits: Edit[] }
interface Proof { version: number; file: string; layers: Layer[] }
const root = resolve(import.meta.dirname, '../../..');
const digest = (s: string | Uint8Array) => createHash('sha256').update(s).digest('hex');
const raw = readFileSync(resolve(root, 'workers-ts/test/fixtures/uni-pages-review-invoice-source-binding-20261201.json'));
if (digest(raw) !== 'd7772348c922cc1adbd4b5679ee554baaba9cc5aa060fbc97491cf19fb5ab015') throw Error('Uni pages exact proof differs');
const proof = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(raw)) as Proof;
if (proof.version !== 1 || proof.file !== 'view/uniapp-ts/src/pages.json' || proof.layers.length !== 3) throw Error('Uni pages proof scope differs');

export function projectUniPagesReviewInvoicePredecessor(source: string): string {
  try { source=projectInviteDashboardHistoricalInput(proof.file,source); }
  catch (error) { throw Error('Uni pages current image differs',{cause:error}); }
  for (const layer of proof.layers) {
    if (Buffer.byteLength(source) !== layer.current.bytes || digest(source) !== layer.current.sha256) throw Error('Uni pages current image differs');
    const lines = source.match(/[^\n]*\n|[^\n]+$/g) ?? [];
    let end = lines.length;
    for (const edit of [...layer.edits].reverse()) {
      if (!Number.isSafeInteger(edit.start) || edit.start < 0 || edit.start + edit.after.length > end
        || JSON.stringify(lines.slice(edit.start, edit.start + edit.after.length)) !== JSON.stringify(edit.after))
        throw Error('Uni pages inverse edit differs');
      lines.splice(edit.start, edit.after.length, ...edit.before);
      end = edit.start;
    }
    source = lines.join('');
    if (Buffer.byteLength(source) !== layer.predecessor.bytes || digest(source) !== layer.predecessor.sha256)
      throw Error('Uni pages predecessor image differs');
  }
  return source;
}
