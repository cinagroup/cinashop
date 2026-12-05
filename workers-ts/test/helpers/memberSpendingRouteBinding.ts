/** Exact test-only runtime-set projection of the one spending history route. */
import {createHash} from 'node:crypto';
import {projectWalletRoutes,projectWalletRules} from './walletRouteBinding';
const added='/pages/user/spendingRecords',alias='/pages/annex/record_list/index';
const sha=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const routeHash=(routes:ReadonlySet<string>)=>sha([...routes].sort());
export function projectMemberSpendingRoutes(current:ReadonlySet<string>):Set<string>{
  current=projectWalletRoutes(current);
  if(current.size!==160||routeHash(current)!=='01fbe0f244fa94507644c16ad23a50ed48aa86b45b1144c56831cb3414f74d76'||!current.has(added))
    throw Error('Member spending complete current registered routes differ');
  const before=new Set(current);before.delete(added);
  if(before.size!==159||routeHash(before)!=='ad2fd845f04ba82da2b2d22361fe87e2488cc3391c47ca04c4bdc662d2f0e51f')
    throw Error('Member spending complete predecessor registered routes differ');
  return before;
}
type Rule={target:string;coverage:string;queryAliases?:Readonly<Record<string,string>>};
export function projectMemberSpendingRules<T extends Readonly<Record<string,Rule>>>(current:T):T{
  current=projectWalletRules(current);
  if(Object.keys(current).length!==116||sha(current)!=='bc955493dc4c88a6cd5696cee2e006e64524293fcf1685f4e40fea6f601f05ef'||
      JSON.stringify(current[alias])!==JSON.stringify({target:added,coverage:'candidate_covered'}))
    throw Error('Member spending complete current route aliases differ');
  const before={...current} as Record<string,Rule>;delete before[alias];
  if(Object.keys(before).length!==115||sha(before)!=='aa552d0dde3ccddc953eb90068d0fd6d402415262c55e692574e28f2bf68b1e8')
    throw Error('Member spending complete predecessor route aliases differ');
  return before as T;
}
