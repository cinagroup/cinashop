/** Historical-only adapter; runtime imports no source projection. */
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url);
const binding=require(resolve(import.meta.dirname,'adminShippingWalletBillHistoricalInput.cjs')) as {
  projectAdminShippingWalletBillHistoricalInput(file:string,source:string):string;
  projectD294AdminShippingWalletBillHistoricalInput(file:string,source:string):string;
};
export const {projectAdminShippingWalletBillHistoricalInput,projectD294AdminShippingWalletBillHistoricalInput}=binding;
