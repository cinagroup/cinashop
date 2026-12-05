export * from '../../scripts/admin-frontend-api-audit';
import {buildMembershipAuditHistory} from './membershipLiveAuditHistory';
import {projectAcceptedCheckpointReport} from './migrationMergeSourceBinding';
export const buildAdminFrontendApiAuditReport=()=>projectAcceptedCheckpointReport(buildMembershipAuditHistory().historical);
