/** Historical-only adapter; runtime imports no source projection. */
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url);
const binding=require(resolve(import.meta.dirname,'adminRefundReasonPointsLedgerEntryHistoricalInput.cjs')) as {
  projectAdminRefundReasonPointsLedgerEntryHistoricalInput(file:string,source:string):string;
  projectD302AdminRefundReasonPointsLedgerEntryHistoricalInput(file:string,source:string):string;
};
export const {projectAdminRefundReasonPointsLedgerEntryHistoricalInput,projectD302AdminRefundReasonPointsLedgerEntryHistoricalInput}=binding;
