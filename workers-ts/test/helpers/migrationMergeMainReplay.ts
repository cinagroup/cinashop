import { buildMembershipAuditHistory } from './membershipLiveAuditHistory';
import { projectMigrationMergeReport } from './migrationMergeSourceBinding';

// The archived builder checks its complete dated input inventory. Reconstruct
// those inputs and verify both report images before applying the merge inverse.
export function buildAdminFrontendApiAuditReport() {
  return projectMigrationMergeReport(buildMembershipAuditHistory().historical, 'main');
}
