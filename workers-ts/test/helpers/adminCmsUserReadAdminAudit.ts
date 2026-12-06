/** Exact metadata-only successor for the complete actual D292 Admin AST report.
 * Runtime and live source checks always consume the physical files. */
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {decodeMembershipAuditBytes,verifyMembershipImage} from './membershipAuditReaderSourceBinding';
import {restoreAdminDecorativeOrderNoticeAdminReport} from './adminDecorativeOrderNoticeAdminAudit';
type Image=Parameters<typeof verifyMembershipImage>[1];
type Route={method:string;path:string;line:number;handler:string;availability:string;source?:string};
type Counts={callSites:number;pathVariants:number;registered:number;executable:number;controlledUnavailable:number;unregistered:number;unresolved:number};
type Report={backend:{file:string;sha256:string;rootRouteSources:Array<{file:string;sha256:string}>;registeredRoutes:Route[]};counts:Counts};
const raw=readFileSync(resolve(import.meta.dirname,'../fixtures/admin-cms-user-read-admin-audit-20261205.json'));
if(createHash('sha256').update(raw).digest('hex')!=='33434e629b54df03a35bbb1b7715edb7b0e643069408d7e428dcafc117091b8e')
  throw Error('Admin CMS exact live audit evidence differs');
const proof=JSON.parse(decodeMembershipAuditBytes(raw)) as {
 schema:string;predecessorCommit:string;routeSource:string;currentBackendSha256:string;predecessorBackendSha256:string;currentReport:Image;predecessorReport:Image;
 currentRouteCount:number;predecessorRouteCount:number;addedRoutes:Array<{index:number;route:Route}>;retainedRouteLineShifts:Array<{start:number;end:number;addedLineDelta:number}>;
 rootRouteSourceChanges:Array<{index:number;file:string;currentSha256:string;predecessorSha256:string}>;counts:Counts;
};
if(proof.schema!=='admin-cms-user-read-admin-audit/v1'||proof.predecessorCommit!=='0da7b94313000312debc42a4d1e2929da8b23d25'||
  proof.routeSource!=='workers-ts/src/routes/adminapi.ts'||proof.currentRouteCount!==2064||proof.predecessorRouteCount!==2061||
  JSON.stringify(proof.addedRoutes.map(r=>[r.index,r.route.method,r.route.path]))!==JSON.stringify([[936,'GET','/cms/cms'],[937,'GET','/cms/cms/:id'],[938,'GET','/cms/category']])||
  JSON.stringify(proof.retainedRouteLineShifts)!==JSON.stringify([{start:0,end:936,addedLineDelta:1},{start:936,end:1145,addedLineDelta:4},{start:1145,end:2061,addedLineDelta:2}])||
  proof.rootRouteSourceChanges.length!==1||proof.rootRouteSourceChanges[0]!.index!==2||proof.rootRouteSourceChanges[0]!.file!=='workers-ts/src/routes/v1/index.ts')
  throw Error('Admin CMS exact live audit scope differs');

export function restoreD292AdminCmsUserReadAdminReport(source:Buffer):Buffer{
 verifyMembershipImage(source,proof.currentReport);
 const report=JSON.parse(decodeMembershipAuditBytes(source)) as Report;
 const backend=report.backend,routes=backend.registeredRoutes;
 if(backend.file!==proof.routeSource||backend.sha256!==proof.currentBackendSha256||routes.length!==proof.currentRouteCount||
  JSON.stringify(report.counts)!==JSON.stringify(proof.counts))throw Error('Admin CMS exact current audit differs');
 for(const {index,route} of [...proof.addedRoutes].reverse()){
  if(JSON.stringify(routes[index])!==JSON.stringify(route))throw Error('Admin CMS exact inserted route differs');
  routes.splice(index,1);
 }
 let cursor=0;
 for(const span of proof.retainedRouteLineShifts){
  if(span.start!==cursor||span.end<=cursor||span.end>routes.length)throw Error('Admin CMS exact live line-shift scope differs');
  for(let i=span.start;i<span.end;i++){
   const row=routes[i]!;
   if(!Number.isSafeInteger(row.line)||row.line<=span.addedLineDelta)throw Error('Admin CMS exact live route line differs');
   row.line-=span.addedLineDelta;
  }
  cursor=span.end;
 }
 if(cursor!==routes.length||routes.length!==proof.predecessorRouteCount)throw Error('Admin CMS exact prior route count differs');
 for(const change of proof.rootRouteSourceChanges){
  const row=backend.rootRouteSources[change.index];
  if(!row||row.file!==change.file||row.sha256!==change.currentSha256)throw Error('Admin CMS exact live root route source differs');
  row.sha256=change.predecessorSha256;
 }
 backend.sha256=proof.predecessorBackendSha256;
 const previous=Buffer.from(JSON.stringify(report,null,2)+'\n');
 verifyMembershipImage(previous,proof.predecessorReport);
 return previous;
}

export function restoreAdminCmsUserReadAdminReport(source:Buffer):Buffer{
 return restoreD292AdminCmsUserReadAdminReport(restoreAdminDecorativeOrderNoticeAdminReport(source));
}
