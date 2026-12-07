/** Historical-only adapter; runtime imports no source projection. */
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url);
const binding=require(resolve(import.meta.dirname,'adminPickupFeatureGateSignRecordsEntryHistoricalInput.cjs')) as {
  projectAdminPickupFeatureGateSignRecordsEntryHistoricalInput(file:string,source:string):string;
  projectD303AdminPickupFeatureGateSignRecordsEntryHistoricalInput(file:string,source:string):string;
};
export const {projectAdminPickupFeatureGateSignRecordsEntryHistoricalInput,projectD303AdminPickupFeatureGateSignRecordsEntryHistoricalInput}=binding;
