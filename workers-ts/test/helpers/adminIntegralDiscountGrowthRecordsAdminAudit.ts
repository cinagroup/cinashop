/** Exact metadata-only successor for the complete actual D295 Admin AST report.
 * Runtime and live source checks always consume the physical files. */
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {decodeMembershipAuditBytes,verifyMembershipImage} from './membershipAuditReaderSourceBinding';
import {restoreAdminSeckillWechatMemberClauseAdminReport} from './adminSeckillWechatMemberClauseAdminAudit';
type Image=Parameters<typeof verifyMembershipImage>[1];
type Route={method:string;path:string;line:number;handler:string;availability:string;source?:string};
type Counts={callSites:number;pathVariants:number;registered:number;executable:number;controlledUnavailable:number;unregistered:number;unresolved:number};
type Report={backend:{file:string;sha256:string;rootRouteSources:Array<{file:string;sha256:string}>;registeredRoutes:Route[]};counts:Counts};
const raw=readFileSync(resolve(import.meta.dirname,'../fixtures/admin-integral-discount-growth-records-admin-audit-20261206.json'));
if(createHash('sha256').update(raw).digest('hex')!=='1ce5ece3fdccd9733031426f8ba4c91e31bf4bf47ff69eae52a9e6a4c2ee1ab4')
  throw Error('Admin integral discount exact live audit evidence differs');
const proof=JSON.parse(decodeMembershipAuditBytes(raw)) as {
 schema:string;predecessorCommit:string;routeSource:string;currentBackendSha256:string;predecessorBackendSha256:string;currentReport:Image;predecessorReport:Image;
 currentRouteCount:number;predecessorRouteCount:number;addedRoutes:Array<{index:number;route:Route}>;retainedRouteLineShifts:Array<{start:number;end:number;addedLineDelta:number}>;
 rootRouteSourceChanges:Array<{index:number;file:string;currentSha256:string;predecessorSha256:string}>;counts:Counts;
};
if(proof.schema!=='admin-integral-discount-growth-records-admin-audit/v1'||proof.predecessorCommit!=='6a9669b9269eed08f9d6ccef572161ee3ec28ad1'||
  proof.routeSource!=='workers-ts/src/routes/adminapi.ts'||proof.currentRouteCount!==2075||proof.predecessorRouteCount!==2071||
  JSON.stringify(proof.addedRoutes.map(r=>[r.index,r.route.method,r.route.path]))!==JSON.stringify([[529,'GET','/marketing/integral/category'],[530,'GET','/marketing/integral/category/:id'],[609,'GET','/marketing/discounts/list'],[610,'GET','/marketing/discounts/info/:id']])||
  JSON.stringify(proof.retainedRouteLineShifts)!==JSON.stringify([{start:0,end:529,addedLineDelta:1},{start:529,end:607,addedLineDelta:3},{start:607,end:1155,addedLineDelta:5},{start:1155,end:2071,addedLineDelta:0}])||
  proof.rootRouteSourceChanges.length!==0)
  throw Error('Admin integral discount exact live audit scope differs');

export function restoreD295AdminIntegralDiscountGrowthRecordsAdminReport(source:Buffer):Buffer{
 verifyMembershipImage(source,proof.currentReport);
 const report=JSON.parse(decodeMembershipAuditBytes(source)) as Report;
 const backend=report.backend,routes=backend.registeredRoutes;
 if(backend.file!==proof.routeSource||backend.sha256!==proof.currentBackendSha256||routes.length!==proof.currentRouteCount||
  JSON.stringify(report.counts)!==JSON.stringify(proof.counts))throw Error('Admin integral discount exact current audit differs');
 for(const {index,route} of [...proof.addedRoutes].reverse()){
  if(JSON.stringify(routes[index])!==JSON.stringify(route))throw Error('Admin integral discount exact inserted route differs');
  routes.splice(index,1);
 }
 let cursor=0;
 for(const span of proof.retainedRouteLineShifts){
  if(span.start!==cursor||span.end<=cursor||span.end>routes.length)throw Error('Admin integral discount exact live line-shift scope differs');
  for(let i=span.start;i<span.end;i++){
   const row=routes[i]!;
   if(!Number.isSafeInteger(row.line)||row.line<=span.addedLineDelta)throw Error('Admin integral discount exact live route line differs');
   row.line-=span.addedLineDelta;
  }
  cursor=span.end;
 }
 if(cursor!==routes.length||routes.length!==proof.predecessorRouteCount)throw Error('Admin integral discount exact prior route count differs');
 for(const change of proof.rootRouteSourceChanges){
  const row=backend.rootRouteSources[change.index];
  if(!row||row.file!==change.file||row.sha256!==change.currentSha256)throw Error('Admin integral discount exact live root route source differs');
  row.sha256=change.predecessorSha256;
 }
 backend.sha256=proof.predecessorBackendSha256;
 const previous=Buffer.from(JSON.stringify(report,null,2)+'\n');
 verifyMembershipImage(previous,proof.predecessorReport);
 return previous;
}

export function restoreAdminIntegralDiscountGrowthRecordsAdminReport(source:Buffer):Buffer{
 return restoreD295AdminIntegralDiscountGrowthRecordsAdminReport(restoreAdminSeckillWechatMemberClauseAdminReport(source));
}
