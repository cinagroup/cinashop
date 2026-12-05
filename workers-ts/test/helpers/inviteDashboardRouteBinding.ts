/** Exact historical view of the real new invite-friend route. This does not
 * change runtime routing; both live registries are tested independently. */
import {createHash} from 'node:crypto';
import {projectMemberSpendingRoutes,projectMemberSpendingRules} from './memberSpendingRouteBinding';
const added='/pages/user/inviteFriend',alias='/pages/extension/invite_friend/index';
const sha=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const routeHash=(routes:ReadonlySet<string>)=>sha([...routes].sort());
export function projectInviteDashboardRoutes(current:ReadonlySet<string>):Set<string>{
  current=projectMemberSpendingRoutes(current);
  if(current.size!==159||routeHash(current)!=='ad2fd845f04ba82da2b2d22361fe87e2488cc3391c47ca04c4bdc662d2f0e51f'||!current.has(added))
    throw Error('Invite dashboard complete current registered routes differ');
  const before=new Set(current);before.delete(added);
  if(before.size!==158||routeHash(before)!=='9f39495a6316e606c1201ee00f65a611997ccae6629a33e428d46a2a526da47c')
    throw Error('Invite dashboard complete predecessor registered routes differ');
  return before;
}
type Rule={target:string;coverage:string;queryAliases?:Readonly<Record<string,string>>};
export function projectInviteDashboardRules<T extends Readonly<Record<string,Rule>>>(current:T):T{
  current=projectMemberSpendingRules(current);
  if(Object.keys(current).length!==115||sha(current)!=='aa552d0dde3ccddc953eb90068d0fd6d402415262c55e692574e28f2bf68b1e8'||
      JSON.stringify(current[alias])!==JSON.stringify({target:added,coverage:'candidate_covered'}))
    throw Error('Invite dashboard complete current route aliases differ');
  const before={...current,[alias]:{target:'/pages/user/spread',coverage:'candidate_covered'}} as T;
  if(Object.keys(before).length!==115||sha(before)!=='b62ea5fe89558400689158345b2bf4b6c2ff7b3dd2e96f98d43c5d3465d74f0b')
    throw Error('Invite dashboard complete predecessor route aliases differ');
  return before;
}
