/** Exact historical-only view of the product-community alias. Never used by runtime. */
import {createHash} from 'node:crypto';
import {projectAccountSettingsRules} from './accountSettingsRouteBinding';
const alias='/pages/goods/goodsDiscover/index';
const sha=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
type Rule={target:string;coverage:string;queryAliases?:Readonly<Record<string,string>>};
export function projectProductCommunityRules<T extends Readonly<Record<string,Rule>>>(current:T):T{
  current=projectAccountSettingsRules(current);
  if(Object.keys(current).length!==116||sha(current)!=='7d9fc39116a6389014545a75d1288394634fcfe006b1eebc9a11ffdfb1b354f1'||
     JSON.stringify(current[alias])!==JSON.stringify({target:'/pages/goods/productCommunity',coverage:'partial_replacement'}))
    throw Error('Product community complete current route aliases differ');
  const before={...current,[alias]:{target:'/pages/discover/index',coverage:'partial_replacement'}} as T;
  if(Object.keys(before).length!==116||sha(before)!=='cecf0b056a3d49bb656511908a10190e2276021ba8e24f1b1d5238ecc566f4c4')
    throw Error('Product community complete predecessor route aliases differ');
  return before;
}
