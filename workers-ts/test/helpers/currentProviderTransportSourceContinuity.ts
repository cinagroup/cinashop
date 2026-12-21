/** Current route successor for historical tests. Runtime and the original
 * fixed provider projector continue to read and validate their own sources. */
import { beforeDailyAudit } from './workDailyAuditPredecessor';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { projectKefuProductMediaPredecessor } from './kefuProductMediaSourceContinuity';
import { projectFirstOrderAuthorityPredecessor } from './firstOrderAuthoritySourceContinuity';
import { projectPublicProductEstimatePredecessor } from './publicProductEstimateSourceContinuity';
import { projectPurchasedLabelOperationsPredecessor } from './purchasedLabelOperationsSourceContinuity';
import { projectPurchasedLabelAuthorPredecessor } from './purchasedLabelAuthorSourceContinuity';
import { projectPurchasedLabelRunnerPredecessor } from './purchasedLabelStorageRunnerSourceContinuity';
import { projectOutLabelRunnerPredecessor } from './outProductLabelRunnerSourceContinuity';
import { projectUnitDiscoveryPredecessor } from './unitDiscoverySourceContinuity';
import { projectProviderHistoricalInput } from './providerHistoricalInputs';
import { projectCurrentProviderReaderPredecessor } from './currentProviderReaderSourceBinding';
import { projectApprovedDependencyPredecessor } from './approvedDependencySourceBinding';
import { projectWorkflowToPurchasedOperations } from './historicalWorkflowPackageBridge';
import { projectProviderTransportFromPublicProductEstimateView, providerTransportSourceContinuity } from './providerTransportSourceContinuity';

interface Image { bytes: number; sha256: string }
interface Edit { start: number; after: string[]; before: string[] }
interface Layer { current: Image; predecessor: Image; inverseEdits: Edit[] }
interface Proof { version: number; file: string; layers: Layer[] }
const root = resolve(import.meta.dirname, '../../..');
const route = 'workers-ts/src/routes/v1/index.ts';
const sha = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');
const raw = readFileSync(resolve(root, 'workers-ts/test/fixtures/v1-route-history-source-binding-20261201.json'));
if (sha(raw) !== 'abbebaf44712dd489a7c8d948838bc31658436115c55cdebdc94eb153079c8f2') throw Error('V1 route history proof differs');
const proof = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(raw)) as Proof;
if (proof.version !== 1 || proof.file !== route || proof.layers.length !== 11) throw Error('V1 route history scope differs');

/** Accepts only the exact post-public-estimate image; no old-image fallback. */
export function projectV1RouteBeforeCommittedChanges(source: string): string {
  for (const layer of proof.layers) {
    if (Buffer.byteLength(source) !== layer.current.bytes || sha(source) !== layer.current.sha256) throw Error('V1 route current image differs');
    const lines = source.match(/[^\n]*\n|[^\n]+$/g) ?? [];
    let boundary = lines.length;
    for (const edit of [...layer.inverseEdits].reverse()) {
      if (!Number.isSafeInteger(edit.start) || edit.start < 0 || edit.start + edit.after.length > boundary
        || JSON.stringify(lines.slice(edit.start, edit.start + edit.after.length)) !== JSON.stringify(edit.after))
        throw Error('V1 route exact inverse differs');
      lines.splice(edit.start, edit.after.length, ...edit.before); boundary = edit.start;
    }
    source = lines.join('');
    if (Buffer.byteLength(source) !== layer.predecessor.bytes || sha(source) !== layer.predecessor.sha256) throw Error('V1 route predecessor differs');
  }
  return source;
}

function projectToPurchasedOperations(file: string, source: string): string {
  source = projectKefuProductMediaPredecessor(file, beforeDailyAudit(file, source));
  source = projectFirstOrderAuthorityPredecessor(file, source);
  source = projectPublicProductEstimatePredecessor(file, source);
  if (file === route) return projectV1RouteBeforeCommittedChanges(source);
  return projectProviderHistoricalInput(file, source);
}

/** Entry for a complete physical source; every selected successor has one exact admissible image. */
export function projectCurrentSourceToPurchasedOperations(file: string, source: string): string {
  // This direct physical proof also observes the D310 post-merge FD test.
  // The refund file reader enters separately via the already-staged port.
  if (file === 'workers-ts/test/post-merge-source-binding.test.ts')
    source = projectApprovedDependencyPredecessor(file, source);
  source = projectCurrentProviderReaderPredecessor(file, source);
  if (file === '.github/workflows/workers-runtime-linux.yml') source = projectWorkflowToPurchasedOperations(source);
  return projectToPurchasedOperations(file, source);
}

function projectTransport(file: string, source: string): string {
  if (providerTransportSourceContinuity.sources.some(row => row.file === file)) {
    // These thirty rows are disjoint from the public-product-estimate sources.
    // The original provider projector also verifies its unchanged full Git predecessor.
    return projectProviderTransportFromPublicProductEstimateView(file, source);
  }
  source = projectPurchasedLabelOperationsPredecessor(file, source);
  source = projectPurchasedLabelAuthorPredecessor(file, source);
  source = projectPurchasedLabelRunnerPredecessor(file, source);
  source = projectOutLabelRunnerPredecessor(file, source);
  return projectUnitDiscoveryPredecessor(file, source);
}

export function projectCurrentProviderTransportPredecessor(file: string, source: string): string {
  return projectTransport(file, projectCurrentSourceToPurchasedOperations(file, source));
}

/** The refund file reader has already validated the workflow and December reader layers. */
export function projectProviderTransportFromRefundReader(file: string, source: string): string {
  return projectTransport(file, projectToPurchasedOperations(file, source));
}
