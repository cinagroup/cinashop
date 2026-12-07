/** Exact historical-only D305 ranking and refund list raw page projection; managed aliases remain unchanged. */
import {createHash} from 'node:crypto';
import {projectLegacyNewsListEntryRoutes} from './legacyNewsListEntryRouteBinding';
const raw=['/pages/users/promoter_rank/index','/pages/users/commission_rank/index','/pages/users/user_return_list/index'] as const;
const hash=(routes:ReadonlySet<string>)=>createHash('sha256').update(JSON.stringify([...routes].sort())).digest('hex');
export function projectRankingRefundRecordsEntryRoutes(current:ReadonlySet<string>):Set<string>{
 current=projectLegacyNewsListEntryRoutes(current);
 if(current.size!==180||hash(current)!=='50528fef94374f74e36eb88711d80162740faafe7095fdb1e43c30434953dd4b'||raw.some(r=>!current.has(r)))
  throw Error('Ranking and refund records entry complete current registered routes differ');
 const prior=new Set(current);for(const route of raw)prior.delete(route);
 if(prior.size!==177||hash(prior)!=='ef32ce24db0660545daa1742c4231d3eb2dafa4a2018476169a14cac1b96fc5a')
  throw Error('Ranking and refund records entry complete predecessor registered routes differ');
 return prior;
}
