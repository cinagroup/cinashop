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
} & ({ addedRoute: { index: number; route: Route } } | { addedRoutes: { index: number; routes: Route[] } });
const {
  projectAdminCombinationStatisticsPredecessor, readAdminCombinationStatisticsReportProof,
  projectAdminProductShippingTemplatePredecessor, readAdminProductShippingTemplateReportProof,
  projectAdminPromoterListPredecessor, readAdminPromoterListReportProof,
} = require('./adminProductShippingTemplateHistoricalInput.cjs') as {
  projectAdminProductShippingTemplatePredecessor(file: string, source: string): string;
  projectAdminCombinationStatisticsPredecessor(file: string, source: string): string;
  readAdminCombinationStatisticsReportProof(): ReportProof;
  projectAdminPromoterListPredecessor(file: string, source: string): string;
  readAdminProductShippingTemplateReportProof(): ReportProof;
  readAdminPromoterListReportProof(): ReportProof;
};

const freight = readAdminProductShippingTemplateReportProof();
const promoter = readAdminPromoterListReportProof();
const combination = readAdminCombinationStatisticsReportProof();
export { projectAdminCombinationStatisticsPredecessor, projectAdminProductShippingTemplatePredecessor, projectAdminPromoterListPredecessor };

function restoreExactAddition(current: Buffer, proof: ReportProof): Buffer {
  verifyMembershipImage(current, proof.current);
  const report = JSON.parse(decodeMembershipAuditBytes(current)) as Report;
  const backend = report.backend;
  const routes = backend.registeredRoutes;
  const { index, routes: added } = 'addedRoutes' in proof ? proof.addedRoutes
    : { index: proof.addedRoute.index, routes: [proof.addedRoute.route] };
  if (backend.file !== proof.routeFile || backend.sha256 !== proof.currentBackendSha256
    || routes.length !== proof.currentRouteCount || added.length === 0
    || JSON.stringify(routes.slice(index, index + added.length)) !== JSON.stringify(added)) {
    throw Error('Exact Admin audit route differs');
  }
  routes.splice(index, added.length);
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

export const restoreAdminCombinationStatisticsReport = (current: Buffer) => restoreExactAddition(current, combination);
export const restoreAdminPromoterListReport = (current: Buffer) => restoreExactAddition(current, promoter);
export const restoreD322FreightReport = (current: Buffer) => restoreExactAddition(current, freight);

/** Check the live report first, then reconstruct D329, D322 and finally D316. */
export function restoreAdminProductShippingTemplateReport(current: Buffer): Buffer {
  return restoreD322FreightReport(restoreAdminPromoterListReport(restoreAdminCombinationStatisticsReport(current)));
}

export function projectAdminProductShippingTemplateReport(current: Report): Report {
  const bytes = Buffer.from(JSON.stringify(current, null, 2) + '\n');
  return JSON.parse(decodeMembershipAuditBytes(restoreAdminProductShippingTemplateReport(bytes))) as Report;
}
