/** Historical-only adapter; runtime imports no source projection. */
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url);
const binding=require(resolve(import.meta.dirname,'adminFormSettingsLogoutHistoricalInput.cjs')) as {
  projectAdminFormSettingsLogoutHistoricalInput(file:string,source:string):string;
  projectD291AdminFormSettingsLogoutHistoricalInput(file:string,source:string):string;
};
export const {projectAdminFormSettingsLogoutHistoricalInput,projectD291AdminFormSettingsLogoutHistoricalInput}=binding;
