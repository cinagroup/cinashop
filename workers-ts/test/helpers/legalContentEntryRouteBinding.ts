/** Exact historical-only D299 public legal content raw page projection; managed aliases remain unchanged. */
import {createHash} from 'node:crypto';
import {projectSpendingRecordsEntryRoutes} from './spendingRecordsEntryRouteBinding';
const raw='/pages/users/privacy/index';
const hash=(routes:ReadonlySet<string>)=>createHash('sha256').update(JSON.stringify([...routes].sort())).digest('hex');
export function projectLegalContentEntryRoutes(current:ReadonlySet<string>):Set<string>{
 current=projectSpendingRecordsEntryRoutes(current);
 if(current.size!==170||hash(current)!=='72ffd0c279bf693e54346636efa8c4a266fd93c78e3603bf69a8a176e57077a2'||!current.has(raw))
  throw Error('Legal content entry complete current registered routes differ');
 const prior=new Set(current);prior.delete(raw);
 if(prior.size!==169||hash(prior)!=='8f45c51cf3ce030a10cbc3ebe24ba1d956b3d7b90d78e3d3c6fdad37633a8c88')
  throw Error('Legal content entry complete predecessor registered routes differ');
 return prior;
}
