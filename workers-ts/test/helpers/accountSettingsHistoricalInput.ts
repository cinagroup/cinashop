/** Historical-only adapter; runtime imports no source projection. */
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url);
const binding=require(resolve(import.meta.dirname,'accountSettingsHistoricalInput.cjs')) as {
  projectAccountSettingsHistoricalInput(file:string,source:string):string;
  projectD290AccountSettingsHistoricalInput(file:string,source:string):string;
};
export const {projectAccountSettingsHistoricalInput,projectD290AccountSettingsHistoricalInput}=binding;
