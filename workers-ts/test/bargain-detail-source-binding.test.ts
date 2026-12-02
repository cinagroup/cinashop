import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { projectBargainDetailPredecessor } from './helpers/bargainDetailSourceBinding';
import { projectSeckillVisibilityPredecessor } from './helpers/seckillVisibilitySourceBinding';
import { readUniCiHistoricalWorkflow } from './helpers/uniCiWorkflowSourceBinding';
import { readMembershipContinuityHistoricalFile } from './helpers/rechargeRefundSourceContinuity';

const root = resolve(import.meta.dirname, '../..');
const images = [
  ['workers-ts/src/controllers/api/v1/UserActivityController.ts', '8c1910fe7e3826bacd7aa222db3f145f7a9fefcba69e60d2221be90b66a563af'],
  ['workers-ts/src/services/activity/ActivityService.ts', '69802b1ebe5fa2dfe8fbef52120bb7f4d8d644ddb8a0744aa9c679ecd157f214'],
] as const;
const sha = (text: string) => createHash('sha256').update(text).digest('hex');

describe('bargain detail historical predecessor', () => {
  it.each(images)('projects only exact current bytes for %s', (file, priorHash) => {
    const path = resolve(root, file);
    const current = projectSeckillVisibilityPredecessor(file, readFileSync(path, 'utf8'));
    const previous = projectBargainDetailPredecessor(file, current);
    expect(sha(previous)).toBe(priorHash);
    // Older readers continue through their existing layers after this one;
    // their result need not be the immediate fbabf56a predecessor.
    const older = readMembershipContinuityHistoricalFile(path, 'utf8');
    expect(readUniCiHistoricalWorkflow(path, 'utf8')).toBe(older);
    expect(readUniCiHistoricalWorkflow(path)).toEqual(Buffer.from(older));
    expect(() => projectBargainDetailPredecessor(file, current + '\n')).toThrow(/current source differs/);
    expect(() => projectBargainDetailPredecessor(file, previous)).toThrow(/current source differs/);
  });
  it('leaves unrelated paths alone', () => {
    expect(projectBargainDetailPredecessor('unrelated.ts', 'unchanged')).toBe('unchanged');
  });
});
