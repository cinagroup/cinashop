import { createRequire } from 'node:module';
const { projectOutCatalogPredecessor, projectInterfaceNamePredecessor, projectGroupMetadataPredecessor, projectDailyReaderPredecessor, projectDeliveryReaderPredecessor } = createRequire(import.meta.url)('./adminProductShippingTemplateHistoricalInput.cjs') as {
  projectOutCatalogPredecessor(file: string, source: string): string;
  projectInterfaceNamePredecessor(file: string, source: string): string;
  projectGroupMetadataPredecessor(file: string, source: string): string;
  projectDeliveryReaderPredecessor(file: string, source: string): string;
  projectDailyReaderPredecessor(file: string, source: string): string;
};
export const beforeOutCatalogAudit = projectOutCatalogPredecessor;
export const beforeInterfaceNameAudit = projectInterfaceNamePredecessor;
export const beforeGroupMetadataAudit = projectGroupMetadataPredecessor;
export const beforeDeliveryAudit = projectDeliveryReaderPredecessor;
export const dailyAuditFile = 'workers-ts/src/migrations/auditRuntimeBusinessPrivileges.ts';
export function beforeDailyAudit(file: string, source: string) {
  return file === dailyAuditFile ? projectDailyReaderPredecessor(file, source) : source;
}
