/** Historical-only adapter; runtime imports no source projection. */
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url);
const binding=require(resolve(import.meta.dirname,'adminCmsUserReadHistoricalInput.cjs')) as {
  projectAdminCmsUserReadHistoricalInput(file:string,source:string):string;
  projectD292AdminCmsUserReadHistoricalInput(file:string,source:string):string;
};
export const {projectAdminCmsUserReadHistoricalInput,projectD292AdminCmsUserReadHistoricalInput}=binding;
