import { createRequire } from 'node:module';
import type { buildAdminFrontendApiAuditReport } from '../../scripts/admin-frontend-api-audit';
import { decodeMembershipAuditBytes, verifyMembershipImage } from './membershipAuditReaderSourceBinding';

type Report = ReturnType<typeof buildAdminFrontendApiAuditReport>;
type Route = Report['backend']['registeredRoutes'][number];
type Image = Parameters<typeof verifyMembershipImage>[1];
const require = createRequire(import.meta.url);
type ReportProof = {
  current: Image;
  predecessor: Image;
  routeFile: string;
  currentBackendSha256: string;
  predecessorBackendSha256: string;
  currentRouteCount: number;
  predecessorRouteCount: number;
  retainedRouteLineShifts: Array<[start: number, end: number, delta: number]>;
} & ({ insertions: Array<{ index: number; route: Route }> } | { addedRoute: { index: number; route: Route } } | { addedRoutes: { index: number; routes: Route[] } });
const {
  readConsumerRouteProof, projectAdminLegacyOperationsPredecessor, readAdminLegacyOperationsReportProof,
  projectAdminCombinationStatisticsPredecessor, readAdminCombinationStatisticsReportProof,
  projectAdminProductShippingTemplatePredecessor, readAdminProductShippingTemplateReportProof,
  projectAdminPromoterListPredecessor, readAdminPromoterListReportProof,
} = require('./adminProductShippingTemplateHistoricalInput.cjs') as {
  projectAdminProductShippingTemplatePredecessor(file: string, source: string): string;
  projectAdminLegacyOperationsPredecessor(file: string, source: string): string;
  readAdminLegacyOperationsReportProof(): ReportProof;
  readConsumerRouteProof(): { file: string; current: Image; predecessor: Image };
  projectAdminCombinationStatisticsPredecessor(file: string, source: string): string;
  readAdminCombinationStatisticsReportProof(): ReportProof;
  projectAdminPromoterListPredecessor(file: string, source: string): string;
  readAdminProductShippingTemplateReportProof(): ReportProof;
  readAdminPromoterListReportProof(): ReportProof;
};

const freight = readAdminProductShippingTemplateReportProof();
const promoter = readAdminPromoterListReportProof();
const combination = readAdminCombinationStatisticsReportProof();
const operations = readAdminLegacyOperationsReportProof();
export { projectAdminLegacyOperationsPredecessor, projectAdminCombinationStatisticsPredecessor, projectAdminProductShippingTemplatePredecessor, projectAdminPromoterListPredecessor };

function restoreExactAddition(current: Buffer, proof: ReportProof): Buffer {
  verifyMembershipImage(current, proof.current);
  const report = JSON.parse(decodeMembershipAuditBytes(current)) as Report;
  const backend = report.backend;
  const routes = backend.registeredRoutes;
  const additions = 'insertions' in proof ? proof.insertions : 'addedRoutes' in proof
    ? proof.addedRoutes.routes.map((route, offset) => ({ index: proof.addedRoutes.index + offset, route }))
    : [proof.addedRoute];
  if (backend.file !== proof.routeFile || backend.sha256 !== proof.currentBackendSha256
    || routes.length !== proof.currentRouteCount || additions.length === 0) {
    throw Error('Exact Admin audit route differs');
  }
  let previous = routes.length;
  for (const { index, route } of [...additions].reverse()) {
    if (!Number.isSafeInteger(index) || index < 0 || index >= previous
      || JSON.stringify(routes[index]) !== JSON.stringify(route)) throw Error('Exact Admin audit route differs');
    routes.splice(index, 1);
    previous = index;
  }
  let cursor = 0;
  for (const [start, end, delta] of proof.retainedRouteLineShifts) {
    if (start !== cursor || end <= start || end > routes.length) throw Error('Exact Admin route shift differs');
    for (let i = start; i < end; i++) routes[i]!.line -= delta;
    cursor = end;
  }
  if (cursor !== routes.length || routes.length !== proof.predecessorRouteCount) {
    throw Error('Exact Admin predecessor route count differs');
  }
  backend.sha256 = proof.predecessorBackendSha256;
  const predecessor = Buffer.from(JSON.stringify(report, null, 2) + '\n');
  verifyMembershipImage(predecessor, proof.predecessor);
  return predecessor;
}

// The two consumer POSTs change one root digest and no Admin registration.
export function restoreConsumerRouteReport(current: Buffer): Buffer {
  verifyMembershipImage(current, {
    bytes: 884016, sha256: '7a5d789b3d304e456fd58016626f1af3d6cffef9a7970fe13285e3b9d392b7d9',
    gitBlobSha1: 'd4b814085ea1f3cf9eb912013a5c1a73c041b159',
  });
  const report = JSON.parse(decodeMembershipAuditBytes(current)) as Report;
  const source = readConsumerRouteProof();
  const row = report.backend.rootRouteSources[2];
  if (row?.file !== source.file || row.sha256 !== source.current.sha256) throw Error('Consumer route digest differs');
  row.sha256 = source.predecessor.sha256;
  const prior = Buffer.from(JSON.stringify(report, null, 2) + '\n');
  verifyMembershipImage(prior, operations.current);
  return prior;
}

export const restoreAdminLegacyOperationsReport = (current: Buffer) => restoreExactAddition(restoreConsumerRouteReport(current), operations);
export const restoreAdminCombinationStatisticsReport = (current: Buffer) => restoreExactAddition(current, combination);
export const restoreAdminPromoterListReport = (current: Buffer) => restoreExactAddition(current, promoter);
export const restoreD322FreightReport = (current: Buffer) => restoreExactAddition(current, freight);

/** Check the live report first, then reconstruct D329, D322 and finally D316. */
export function restoreAdminProductShippingTemplateReport(current: Buffer): Buffer {
  return restoreD322FreightReport(restoreAdminPromoterListReport(restoreAdminCombinationStatisticsReport(restoreAdminLegacyOperationsReport(current))));
}

export function projectAdminProductShippingTemplateReport(current: Report): Report {
  const bytes = Buffer.from(JSON.stringify(current, null, 2) + '\n');
  return JSON.parse(decodeMembershipAuditBytes(restoreAdminProductShippingTemplateReport(bytes))) as Report;
}
