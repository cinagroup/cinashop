/** Exact historical-only D301 owner-only paid membership rights raw page projection; managed aliases remain unchanged. */
import {createHash} from 'node:crypto';
import {projectPointsLedgerEntryRoutes} from './pointsLedgerEntryRouteBinding';
const raw='/pages/annex/vip_paid_rights/index';
const hash=(routes:ReadonlySet<string>)=>createHash('sha256').update(JSON.stringify([...routes].sort())).digest('hex');
export function projectPaidMembershipRightsEntryRoutes(current:ReadonlySet<string>):Set<string>{
 current=projectPointsLedgerEntryRoutes(current);
 if(current.size!==172||hash(current)!=='4979d861015538cdfc5b2695b199b6d3e1e52e6306537bfdf14e4e00fb527f71'||!current.has(raw))
  throw Error('Paid membership rights entry complete current registered routes differ');
 const prior=new Set(current);prior.delete(raw);
 if(prior.size!==171||hash(prior)!=='31454db4a001cbf517432ce2bea071a024d42b402f042d28f85d897f794fb464')
  throw Error('Paid membership rights entry complete predecessor registered routes differ');
 return prior;
}
