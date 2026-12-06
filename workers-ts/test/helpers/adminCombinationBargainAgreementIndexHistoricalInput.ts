/** Historical-only adapter; runtime imports no source projection. */
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url);
const binding=require(resolve(import.meta.dirname,'adminCombinationBargainAgreementIndexHistoricalInput.cjs')) as {
  projectAdminCombinationBargainAgreementIndexHistoricalInput(file:string,source:string):string;
  projectD298AdminCombinationBargainAgreementIndexHistoricalInput(file:string,source:string):string;
};
export const {projectAdminCombinationBargainAgreementIndexHistoricalInput,projectD298AdminCombinationBargainAgreementIndexHistoricalInput}=binding;
