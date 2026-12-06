/** Historical-only adapter; runtime imports no source projection. */
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url);
const binding=require(resolve(import.meta.dirname,'adminDecorativeOrderNoticeHistoricalInput.cjs')) as {
  projectAdminDecorativeOrderNoticeHistoricalInput(file:string,source:string):string;
  projectD293AdminDecorativeOrderNoticeHistoricalInput(file:string,source:string):string;
};
export const {projectAdminDecorativeOrderNoticeHistoricalInput,projectD293AdminDecorativeOrderNoticeHistoricalInput}=binding;
