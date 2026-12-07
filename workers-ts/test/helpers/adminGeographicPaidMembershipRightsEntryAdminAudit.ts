/** Exact metadata-only successor for the complete actual D301 Admin AST report.
 * Runtime and live source checks always consume the physical files. */
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {decodeMembershipAuditBytes,verifyMembershipImage} from './membershipAuditReaderSourceBinding';
import {restoreAdminRefundReasonPointsLedgerEntryAdminReport} from './adminRefundReasonPointsLedgerEntryAdminAudit';
type Image=Parameters<typeof verifyMembershipImage>[1];
type Route={method:string;path:string;line:number;handler:string;availability:string;source?:string};
type Counts={callSites:number;pathVariants:number;registered:number;executable:number;controlledUnavailable:number;unregistered:number;unresolved:number};
type Report={backend:{file:string;sha256:string;rootRouteSources:Array<{file:string;sha256:string}>;registeredRoutes:Route[]};counts:Counts};
const raw=readFileSync(resolve(import.meta.dirname,'../fixtures/admin-geographic-paid-membership-rights-entry-admin-audit-20261206.json'));
if(createHash('sha256').update(raw).digest('hex')!=='271f8efc9f0edd83dff757fc75c3f9390864913ba982b36bcde58ddedb48d670')
  throw Error('Admin geographic definition exact live audit evidence differs');
const proof=JSON.parse(decodeMembershipAuditBytes(raw)) as {
 schema:string;predecessorCommit:string;routeSource:string;currentBackendSha256:string;predecessorBackendSha256:string;currentReport:Image;predecessorReport:Image;
 currentRouteCount:number;predecessorRouteCount:number;addedRoutes:Array<{index:number;route:Route}>;retainedRouteLineShifts:Array<{start:number;end:number;addedLineDelta:number}>;
 rootRouteSourceChanges:Array<{index:number;file:string;currentSha256:string;predecessorSha256:string}>;counts:Counts;
};
if(proof.schema!=='admin-geographic-paid-membership-rights-entry-admin-audit/v1'||proof.predecessorCommit!=='e13dddc22f43310978cb4f285594a2af94c24424'||
  proof.routeSource!=='workers-ts/src/routes/adminapi.ts'||proof.currentRouteCount!==2102||proof.predecessorRouteCount!==2101||
  JSON.stringify(proof.addedRoutes.map(r=>[r.index,r.route.method,r.route.path]))!==JSON.stringify([[897,"GET","/setting/city/list/:parent_id"]])||
  JSON.stringify(proof.retainedRouteLineShifts)!==JSON.stringify([{"start":0,"end":897,"addedLineDelta":1},{"start":897,"end":1185,"addedLineDelta":3},{"start":1185,"end":2101,"addedLineDelta":0}])||
  proof.rootRouteSourceChanges.length!==0)
  throw Error('Admin geographic definition exact live audit scope differs');

export function restoreD301AdminGeographicPaidMembershipRightsEntryAdminReport(source:Buffer):Buffer{
 verifyMembershipImage(source,proof.currentReport);
 const report=JSON.parse(decodeMembershipAuditBytes(source)) as Report;
 const backend=report.backend,routes=backend.registeredRoutes;
 if(backend.file!==proof.routeSource||backend.sha256!==proof.currentBackendSha256||routes.length!==proof.currentRouteCount||
  JSON.stringify(report.counts)!==JSON.stringify(proof.counts))throw Error('Admin geographic definition exact current audit differs');
 for(const {index,route} of [...proof.addedRoutes].reverse()){
  if(JSON.stringify(routes[index])!==JSON.stringify(route))throw Error('Admin geographic definition exact inserted route differs');
  routes.splice(index,1);
 }
 let cursor=0;
 for(const span of proof.retainedRouteLineShifts){
  if(span.start!==cursor||span.end<=cursor||span.end>routes.length)throw Error('Admin geographic definition exact live line-shift scope differs');
  for(let i=span.start;i<span.end;i++){
   const row=routes[i]!;
   if(!Number.isSafeInteger(row.line)||row.line<=span.addedLineDelta)throw Error('Admin geographic definition exact live route line differs');
   row.line-=span.addedLineDelta;
  }
  cursor=span.end;
 }
 if(cursor!==routes.length||routes.length!==proof.predecessorRouteCount)throw Error('Admin geographic definition exact prior route count differs');
 for(const change of proof.rootRouteSourceChanges){
  const row=backend.rootRouteSources[change.index];
  if(!row||row.file!==change.file||row.sha256!==change.currentSha256)throw Error('Admin geographic definition exact live root route source differs');
  row.sha256=change.predecessorSha256;
 }
 backend.sha256=proof.predecessorBackendSha256;
 const previous=Buffer.from(JSON.stringify(report,null,2)+'\n');
 verifyMembershipImage(previous,proof.predecessorReport);
 return previous;
}

export function restoreAdminGeographicPaidMembershipRightsEntryAdminReport(source:Buffer):Buffer{
 return restoreD301AdminGeographicPaidMembershipRightsEntryAdminReport(restoreAdminRefundReasonPointsLedgerEntryAdminReport(source));
}
