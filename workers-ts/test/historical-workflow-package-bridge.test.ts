import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { projectPackageToMembership, projectWorkflowToPurchasedOperations } from './helpers/historicalWorkflowPackageBridge';
import { projectPublicProductEstimatePredecessor } from './helpers/publicProductEstimateSourceContinuity';
import { readMembershipContinuityHistoricalFile } from './helpers/rechargeRefundSourceContinuity';
import { projectApprovedDependencyPredecessor } from './helpers/approvedDependencySourceBinding';

const root = resolve(import.meta.dirname, '../..');
const sha = (text: string) => createHash('sha256').update(text).digest('hex');

describe('exact workflow and package historical bridges', () => {
  it('uses the four pinned workflow increments and rejects drift or predecessor fallback', () => {
    const current = readFileSync(resolve(root, '.github/workflows/workers-runtime-linux.yml'), 'utf8');
    const previous = projectWorkflowToPurchasedOperations(current);
    expect(sha(previous)).toBe('94f08a84a76181eb0f0229f0f82d1f731b9c39ebbe09b5ceebb4ae3741d6cac6');
    expect(() => projectWorkflowToPurchasedOperations(current + '\n')).toThrow();
    expect(() => projectWorkflowToPurchasedOperations(previous)).toThrow();
    expect(readMembershipContinuityHistoricalFile(resolve(root, '.github/workflows/workers-runtime-linux.yml'), 'utf8')).not.toBe(current);
  });
  it('maps only the fixed Hono increment between estimate and membership views', () => {
    const file = 'workers-ts/package.json';
    const current = projectApprovedDependencyPredecessor(file, readFileSync(resolve(root, file), 'utf8'));
    const intermediate = projectPublicProductEstimatePredecessor(file, current);
    expect(sha(intermediate)).toBe('50fcc5b21ab0a2330841880e37751af3bb09d991005400c9046b9f579f640923');
    const previous = projectPackageToMembership(intermediate);
    expect(sha(previous)).toBe('c5ed8caa4b99f5fe5795781094ebd4671a5f7963c084f5355a507afe44343cef');
    expect(() => projectPackageToMembership(intermediate + '\n')).toThrow(/exact input differs/);
    expect(() => projectPackageToMembership(previous)).toThrow(/exact input differs/);
    expect(() => projectPackageToMembership(current)).toThrow(/exact input differs/);
    expect(sha(readMembershipContinuityHistoricalFile(resolve(root, file), 'utf8')))
      .toBe('99eeceedbc65cdf2c5eaa60148139523ed76d6686e1328b51fea0128f89ec8c5');
  });
});
