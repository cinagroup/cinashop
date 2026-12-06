/** Exact historical-only D297 public agent explanation raw page projection; managed aliases remain unchanged. */
import {createHash} from 'node:crypto';
import {projectAgreementIndexEntryRoutes} from './agreementIndexEntryRouteBinding';
const raw='/pages/users/user_distribution_info/index';
const hash=(routes:ReadonlySet<string>)=>createHash('sha256').update(JSON.stringify([...routes].sort())).digest('hex');
export function projectAgentExplanationEntryRoutes(current:ReadonlySet<string>):Set<string>{
 current=projectAgreementIndexEntryRoutes(current);
 if(current.size!==168||hash(current)!=='a56539aca8e0487bcbf4c188ea024cbe7e9782f181d8239fb5c247a68e99096d'||!current.has(raw))
  throw Error('Agent explanation entry complete current registered routes differ');
 const prior=new Set(current);prior.delete(raw);
 if(prior.size!==167||hash(prior)!=='494f068dc56e125e01501aec1509ed39a3d64a1351bdd0b54a9e3a3cd206ed4e')
  throw Error('Agent explanation entry complete predecessor registered routes differ');
 return prior;
}
