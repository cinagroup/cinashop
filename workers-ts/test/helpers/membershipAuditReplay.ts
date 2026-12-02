import { writeFileSync } from 'node:fs';
import { buildAdminFrontendApiAuditReport } from '../../scripts/admin-frontend-api-audit';
import { projectMembershipHistoricalReport } from './membershipContractSourceContinuity';

// Executed in the temporary tree containing the verified original inputs.
const dated = buildAdminFrontendApiAuditReport();
writeFileSync('dated.json', JSON.stringify(dated, null, 2) + '\n');
writeFileSync('historical.json', JSON.stringify(projectMembershipHistoricalReport(dated), null, 2) + '\n');
