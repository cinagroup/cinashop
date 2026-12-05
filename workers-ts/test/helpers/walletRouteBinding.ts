/** Exact test-only runtime-set projection of the new wallet overview and alias. */
import {createHash} from 'node:crypto';
import {projectProductCommunityRules} from './productCommunityRouteBinding';
import {projectAccountSettingsRoutes} from './accountSettingsRouteBinding';
const added='/pages/user/wallet',alias='/pages/users/user_money/index';
const sha=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const routeHash=(routes:ReadonlySet<string>)=>sha([...routes].sort());
export function projectWalletRoutes(current:ReadonlySet<string>):Set<string>{
  current=projectAccountSettingsRoutes(current);
  if(current.size!==161||routeHash(current)!=='fc91dea36eadfda73fd180d3ca12f384f833f63844ccfe5a621e2831fe9cbb78'||!current.has(added))
    throw Error('Wallet complete current registered routes differ');
  const before=new Set(current);before.delete(added);
  if(before.size!==160||routeHash(before)!=='01fbe0f244fa94507644c16ad23a50ed48aa86b45b1144c56831cb3414f74d76')
    throw Error('Wallet complete predecessor registered routes differ');
  return before;
}
type Rule={target:string;coverage:string;queryAliases?:Readonly<Record<string,string>>};
export function projectWalletRules<T extends Readonly<Record<string,Rule>>>(current:T):T{
  current=projectProductCommunityRules(current);
  if(Object.keys(current).length!==116||sha(current)!=='cecf0b056a3d49bb656511908a10190e2276021ba8e24f1b1d5238ecc566f4c4'||
     JSON.stringify(current[alias])!==JSON.stringify({target:added,coverage:'partial_replacement'}))
    throw Error('Wallet complete current route aliases differ');
  const before={...current,[alias]:{target:'/pages/user/balanceLogs',coverage:'partial_replacement'}} as T;
  if(Object.keys(before).length!==116||sha(before)!=='bc955493dc4c88a6cd5696cee2e006e64524293fcf1685f4e40fea6f601f05ef')
    throw Error('Wallet complete predecessor route aliases differ');
  return before;
}
