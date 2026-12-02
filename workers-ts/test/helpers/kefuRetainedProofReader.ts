import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { projectCurrentSourceToPurchasedOperations } from './currentProviderTransportSourceContinuity';

export function readKefuRetainedProof(file: string): Buffer {
  const physical = readFileSync(resolve(import.meta.dirname, '../../..', file));
  if (file !== 'workers-ts/test/helpers/rechargeRefundSourceContinuity.ts') return physical;
  const source = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(physical);
  return Buffer.from(projectCurrentSourceToPurchasedOperations(file, source), 'utf8');
}
