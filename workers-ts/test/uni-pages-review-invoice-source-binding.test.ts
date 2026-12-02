import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { projectUniPagesReviewInvoicePredecessor } from './helpers/uniPagesReviewInvoiceSourceBinding';
import { readMembershipContinuityHistoricalFile, readRechargeNoticePredecessorFile, readRechargeRefundPredecessorFile } from './helpers/rechargeRefundSourceContinuity';
import { readPostMergeHistoricalSource, postMergeSourceBinding } from './helpers/postMergeSourceBinding';

const root = resolve(import.meta.dirname, '../..');
const file = 'view/uniapp-ts/src/pages.json';
const path = resolve(root, file);
const sha = (text: string) => createHash('sha256').update(text).digest('hex');

describe('committed Uni review and invoice manifest successors', () => {
  it('reverses all three exact committed images before the old post-merge view', () => {
    const physical = readFileSync(path, 'utf8');
    const previous = projectUniPagesReviewInvoicePredecessor(physical);
    expect(sha(previous)).toBe('45941e7e947815611b37cbea795fabf861d6040317f220ca8d90dd700226d744');
    expect(readMembershipContinuityHistoricalFile(path, 'utf8')).toBe(previous);
    const old = postMergeSourceBinding.sources.find(row => row.file === file)!;
    expect(previous).toBe(old.current.raw_utf8);
    for (const p of [path, pathToFileURL(path), Buffer.from(path)]) {
      expect(readPostMergeHistoricalSource(p, 'utf8')).toBe(old.predecessor.raw_utf8);
      expect(readPostMergeHistoricalSource(p)).toEqual(Buffer.from(old.predecessor.raw_utf8));
      for (const read of [readRechargeNoticePredecessorFile, readRechargeRefundPredecessorFile]) {
        expect(read(p, 'utf8')).toBe(physical);
        expect(read(p)).toEqual(Buffer.from(physical));
      }
    }
  });
  it('rejects physical drift and a known older image', () => {
    const physical = readFileSync(path, 'utf8');
    const previous = projectUniPagesReviewInvoicePredecessor(physical);
    expect(() => projectUniPagesReviewInvoicePredecessor(physical + '\n')).toThrow(/current image differs/);
    expect(() => projectUniPagesReviewInvoicePredecessor(previous)).toThrow(/current image differs/);
  });
});
