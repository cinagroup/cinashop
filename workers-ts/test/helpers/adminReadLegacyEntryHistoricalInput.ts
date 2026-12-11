/** Historical-only adapter. Current/runtime imports no source projection. */
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url);
const binding=require(resolve(import.meta.dirname,'adminReadLegacyEntryHistoricalInput.cjs')) as {
 projectAdminReadLegacyEntryHistoricalInput(file:string,source:string):string;
 projectD309AdminReadLegacyEntryHistoricalInput(file:string,source:string):string;
};
export const {projectAdminReadLegacyEntryHistoricalInput,projectD309AdminReadLegacyEntryHistoricalInput}=binding;
