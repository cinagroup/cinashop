/** The October main report also pins three sources that the migration merge
 * retained unchanged. Later report evolution changed them, but no earlier
 * reader owns their October bytes. Restore only these three whole images. */
import { projectAdminLegacyOperationsPredecessor } from './adminProductShippingTemplateAdminAudit';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { decodeMembershipAuditBytes, reverseMembershipAuditInput } from './membershipAuditReaderSourceBinding';

type Source = Parameters<typeof reverseMembershipAuditInput>[1] & {
  predecessor: Parameters<typeof reverseMembershipAuditInput>[2];
};
const bytes = readFileSync(resolve(import.meta.dirname, '../fixtures/reviewed-route-tail-report-sources-20261204.json'));
if (createHash('sha256').update(bytes).digest('hex') !== '553495d53b9f4fa889c2afe4061c456f3152c7e29241405c10c4e8bbf82c69eb')
  throw Error('Reviewed route tail report source proof differs');
const proof = JSON.parse(decodeMembershipAuditBytes(bytes)) as { schema: string; currentCommit: string; predecessorCommit: string; sources: Source[] };
if (proof.schema !== 'reviewed-route-tail-report-sources/v1' || proof.currentCommit !== '7c4f5eca2a371f8f0d2ef2b8e7123d9ab08facee'
  || proof.predecessorCommit !== '8cdf74a8f14ed95dd35deb804c5a25613ff58046'
  || JSON.stringify(proof.sources.map(row => row.file)) !== JSON.stringify([
    'workers-ts/src/app.ts', 'view/admin-ts/src/api/enterpriseWechat.ts', 'view/admin-ts/src/api/order.ts',
  ])) throw Error('Reviewed route tail report source proof scope differs');

export const isReviewedRouteTailReportSource = (file: string): boolean => proof.sources.some(row => row.file === file);
export function projectReviewedRouteTailReportSource(file: string, source: Buffer): Buffer {
  const row = proof.sources.find(item => item.file === file);
  if (!row) throw Error('Reviewed route tail report source absent');
  if (file === 'workers-ts/src/app.ts')
    source = Buffer.from(projectAdminLegacyOperationsPredecessor(file, decodeMembershipAuditBytes(source)));
  return reverseMembershipAuditInput(source, row, row.predecessor);
}
