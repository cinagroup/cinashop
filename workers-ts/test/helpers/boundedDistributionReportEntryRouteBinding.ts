/** Exact historical-only D304 bounded report raw page projection; managed aliases remain unchanged. */
import {createHash} from 'node:crypto';
import {projectRankingRefundRecordsEntryRoutes} from './rankingRefundRecordsEntryRouteBinding';
const raw=['/pages/users/user_spread_money/index','/pages/users/promoter-list/index','/pages/users/promoter-order/index'] as const;
const hash=(routes:ReadonlySet<string>)=>createHash('sha256').update(JSON.stringify([...routes].sort())).digest('hex');
export function projectBoundedDistributionReportEntryRoutes(current:ReadonlySet<string>):Set<string>{
 current=projectRankingRefundRecordsEntryRoutes(current);
 if(current.size!==177||hash(current)!=='ef32ce24db0660545daa1742c4231d3eb2dafa4a2018476169a14cac1b96fc5a'||raw.some(r=>!current.has(r)))
  throw Error('Bounded distribution report entry complete current registered routes differ');
 const prior=new Set(current);for(const route of raw)prior.delete(route);
 if(prior.size!==174||hash(prior)!=='45172b18060de4e34de65ee496e0e1d439d2fbc91f0ae1a83b29b5e93e4f99ed')
  throw Error('Bounded distribution report entry complete predecessor registered routes differ');
 return prior;
}
