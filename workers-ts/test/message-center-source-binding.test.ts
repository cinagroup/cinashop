import {restoreD303AdminPickupFeatureGateSignRecordsEntryAdminReport} from './helpers/adminPickupFeatureGateSignRecordsEntryAdminAudit';
import {restoreD309AdminReadLegacyEntryAdminReport} from './helpers/adminReadLegacyEntryAdminAudit';
import {restoreD313LegacyBrowserEntryAdminReport as restoreLegacyBrowserEntryAdminReport} from './helpers/legacyBrowserEntryAdminAudit';
import { projectAdminProductShippingTemplateReport } from './helpers/adminProductShippingTemplateAdminAudit';
import {restoreD302AdminRefundReasonPointsLedgerEntryAdminReport} from './helpers/adminRefundReasonPointsLedgerEntryAdminAudit';
import {restoreD301AdminGeographicPaidMembershipRightsEntryAdminReport} from './helpers/adminGeographicPaidMembershipRightsEntryAdminAudit';
import {createHash} from 'node:crypto';
import {readFileSync as readNativeFileSync} from 'node:fs';
import {readMainMergePredecessor as readFileSync,projectMigrationMergeReport} from './helpers/migrationMergeSourceBinding';
import {resolve} from 'node:path';
import ts from 'typescript';
import {describe,expect,it} from 'vitest';
import {buildMembershipAuditHistory} from './helpers/membershipLiveAuditHistory';
import {membershipLiveAuditProof,decodeMembershipAuditBytes} from './helpers/membershipAuditReaderSourceBinding';
import {membershipContractSourceContinuity} from './helpers/membershipContractSourceContinuity';
import {verifyWorkHistoryAdminReport} from './helpers/workHistoryAdminAudit';
import {restoreSearchDiscoveryAdminReport} from './helpers/searchDiscoveryAdminAudit';
import { restoreD291AdminFormSettingsLogoutAdminReport } from './helpers/adminFormSettingsLogoutAdminAudit';
import { restoreD292AdminCmsUserReadAdminReport } from './helpers/adminCmsUserReadAdminAudit';
import { restoreD293AdminDecorativeOrderNoticeAdminReport } from './helpers/adminDecorativeOrderNoticeAdminAudit';
import { restoreD294AdminShippingWalletBillAdminReport } from './helpers/adminShippingWalletBillAdminAudit';
import { restoreD295AdminIntegralDiscountGrowthRecordsAdminReport } from './helpers/adminIntegralDiscountGrowthRecordsAdminAudit';
import { restoreD296AdminSeckillWechatMemberClauseAdminReport } from './helpers/adminSeckillWechatMemberClauseAdminAudit';
import { restoreD297AdminSpeechcraftWechatCategoryAgentExplanationAdminReport } from './helpers/adminSpeechcraftWechatCategoryAgentExplanationAdminAudit';
import { restoreD298AdminCombinationBargainAgreementIndexAdminReport } from './helpers/adminCombinationBargainAgreementIndexAdminAudit';
import { restoreD299AdminIntegralCouponLegalContentAdminReport } from './helpers/adminIntegralCouponLegalContentAdminAudit';
import { restoreD300AdminPaidMembershipSpendingEntryAdminReport } from './helpers/adminPaidMembershipSpendingEntryAdminAudit';
import {isReviewedRouteTailReportSource,projectReviewedRouteTailReportSource} from './helpers/reviewedRouteTailReportSources';
import {isMessageCenterPcSuccessorSource,projectMessageCenterPcPredecessor} from './helpers/messageCenterPcSuccessorSource';
import {reverseReviewedRouteTailReport} from './helpers/reviewedRouteTailSourceBinding';
import {reverseReviewedAdminSourceTail} from './helpers/reviewedAdminSourceTailBinding';
import {messageCenterSourceBinding as p,peelMessageCenterSourceIfPresent,reverseMessageCenterSource,
  peelMessageCenterHarnessSourceIfPresent,reverseMessageCenterHarnessSource,assertMessageCenterCurrentSource,
  peelMessageCenterReportIfPresent,reverseMessageCenterReport,applyMessageCenterReport} from './helpers/messageCenterSourceBinding';
const root=resolve(import.meta.dirname,'../..');
const raw=(file:string)=>readNativeFileSync(resolve(root,file));
const native=(file:string)=>decodeMembershipAuditBytes(raw(file));
const read=(file:string)=>isMessageCenterPcSuccessorSource(file)
  ?decodeMembershipAuditBytes(projectMessageCenterPcPredecessor(file,raw(file))):readFileSync(resolve(root,file),'utf8');
const datedReportSource=(file:string)=>isReviewedRouteTailReportSource(file)
  ?decodeMembershipAuditBytes(projectReviewedRouteTailReportSource(file,raw(file))):read(file);
const sha=(s:string)=>createHash('sha256').update(s).digest('hex');
const blob=(s:string)=>createHash('sha1').update(`blob ${Buffer.byteLength(s)}\0`).update(s).digest('hex');
const pretty=(value:unknown)=>JSON.stringify(value,null,2)+'\n';
const compact=(s:string)=>s.replace(/\s/gu,'');
const routeFile='workers-ts/src/routes/v1/index.ts',controllerFile='workers-ts/src/controllers/api/v1/UserMessageController.ts',serviceFile='workers-ts/src/services/message/MessageCenterService.ts';
const sourceMeta=(s:string)=>[Buffer.byteLength(s),sha(s),blob(s)];
type Report=ReturnType<typeof buildMembershipAuditHistory>['live'];
let report:Report|undefined;
// First verify the complete live AST report and 344 physical inputs, then
// replay all 329 verified dated files and the exact October main inverse.
// Unlike the route-tail proof this entry retains the MessageCenter SHA scalar.
const datedReport=()=>structuredClone(report??=projectMigrationMergeReport(buildMembershipAuditHistory().historical,'main'));
function tree(source:string){return ts.createSourceFile('current.ts',source,ts.ScriptTarget.Latest,true);}
function calls(node:ts.Node,source:ts.SourceFile,callee?:string){const result:ts.CallExpression[]=[];function visit(n:ts.Node){if(ts.isCallExpression(n)&&(!callee||n.expression.getText(source)===callee))result.push(n);ts.forEachChild(n,visit);}visit(node);return result;}
function method(source:ts.SourceFile,name:string){let found:ts.MethodDeclaration|undefined;function visit(node:ts.Node){if(ts.isMethodDeclaration(node)&&node.name.getText(source)===name){expect(found).toBeUndefined();found=node;}ts.forEachChild(node,visit);}visit(source);expect(found).toBeDefined();return found!;}
describe('exact message center CI tail preserves historical proofs and independently binds current consumers',()=>{
 it('seals only two production inverses, seven harness adapters and seven live consumer sources',()=>{
  expect(sha(read('workers-ts/test/fixtures/message-center-ci-source-binding-20261028.json'))).toBe('0fdeee7c06f44c4eeed9c1748a302df2c4a59733e78e48f83ed1eec65d85db3d');
  expect(sha(read('workers-ts/test/helpers/messageCenterSourceBinding.ts'))).toBe('4cff3b2f1f0d9419bd5d09a44efdb90c1de6b02caf3b4eff43835eaa7993af35');
  expect(p.sources.map(r=>r.file)).toEqual([routeFile,controllerFile]);
  expect(p.sources[0]!.edits).toHaveLength(3);expect(p.sources[1]!.edits).toHaveLength(3);
  expect(p.harness_sources).toHaveLength(7);expect(p.current_sources).toHaveLength(7);
  for(const row of p.current_sources){const source=read(row.file);expect(sourceMeta(source),row.file).toEqual([row.bytes,row.sha256,row.git_blob_sha1]);expect(()=>assertMessageCenterCurrentSource(row.file,source)).not.toThrow();}
  for(const row of p.sources){const actual=read(row.file),before=reverseMessageCenterSource(row.file,actual);expect(sourceMeta(actual)).toEqual([row.after_bytes,row.after_sha256,row.after_git_blob_sha1]);expect(sourceMeta(before)).toEqual([row.before_bytes,row.before_sha256,row.before_git_blob_sha1]);let rebuilt=before;for(const edit of row.edits){expect(rebuilt.split(edit.before_source)).toHaveLength(2);rebuilt=rebuilt.replace(edit.before_source,edit.after_source);}expect(rebuilt).toBe(actual);expect(peelMessageCenterSourceIfPresent(row.file,before)).toBe(before);}
  for(const row of p.harness_sources){const actual=read(row.file),before=reverseMessageCenterHarnessSource(row.file,actual);expect(sourceMeta(actual)).toEqual([row.after_bytes,row.after_sha256,row.after_git_blob_sha1]);expect(sourceMeta(before)).toEqual([row.before_bytes,row.before_sha256,row.before_git_blob_sha1]);expect(peelMessageCenterHarnessSourceIfPresent(row.file,before)).toBe(before);}
 });
 it('retains all fifteen dated fixtures and five additional historical authorities byte for byte',()=>{
  expect(p.preserved_dated_fixtures).toHaveLength(20);
  for(const row of p.preserved_dated_fixtures)expect([Buffer.byteLength(read(row.file)),sha(read(row.file))],row.file).toEqual([row.bytes,row.sha256]);
 });
 it('reads actual routes and requires exactly three authenticated GETs with no-store before auth',()=>{
  const contracts=[['/user/message','UserMessageController.messageCenter'],['/user/message_system/list','UserMessageController.messageList'],['/user/message_system/detail/:id','UserMessageController.messageDetail']];
  for(const sourceRead of [read,native]){
   const source=tree(sourceRead(routeFile)),actual=calls(source,source).filter(n=>ts.isPropertyAccessExpression(n.expression)&&n.expression.expression.getText(source)==='v1Routes'&&n.arguments[0]&&ts.isStringLiteral(n.arguments[0])&&contracts.some(r=>r[0]===(n.arguments[0]as ts.StringLiteral).text));
   expect(actual).toHaveLength(3);
   for(const [index,n]of actual.entries()){
    expect(n.expression.getText(source)).toBe('v1Routes.get');expect(n.arguments).toHaveLength(4);
    expect(n.arguments[0]!.getText(source)).toBe(JSON.stringify(contracts[index]![0]));
    expect(compact(n.arguments[2]!.getText(source))).toBe('authMiddleware({force:true})');
    expect(n.arguments[3]!.getText(source)).toBe(contracts[index]![1]);
    const cache=n.arguments[1]!;expect(ts.isArrowFunction(cache)).toBe(true);if(!ts.isArrowFunction(cache))throw Error('cache handler missing');
    expect(cache.modifiers?.some(m=>m.kind===ts.SyntaxKind.AsyncKeyword)).toBe(true);
    expect(cache.parameters.map(x=>x.name.getText(source))).toEqual(['c','next']);
    const headers=calls(cache,source,'c.header');expect(headers).toHaveLength(1);expect(headers[0]!.arguments.map(a=>ts.isStringLiteral(a)?a.text:null)).toEqual(['Cache-Control','private, no-store']);
    expect(compact(cache.getText(source)).endsWith('awaitnext();}')).toBe(true);
   }
  }
  const historical=reverseMessageCenterSource(routeFile,read(routeFile));
  expect(()=>reverseReviewedAdminSourceTail(routeFile,historical)).not.toThrow();
 });
 it('independently binds the live visible-message index consumer and consuming-page snapshot',()=>{
  for(const sourceRead of [read,native]){
   const source=tree(sourceRead(serviceFile)),center=method(source,'center'),list=method(source,'list');
   const queries=calls(center,source).map(n=>compact(n.getText(source)));
   expect(queries.filter(q=>q==='tx.select().from(systemMessage).where(visibleSystemMessageWhere(actor.uid)).orderBy(desc(systemMessage.addTime),desc(systemMessage.id)).limit(1)')).toHaveLength(1);
   const statements:ts.TaggedTemplateExpression[]=[];function visit(n:ts.Node){if(ts.isTaggedTemplateExpression(n)&&n.tag.getText(source)==='sql')statements.push(n);ts.forEachChild(n,visit);}visit(list);
   expect(statements).toHaveLength(1);const sql=compact(statements[0]!.getText(source));
   for(const fragment of ['WITHvisibleASMATERIALIZED(','FROMpublic.system_messagemWHEREm.status=1ANDm.is_del=0ANDm.typeIN(0,1)ANDm.user_idIN(0,${actor.uid})',
    'pageASMATERIALIZED(','SELECT*FROMvisibleORDERBYadd_timeDESC,idDESCLIMIT${q.limit}OFFSET${(q.page-1)*q.limit}',
    '(SELECTcount(*)::integerFROMvisible)AStotal','(SELECTcount(*)::integerFROMvisibleWHERENOTseen)ASunread',
    'jsonb_agg(to_jsonb(p)ORDERBYp.add_timeDESC,p.idDESC)','r.uid=${actor.uid}ANDr.message_id=m.idANDr.is_read=1'])expect(sql).toContain(fragment);
   const controller=tree(sourceRead(controllerFile));for(const[name,target]of[['messageCenter','center'],['messageList','list'],['messageDetail','detail']]){
    const fn=controller.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name);expect(fn).toBeDefined();expect(calls(fn!,controller,'service.'+target)).toHaveLength(1);
   }
   expect(sourceRead('workers-ts/src/services/message/UserMessageVisibility.ts')).toContain('inArray(systemMessage.type, [0, 1])');
  }
  const datedService=tree(read(serviceFile)),currentService=tree(native(serviceFile));
  for(const name of ['center','list','detail'])expect(method(currentService,name).getText(currentService)).toBe(method(datedService,name).getText(datedService));
  const controller=tree(native(controllerFile));
  for(const [name,pc,ordinary] of [['messageCenter','service.pcSummary(actor)','service.center(actor,query)'],['messageList','service.pcList(actor,query)','service.list(actor,query)']] as const){
   const fn=controller.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text===name);expect(fn).toBeDefined();
   const branches:ts.ConditionalExpression[]=[];function visit(n:ts.Node){if(ts.isConditionalExpression(n))branches.push(n);ts.forEachChild(n,visit);}visit(fn!);
   expect(branches).toHaveLength(1);expect(branches[0]!.condition.getText(controller)).toBe('query.pc');
   expect(compact(branches[0]!.whenTrue.getText(controller))).toBe('await'+pc);
   expect(compact(branches[0]!.whenFalse.getText(controller))).toBe('await'+ordinary);
  }
  for(const [name,mode] of [['pcSummary','false'],['pcList','true']] as const){
   const transactions=calls(method(currentService,name),currentService,'this.transaction');expect(transactions).toHaveLength(1);
   expect(transactions[0]!.arguments.slice(0,2).map(n=>n.getText(currentService))).toEqual(['actor',mode]);
  }
 });
 it('recomputes the complete live API report and reverses only one source SHA scalar',()=>{
  const history=buildMembershipAuditHistory(),live=projectAdminProductShippingTemplateReport(history.live),inputFiles=membershipContractSourceContinuity.report.inputFiles;
  expect(inputFiles).toHaveLength(329);expect(new Set([...inputFiles,...membershipLiveAuditProof.sourceChanges].map(row=>row.file)).size).toBe(344);
  expect([sha(pretty(live)),Buffer.byteLength(pretty(live))]).toEqual(['a794ed160972ce9f6549e551bfcf33f32e543693e51f2af223b734a4a7c48588',787227]);
  const d311Report=restoreLegacyBrowserEntryAdminReport(Buffer.from(pretty(live)));
  expect([createHash('sha256').update(d311Report).digest('hex'),d311Report.byteLength]).toEqual(['cccace6aacce89ce52bfb59a9554ea5146960d760efa9a0b2adcdfb346150de1',786753]);
  expect(JSON.parse(decodeMembershipAuditBytes(d311Report)).backend.registeredRoutes).toHaveLength(2106);
  const d308Report=restoreD309AdminReadLegacyEntryAdminReport(d311Report);
  expect([createHash('sha256').update(d308Report).digest('hex'),d308Report.byteLength]).toEqual(['5e849fa045de96e6d7f613287129ba67da71f45af1de8832821a019fa7a67a4a',786285]);
  expect(JSON.parse(decodeMembershipAuditBytes(d308Report)).backend.registeredRoutes).toHaveLength(2104);
  const d302Report=restoreD303AdminPickupFeatureGateSignRecordsEntryAdminReport(d308Report);
  expect([createHash('sha256').update(d302Report).digest('hex'),d302Report.byteLength]).toEqual(['3c2c49aa42a470e37308d7aebc7179a87b24c1130c77c0c57218326499798f4f',786078]);
  expect(JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(d302Report)).backend.registeredRoutes).toHaveLength(2103);
  const d301Report=restoreD302AdminRefundReasonPointsLedgerEntryAdminReport(d302Report);
  expect([createHash('sha256').update(d301Report).digest('hex'),d301Report.byteLength]).toEqual(['5ed0925a0ab27ffb08a42a80e8f22bb9dcfabafc651ba50df82a0f1e7443fde3',785872]);
  expect(JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(d301Report)).backend.registeredRoutes).toHaveLength(2102);
  const d300Report=restoreD301AdminGeographicPaidMembershipRightsEntryAdminReport(d301Report);
  expect([createHash('sha256').update(d300Report).digest('hex'),d300Report.byteLength]).toEqual(['2e75c4a57f37b99b39c39f48bcafff4901493cf3e3892174d8fdec7fcf343204',785652]);
  expect(JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(d300Report)).backend.registeredRoutes).toHaveLength(2101);
  const d299Report=restoreD300AdminPaidMembershipSpendingEntryAdminReport(d300Report);
  expect([createHash('sha256').update(d299Report).digest('hex'),d299Report.byteLength]).toEqual(['ce2f89bcfe64d015d35c735f24b378312e81003d7c7c1ae174f51648006f1b20',784782]);
  expect((JSON.parse(decodeMembershipAuditBytes(d299Report)) as typeof live).backend.registeredRoutes).toHaveLength(2097);
  const d298Report=restoreD299AdminIntegralCouponLegalContentAdminReport(d299Report);
  expect([createHash('sha256').update(d298Report).digest('hex'),d298Report.byteLength]).toEqual(['03e6500066a20cb309b5ebbe03cd520dca2d5cc0d1209aef404a2381d181e292',783916]);
  expect((JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(d298Report)) as typeof live).backend.registeredRoutes).toHaveLength(2093);
  const d297Report=restoreD298AdminCombinationBargainAgreementIndexAdminReport(d298Report);
  expect([createHash('sha256').update(d297Report).digest('hex'),d297Report.byteLength]).toEqual(['79da7f768cadbab9f6b966947d6174eb38172af5f09414dd799ac09461e8ecd2',783031]);
  expect((JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(d297Report)) as typeof live).backend.registeredRoutes).toHaveLength(2089);
  const d296Report=restoreD297AdminSpeechcraftWechatCategoryAgentExplanationAdminReport(d297Report);
  expect([createHash('sha256').update(d296Report).digest('hex'),d296Report.byteLength]).toEqual(['ba8679cbe4d21bae03bee3e50e38995cae9021402e2e531b9e835ebc0910333a',781432]);
  expect((JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(d296Report)) as typeof live).backend.registeredRoutes).toHaveLength(2082);
  const d295Report=restoreD296AdminSeckillWechatMemberClauseAdminReport(d296Report);
  expect([createHash('sha256').update(d295Report).digest('hex'),d295Report.byteLength]).toEqual(['bb37dd5169b1cb09c4c8ff24ad371a884d7f24d4a88464aa3bc5fa7fa8d0ca93',779938]);
  expect((JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(d295Report)) as typeof live).backend.registeredRoutes).toHaveLength(2075);
  const d294Report=restoreD295AdminIntegralDiscountGrowthRecordsAdminReport(d295Report);
  expect([createHash('sha256').update(d294Report).digest('hex'),d294Report.byteLength]).toEqual(['434a6333541b3a4099e5427861bb8b22856dbe302e664e3e25b88f5c122779a4',779041]);
  expect((JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(d294Report)) as typeof live).backend.registeredRoutes).toHaveLength(2071);
  const d293Report=restoreD294AdminShippingWalletBillAdminReport(d294Report);
  expect([createHash('sha256').update(d293Report).digest('hex'),d293Report.byteLength]).toEqual(['14e831af407dd9f37b9cd6d78d618d7415d746527617b55bd1d80691f8861324',778394]);
  expect((JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(d293Report)) as typeof live).backend.registeredRoutes).toHaveLength(2068);
  const d292Report=restoreD293AdminDecorativeOrderNoticeAdminReport(d293Report);
  expect([createHash('sha256').update(d292Report).digest('hex'),d292Report.byteLength]).toEqual(['4a575229c4d7ffb874ae714a634bd6edf134c625439d101dfc6442fbbdbfbc93',777497]);
  const d292Live=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(d292Report)) as typeof live;
  expect(d292Live.backend.registeredRoutes).toHaveLength(2064);
  const d291Report=restoreD292AdminCmsUserReadAdminReport(d292Report);
  expect([createHash('sha256').update(d291Report).digest('hex'),d291Report.byteLength]).toEqual(['18e8776c84e6bcce910fa023f406beadaf9df1f44dafcfe567a5d4a41205d818',776935]);
  expect(JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(d291Report)).backend.registeredRoutes).toHaveLength(2061);
  const d290Report=restoreD291AdminFormSettingsLogoutAdminReport(d291Report);
  expect([createHash('sha256').update(d290Report).digest('hex'),d290Report.byteLength]).toEqual(['5bc576f3efcbf167f1347a8d0fe6f1b4f326a7d09770f6489ea3d1ff1369e879',776324]);
  const d290Live=JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(d290Report)) as typeof live;
  expect(d290Live.backend.registeredRoutes).toHaveLength(2058);
  const predecessorReport=restoreSearchDiscoveryAdminReport(d290Report);
  expect([createHash('sha256').update(predecessorReport).digest('hex'),predecessorReport.byteLength]).toEqual(['d2eddc222c619478d4ee45cc0d6db907410c00e43eb2bc21b9b475529f75aefa',776324]);
  expect(live.counts).toEqual({callSites:831,pathVariants:869,registered:869,executable:869,controlledUnavailable:0,unregistered:0,unresolved:0});
  expect(live.frontendSources).toHaveLength(130);expect(live.backend.registeredRoutes).toHaveLength(2108);
  for(const row of [{file:history.live.backend.file,sha256:history.live.backend.sha256},...history.live.backend.rootRouteSources,...history.live.frontendSources])
   expect(sha(native(row.file).replace(/\r\n?/gu,'\n')),row.file).toBe(row.sha256);
  expect(sha(pretty(history.dated))).toBe(membershipContractSourceContinuity.report.current.sha256);
  expect(sha(pretty(history.historical))).toBe(membershipContractSourceContinuity.report.historical.sha256);
  const actual=datedReport(),before=reverseMessageCenterReport(actual),proof=p.api_report;
  expect([sha(pretty(actual)),Buffer.byteLength(pretty(actual))]).toEqual([proof.after_sha256,proof.after_bytes]);
  expect([sha(pretty(before)),Buffer.byteLength(pretty(before))]).toEqual([proof.before_sha256,proof.before_bytes]);
  expect(actual.counts).toEqual(proof.counts);expect(actual.frontendSources).toHaveLength(108);expect(actual.backend.registeredRoutes).toHaveLength(1681);
  const only=structuredClone(before);only.backend.rootRouteSources[2]!.sha256=proof.after;expect(only).toEqual(actual);
  expect(applyMessageCenterReport(before)).toEqual(actual);expect(peelMessageCenterReportIfPresent(actual)).toEqual(before);expect(peelMessageCenterReportIfPresent(before)).toEqual(before);
  expect(sha(pretty(reverseReviewedRouteTailReport(actual)))).toBe('1ac108158879d83daae4f0d5a70e137db210e23a33040f10a577dada2419bff0');
  for(const row of actual.backend.rootRouteSources)expect(sha(datedReportSource(row.file).replace(/\r\n?/gu,'\n')),row.file).toBe(row.sha256);
 },90_000);
 it.each([controllerFile,serviceFile])('rejects noncanonical PC successor inputs before dated projection %s',file=>{
  const physical=raw(file),dated=projectMessageCenterPcPredecessor(file,physical),text=decodeMembershipAuditBytes(physical);
  expect(decodeMembershipAuditBytes(dated)).toBe(read(file));expect(sha(text)).not.toBe(sha(read(file)));
  const wrongFirst=text.startsWith('a')?'b':'a';
  for(const changed of [dated,Buffer.from(' '+text),Buffer.from(text+'\n'),Buffer.from(text.replaceAll('\n','\r\n')),Buffer.from(wrongFirst+text.slice(1))])
   expect(()=>projectMessageCenterPcPredecessor(file,changed)).toThrow('Membership continuity complete current source differs');
  expect(isMessageCenterPcSuccessorSource(file+'.other')).toBe(false);
  expect(()=>projectMessageCenterPcPredecessor(file+'.other',physical)).toThrow('Message center PC successor source absent');
 });
 for(const file of[routeFile,controllerFile])it.each(['extra','crlf','same-size','missing-line']as const)('rejects unknown whole source '+file+' %s',kind=>{
  const actual=read(file),changed=kind==='extra'?actual+'//unknown\n':kind==='crlf'?actual.replaceAll('\n','\r\n'):kind==='same-size'?actual.replace('a','z'):actual.replace(/^import[^\n]*\n/mu,'');
  expect(changed).not.toBe(actual);expect(peelMessageCenterSourceIfPresent(file,changed)).toBe(changed);expect(()=>reverseMessageCenterSource(file,changed)).toThrow();expect(()=>assertMessageCenterCurrentSource(file,changed)).toThrow();
 });
 it.each(['hash','bytes','blob','line','edit','duplicate','extra-source','report-path','report-source','report-count']as const)('rejects forged sealed inventory %s',kind=>{
  const bad=structuredClone(p);if(kind==='hash')bad.sources[0]!.after_sha256='0'.repeat(64);if(kind==='bytes')bad.sources[0]!.after_bytes++;if(kind==='blob')bad.sources[0]!.after_git_blob_sha1='0'.repeat(40);if(kind==='line')bad.sources[0]!.edits[0]!.after_line++;if(kind==='edit')bad.sources[0]!.edits[0]!.after_source+=' ';if(kind==='duplicate')bad.sources[0]!.edits.push(structuredClone(bad.sources[0]!.edits[0]!));if(kind==='extra-source')bad.sources.push(structuredClone(bad.sources[0]!));if(kind==='report-path')bad.api_report.path=['backend'];if(kind==='report-source')bad.api_report.after='0'.repeat(64);if(kind==='report-count')bad.api_report.counts.callSites++;
  // Obtain and independently identify a good report/source BEFORE the
  // expected-throw closures; an unrelated builder/read failure is not proof.
  const source=read(routeFile),actual=datedReport();
  expect(sha(source)).toBe(p.sources[0]!.after_sha256);expect(sha(pretty(actual))).toBe(p.api_report.after_sha256);
  expect(()=>peelMessageCenterSourceIfPresent(routeFile,source,bad)).toThrow('Message center exact source/report/harness inventory differs');
  expect(()=>peelMessageCenterReportIfPresent(actual,bad)).toThrow('Message center exact source/report/harness inventory differs');
 });
 it.each(['count','path','handler','source','line','extra','missing','order','methodology']as const)('refuses unrelated complete report drift %s',kind=>{
  const mutate=(changed:Report)=>{if(kind==='count')changed.counts.callSites++;if(kind==='path')changed.calls[0]!.path+='/unknown';if(kind==='handler')changed.backend.registeredRoutes[0]!.handler='Unknown.handler';if(kind==='source')changed.frontendSources[0]!.sha256='0'.repeat(64);if(kind==='line')changed.calls[0]!.line++;if(kind==='extra')Object.assign(changed,{unreviewed:true});if(kind==='missing')changed.calls.pop();if(kind==='order')changed.calls.reverse();if(kind==='methodology')changed.methodology.scope+='unknown';};
  const live=buildMembershipAuditHistory().live;mutate(live);expect(()=>verifyWorkHistoryAdminReport(Buffer.from(pretty(live)))).toThrow();
  const changed=datedReport();mutate(changed);
  expect(peelMessageCenterReportIfPresent(changed)).toEqual(changed);expect(()=>reverseMessageCenterReport(changed)).toThrow();expect(()=>reverseReviewedRouteTailReport(changed)).toThrow();
 });
});
