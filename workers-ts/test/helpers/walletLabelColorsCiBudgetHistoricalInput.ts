/** Historical-only adapter; runtime imports no source projection. */
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url);
const binding=require(resolve(import.meta.dirname,'walletLabelColorsCiBudgetHistoricalInput.cjs')) as {
  projectWalletLabelColorsCiBudgetHistoricalInput(file:string,source:string):string;
  projectD288WalletLabelColorsCiBudgetHistoricalInput(file:string,source:string):string;
};
export const {projectWalletLabelColorsCiBudgetHistoricalInput,projectD288WalletLabelColorsCiBudgetHistoricalInput}=binding;
