import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeMembershipAuditBytes, reverseMembershipAuditInput } from './membershipAuditReaderSourceBinding';

type Change = Parameters<typeof reverseMembershipAuditInput>[1] & {
  predecessor: Parameters<typeof reverseMembershipAuditInput>[2];
};
type AuditReport = { backend: { rootRouteSources: Array<{ file: string; sha256: string }> } };
const bytes = readFileSync(resolve(import.meta.dirname, '../fixtures/search-discovery-admin-audit-20261204.json'));
if (createHash('sha256').update(bytes).digest('hex') !== '17be71529d4e6a0bf5031fa48c2a24398bc932c90f99b8fe87d9f0b167273c7c') {
  throw Error('Search discovery exact Admin audit evidence differs');
}
const proof = JSON.parse(decodeMembershipAuditBytes(bytes)) as {
  schema: string; predecessorCommit: string; sourceCommit: string;
  source: Change; report: Change & { scalarPath: Array<string | number> };
};
const routeFile = 'workers-ts/src/routes/v1/index.ts';
if (proof.schema !== 'search-discovery-admin-audit/v1' ||
    proof.predecessorCommit !== '8b3cf2df9274ddbc72e1060cb5e602d0a61359a1' ||
    proof.sourceCommit !== '209344ad3565634278cef0a5f3dc914d48cb19dc' ||
    proof.source.file !== routeFile || proof.source.inverseEdits.length !== 1 ||
    proof.report.inverseEdits.length !== 1 ||
    JSON.stringify(proof.report.scalarPath) !== JSON.stringify(['backend', 'rootRouteSources', 2, 'sha256'])) {
  throw Error('Search discovery Admin audit evidence scope differs');
}

/** The exact physical v1 route and both complete report images were obtained
 * from the immutable predecessor archive and the actual current AST builder.
 * Only the one guard line and its one report SHA scalar have changed. */
export function restoreSearchDiscoveryAdminInput(file: string, source: Buffer): Buffer {
  return file === routeFile ? reverseMembershipAuditInput(source, proof.source, proof.source.predecessor) : source;
}

export function restoreSearchDiscoveryAdminReport(source: Buffer): Buffer {
  const previous = reverseMembershipAuditInput(source, proof.report, proof.report.predecessor);
  const current = JSON.parse(decodeMembershipAuditBytes(source)) as AuditReport;
  const rootRoute = current.backend.rootRouteSources[2];
  if (rootRoute?.file !== routeFile || rootRoute.sha256 !== proof.source.current.sha256) {
    throw Error('Search discovery Admin audit source scalar differs');
  }
  rootRoute.sha256 = proof.source.predecessor.sha256;
  if (!Buffer.from(JSON.stringify(current, null, 2) + '\n').equals(previous)) {
    throw Error('Search discovery Admin audit has unrelated report changes');
  }
  return previous;
}
