/** Historical-only adapter; runtime imports no source projection. */
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url);
const binding=require(resolve(import.meta.dirname,'adminSpeechcraftWechatCategoryAgentExplanationHistoricalInput.cjs')) as {
  projectAdminSpeechcraftWechatCategoryAgentExplanationHistoricalInput(file:string,source:string):string;
  projectD297AdminSpeechcraftWechatCategoryAgentExplanationHistoricalInput(file:string,source:string):string;
};
export const {projectAdminSpeechcraftWechatCategoryAgentExplanationHistoricalInput,projectD297AdminSpeechcraftWechatCategoryAgentExplanationHistoricalInput}=binding;
