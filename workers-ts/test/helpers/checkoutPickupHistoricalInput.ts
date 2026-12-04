/** Historical-only adapter; runtime imports no source projection. */
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url);
const binding=require(resolve(import.meta.dirname,'checkoutPickupHistoricalInput.cjs')) as {
  projectCheckoutPickupHistoricalInput(file:string,source:string):string;
};
export const {projectCheckoutPickupHistoricalInput}=binding;
