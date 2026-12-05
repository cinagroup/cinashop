import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeMembershipAuditBytes, reverseMembershipAuditInput, verifyMembershipImage } from './membershipAuditReaderSourceBinding';

type Change = Parameters<typeof reverseMembershipAuditInput>[1] & {
  predecessor: Parameters<typeof verifyMembershipImage>[1];
};

const raw = readFileSync(resolve(import.meta.dirname, '../fixtures/work-moment-detail-admin-audit-20261203.json'));
if (createHash('sha256').update(raw).digest('hex') !== 'b4d0127426eb907c31504288f1b26d6b4b845921d2607d21688a71eebfec6e29') {
  throw Error('Work Moment detail Admin audit evidence differs');
}
const proof = JSON.parse(decodeMembershipAuditBytes(raw)) as {
  schema: string; predecessorCommit: string; sources: Change[]; report: Change;
};
if (proof.schema !== 'work-moment-detail-admin-audit/v1'
  || proof.predecessorCommit !== 'a870d8e75e4ac74ceb9b6066f4c630ca6e32aa8d') {
  throw Error('Work Moment detail Admin source origin differs');
}

/** Invert the exact route, client, and actual page images solely for the prior
 * independently retained audit. Historical report bytes are never regenerated
 * from an unchecked current source. */
export function restoreWorkMomentDetailAdminInput(file: string, source: Buffer): Buffer {
  const row = proof.sources.find(item => item.file === file);
  return row ? reverseMembershipAuditInput(source, row, row.predecessor) : source;
}

export function restoreWorkMomentDetailAdminReport(source: Buffer): Buffer {
  return reverseMembershipAuditInput(source, proof.report, proof.report.predecessor);
}
