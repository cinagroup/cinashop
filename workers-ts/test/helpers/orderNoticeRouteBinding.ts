/** Exact historical-only D293 order notice route/alias predecessor. */
import {createHash} from 'node:crypto';
import {projectWalletBillRoutes} from './walletBillRouteBinding';
const added='/pages/goods/order_details/index';
type Rule={target:string;coverage:string;queryAliases?:Readonly<Record<string,string>>};
const sha=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const routeHash=(routes:ReadonlySet<string>)=>sha([...routes].sort());
export function projectOrderNoticeRoutes(current:ReadonlySet<string>):Set<string>{
 current=projectWalletBillRoutes(current);
 if(current.size!==164||routeHash(current)!=='3372178157a8db1c409c34c8542d9de1ec37e6bd1bca789b485baac1e132fe5c'||!current.has(added))
  throw Error('Order notice complete current registered routes differ');
 const before=new Set(current);before.delete(added);
 if(before.size!==163||routeHash(before)!=='02e1e2fe633aa1a99266695673c946065c71efea9b642dc4ad816e0199520022')
  throw Error('Order notice complete predecessor registered routes differ');
 return before;
}
export function projectOrderNoticeRules<T extends Readonly<Record<string,Rule>>>(current:T):T{
 if(Object.keys(current).length!==116||sha(current)!=='999eff98f3839e4998368616d86e0093f21de43486a0863e450ce922b0013827'||
  JSON.stringify(current[added])!==JSON.stringify({target:added,coverage:'partial_replacement'}))
  throw Error('Order notice complete current route aliases differ');
 const before={...current,[added]:{target:'/pages/order/detail',coverage:'candidate_covered',queryAliases:{order_id:'orderId'}}} as T;
 if(Object.keys(before).length!==116||sha(before)!=='c7df8c0775e2d918ec622fa4ef13ce69d3ccc2ff94bb3195b8c77179d41df6de')
  throw Error('Order notice complete predecessor route aliases differ');
 return before;
}
/** Applies only the exact D292 old alias mapping to the historical standalone
 * assertion. The current production route resolver is independently tested. */
export function projectD292OrderNoticeHistoricalDestination(current:Readonly<Record<string,Rule>>,query:string):string{
 const prior=projectOrderNoticeRules(current),rule=prior[added]!;
 if(!rule.queryAliases||rule.target!=='/pages/order/detail')throw Error('Order notice exact prior alias differs');
 const mapped=query?query.split('&').map(part=>{
  const separator=part.indexOf('='),key=separator<0?part:part.slice(0,separator);
  const targetKey=Object.prototype.hasOwnProperty.call(rule.queryAliases,key)?rule.queryAliases![key]:key;
  return separator<0?targetKey:`${targetKey}${part.slice(separator)}`;
 }).join('&'):'';
 return mapped?rule.target+'?'+mapped:rule.target;
}
