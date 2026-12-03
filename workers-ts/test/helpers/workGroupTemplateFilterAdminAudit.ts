import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeMembershipAuditBytes, reverseMembershipAuditInput, verifyMembershipImage } from './membershipAuditReaderSourceBinding';

type Change = Parameters<typeof reverseMembershipAuditInput>[1] & {
  predecessor: Parameters<typeof verifyMembershipImage>[1];
};

const raw = readFileSync(resolve(import.meta.dirname, '../fixtures/work-group-template-filter-admin-audit-20261203.json'));
if (createHash('sha256').update(raw).digest('hex') !== '8b0ce20774de2d2d7bd82ac9348f12370072564f648e2373bd45e821f9b03a58') {
  throw Error('Work group template filter Admin audit evidence differs');
}
const proof = JSON.parse(decodeMembershipAuditBytes(raw)) as {
  schema: string; predecessorCommit: string; sources: Change[]; report: Change;
};
if (proof.schema !== 'work-group-template-filter-admin-audit/v1'
  || proof.predecessorCommit !== 'd92b307ae648de7869777d991c2cb969807ef196') {
  throw Error('Work group template filter Admin source origin differs');
}

// The current complete Admin AST and both full changed source images were
// verified independently. Restore exactly the preceding category-read proof.
export function restoreWorkGroupTemplateFilterAdminInput(file: string, source: Buffer): Buffer {
  const row = proof.sources.find(item => item.file === file);
  return row ? reverseMembershipAuditInput(source, row, row.predecessor) : source;
}

export function restoreWorkGroupTemplateFilterAdminReport(source: Buffer): Buffer {
  return reverseMembershipAuditInput(source, proof.report, proof.report.predecessor);
}
