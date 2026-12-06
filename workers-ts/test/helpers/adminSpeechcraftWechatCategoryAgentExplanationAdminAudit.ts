/** Exact metadata-only successor for the complete actual D297 Admin AST report.
 * Runtime and live source checks always consume the physical files. */
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {decodeMembershipAuditBytes,verifyMembershipImage} from './membershipAuditReaderSourceBinding';
import {restoreAdminCombinationBargainAgreementIndexAdminReport} from './adminCombinationBargainAgreementIndexAdminAudit';
type Image=Parameters<typeof verifyMembershipImage>[1];
type Route={method:string;path:string;line:number;handler:string;availability:string;source?:string};
type Counts={callSites:number;pathVariants:number;registered:number;executable:number;controlledUnavailable:number;unregistered:number;unresolved:number};
type Report={backend:{file:string;sha256:string;rootRouteSources:Array<{file:string;sha256:string}>;registeredRoutes:Route[]};counts:Counts};
const raw=readFileSync(resolve(import.meta.dirname,'../fixtures/admin-speechcraft-wechat-category-agent-explanation-admin-audit-20261206.json'));
if(createHash('sha256').update(raw).digest('hex')!=='a128fbada1231a11ab970ccafea58558a7c8637876a3d593c763b0d252e139e6')
  throw Error('Admin speechcraft and WeChat category exact live audit evidence differs');
const proof=JSON.parse(decodeMembershipAuditBytes(raw)) as {
 schema:string;predecessorCommit:string;routeSource:string;currentBackendSha256:string;predecessorBackendSha256:string;currentReport:Image;predecessorReport:Image;
 currentRouteCount:number;predecessorRouteCount:number;addedRoutes:Array<{index:number;route:Route}>;retainedRouteLineShifts:Array<{start:number;end:number;addedLineDelta:number}>;
 rootRouteSourceChanges:Array<{index:number;file:string;currentSha256:string;predecessorSha256:string}>;counts:Counts;
};
if(proof.schema!=='admin-speechcraft-wechat-category-agent-explanation-admin-audit/v1'||proof.predecessorCommit!=='610425b62ad8aa5611b340917f452147c6a43de8'||
  proof.routeSource!=='workers-ts/src/routes/adminapi.ts'||proof.currentRouteCount!==2089||proof.predecessorRouteCount!==2082||
  JSON.stringify(proof.addedRoutes.map(r=>[r.index,r.route.method,r.route.path]))!==JSON.stringify([[640,'GET','/app/wechat/speechcraft'],[641,'GET','/app/wechat/speechcraft/:id'],[642,'GET','/app/wechat/speechcraft/:id/edit'],[643,'GET','/app/wechat/speechcraftcate'],[644,'GET','/app/wechat/speechcraftcate/:id'],[710,'GET','/app/wechat_qrcode/cate/list'],[711,'GET','/app/wechat_qrcode/cate/create/:id']])||
  JSON.stringify(proof.retainedRouteLineShifts)!==JSON.stringify([{start:0,end:640,addedLineDelta:1},{start:640,end:705,addedLineDelta:6},{start:705,end:1166,addedLineDelta:8},{start:1166,end:2082,addedLineDelta:0}])||
  proof.rootRouteSourceChanges.length!==0)
  throw Error('Admin speechcraft and WeChat category exact live audit scope differs');

export function restoreD297AdminSpeechcraftWechatCategoryAgentExplanationAdminReport(source:Buffer):Buffer{
 verifyMembershipImage(source,proof.currentReport);
 const report=JSON.parse(decodeMembershipAuditBytes(source)) as Report;
 const backend=report.backend,routes=backend.registeredRoutes;
 if(backend.file!==proof.routeSource||backend.sha256!==proof.currentBackendSha256||routes.length!==proof.currentRouteCount||
  JSON.stringify(report.counts)!==JSON.stringify(proof.counts))throw Error('Admin speechcraft and WeChat category exact current audit differs');
 for(const {index,route} of [...proof.addedRoutes].reverse()){
  if(JSON.stringify(routes[index])!==JSON.stringify(route))throw Error('Admin speechcraft and WeChat category exact inserted route differs');
  routes.splice(index,1);
 }
 let cursor=0;
 for(const span of proof.retainedRouteLineShifts){
  if(span.start!==cursor||span.end<=cursor||span.end>routes.length)throw Error('Admin speechcraft and WeChat category exact live line-shift scope differs');
  for(let i=span.start;i<span.end;i++){
   const row=routes[i]!;
   if(!Number.isSafeInteger(row.line)||row.line<=span.addedLineDelta)throw Error('Admin speechcraft and WeChat category exact live route line differs');
   row.line-=span.addedLineDelta;
  }
  cursor=span.end;
 }
 if(cursor!==routes.length||routes.length!==proof.predecessorRouteCount)throw Error('Admin speechcraft and WeChat category exact prior route count differs');
 for(const change of proof.rootRouteSourceChanges){
  const row=backend.rootRouteSources[change.index];
  if(!row||row.file!==change.file||row.sha256!==change.currentSha256)throw Error('Admin speechcraft and WeChat category exact live root route source differs');
  row.sha256=change.predecessorSha256;
 }
 backend.sha256=proof.predecessorBackendSha256;
 const previous=Buffer.from(JSON.stringify(report,null,2)+'\n');
 verifyMembershipImage(previous,proof.predecessorReport);
 return previous;
}

export function restoreAdminSpeechcraftWechatCategoryAgentExplanationAdminReport(source:Buffer):Buffer{
 return restoreD297AdminSpeechcraftWechatCategoryAgentExplanationAdminReport(restoreAdminCombinationBargainAgreementIndexAdminReport(source));
}
