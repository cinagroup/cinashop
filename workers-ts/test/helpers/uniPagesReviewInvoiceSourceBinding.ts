/** Shared exact historical page-manifest view only; not runtime navigation. */
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url);
const binding=require(resolve(import.meta.dirname,'uniPagesReviewInvoiceSourceBinding.cjs')) as {
  projectUniPagesReviewInvoicePredecessor(source:string):string;
};
export const {projectUniPagesReviewInvoicePredecessor}=binding;
