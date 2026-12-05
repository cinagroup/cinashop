/** Two exact bridges for historical views only. The checked-in workflow and
 * package, and the existing source proofs, remain the runtime authority. */
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import {projectWalletLabelColorsCiBudgetHistoricalInput} from './walletLabelColorsCiBudgetHistoricalInput';

const root = resolve(import.meta.dirname, '../../..');
const require = createRequire(import.meta.url);
const sha = (source: string) => createHash('sha256').update(source).digest('hex');

export function projectWorkflowToPurchasedOperations(source: string): string {
  const bridge = require(resolve(root, 'view/uniapp-ts/scripts/workflow-source-continuity.cjs')) as {
    projectAuditWorkflowToNative(file: string, text: string): string;
    projectNativeWorkflowToPcre(file: string, text: string): string;
    projectPcreWorkflowToRelease(file: string, text: string): string;
    projectReleaseWorkflowToOperations(file: string, text: string): string;
  };
  const file = '.github/workflows/workers-runtime-linux.yml';
  source = projectWalletLabelColorsCiBudgetHistoricalInput(file, source);
  return bridge.projectReleaseWorkflowToOperations(file,
    bridge.projectPcreWorkflowToRelease(file,
      bridge.projectNativeWorkflowToPcre(file, bridge.projectAuditWorkflowToNative(file, source))));
}

/** Input is the public-product-estimate predecessor, not the physical package. */
export function projectPackageToMembership(source: string): string {
  if (Buffer.byteLength(source) !== 14231 || sha(source) !== '50fcc5b21ab0a2330841880e37751af3bb09d991005400c9046b9f579f640923')
    throw Error('Package bridge exact input differs');
  const after = '"hono": "4.13.18"';
  const before = '"hono": "4.13.13"';
  if (source.split(after).length !== 2) throw Error('Package bridge exact Hono edit differs');
  const previous = source.replace(after, before);
  if (Buffer.byteLength(previous) !== 14231 || sha(previous) !== 'c5ed8caa4b99f5fe5795781094ebd4671a5f7963c084f5355a507afe44343cef')
    throw Error('Package bridge exact predecessor differs');
  return previous;
}
