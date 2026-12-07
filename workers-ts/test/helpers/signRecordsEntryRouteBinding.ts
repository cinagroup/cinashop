/** Exact historical-only D303 owner-only sign records raw page projection; managed aliases remain unchanged. */
import {createHash} from 'node:crypto';
import {projectBoundedDistributionReportEntryRoutes} from './boundedDistributionReportEntryRouteBinding';
const raw='/pages/users/user_sgin_list/index';
const hash=(routes:ReadonlySet<string>)=>createHash('sha256').update(JSON.stringify([...routes].sort())).digest('hex');
export function projectSignRecordsEntryRoutes(current:ReadonlySet<string>):Set<string>{
 current=projectBoundedDistributionReportEntryRoutes(current);
 if(current.size!==174||hash(current)!=='45172b18060de4e34de65ee496e0e1d439d2fbc91f0ae1a83b29b5e93e4f99ed'||!current.has(raw))
  throw Error('Sign records entry complete current registered routes differ');
 const prior=new Set(current);prior.delete(raw);
 if(prior.size!==173||hash(prior)!=='f2756d999b69cf0cce79b08f7a65f092ad0b0bf1094ef75213d8e25485e6ef7a')
  throw Error('Sign records entry complete predecessor registered routes differ');
 return prior;
}
