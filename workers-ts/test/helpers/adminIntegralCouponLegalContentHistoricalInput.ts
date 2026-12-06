/** Historical-only adapter; runtime imports no source projection. */
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url);
const binding=require(resolve(import.meta.dirname,'adminIntegralCouponLegalContentHistoricalInput.cjs')) as {
  projectAdminIntegralCouponLegalContentHistoricalInput(file:string,source:string):string;
  projectD299AdminIntegralCouponLegalContentHistoricalInput(file:string,source:string):string;
};
export const {projectAdminIntegralCouponLegalContentHistoricalInput,projectD299AdminIntegralCouponLegalContentHistoricalInput}=binding;
