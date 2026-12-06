/** Exact historical-only D294 raw wallet bill registered-route projection. The managed alias ledger is unchanged. */
import {createHash} from 'node:crypto';
import {projectGrowthEntryRoutes} from './growthEntryRouteBinding';
const raw='/pages/users/user_bill/index';
const hash=(routes:ReadonlySet<string>)=>createHash('sha256').update(JSON.stringify([...routes].sort())).digest('hex');
export function projectWalletBillRoutes(current:ReadonlySet<string>):Set<string>{
 current=projectGrowthEntryRoutes(current);
 if(current.size!==165||hash(current)!=='b3f8061744a5a2e120c539e5c53ee2342c314a43d8a7bf6b87f5cc06a978ace7'||!current.has(raw))
  throw Error('Wallet bill complete current registered routes differ');
 const prior=new Set(current);prior.delete(raw);
 if(prior.size!==164||hash(prior)!=='3372178157a8db1c409c34c8542d9de1ec37e6bd1bca789b485baac1e132fe5c')
  throw Error('Wallet bill complete predecessor registered routes differ');
 return prior;
}
