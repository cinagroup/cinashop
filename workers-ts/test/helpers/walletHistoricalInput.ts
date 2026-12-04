/** Historical-only adapter; runtime imports no source projection. */
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url);
const binding=require(resolve(import.meta.dirname,'walletHistoricalInput.cjs')) as {
  projectWalletHistoricalInput(file:string,source:string):string;
};
export const {projectWalletHistoricalInput}=binding;
