/** Exact historical-only D298 public agreement index raw page projection; managed aliases remain unchanged. */
import {createHash} from 'node:crypto';
import {projectLegalContentEntryRoutes} from './legalContentEntryRouteBinding';
const raw='/pages/users/user_agreement_list/index';
const hash=(routes:ReadonlySet<string>)=>createHash('sha256').update(JSON.stringify([...routes].sort())).digest('hex');
export function projectAgreementIndexEntryRoutes(current:ReadonlySet<string>):Set<string>{
 current=projectLegalContentEntryRoutes(current);
 if(current.size!==169||hash(current)!=='8f45c51cf3ce030a10cbc3ebe24ba1d956b3d7b90d78e3d3c6fdad37633a8c88'||!current.has(raw))
  throw Error('Agreement index entry complete current registered routes differ');
 const prior=new Set(current);prior.delete(raw);
 if(prior.size!==168||hash(prior)!=='a56539aca8e0487bcbf4c188ea024cbe7e9782f181d8239fb5c247a68e99096d')
  throw Error('Agreement index entry complete predecessor registered routes differ');
 return prior;
}
