/** Historical-only adapter; runtime imports no source projection. */
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url);
const binding=require(resolve(import.meta.dirname,'rankingRefundRecordsEntryHistoricalInput.cjs')) as {
  projectRankingRefundRecordsEntryHistoricalInput(file:string,source:string):string;
  projectD305RankingRefundRecordsEntryHistoricalInput(file:string,source:string):string;
};
export const {projectRankingRefundRecordsEntryHistoricalInput,projectD305RankingRefundRecordsEntryHistoricalInput}=binding;
