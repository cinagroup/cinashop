/** Exact historical-only D302 owner-only points ledger raw page projection; managed aliases remain unchanged. */
import {createHash} from 'node:crypto';
import {projectSignRecordsEntryRoutes} from './signRecordsEntryRouteBinding';
const raw='/pages/users/user_integral_detail/index';
const hash=(routes:ReadonlySet<string>)=>createHash('sha256').update(JSON.stringify([...routes].sort())).digest('hex');
export function projectPointsLedgerEntryRoutes(current:ReadonlySet<string>):Set<string>{
 current=projectSignRecordsEntryRoutes(current);
 if(current.size!==173||hash(current)!=='f2756d999b69cf0cce79b08f7a65f092ad0b0bf1094ef75213d8e25485e6ef7a'||!current.has(raw))
  throw Error('Points ledger entry complete current registered routes differ');
 const prior=new Set(current);prior.delete(raw);
 if(prior.size!==172||hash(prior)!=='4979d861015538cdfc5b2695b199b6d3e1e52e6306537bfdf14e4e00fb527f71')
  throw Error('Points ledger entry complete predecessor registered routes differ');
 return prior;
}
