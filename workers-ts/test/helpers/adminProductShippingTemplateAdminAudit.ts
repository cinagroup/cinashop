import { createRequire } from 'node:module';
import type { buildAdminFrontendApiAuditReport } from '../../scripts/admin-frontend-api-audit';
import { decodeMembershipAuditBytes, verifyMembershipImage } from './membershipAuditReaderSourceBinding';

type Report = ReturnType<typeof buildAdminFrontendApiAuditReport>;
type Route = Report['backend']['registeredRoutes'][number];
type Image = Parameters<typeof verifyMembershipImage>[1];
const require = createRequire(import.meta.url);
const { projectAdminProductShippingTemplatePredecessor, readAdminProductShippingTemplateReportProof } =
  require('./adminProductShippingTemplateHistoricalInput.cjs') as {
    projectAdminProductShippingTemplatePredecessor(file: string, source: string): string;
    readAdminProductShippingTemplateReportProof(): {
      current: Image;
      predecessor: Image;
      routeFile: string;
      currentBackendSha256: string;
      predecessorBackendSha256: string;
      currentRouteCount: number;
      predecessorRouteCount: number;
      addedRoute: { index: number; route: Route };
      retainedRouteLineShifts: Array<[start: number, end: number, delta: number]>;
    };
  };

const proof = readAdminProductShippingTemplateReportProof();
export { projectAdminProductShippingTemplatePredecessor };

/** Admit only the complete live D322 report and reconstruct the complete D316 image. */
export function restoreAdminProductShippingTemplateReport(current: Buffer): Buffer {
  verifyMembershipImage(current, proof.current);
  const report = JSON.parse(decodeMembershipAuditBytes(current)) as Report;
  const backend = report.backend;
  const routes = backend.registeredRoutes;
  const { index, route } = proof.addedRoute;
  if (backend.file !== proof.routeFile || backend.sha256 !== proof.currentBackendSha256
    || routes.length !== proof.currentRouteCount || JSON.stringify(routes[index]) !== JSON.stringify(route)) {
    throw Error('Freight template exact Admin audit route differs');
  }
  routes.splice(index, 1);
  let cursor = 0;
  for (const [start, end, delta] of proof.retainedRouteLineShifts) {
    if (start !== cursor || end <= start || end > routes.length) throw Error('Freight template exact Admin route shift differs');
    for (let i = start; i < end; i++) routes[i]!.line -= delta;
    cursor = end;
  }
  if (cursor !== routes.length || routes.length !== proof.predecessorRouteCount) {
    throw Error('Freight template exact Admin predecessor route count differs');
  }
  backend.sha256 = proof.predecessorBackendSha256;
  const predecessor = Buffer.from(JSON.stringify(report, null, 2) + '\n');
  verifyMembershipImage(predecessor, proof.predecessor);
  return predecessor;
}

export function projectAdminProductShippingTemplateReport(current: Report): Report {
  const bytes = Buffer.from(JSON.stringify(current, null, 2) + '\n');
  return JSON.parse(decodeMembershipAuditBytes(restoreAdminProductShippingTemplateReport(bytes))) as Report;
}
