/** Exact historical-only D296 membership clause raw page projection; managed aliases remain unchanged. */
import {createHash} from 'node:crypto';
import {projectAgentExplanationEntryRoutes} from './agentExplanationEntryRouteBinding';
const raw='/pages/annex/vip_clause/index';
const hash=(routes:ReadonlySet<string>)=>createHash('sha256').update(JSON.stringify([...routes].sort())).digest('hex');
export function projectMemberClauseEntryRoutes(current:ReadonlySet<string>):Set<string>{
 current=projectAgentExplanationEntryRoutes(current);
 if(current.size!==167||hash(current)!=='494f068dc56e125e01501aec1509ed39a3d64a1351bdd0b54a9e3a3cd206ed4e'||!current.has(raw))
  throw Error('Member clause entry complete current registered routes differ');
 const prior=new Set(current);prior.delete(raw);
 if(prior.size!==166||hash(prior)!=='a86d1fda7e5ddf537792e581f04d0972daf488730df1cf85ac342e2e73c40bcd')
  throw Error('Member clause entry complete predecessor registered routes differ');
 return prior;
}
