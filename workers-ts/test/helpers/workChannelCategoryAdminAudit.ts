import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeMembershipAuditBytes, reverseMembershipAuditInput, verifyMembershipImage } from './membershipAuditReaderSourceBinding';

type Change = Parameters<typeof reverseMembershipAuditInput>[1] & {
  predecessor: Parameters<typeof verifyMembershipImage>[1];
};

const raw = readFileSync(resolve(import.meta.dirname, '../fixtures/work-channel-category-admin-audit-20261203.json'));
if (createHash('sha256').update(raw).digest('hex') !== 'a25c73b746e19b20db22c0e6a515505bbafcb27d727030e1e98c7a2c4af7318c') {
  throw Error('Work category Admin audit evidence differs');
}
const proof = JSON.parse(decodeMembershipAuditBytes(raw)) as {
  schema: string; predecessorCommit: string; sources: Change[]; report: Change;
};
if (proof.schema !== 'work-channel-category-admin-audit/v1'
  || proof.predecessorCommit !== 'e8f515ac0fddea0e8327c3f0da74bdc8e6d9e90a') {
  throw Error('Work category Admin source origin differs');
}

// Restore only a full, verified current image. Older source and AST proof
// layers continue to verify their own complete independently retained inputs.
export function restoreWorkChannelCategoryAdminInput(file: string, source: Buffer): Buffer {
  const row = proof.sources.find(item => item.file === file);
  return row ? reverseMembershipAuditInput(source, row, row.predecessor) : source;
}

export function restoreWorkChannelCategoryAdminReport(source: Buffer): Buffer {
  return reverseMembershipAuditInput(source, proof.report, proof.report.predecessor);
}
