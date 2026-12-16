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
  projectWaybillCouponPredecessor, readWaybillCouponProof,
  projectLegacyImageBase64Predecessor, readLegacyImageBase64ReportProof,
  projectAdminLegacyOperationsPredecessor, readAdminLegacyOperationsReportProof,
  projectAdminCombinationStatisticsPredecessor, readAdminCombinationStatisticsReportProof,
  projectAdminProductShippingTemplatePredecessor, readAdminProductShippingTemplateReportProof,
  projectAdminPromoterListPredecessor, readAdminPromoterListReportProof,
} = require('./adminProductShippingTemplateHistoricalInput.cjs') as {
  projectWaybillCouponPredecessor(file: string, source: string): string;
  readWaybillCouponProof(): { report: ReportProof; sources: { file: string; current: Image; predecessor: Image }[] };
  projectLegacyImageBase64Predecessor(file: string, source: string): string;
  readLegacyImageBase64ReportProof(): {
    current: Image; predecessor: Image; file: string; currentSource: Image; previousSource: Image;
    rootRouteIndex: number; routeCount: number;
  };
  projectAdminProductShippingTemplatePredecessor(file: string, source: string): string;
  projectAdminLegacyOperationsPredecessor(file: string, source: string): string;
  readAdminLegacyOperationsReportProof(): ReportProof;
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
const image = readLegacyImageBase64ReportProof();
const waybill = readWaybillCouponProof();
const card = require('./adminProductShippingTemplateHistoricalInput.cjs').readCardTemplateProof() as ReportProof;
const chat = require('./adminProductShippingTemplateHistoricalInput.cjs').readChatStatisticsProof() as ReportProof;
const groups = require('./adminProductShippingTemplateHistoricalInput.cjs').readGroupHistoryProof() as ReportProof;
const orderImages = require('./adminProductShippingTemplateHistoricalInput.cjs').readOrderImagesProof() as ReportProof;
const integration = require('./adminProductShippingTemplateHistoricalInput.cjs').readD336Integration() as {
  sources: { current: Image; predecessor: Image }[];
  report: { current: Image; predecessor: Image; insertions: { index: number; route: Route }[]; retained: [number, number, number][] };
};
export {
  projectWaybillCouponPredecessor,
  projectLegacyImageBase64Predecessor, projectAdminLegacyOperationsPredecessor,
  projectAdminCombinationStatisticsPredecessor, projectAdminProductShippingTemplatePredecessor,
  projectAdminPromoterListPredecessor,
};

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

export const restoreAdminLegacyOperationsReport = (current: Buffer) => restoreExactAddition(current, operations);
export const restoreAdminCombinationStatisticsReport = (current: Buffer) => restoreExactAddition(current, combination);
export const restoreAdminPromoterListReport = (current: Buffer) => restoreExactAddition(current, promoter);
export const restoreD322FreightReport = (current: Buffer) => restoreExactAddition(current, freight);

export function restoreOrderImagesReport(current: Buffer): Buffer {
  return restoreExactAddition(current, orderImages);
}

export function restoreGroupHistoryReport(current: Buffer): Buffer {
  return restoreExactAddition(restoreOrderImagesReport(current), groups);
}

export function restoreChatStatisticsReport(current: Buffer): Buffer {
  return restoreExactAddition(restoreGroupHistoryReport(current), chat);
}

export function restoreCardTemplateReport(current: Buffer): Buffer {
  return restoreExactAddition(restoreChatStatisticsReport(current), card);
}

export function restoreD336Integration(physical: Buffer): Buffer {
  const current = restoreCardTemplateReport(physical);
  const proof = integration.report;
  verifyMembershipImage(current, proof.current);
  const report = JSON.parse(decodeMembershipAuditBytes(current)) as Report;
  const rows = report.backend.registeredRoutes;
  for (const { index, route } of [...proof.insertions].reverse()) {
    if (JSON.stringify(rows[index]) !== JSON.stringify(route)) throw Error('D336 inserted route differs');
    rows.splice(index, 1);
  }
  for (const [start, end, delta] of proof.retained) {
    for (let i = start; i < end; i++) rows[i]!.line -= delta;
  }
  for (const row of rows) {
    if (row.handler.startsWith('AdminLegacyWaybill.')) {
      row.handler = row.path.endsWith('/expr/temp') ? 'AdminWaybillCatalog.expr' : 'AdminWaybillCatalog.express';
    }
  }
  report.backend.sha256 = integration.sources[0]!.predecessor.sha256;
  const previous = Buffer.from(JSON.stringify(report, null, 2) + '\n');
  verifyMembershipImage(previous, proof.predecessor);
  return previous;
}

export function restoreWaybillCouponReport(current: Buffer): Buffer {
  const prior = restoreExactAddition(restoreD336Integration(current), waybill.report);
  const report = JSON.parse(decodeMembershipAuditBytes(prior)) as Report;
  const row = report.backend.rootRouteSources[image.rootRouteIndex];
  const coupon = waybill.sources[1]!;
  if (row?.file !== coupon.file || row.sha256 !== coupon.current.sha256) throw Error('Coupon route source differs');
  row.sha256 = coupon.predecessor.sha256;
  const previous = Buffer.from(JSON.stringify(report, null, 2) + '\n');
  verifyMembershipImage(previous, image.current);
  return previous;
}

/** The image POST changes exactly one source digest in the earlier Admin report. */
export function restoreLegacyImageBase64Report(current: Buffer): Buffer {
  const report = JSON.parse(decodeMembershipAuditBytes(restoreWaybillCouponReport(current))) as Report;
  const row = report.backend.rootRouteSources[image.rootRouteIndex];
  if (row?.file !== image.file || row.sha256 !== image.currentSource.sha256
    || report.backend.registeredRoutes.length !== image.routeCount) {
    throw Error('Legacy image base64 Admin report scope differs');
  }
  row.sha256 = image.previousSource.sha256;
  const predecessor = Buffer.from(JSON.stringify(report, null, 2) + '\n');
  verifyMembershipImage(predecessor, image.predecessor);
  return predecessor;
}

/** Check the complete live report before reconstructing each older report. */
export function restoreAdminProductShippingTemplateReport(current: Buffer): Buffer {
  const operationsReport = restoreLegacyImageBase64Report(current);
  return restoreD322FreightReport(restoreAdminPromoterListReport(restoreAdminCombinationStatisticsReport(restoreAdminLegacyOperationsReport(operationsReport))));
}

export function projectAdminProductShippingTemplateReport(current: Report): Report {
  const bytes = Buffer.from(JSON.stringify(current, null, 2) + '\n');
  return JSON.parse(decodeMembershipAuditBytes(restoreAdminProductShippingTemplateReport(bytes))) as Report;
}
