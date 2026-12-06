/** Exact metadata-only successor for the complete actual D293 Admin AST report.
 * Runtime and live source checks always consume the physical files. */
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {decodeMembershipAuditBytes,verifyMembershipImage} from './membershipAuditReaderSourceBinding';
import {restoreAdminShippingWalletBillAdminReport} from './adminShippingWalletBillAdminAudit';
type Image=Parameters<typeof verifyMembershipImage>[1];
type Route={method:string;path:string;line:number;handler:string;availability:string;source?:string};
type Counts={callSites:number;pathVariants:number;registered:number;executable:number;controlledUnavailable:number;unregistered:number;unresolved:number};
type Report={backend:{file:string;sha256:string;rootRouteSources:Array<{file:string;sha256:string}>;registeredRoutes:Route[]};counts:Counts};
const raw=readFileSync(resolve(import.meta.dirname,'../fixtures/admin-decorative-order-notice-admin-audit-20261206.json'));
if(createHash('sha256').update(raw).digest('hex')!=='f02998ebe23f7a39db72aa6d5b8fd2999e770018ec16855d39cd85ca00c2bfd8')
  throw Error('Admin decorative exact live audit evidence differs');
const proof=JSON.parse(decodeMembershipAuditBytes(raw)) as {
 schema:string;predecessorCommit:string;routeSource:string;currentBackendSha256:string;predecessorBackendSha256:string;currentReport:Image;predecessorReport:Image;
 currentRouteCount:number;predecessorRouteCount:number;addedRoutes:Array<{index:number;route:Route}>;retainedRouteLineShifts:Array<{start:number;end:number;addedLineDelta:number}>;
 rootRouteSourceChanges:Array<{index:number;file:string;currentSha256:string;predecessorSha256:string}>;counts:Counts;
};
if(proof.schema!=='admin-decorative-order-notice-admin-audit/v1'||proof.predecessorCommit!=='6d8b1f4a582240c75055b2d2fa9afaefe792de9e'||
  proof.routeSource!=='workers-ts/src/routes/adminapi.ts'||proof.currentRouteCount!==2068||proof.predecessorRouteCount!==2064||
  JSON.stringify(proof.addedRoutes.map(r=>[r.index,r.route.method,r.route.path]))!==JSON.stringify([[1083,'GET','/marketing/activity_frame/list'],[1084,'GET','/marketing/activity_frame/info/:id'],[1094,'GET','/marketing/activity_background/list'],[1095,'GET','/marketing/activity_background/info/:id']])||
  JSON.stringify(proof.retainedRouteLineShifts)!==JSON.stringify([{start:0,end:1083,addedLineDelta:1},{start:1083,end:1092,addedLineDelta:3},{start:1092,end:1148,addedLineDelta:5},{start:1148,end:2064,addedLineDelta:2}])||
  proof.rootRouteSourceChanges.length!==1||proof.rootRouteSourceChanges[0]!.index!==2||proof.rootRouteSourceChanges[0]!.file!=='workers-ts/src/routes/v1/index.ts')
  throw Error('Admin decorative exact live audit scope differs');

export function restoreD293AdminDecorativeOrderNoticeAdminReport(source:Buffer):Buffer{
 verifyMembershipImage(source,proof.currentReport);
 const report=JSON.parse(decodeMembershipAuditBytes(source)) as Report;
 const backend=report.backend,routes=backend.registeredRoutes;
 if(backend.file!==proof.routeSource||backend.sha256!==proof.currentBackendSha256||routes.length!==proof.currentRouteCount||
  JSON.stringify(report.counts)!==JSON.stringify(proof.counts))throw Error('Admin decorative exact current audit differs');
 for(const {index,route} of [...proof.addedRoutes].reverse()){
  if(JSON.stringify(routes[index])!==JSON.stringify(route))throw Error('Admin decorative exact inserted route differs');
  routes.splice(index,1);
 }
 let cursor=0;
 for(const span of proof.retainedRouteLineShifts){
  if(span.start!==cursor||span.end<=cursor||span.end>routes.length)throw Error('Admin decorative exact live line-shift scope differs');
  for(let i=span.start;i<span.end;i++){
   const row=routes[i]!;
   if(!Number.isSafeInteger(row.line)||row.line<=span.addedLineDelta)throw Error('Admin decorative exact live route line differs');
   row.line-=span.addedLineDelta;
  }
  cursor=span.end;
 }
 if(cursor!==routes.length||routes.length!==proof.predecessorRouteCount)throw Error('Admin decorative exact prior route count differs');
 for(const change of proof.rootRouteSourceChanges){
  const row=backend.rootRouteSources[change.index];
  if(!row||row.file!==change.file||row.sha256!==change.currentSha256)throw Error('Admin decorative exact live root route source differs');
  row.sha256=change.predecessorSha256;
 }
 backend.sha256=proof.predecessorBackendSha256;
 const previous=Buffer.from(JSON.stringify(report,null,2)+'\n');
 verifyMembershipImage(previous,proof.predecessorReport);
 return previous;
}

export function restoreAdminDecorativeOrderNoticeAdminReport(source:Buffer):Buffer{
 return restoreD293AdminDecorativeOrderNoticeAdminReport(restoreAdminShippingWalletBillAdminReport(source));
}
