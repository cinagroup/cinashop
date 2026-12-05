import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { providerTransportSourceContinuity } from './helpers/providerTransportSourceContinuity';
import { publicProductEstimateProof } from './helpers/publicProductEstimateSourceContinuity';
import { projectCurrentSourceToPurchasedOperations, projectCurrentProviderTransportPredecessor, projectV1RouteBeforeCommittedChanges } from './helpers/currentProviderTransportSourceContinuity';
import { projectPublicProductEstimatePredecessor } from './helpers/publicProductEstimateSourceContinuity';
import { projectCurrentProviderReaderPredecessor } from './helpers/currentProviderReaderSourceBinding';
import { projectKefuProofReaderPredecessor } from './helpers/kefuProofReaderSourceBinding';

const root = resolve(import.meta.dirname, '../..');
const file = 'workers-ts/src/routes/v1/index.ts';
const sha = (source: string) => createHash('sha256').update(source).digest('hex');

describe('current provider route history', () => {
  it('keeps the committed route increments before the existing purchased-author layer', () => {
    const current = readFileSync(resolve(root, file), 'utf8');
    const afterEstimate = projectPublicProductEstimatePredecessor(file, projectKefuProofReaderPredecessor(file,current));
    expect(sha(projectV1RouteBeforeCommittedChanges(afterEstimate)))
      .toBe('cde028ab955005680b808df71def1a4582082be9a59c9592bca922a7284caa2b');
    expect(sha(projectCurrentProviderTransportPredecessor(file, current)))
      .toBe('a543d4d1e9bf42a3fce4be80c4a5700dd3d11159456a4b339fe25601b5494e58');
    expect(projectCurrentProviderTransportPredecessor('unrelated.ts', 'unaltered')).toBe('unaltered');
  });
  it('rejects changed current bytes and already-projected historical bytes', () => {
    const current = readFileSync(resolve(root, file), 'utf8');
    const afterEstimate = projectPublicProductEstimatePredecessor(file, projectKefuProofReaderPredecessor(file,current));
    const previous = projectV1RouteBeforeCommittedChanges(afterEstimate);
    expect(() => projectCurrentProviderTransportPredecessor(file, current + '\n')).toThrow();
    expect(() => projectV1RouteBeforeCommittedChanges(afterEstimate + '\n')).toThrow(/current image differs/);
    expect(() => projectV1RouteBeforeCommittedChanges(previous)).toThrow(/current image differs/);
  });
  it('preserves the exact old reader-test source and rejects drift or old-image fallback', () => {
    for (const [reader, expected] of [
      ['workers-ts/test/recharge-refund-source-continuity.test.ts', '66bb3a751de13032ea99273c9237ada3f3c8a0a19b6d8070097f93d5dca9a369'],
      ['workers-ts/test/helpers/rechargeRefundSourceContinuity.ts', 'be915d09e994a25dc064f0bde29c75cadd86906593b4d098f7153c65158ec3ca'],
    ]) {
      const current = readFileSync(resolve(root, reader), 'utf8');
      const previous = projectCurrentProviderReaderPredecessor(reader, current);
      expect(sha(previous)).toBe(expected);
      expect(() => projectCurrentProviderReaderPredecessor(reader, current + '\n')).toThrow(/source differs/);
      expect(() => projectCurrentProviderReaderPredecessor(reader, previous)).toThrow(/source differs/);
    }
    expect(projectCurrentProviderReaderPredecessor('unrelated.ts', 'unaltered')).toBe('unaltered');
  });
});


describe('physical inputs to the dated provider checks', () => {
  it('preserves live queue-test admissions and refuses an increased native runner budget', () => {
    const file = 'workers-ts/scripts/run-local-finance-postgres.mjs';
    const current = readFileSync(resolve(root, file), 'utf8');
    expect(current.split("    'test/purchased-product-label-author-native.test.ts',\n")).toHaveLength(3);
    const changed = current.replace('? 25 : 10) * 60_000', '? 25 : 11) * 60_000');
    expect(changed).not.toBe(current);
    expect(() => projectCurrentSourceToPurchasedOperations(file, changed)).toThrow();
    const historic = projectCurrentSourceToPurchasedOperations(file, current);
    expect(() => projectCurrentSourceToPurchasedOperations(file, historic)).toThrow();
  });

  it('keeps the provider and public estimate source inventories disjoint', () => {
    const estimate = new Set(publicProductEstimateProof.sources.map(row => row.file));
    expect(providerTransportSourceContinuity.sources.filter(row => estimate.has(row.file))).toEqual([]);
  });

  for (const file of [
    'workers-ts/src/migrations/auditRuntimeBusinessPrivileges.ts',
    'workers-ts/src/services/work/EnterpriseWechatProviderClient.ts',
    'workers-ts/test/ci-gate-capacity.test.ts',
    'workers-ts/test/helpers/rechargeRefundSourceContinuity.ts',
  ]) {
    it('rejects changed or previously accepted physical bytes for ' + file, () => {
      const current = readFileSync(resolve(root, file), 'utf8');
      const previous = projectCurrentSourceToPurchasedOperations(file, current);
      expect(previous).not.toBe(current);
      for (const changed of [previous, current + '\n', current.slice(1)])
        expect(() => projectCurrentSourceToPurchasedOperations(file, changed)).toThrow();
    });
  }
});
