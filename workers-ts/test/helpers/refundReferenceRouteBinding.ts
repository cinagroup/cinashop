/** Exact historical-only D292 refund notification route/alias projection. */
import {createHash} from 'node:crypto';
import {projectOrderNoticeRoutes,projectOrderNoticeRules} from './orderNoticeRouteBinding';
const added='/pages/goods/order_after_details/index';
type Rule={target:string;coverage:string;queryAliases?:Readonly<Record<string,string>>};
const sha=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const routeHash=(routes:ReadonlySet<string>)=>sha([...routes].sort());
export function projectRefundReferenceRoutes(current:ReadonlySet<string>):Set<string>{
  current=projectOrderNoticeRoutes(current);
  if(current.size!==163||routeHash(current)!=='02e1e2fe633aa1a99266695673c946065c71efea9b642dc4ad816e0199520022'||!current.has(added))
    throw Error('Refund reference complete current registered routes differ');
  const before=new Set(current);before.delete(added);
  if(before.size!==162||routeHash(before)!=='11c8e08c0ebf90026b0b164c34447add2c8b07d6a7b721d77e77e86702bc9e20')
    throw Error('Refund reference complete predecessor registered routes differ');
  return before;
}
export function projectRefundReferenceRules<T extends Readonly<Record<string,Rule>>>(current:T):T{
  current=projectOrderNoticeRules(current);
  if(Object.keys(current).length!==116||sha(current)!=='c7df8c0775e2d918ec622fa4ef13ce69d3ccc2ff94bb3195b8c77179d41df6de'||
    JSON.stringify(current[added])!==JSON.stringify({target:added,coverage:'partial_replacement'}))
    throw Error('Refund reference complete current route aliases differ');
  const before={...current,[added]:{target:'/pages/order/refundDetail',coverage:'partial_replacement'}} as T;
  if(Object.keys(before).length!==116||sha(before)!=='ddb4becfdda9dc548c9db5b3dae8cddc0dbe61f2aa5fd95a108ee0b3650b82af')
    throw Error('Refund reference complete predecessor route aliases differ');
  return before;
}
