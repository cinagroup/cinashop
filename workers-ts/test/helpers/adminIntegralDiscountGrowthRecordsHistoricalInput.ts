/** Historical-only adapter; runtime imports no source projection. */
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url);
const binding=require(resolve(import.meta.dirname,'adminIntegralDiscountGrowthRecordsHistoricalInput.cjs')) as {
  projectAdminIntegralDiscountGrowthRecordsHistoricalInput(file:string,source:string):string;
  projectD295AdminIntegralDiscountGrowthRecordsHistoricalInput(file:string,source:string):string;
};
export const {projectAdminIntegralDiscountGrowthRecordsHistoricalInput,projectD295AdminIntegralDiscountGrowthRecordsHistoricalInput}=binding;
