/** Exact metadata-only successor for the complete actual D309 Admin AST report.
 * Runtime and live source checks always consume the physical files. */
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {decodeMembershipAuditBytes,verifyMembershipImage} from './membershipAuditReaderSourceBinding';
import {restoreLegacyBrowserEntryAdminReport} from './legacyBrowserEntryAdminAudit';
type Image=Parameters<typeof verifyMembershipImage>[1];
type Route={method:string;path:string;line:number;handler:string;availability:string;source?:string};
type Counts={callSites:number;pathVariants:number;registered:number;executable:number;controlledUnavailable:number;unregistered:number;unresolved:number};
type Report={backend:{file:string;sha256:string;rootRouteSources:Array<{file:string;sha256:string}>;registeredRoutes:Route[]};counts:Counts};
const raw=readFileSync(resolve(import.meta.dirname,'../fixtures/admin-read-legacy-entry-admin-audit-20261208.json'));
if(createHash('sha256').update(raw).digest('hex')!=='74f7d0b9ddf1c9dc3bed21ac04538d071f486a15223b33b9ed6db9af5be6b779')
  throw Error('Admin legacy product detail design read exact live audit evidence differs');
const proof=JSON.parse(decodeMembershipAuditBytes(raw)) as {
 schema:string;predecessorCommit:string;predecessorTree:string;routeSource:string;currentBackendSha256:string;predecessorBackendSha256:string;currentReport:Image;predecessorReport:Image;
 currentRouteCount:number;predecessorRouteCount:number;addedRoutes:Array<{index:number;route:Route}>;retainedRouteLineShifts:Array<{start:number;end:number;addedLineDelta:number}>;
 rootRouteSourceChanges:Array<{index:number;file:string;currentSha256:string;predecessorSha256:string}>;counts:Counts;
};
if(proof.schema!=='admin-read-legacy-entry-admin-audit/v1'||proof.predecessorCommit!=='14e0128c34ae92298312bddca2b64df4b3353ee3'||
  proof.predecessorTree!=='f72758a289a378ba7a15a8d7202eef72f6a27c36'||
  proof.routeSource!=='workers-ts/src/routes/adminapi.ts'||proof.currentRouteCount!==2106||proof.predecessorRouteCount!==2104||
  JSON.stringify(proof.addedRoutes.map(r=>[r.index,r.route.method,r.route.path,r.route.handler,r.route.availability,r.route.source??null]))!==JSON.stringify([[584,"GET","/diy/get_product_detail","AdminProductDetailDesign.legacyRead","executable",null],[1539,"GET","/api/admin/diy/get_product_detail","AdminProductDetailDesign.legacyRead","executable","workers-ts/src/routes/v1/index.ts"]])||
  JSON.stringify(proof.retainedRouteLineShifts)!==JSON.stringify([{"start":0,"end":584,"addedLineDelta":0},{"start":584,"end":1188,"addedLineDelta":1},{"start":1188,"end":1538,"addedLineDelta":0},{"start":1538,"end":2104,"addedLineDelta":1}])||
  proof.rootRouteSourceChanges.length!==1||proof.rootRouteSourceChanges[0]!.index!==2||proof.rootRouteSourceChanges[0]!.file!=='workers-ts/src/routes/v1/index.ts')
  throw Error('Admin legacy product detail design read exact live audit scope differs');

export function restoreD309AdminReadLegacyEntryAdminReport(source:Buffer):Buffer{
 verifyMembershipImage(source,proof.currentReport);
 const report=JSON.parse(decodeMembershipAuditBytes(source)) as Report;
 const backend=report.backend,routes=backend.registeredRoutes;
 if(backend.file!==proof.routeSource||backend.sha256!==proof.currentBackendSha256||routes.length!==proof.currentRouteCount||
  JSON.stringify(report.counts)!==JSON.stringify(proof.counts))throw Error('Admin legacy product detail design read exact current audit differs');
 for(const {index,route} of [...proof.addedRoutes].reverse()){
  if(JSON.stringify(routes[index])!==JSON.stringify(route))throw Error('Admin legacy product detail design read exact inserted route differs');
  routes.splice(index,1);
 }
 let cursor=0;
 for(const span of proof.retainedRouteLineShifts){
  if(span.start!==cursor||span.end<=cursor||span.end>routes.length)throw Error('Admin legacy product detail design read exact live line-shift scope differs');
  for(let i=span.start;i<span.end;i++){
   const row=routes[i]!;
   if(!Number.isSafeInteger(row.line)||row.line<=span.addedLineDelta)throw Error('Admin legacy product detail design read exact live route line differs');
   row.line-=span.addedLineDelta;
  }
  cursor=span.end;
 }
 if(cursor!==routes.length||routes.length!==proof.predecessorRouteCount)throw Error('Admin legacy product detail design read exact prior route count differs');
 for(const change of proof.rootRouteSourceChanges){
  const row=backend.rootRouteSources[change.index];
  if(!row||row.file!==change.file||row.sha256!==change.currentSha256)throw Error('Admin legacy product detail design read exact live root route source differs');
  row.sha256=change.predecessorSha256;
 }
 backend.sha256=proof.predecessorBackendSha256;
 const previous=Buffer.from(JSON.stringify(report,null,2)+'\n');
 verifyMembershipImage(previous,proof.predecessorReport);
 return previous;
}

/** The dated D309 leaf still requires its complete D309 image. */
export function restoreAdminReadLegacyEntryAdminReport(source:Buffer):Buffer{
 return restoreD309AdminReadLegacyEntryAdminReport(restoreLegacyBrowserEntryAdminReport(source));
}
