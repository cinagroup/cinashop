import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { projectSeckillVisitQueuePredecessor } from './helpers/seckillVisitQueueSourceBinding';
import { purchasedLabelAuthorProof } from './helpers/purchasedLabelAuthorSourceContinuity';
import { rechargeRefundSourceContinuity, readRechargeRefundPredecessorFile } from './helpers/rechargeRefundSourceContinuity';

const root = resolve(import.meta.dirname, '../..');
const files = [
  'workers-ts/src/env.ts',
  'workers-ts/src/index.ts',
  'workers-ts/src/services/order/OrderQueueDeadLetterService.ts',
];

describe('seckill visit queue historical source', () => {
  for (const file of files) {
    it('restores the previously accepted purchased-label image for ' + file, () => {
      const current = readFileSync(resolve(root, file), 'utf8');
      const previous = projectSeckillVisitQueuePredecessor(file, current);
      const expected = purchasedLabelAuthorProof.sources.find(row => row.file === file)!.current;
      expect(Buffer.byteLength(previous)).toBe(expected.bytes);
      expect(createHash('sha256').update(previous).digest('hex')).toBe(expected.sha256);
      expect(createHash('sha1').update('blob ' + expected.bytes + '\0').update(previous).digest('hex')).toBe(expected.gitBlobSha1);
      for (const changed of [previous, current.slice(1), current + '\n', current.replaceAll('\n', '\r\n')])
        expect(() => projectSeckillVisitQueuePredecessor(file, changed)).toThrow('complete current source differs');
    });
    it('delivers the fixed refund image through the historical reader for ' + file, () => {
      const expected = rechargeRefundSourceContinuity.sources.find(row => row.file === file)!.predecessor;
      const previous = readRechargeRefundPredecessorFile(resolve(root, file));
      expect(previous.byteLength).toBe(expected.bytes);
      expect(createHash('sha256').update(previous).digest('hex')).toBe(expected.sha256);
    });
  }

  it('preserves unrelated files and path aliases exactly', () => {
    for (const file of ['workers-ts/src/other.ts', './workers-ts/src/index.ts'])
      expect(projectSeckillVisitQueuePredecessor(file, 'unchanged')).toBe('unchanged');
  });
});
