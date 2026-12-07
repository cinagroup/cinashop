/** Historical-only adapter; runtime imports no source projection. */
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url);
const binding=require(resolve(import.meta.dirname,'adminPaidMembershipSpendingEntryHistoricalInput.cjs')) as {
  projectAdminPaidMembershipSpendingEntryHistoricalInput(file:string,source:string):string;
  projectD300AdminPaidMembershipSpendingEntryHistoricalInput(file:string,source:string):string;
};
export const {projectAdminPaidMembershipSpendingEntryHistoricalInput,projectD300AdminPaidMembershipSpendingEntryHistoricalInput}=binding;
