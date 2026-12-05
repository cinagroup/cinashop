/** Exact D291 current Admin AST report predecessor. Independently regenerate
 * the complete actual report first; only these three admitted new definition
 * aliases and their exact physical route line/hash effects are reversible. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeMembershipAuditBytes, verifyMembershipImage } from './membershipAuditReaderSourceBinding';
import { projectAdminFormSettingsLogoutHistoricalInput } from './adminFormSettingsLogoutHistoricalInput';
import { projectAdminCmsUserReadHistoricalInput } from './adminCmsUserReadHistoricalInput';
import { restoreAdminCmsUserReadAdminReport } from './adminCmsUserReadAdminAudit';

interface Route { method: string; path: string; line: number; handler: string; availability: string; source?: string }
type Image = Parameters<typeof verifyMembershipImage>[1];
type Counts = { callSites: number; pathVariants: number; registered: number; executable: number;
  controlledUnavailable: number; unregistered: number; unresolved: number };
type Report = { backend: { file: string; sha256: string; registeredRoutes: Route[] }; counts: Counts };
const raw = readFileSync(resolve(import.meta.dirname, '../fixtures/admin-form-settings-logout-admin-audit-20261205.json'));
if (createHash('sha256').update(raw).digest('hex') !== '719e8b7992c562b6269e6c65eeb71439c7e1fcca753813df7901944db7d15113') throw Error('Admin form exact live audit evidence differs');
const proof = JSON.parse(decodeMembershipAuditBytes(raw)) as {
  schema: string; predecessorCommit: string; routeSource: string; currentBackendSha256: string; predecessorBackendSha256: string;
  currentReport: Image; predecessorReport: Image; currentRouteCount: number; predecessorRouteCount: number;
  removedStart: number; addedRoutes: Route[]; retainedRouteLineShifts: Array<{ start: number; end: number; addedLineDelta: number }>;
  counts: Counts;
};
const routeFile = 'workers-ts/src/routes/adminapi.ts';
if (proof.schema !== 'admin-form-settings-logout-admin-audit/v1' ||
    proof.predecessorCommit !== '075e8bc694692e40285cddc061e7a32fa3ac2575' ||
    proof.routeSource !== routeFile || proof.currentRouteCount !== 2061 || proof.predecessorRouteCount !== 2058 ||
    proof.removedStart !== 459 || proof.addedRoutes.length !== 3 ||
    JSON.stringify(proof.retainedRouteLineShifts) !== JSON.stringify([
      { start: 0, end: 459, addedLineDelta: 1 },
      { start: 459, end: 1142, addedLineDelta: 5 },
      { start: 1142, end: 2058, addedLineDelta: 0 },
    ])) throw Error('Admin form exact live audit scope differs');

export function restoreAdminFormSettingsLogoutAdminInput(file: string, source: Buffer): Buffer {
  if(file==='workers-ts/src/routes/v1/index.ts')
    return Buffer.from(projectAdminCmsUserReadHistoricalInput(file,decodeMembershipAuditBytes(source)),'utf8');
  return file === routeFile
    ? Buffer.from(projectAdminFormSettingsLogoutHistoricalInput(file, decodeMembershipAuditBytes(source)), 'utf8')
    : source;
}

export function restoreD291AdminFormSettingsLogoutAdminReport(source: Buffer): Buffer {
  verifyMembershipImage(source, proof.currentReport);
  const report = JSON.parse(decodeMembershipAuditBytes(source)) as Report;
  const backend = report.backend, routes = backend.registeredRoutes;
  if (backend.file !== routeFile || backend.sha256 !== proof.currentBackendSha256 || routes.length !== proof.currentRouteCount ||
      JSON.stringify(report.counts) !== JSON.stringify(proof.counts) ||
      JSON.stringify(routes.slice(proof.removedStart, proof.removedStart + proof.addedRoutes.length)) !== JSON.stringify(proof.addedRoutes))
    throw Error('Admin form exact current audit routes differ');
  routes.splice(proof.removedStart, proof.addedRoutes.length);
  let cursor = 0;
  for (const shift of proof.retainedRouteLineShifts) {
    if (shift.start !== cursor || shift.end <= cursor || shift.end > routes.length)
      throw Error('Admin form exact live audit line-shift scope differs');
    for (let index = shift.start; index < shift.end; index++) {
      const row = routes[index]!;
      if (!Number.isSafeInteger(row.line) || row.line <= shift.addedLineDelta) throw Error('Admin form exact live audit line differs');
      row.line -= shift.addedLineDelta;
    }
    cursor = shift.end;
  }
  if (cursor !== routes.length || routes.length !== proof.predecessorRouteCount) throw Error('Admin form exact prior audit route count differs');
  backend.sha256 = proof.predecessorBackendSha256;
  const previous = Buffer.from(JSON.stringify(report, null, 2) + '\n');
  verifyMembershipImage(previous, proof.predecessorReport);
  return previous;
}

export function restoreAdminFormSettingsLogoutAdminReport(source:Buffer):Buffer {
  return restoreD291AdminFormSettingsLogoutAdminReport(restoreAdminCmsUserReadAdminReport(source));
}
