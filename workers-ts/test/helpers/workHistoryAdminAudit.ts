import { projectAdminLegacyOperationsPredecessor } from './adminProductShippingTemplateAdminAudit';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  decodeMembershipAuditBytes, membershipLiveAuditProof,
  reverseMembershipAuditInput, verifyMembershipImage,
} from './membershipAuditReaderSourceBinding';

import { restoreWorkChannelCategoryAdminInput, restoreWorkChannelCategoryAdminReport } from './workChannelCategoryAdminAudit';
import { restoreWorkGroupTemplateFilterAdminInput, restoreWorkGroupTemplateFilterAdminReport } from './workGroupTemplateFilterAdminAudit';
import { restoreWorkGroupTemplateDateAdminInput, restoreWorkGroupTemplateDateAdminReport } from './workGroupTemplateDateAdminAudit';
import { restoreWorkMomentDetailAdminInput, restoreWorkMomentDetailAdminReport } from './workMomentDetailAdminAudit';
import { restoreSearchDiscoveryAdminInput, restoreSearchDiscoveryAdminReport } from './searchDiscoveryAdminAudit';
import { restoreAdminFormSettingsLogoutAdminInput, restoreAdminFormSettingsLogoutAdminReport } from './adminFormSettingsLogoutAdminAudit';

type Change = Parameters<typeof reverseMembershipAuditInput>[1] & {
  predecessor: Parameters<typeof verifyMembershipImage>[1];
};

const bytes = readFileSync(resolve(import.meta.dirname, '../fixtures/work-history-admin-audit-20261203.json'));
if (createHash('sha256').update(bytes).digest('hex') !== '62164ec9efdf8e5b704c351b71220a817f8b22e3131e101e75a879fad402b9d0') {
  throw Error('Work history Admin audit evidence differs');
}
const proof = JSON.parse(decodeMembershipAuditBytes(bytes)) as { sources: Change[]; report: Change };

/** Both complete reports were generated independently from their own Git trees.
 * The Vue source is in the historical input inventory even though the report
 * lists only the changed API module in its frontendSources metadata. */
export function verifyWorkHistoryAdminReport(source: Buffer): void {
  const priorMoment = restoreWorkMomentDetailAdminReport(restoreSearchDiscoveryAdminReport(restoreAdminFormSettingsLogoutAdminReport(source)));
  const priorDate = restoreWorkGroupTemplateDateAdminReport(priorMoment);
  const priorGroupFilter = restoreWorkGroupTemplateFilterAdminReport(priorDate);
  const previous = reverseMembershipAuditInput(restoreWorkChannelCategoryAdminReport(priorGroupFilter), proof.report, proof.report.predecessor);
  verifyMembershipImage(previous, membershipLiveAuditProof.report.current);
}

export function restoreWorkHistoryAdminInput(file: string, source: Buffer): Buffer {
  if (file === 'view/admin-ts/src/pages/operations/EnterpriseWechat.vue')
    source = Buffer.from(projectAdminLegacyOperationsPredecessor(file,decodeMembershipAuditBytes(source)));
  source = restoreAdminFormSettingsLogoutAdminInput(file, source);
  source = restoreSearchDiscoveryAdminInput(file, source);
  source = restoreWorkMomentDetailAdminInput(file, source);
  source = restoreWorkGroupTemplateDateAdminInput(file, source);
  source = restoreWorkGroupTemplateFilterAdminInput(file, source);
  source = restoreWorkChannelCategoryAdminInput(file, source);
  const change = proof.sources.find(row => row.file === file);
  return change ? reverseMembershipAuditInput(source, change, change.predecessor) : source;
}
