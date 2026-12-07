/** Exact historical-only D300 owner-only spending records raw page projection; managed aliases remain unchanged. */
import {createHash} from 'node:crypto';
import {projectPaidMembershipRightsEntryRoutes} from './paidMembershipRightsEntryRouteBinding';
const raw='/pages/annex/record_list/index';
const hash=(routes:ReadonlySet<string>)=>createHash('sha256').update(JSON.stringify([...routes].sort())).digest('hex');
export function projectSpendingRecordsEntryRoutes(current:ReadonlySet<string>):Set<string>{
 current=projectPaidMembershipRightsEntryRoutes(current);
 if(current.size!==171||hash(current)!=='31454db4a001cbf517432ce2bea071a024d42b402f042d28f85d897f794fb464'||!current.has(raw))
  throw Error('Spending records entry complete current registered routes differ');
 const prior=new Set(current);prior.delete(raw);
 if(prior.size!==170||hash(prior)!=='72ffd0c279bf693e54346636efa8c4a266fd93c78e3603bf69a8a176e57077a2')
  throw Error('Spending records entry complete predecessor registered routes differ');
 return prior;
}
