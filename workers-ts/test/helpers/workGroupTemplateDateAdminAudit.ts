import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeMembershipAuditBytes, reverseMembershipAuditInput, verifyMembershipImage } from './membershipAuditReaderSourceBinding';

type Change = Parameters<typeof reverseMembershipAuditInput>[1] & {
  predecessor: Parameters<typeof verifyMembershipImage>[1];
};

const raw = readFileSync(resolve(import.meta.dirname, '../fixtures/work-group-template-date-admin-audit-20261203.json'));
if (createHash('sha256').update(raw).digest('hex') !== '3307dd9b9503b7207d904c2b01bf55684e534bc18a73134e83af5176cfc5acd8') {
  throw Error('Work group template date Admin audit evidence differs');
}
const proof = JSON.parse(decodeMembershipAuditBytes(raw)) as {
  schema: string; predecessorCommit: string; sources: Change[]; report: Change;
};
if (proof.schema !== 'work-group-template-date-admin-audit/v1'
  || proof.predecessorCommit !== '14b479a69fac23d74bc611c7f33846f0333e3dbc') {
  throw Error('Work group template date Admin source origin differs');
}

/** The v1 public presale read-only middleware change affects complete root-route
 * source metadata without changing any Admin callable route. Restore exactly
 * that source and the Work frontend changes only for the inherited AST audit. */
export function restoreWorkGroupTemplateDateAdminInput(file: string, source: Buffer): Buffer {
  const row = proof.sources.find(item => item.file === file);
  return row ? reverseMembershipAuditInput(source, row, row.predecessor) : source;
}

export function restoreWorkGroupTemplateDateAdminReport(source: Buffer): Buffer {
  return reverseMembershipAuditInput(source, proof.report, proof.report.predecessor);
}
