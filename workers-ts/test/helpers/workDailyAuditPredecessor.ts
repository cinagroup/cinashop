import { createRequire } from 'node:module';
const { projectDailyReaderPredecessor } = createRequire(import.meta.url)('./adminProductShippingTemplateHistoricalInput.cjs') as {
  projectDailyReaderPredecessor(file: string, source: string): string;
};
export const dailyAuditFile = 'workers-ts/src/migrations/auditRuntimeBusinessPrivileges.ts';
export function beforeDailyAudit(file: string, source: string) {
  return file === dailyAuditFile ? projectDailyReaderPredecessor(file, source) : source;
}
