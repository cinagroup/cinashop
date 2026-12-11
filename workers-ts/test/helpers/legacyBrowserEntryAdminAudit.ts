/** Exact metadata-only successor for the complete actual D313 Admin AST report.
 * Runtime and live source checks always consume the physical files. */
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {decodeMembershipAuditBytes,verifyMembershipImage} from './membershipAuditReaderSourceBinding';
import {restoreAdminProductShippingTemplateReport} from './adminProductShippingTemplateAdminAudit';
type Image=Parameters<typeof verifyMembershipImage>[1];
type Route={method:string;path:string;line:number;handler:string;availability:string;source?:string};
type Counts={callSites:number;pathVariants:number;registered:number;executable:number;controlledUnavailable:number;unregistered:number;unresolved:number};
type Report={backend:{file:string;sha256:string;rootRouteSources:Array<{file:string;sha256:string}>;registeredRoutes:Route[]};counts:Counts};
const raw=readFileSync(resolve(import.meta.dirname,'../fixtures/legacy-browser-entry-admin-audit-20261210.json'));
if(createHash('sha256').update(raw).digest('hex')!=='2656392ce5260b85789bdd579b2c06db3b7c4d454ff071ac82a66b3ec0a531c6')
  throw Error('Legacy browser entry category style read exact live audit evidence differs');
const proof=JSON.parse(decodeMembershipAuditBytes(raw)) as {
 schema:string;predecessorCommit:string;predecessorTree:string;routeSource:string;currentBackendSha256:string;predecessorBackendSha256:string;currentReport:Image;predecessorReport:Image;
 currentRouteCount:number;predecessorRouteCount:number;addedRoutes:Array<{index:number;route:Route}>;retainedRouteLineShifts:Array<{start:number;end:number;addedLineDelta:number}>;
 rootRouteSourceChanges:Array<{index:number;file:string;currentSha256:string;predecessorSha256:string}>;counts:Counts;
};
if(proof.schema!=='legacy-browser-entry-admin-audit/v1'||proof.predecessorCommit!=='d5e6118936092f70a53f629f167023567f16babe'||
  proof.predecessorTree!=='cdf1cf75c55ad761f1b0f72d10a2605be4da914c'||
  proof.routeSource!=='workers-ts/src/routes/adminapi.ts'||proof.currentRouteCount!==2108||proof.predecessorRouteCount!==2106||
  JSON.stringify(proof.addedRoutes.map(r=>[r.index,r.route.method,r.route.path,r.route.handler,r.route.availability,r.route.source??null]))!==JSON.stringify([[583,"GET","/diy/get_product_category","AdminProductCategoryStyle.legacyRead","executable",null],[1539,"GET","/api/admin/diy/get_product_category","AdminProductCategoryStyle.legacyRead","executable","workers-ts/src/routes/v1/index.ts"]])||
  JSON.stringify(proof.retainedRouteLineShifts)!==JSON.stringify([{"start":0,"end":583,"addedLineDelta":0},{"start":583,"end":1189,"addedLineDelta":1},{"start":1189,"end":1538,"addedLineDelta":0},{"start":1538,"end":2106,"addedLineDelta":1}])||
  proof.rootRouteSourceChanges.length!==1||proof.rootRouteSourceChanges[0]!.index!==2||proof.rootRouteSourceChanges[0]!.file!=='workers-ts/src/routes/v1/index.ts')
  throw Error('Legacy browser entry category style read exact live audit scope differs');

export function restoreD313LegacyBrowserEntryAdminReport(source:Buffer):Buffer{
 verifyMembershipImage(source,proof.currentReport);
 const report=JSON.parse(decodeMembershipAuditBytes(source)) as Report;
 const backend=report.backend,routes=backend.registeredRoutes;
 if(backend.file!==proof.routeSource||backend.sha256!==proof.currentBackendSha256||routes.length!==proof.currentRouteCount||
  JSON.stringify(report.counts)!==JSON.stringify(proof.counts))throw Error('Legacy browser entry category style read exact current audit differs');
 for(const {index,route} of [...proof.addedRoutes].reverse()){
  if(JSON.stringify(routes[index])!==JSON.stringify(route))throw Error('Legacy browser entry category style read exact inserted route differs');
  routes.splice(index,1);
 }
 let cursor=0;
 for(const span of proof.retainedRouteLineShifts){
  if(span.start!==cursor||span.end<=cursor||span.end>routes.length)throw Error('Legacy browser entry category style read exact live line-shift scope differs');
  for(let i=span.start;i<span.end;i++){
   const row=routes[i]!;
   if(!Number.isSafeInteger(row.line)||row.line<=span.addedLineDelta)throw Error('Legacy browser entry category style read exact live route line differs');
   row.line-=span.addedLineDelta;
  }
  cursor=span.end;
 }
 if(cursor!==routes.length||routes.length!==proof.predecessorRouteCount)throw Error('Legacy browser entry category style read exact prior route count differs');
 for(const change of proof.rootRouteSourceChanges){
  const row=backend.rootRouteSources[change.index];
  if(!row||row.file!==change.file||row.sha256!==change.currentSha256)throw Error('Legacy browser entry category style read exact live root route source differs');
  row.sha256=change.predecessorSha256;
 }
 backend.sha256=proof.predecessorBackendSha256;
 const previous=Buffer.from(JSON.stringify(report,null,2)+'\n');
 verifyMembershipImage(previous,proof.predecessorReport);
 return previous;
}

export function restoreLegacyBrowserEntryAdminReport(source:Buffer):Buffer{
 return restoreD313LegacyBrowserEntryAdminReport(restoreAdminProductShippingTemplateReport(source));
}
