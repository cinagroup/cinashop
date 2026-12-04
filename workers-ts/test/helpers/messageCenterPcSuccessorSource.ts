/** Exact source views for the two PC inbox successors that the October main
 * merge retained unchanged. Current runtime and AST checks use native bytes. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeMembershipAuditBytes, reverseMembershipAuditInput, verifyMembershipImage } from './membershipAuditReaderSourceBinding';
import { projectMigrationMergeInput } from './providerHistoricalInputs';

type Source = Parameters<typeof reverseMembershipAuditInput>[1] & {
  predecessor: Parameters<typeof reverseMembershipAuditInput>[2];
};
const controllerFile = 'workers-ts/src/controllers/api/v1/UserMessageController.ts';
const serviceFile = 'workers-ts/src/services/message/MessageCenterService.ts';
const controllerCurrent = { bytes: 8341, sha256: '7246464e07a0d25701a3777f77230ebc5e1d2cca2aa9af379d8dc01f65ea228f', gitBlobSha1: '35fc2230ed6512804e56a797652c05f9da595345' };
const controllerDated = { bytes: 8258, sha256: '47afb1f2511c83c8781228125a8b45411a75da96f33dc38bb79c77575dd6c4ac', gitBlobSha1: '1da84b6592a63feb316a6f6eaa5d5925fcb82bd9' };
const raw = readFileSync(resolve(import.meta.dirname, '../fixtures/message-center-pc-successor-source-20261204.json'));
if (createHash('sha256').update(raw).digest('hex') !== 'cd9c4a46d3413419b98211089685c3701b11a464f9bb2f98e1e2b7f518551383')
  throw Error('Message center PC successor source proof differs');
const proof = JSON.parse(decodeMembershipAuditBytes(raw)) as { schema: string; currentCommit: string; predecessorCommit: string; source: Source };
const edit = proof.source.inverseEdits[0];
if (proof.schema !== 'message-center-pc-successor-source/v1' || proof.currentCommit !== 'a53fa96a406bf367cdcf188547eadf721aaaae1f'
    || proof.predecessorCommit !== '8cdf74a8f14ed95dd35deb804c5a25613ff58046' || proof.source.file !== serviceFile
    || proof.source.inverseEdits.length !== 1 || !edit || edit.after.length !== 40 || edit.before.length !== 0)
  throw Error('Message center PC successor source scope differs');

export const isMessageCenterPcSuccessorSource = (file: string): boolean => file === controllerFile || file === serviceFile;
export function projectMessageCenterPcPredecessor(file: string, source: Buffer): Buffer {
  if (file === serviceFile) return reverseMembershipAuditInput(source, proof.source, proof.source.predecessor);
  if (file !== controllerFile) throw Error('Message center PC successor source absent');
  // The existing strict December merge-input row already owns this exact
  // controller inverse, but the historical main reader does not select it.
  verifyMembershipImage(source, controllerCurrent);
  const dated = Buffer.from(projectMigrationMergeInput(file, decodeMembershipAuditBytes(source)));
  verifyMembershipImage(dated, controllerDated);
  return dated;
}
