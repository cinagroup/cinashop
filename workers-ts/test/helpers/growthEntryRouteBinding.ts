/** Exact historical-only D295 growth-record raw page projection; managed alias ledger remains unchanged. */
import {createHash} from 'node:crypto';
import {projectMemberClauseEntryRoutes} from './memberClauseEntryRouteBinding';
const raw='/pages/users/user_vip_areer/index';
const hash=(routes:ReadonlySet<string>)=>createHash('sha256').update(JSON.stringify([...routes].sort())).digest('hex');
export function projectGrowthEntryRoutes(current:ReadonlySet<string>):Set<string>{
 current=projectMemberClauseEntryRoutes(current);
 if(current.size!==166||hash(current)!=='a86d1fda7e5ddf537792e581f04d0972daf488730df1cf85ac342e2e73c40bcd'||!current.has(raw))
  throw Error('Growth entry complete current registered routes differ');
 const prior=new Set(current);prior.delete(raw);
 if(prior.size!==165||hash(prior)!=='b3f8061744a5a2e120c539e5c53ee2342c314a43d8a7bf6b87f5cc06a978ace7')
  throw Error('Growth entry complete predecessor registered routes differ');
 return prior;
}
