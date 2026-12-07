/** Historical-only adapter; runtime imports no source projection. */
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url);
const binding=require(resolve(import.meta.dirname,'boundedDistributionReportEntryHistoricalInput.cjs')) as {
  projectBoundedDistributionReportEntryHistoricalInput(file:string,source:string):string;
  projectD304BoundedDistributionReportEntryHistoricalInput(file:string,source:string):string;
};
export const {projectBoundedDistributionReportEntryHistoricalInput,projectD304BoundedDistributionReportEntryHistoricalInput}=binding;
