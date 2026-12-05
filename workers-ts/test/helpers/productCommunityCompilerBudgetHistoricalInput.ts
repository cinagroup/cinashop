/** Historical-only adapter; runtime imports no source projection. */
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url);
const binding=require(resolve(import.meta.dirname,'productCommunityCompilerBudgetHistoricalInput.cjs')) as {
  projectProductCommunityCompilerBudgetHistoricalInput(file:string,source:string):string;
  projectD289ProductCommunityCompilerBudgetHistoricalInput(file:string,source:string):string;
};
export const {projectProductCommunityCompilerBudgetHistoricalInput,projectD289ProductCommunityCompilerBudgetHistoricalInput}=binding;
