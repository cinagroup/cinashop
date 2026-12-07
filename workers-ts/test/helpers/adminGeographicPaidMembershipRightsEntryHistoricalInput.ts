/** Historical-only adapter; runtime imports no source projection. */
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url);
const binding=require(resolve(import.meta.dirname,'adminGeographicPaidMembershipRightsEntryHistoricalInput.cjs')) as {
  projectAdminGeographicPaidMembershipRightsEntryHistoricalInput(file:string,source:string):string;
  projectD301AdminGeographicPaidMembershipRightsEntryHistoricalInput(file:string,source:string):string;
};
export const {projectAdminGeographicPaidMembershipRightsEntryHistoricalInput,projectD301AdminGeographicPaidMembershipRightsEntryHistoricalInput}=binding;
