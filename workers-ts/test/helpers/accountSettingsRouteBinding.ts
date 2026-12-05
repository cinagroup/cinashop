/** Exact historical-only D290 account settings route/alias projection. */
import {createHash} from 'node:crypto';
import {projectRefundReferenceRoutes,projectRefundReferenceRules} from './refundReferenceRouteBinding';
const added='/pages/user/settings',alias='/pages/users/user_set/index';
const sha=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const routeHash=(routes:ReadonlySet<string>)=>sha([...routes].sort());
export function projectAccountSettingsRoutes(current:ReadonlySet<string>):Set<string>{
  current=projectRefundReferenceRoutes(current);
  if(current.size!==162||routeHash(current)!=='11c8e08c0ebf90026b0b164c34447add2c8b07d6a7b721d77e77e86702bc9e20'||!current.has(added))
    throw Error('Account settings complete current registered routes differ');
  const before=new Set(current);before.delete(added);
  if(before.size!==161||routeHash(before)!=='fc91dea36eadfda73fd180d3ca12f384f833f63844ccfe5a621e2831fe9cbb78')
    throw Error('Account settings complete predecessor registered routes differ');
  return before;
}
type Rule={target:string;coverage:string;queryAliases?:Readonly<Record<string,string>>};
export function projectAccountSettingsRules<T extends Readonly<Record<string,Rule>>>(current:T):T{
  current=projectRefundReferenceRules(current);
  if(Object.keys(current).length!==116||sha(current)!=='ddb4becfdda9dc548c9db5b3dae8cddc0dbe61f2aa5fd95a108ee0b3650b82af'||
     JSON.stringify(current[alias])!==JSON.stringify({target:added,coverage:'partial_replacement'}))
    throw Error('Account settings complete current route aliases differ');
  const before={...current,[alias]:{target:'/pages/user/profile',coverage:'partial_replacement'}} as T;
  if(Object.keys(before).length!==116||sha(before)!=='7d9fc39116a6389014545a75d1288394634fcfe006b1eebc9a11ffdfb1b354f1')
    throw Error('Account settings complete predecessor route aliases differ');
  return before;
}
