/** Exact metadata-only successor for the complete actual D296 Admin AST report.
 * Runtime and live source checks always consume the physical files. */
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {decodeMembershipAuditBytes,verifyMembershipImage} from './membershipAuditReaderSourceBinding';
import {restoreAdminSpeechcraftWechatCategoryAgentExplanationAdminReport} from './adminSpeechcraftWechatCategoryAgentExplanationAdminAudit';
type Image=Parameters<typeof verifyMembershipImage>[1];
type Route={method:string;path:string;line:number;handler:string;availability:string;source?:string};
type Counts={callSites:number;pathVariants:number;registered:number;executable:number;controlledUnavailable:number;unregistered:number;unresolved:number};
type Report={backend:{file:string;sha256:string;rootRouteSources:Array<{file:string;sha256:string}>;registeredRoutes:Route[]};counts:Counts};
const raw=readFileSync(resolve(import.meta.dirname,'../fixtures/admin-seckill-wechat-member-clause-admin-audit-20261206.json'));
if(createHash('sha256').update(raw).digest('hex')!=='b68f5190fcc1c7fb4a3f4a206b92cf942bc8fd55766010a73dc4590203756561')
  throw Error('Admin seckill WeChat exact live audit evidence differs');
const proof=JSON.parse(decodeMembershipAuditBytes(raw)) as {
 schema:string;predecessorCommit:string;routeSource:string;currentBackendSha256:string;predecessorBackendSha256:string;currentReport:Image;predecessorReport:Image;
 currentRouteCount:number;predecessorRouteCount:number;addedRoutes:Array<{index:number;route:Route}>;retainedRouteLineShifts:Array<{start:number;end:number;addedLineDelta:number}>;
 rootRouteSourceChanges:Array<{index:number;file:string;currentSha256:string;predecessorSha256:string}>;counts:Counts;
};
if(proof.schema!=='admin-seckill-wechat-member-clause-admin-audit/v1'||proof.predecessorCommit!=='071db6bf71034edaac7a3fb1a7c6cbca8bac300f'||
  proof.routeSource!=='workers-ts/src/routes/adminapi.ts'||proof.currentRouteCount!==2082||proof.predecessorRouteCount!==2075||
  JSON.stringify(proof.addedRoutes.map(r=>[r.index,r.route.method,r.route.path]))!==JSON.stringify([[685,'GET','/app/wechat/reply'],[686,'GET','/app/wechat/keyword'],[687,'GET','/app/wechat/keyword/:id'],[732,'GET','/marketing/seckill/time'],[733,'GET','/marketing/seckill/time/create/:id'],[771,'GET','/marketing/seckill'],[772,'GET','/marketing/seckill/:id']])||
  JSON.stringify(proof.retainedRouteLineShifts)!==JSON.stringify([{start:0,end:685,addedLineDelta:1},{start:685,end:729,addedLineDelta:4},{start:729,end:766,addedLineDelta:6},{start:766,end:1159,addedLineDelta:8},{start:1159,end:2075,addedLineDelta:0}])||
  proof.rootRouteSourceChanges.length!==0)
  throw Error('Admin seckill WeChat exact live audit scope differs');

export function restoreD296AdminSeckillWechatMemberClauseAdminReport(source:Buffer):Buffer{
 verifyMembershipImage(source,proof.currentReport);
 const report=JSON.parse(decodeMembershipAuditBytes(source)) as Report;
 const backend=report.backend,routes=backend.registeredRoutes;
 if(backend.file!==proof.routeSource||backend.sha256!==proof.currentBackendSha256||routes.length!==proof.currentRouteCount||
  JSON.stringify(report.counts)!==JSON.stringify(proof.counts))throw Error('Admin seckill WeChat exact current audit differs');
 for(const {index,route} of [...proof.addedRoutes].reverse()){
  if(JSON.stringify(routes[index])!==JSON.stringify(route))throw Error('Admin seckill WeChat exact inserted route differs');
  routes.splice(index,1);
 }
 let cursor=0;
 for(const span of proof.retainedRouteLineShifts){
  if(span.start!==cursor||span.end<=cursor||span.end>routes.length)throw Error('Admin seckill WeChat exact live line-shift scope differs');
  for(let i=span.start;i<span.end;i++){
   const row=routes[i]!;
   if(!Number.isSafeInteger(row.line)||row.line<=span.addedLineDelta)throw Error('Admin seckill WeChat exact live route line differs');
   row.line-=span.addedLineDelta;
  }
  cursor=span.end;
 }
 if(cursor!==routes.length||routes.length!==proof.predecessorRouteCount)throw Error('Admin seckill WeChat exact prior route count differs');
 for(const change of proof.rootRouteSourceChanges){
  const row=backend.rootRouteSources[change.index];
  if(!row||row.file!==change.file||row.sha256!==change.currentSha256)throw Error('Admin seckill WeChat exact live root route source differs');
  row.sha256=change.predecessorSha256;
 }
 backend.sha256=proof.predecessorBackendSha256;
 const previous=Buffer.from(JSON.stringify(report,null,2)+'\n');
 verifyMembershipImage(previous,proof.predecessorReport);
 return previous;
}

export function restoreAdminSeckillWechatMemberClauseAdminReport(source:Buffer):Buffer{
 return restoreD296AdminSeckillWechatMemberClauseAdminReport(restoreAdminSpeechcraftWechatCategoryAgentExplanationAdminReport(source));
}
