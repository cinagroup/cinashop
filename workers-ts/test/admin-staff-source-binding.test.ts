import {projectAdminReadLegacyEntryHistoricalInput} from './helpers/adminReadLegacyEntryHistoricalInput';
import {projectLegacyBrowserEntryHistoricalInput} from './helpers/legacyBrowserEntryHistoricalInput';
import {restoreD303AdminPickupFeatureGateSignRecordsEntryAdminReport} from './helpers/adminPickupFeatureGateSignRecordsEntryAdminAudit';
import {restoreD309AdminReadLegacyEntryAdminReport} from './helpers/adminReadLegacyEntryAdminAudit';
import {restoreD313LegacyBrowserEntryAdminReport as restoreLegacyBrowserEntryAdminReport} from './helpers/legacyBrowserEntryAdminAudit';
import { projectAdminProductShippingTemplateReport, projectAdminLegacyOperationsPredecessor } from './helpers/adminProductShippingTemplateAdminAudit';
import {restoreD302AdminRefundReasonPointsLedgerEntryAdminReport} from './helpers/adminRefundReasonPointsLedgerEntryAdminAudit';
import {restoreD301AdminGeographicPaidMembershipRightsEntryAdminReport} from './helpers/adminGeographicPaidMembershipRightsEntryAdminAudit';
import {createHash} from 'node:crypto';
import {lstatSync,readFileSync as readNativeFileSync,realpathSync} from 'node:fs';
import {readDeliveryPredecessor as readFileSync} from './helpers/wechatAppAuthorSourceBinding';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {buildDeliveryPredecessorApiAuditReport as buildAdminFrontendApiAuditReport} from './helpers/wechatAppAuthorSourceBinding';
import {staffSourceBinding as proof,wechatAppAuthorSourceBinding,readWechatAppAuthorPredecessor,reverseStaffSource,readStaffPredecessor,readStorePredecessor,storeSourceBinding,reverseStoreSource,buildStaffPredecessorApiAuditReport} from './helpers/wechatAppAuthorSourceBinding';
import {readCheckpointAcceptedAuthorView,projectAcceptedCheckpointReport} from './helpers/migrationMergeSourceBinding';
import {STAFF_WRITEOFF_OBSERVED_FILE,staffWriteoffObservedSourceBinding,reverseStaffWriteoffObservedSource} from './helpers/staffWriteoffObservedSourceBinding';
import {adminStoreLocalFrozenEvidence,isAdminStoreLocalFrozenEvidence,readAdminStoreLocalFrozenEvidence} from './helpers/adminStoreLocalFrozenEvidence';
import {buildMembershipAuditHistory} from './helpers/membershipLiveAuditHistory';
import {membershipLiveAuditProof,decodeMembershipAuditBytes} from './helpers/membershipAuditReaderSourceBinding';
import {membershipContractSourceContinuity} from './helpers/membershipContractSourceContinuity';
import {verifyWorkHistoryAdminReport} from './helpers/workHistoryAdminAudit';
import {restoreSearchDiscoveryAdminReport,restoreSearchDiscoveryAdminInput} from './helpers/searchDiscoveryAdminAudit';
import { restoreAdminFormSettingsLogoutAdminInput, restoreD291AdminFormSettingsLogoutAdminReport } from './helpers/adminFormSettingsLogoutAdminAudit';
import { restoreD292AdminCmsUserReadAdminReport } from './helpers/adminCmsUserReadAdminAudit';
import { restoreD293AdminDecorativeOrderNoticeAdminReport } from './helpers/adminDecorativeOrderNoticeAdminAudit';
import { restoreD294AdminShippingWalletBillAdminReport } from './helpers/adminShippingWalletBillAdminAudit';
import { restoreD295AdminIntegralDiscountGrowthRecordsAdminReport } from './helpers/adminIntegralDiscountGrowthRecordsAdminAudit';
import { restoreD296AdminSeckillWechatMemberClauseAdminReport } from './helpers/adminSeckillWechatMemberClauseAdminAudit';
import { restoreD297AdminSpeechcraftWechatCategoryAgentExplanationAdminReport } from './helpers/adminSpeechcraftWechatCategoryAgentExplanationAdminAudit';
import { restoreD298AdminCombinationBargainAgreementIndexAdminReport } from './helpers/adminCombinationBargainAgreementIndexAdminAudit';
import { restoreD299AdminIntegralCouponLegalContentAdminReport } from './helpers/adminIntegralCouponLegalContentAdminAudit';
import { restoreD300AdminPaidMembershipSpendingEntryAdminReport } from './helpers/adminPaidMembershipSpendingEntryAdminAudit';
import { projectAdminDecorativeOrderNoticeHistoricalInput } from './helpers/adminDecorativeOrderNoticeHistoricalInput';
import { projectD292AdminCmsUserReadHistoricalInput } from './helpers/adminCmsUserReadHistoricalInput';
import {STAFF_FIELDS,newStaffValues,staffAction,staffCanonical,staffReceipt,type StaffAction} from '../../view/common/staffAuthor';

const root=resolve(import.meta.dirname,'../..');
const read=(file:string)=>readFileSync(resolve(root,file),'utf8');
const sha=(value:string|Uint8Array)=>createHash('sha256').update(value).digest('hex');
const blob=(value:string)=>createHash('sha1').update(`blob ${Buffer.byteLength(value)}\0`).update(value).digest('hex');
const image=(value:string)=>({bytes:Buffer.byteLength(value),sha256:sha(value),gitBlobSha1:blob(value)});
const pretty=(value:unknown)=>JSON.stringify(value,null,2)+'\n';
function frozenEvidence(file:string,hash:string):Buffer{
 const logical=resolve(root,file);
 if(!isAdminStoreLocalFrozenEvidence(file))return readFileSync(logical);
 // Same 150 sealed D278 log origins, no new allowlist or copied content.
 // Never replace an altered present logical member with its canonical origin.
 let stat:ReturnType<typeof lstatSync>;
 try{stat=lstatSync(logical);}catch(error){if((error as {code?:string}).code!=='ENOENT')throw error;return readAdminStoreLocalFrozenEvidence(file,hash);}
 if(!stat.isFile()||stat.isSymbolicLink()||realpathSync(logical)!==logical)throw Error('Staff logical frozen-evidence member is not a regular file');
 const bytes=readNativeFileSync(logical),member=adminStoreLocalFrozenEvidence.members.find(row=>row.file===file)!;
 if(hash!==member.sha256||bytes.byteLength!==member.bytes||sha(bytes)!==hash)throw Error('Staff logical frozen-evidence member bytes differ');
 return bytes;
}
const stripImports=(value:string)=>value.replace(/^import[\s\S]*?;\n/gmu,'');
function php(file:string){const row=proof.PHP_sources.find(r=>r.file===file);if(!row)throw Error('Missing complete fixed PHP original: '+file);return row.raw_utf8;}

// These checks supplement real restricted SQL/Hono, installed Vue/native-host,
// built-browser and independent PG16 execution; source assertions are not those
// runtime receipts and do not establish deployment or a real map interaction.
describe('pickup-staff complete author exact source increment and immutable accepted predecessors',()=>{
 for(const row of proof.sources){
  it('pins the complete current image and exact full predecessor '+row.file,()=>{
   const actual=read(row.file);expect(sha(actual)).toBe(row.after_sha256);
   expect(sha(reverseStaffSource(row.file,actual))).toBe(row.before_sha256);
   expect(sha(readStaffPredecessor(resolve(root,row.file)))).toBe(row.before_sha256);
  });
  it('rejects changed bytes and a forged generalized inverse '+row.file,()=>{
   const actual=read(row.file);for(const bad of [actual.slice(1),actual+'\n// unreviewed\n',actual+actual])expect(()=>reverseStaffSource(row.file,bad)).toThrow();
   for(const key of ['before_sha256','after_sha256'] as const){const forged=structuredClone(proof);forged.sources.find(r=>r.file===row.file)![key]='0'.repeat(64);expect(()=>reverseStaffSource(row.file,actual,forged)).toThrow();}
   for(const key of ['before_line','after_line'] as const){const forged=structuredClone(proof);forged.sources.find(r=>r.file===row.file)!.edits[0]![key]=2;expect(()=>reverseStaffSource(row.file,actual,forged)).toThrow();}
   const forged=structuredClone(proof);forged.sources.find(r=>r.file===row.file)!.edits.push({...row.edits[0]!});expect(()=>reverseStaffSource(row.file,actual,forged)).toThrow();
  });
  if(row.file.startsWith('workers-ts/test/')&&row.file.endsWith('.test.ts'))it('retains every prior assertion and negative fixture '+row.file,()=>{
   expect(stripImports(row.edits[0]!.after_source)).toBe(stripImports(row.edits[0]!.before_source));
  });
 }
 for(const row of proof.full_additions)it('pins the complete new file '+row.file,()=>{const raw=readFileSync(resolve(root,row.file));expect(raw.byteLength).toBe(row.bytes);expect(sha(raw)).toBe(row.sha256);});
 for(const row of proof.PHP_sources)it('pins the complete fixed PHP source '+row.file,()=>{
  expect(proof.PHP_ref).toBe('8ed2a5b139f9170dd11b0dff91803f2fd59e40a5');expect(sha(row.raw_utf8)).toBe(row.sha256);expect(new TextEncoder().encode(row.raw_utf8).byteLength).toBe(row.bytes);
 });
 const frozen=Object.entries(proof.frozen_predecessor_evidence);
 for(let start=0;start<frozen.length;start+=64)it(`preserves every accepted dated proof, helper and document ${start+1}..${Math.min(start+64,frozen.length)}`,()=>{
  for(const[file,hash]of frozen.slice(start,start+64))expect(sha(frozenEvidence(file,hash)),file).toBe(hash);
 });
 it('binds the exact physical writeoff successor and old observed image without altering current behavior',()=>{
  const file=STAFF_WRITEOFF_OBSERVED_FILE,row=staffWriteoffObservedSourceBinding.source;
  const physical=decodeMembershipAuditBytes(readNativeFileSync(resolve(root,file))),checkpoint=readCheckpointAcceptedAuthorView(resolve(root,file),'utf8'),actual=read(file);
  expect(image(physical)).toEqual(row.current);expect(image(checkpoint)).toEqual(row.current);expect(image(actual)).toEqual(row.current);
  const previous=reverseStaffWriteoffObservedSource(file,actual);
  expect(row.inverseEdits).toHaveLength(16);expect(image(previous)).toEqual(row.predecessor);expect(sha(previous)).toBe(proof.observed_unchanged[file]);
  const first=actual.startsWith('a')?'b':'a';
  for(const changed of [previous,actual.slice(1),' '+actual,actual+'\n',first+actual.slice(1),actual.replaceAll('\n','\r\n')])
   expect(()=>reverseStaffWriteoffObservedSource(file,changed)).toThrow('Staff writeoff observed-source complete current bytes differ');
  expect(()=>reverseStaffWriteoffObservedSource(file+'.other',actual)).toThrow('Staff writeoff observed-source path differs');
  for(const kind of ['path','head','hash','origin','output','position','removed bytes','restored bytes','duplicate','reordered'] as const){
   const forged=structuredClone(staffWriteoffObservedSourceBinding),selected=forged.source;
   if(kind==='path')selected.file+='.other';if(kind==='head')forged.baselineHead='0'.repeat(40);
   if(kind==='hash')selected.current.sha256='0'.repeat(64);if(kind==='origin')selected.currentOrigin.commit='0'.repeat(40);
   if(kind==='output')selected.predecessor.sha256='0'.repeat(64);if(kind==='position')selected.inverseEdits[0]!.start++;
   if(kind==='removed bytes')selected.inverseEdits[0]!.removeSha256='0'.repeat(64);if(kind==='restored bytes')selected.inverseEdits[0]!.restoreUtf8+=' ';
   if(kind==='duplicate')selected.inverseEdits.push(structuredClone(selected.inverseEdits[0]!));if(kind==='reordered')selected.inverseEdits.reverse();
   expect(()=>reverseStaffWriteoffObservedSource(file,actual,forged)).toThrow('Staff writeoff observed-source complete proof differs');
  }
 });
 it('reuses only the 150 exact D278 local frozen log origins and rejects unrelated evidence paths',()=>{
  expect(frozen).toHaveLength(1709);expect(adminStoreLocalFrozenEvidence.members).toHaveLength(150);
  for(const member of adminStoreLocalFrozenEvidence.members){
   expect(proof.frozen_predecessor_evidence[member.file],member.file).toBe(member.sha256);
   const bytes=frozenEvidence(member.file,member.sha256);expect([bytes.byteLength,sha(bytes)],member.file).toEqual([member.bytes,member.sha256]);
  }
  const member=adminStoreLocalFrozenEvidence.members[0]!;
  expect(isAdminStoreLocalFrozenEvidence(member.file+'.other')).toBe(false);
  for(const name of ['../'+member.file,member.file+'.other'])expect(()=>readAdminStoreLocalFrozenEvidence(name,member.sha256)).toThrow('member absent or digest differs');
  expect(()=>readAdminStoreLocalFrozenEvidence(member.file,'0'.repeat(64))).toThrow('member absent or digest differs');
  const forged=structuredClone(adminStoreLocalFrozenEvidence);forged.canonicalRoot='/tmp';
  expect(()=>readAdminStoreLocalFrozenEvidence(member.file,member.sha256,forged)).toThrow('Admin Store frozen-evidence inventory differs');
 });
 it('preserves the direct checkpoint App read port for this later-modified Staff harness',()=>{
  const file='workers-ts/test/admin-staff-source-binding.test.ts',row=wechatAppAuthorSourceBinding.sources.find(item=>item.file===file)!;
  const actual=readCheckpointAcceptedAuthorView(resolve(root,file),'utf8');
  expect(sha(actual)).toBe('d41343668c353bb2fbe2a52d329468794d622ae272614b05944c2440821c2779');expect(sha(actual)).toBe(row.after_sha256);
  expect(sha(readWechatAppAuthorPredecessor(resolve(root,file),'utf8'))).toBe(row.before_sha256);
 });
 it('retains mature staff consumers, order execution, user credentials, assets and the original privilege plan',()=>{
  for(const[file,hash]of Object.entries(proof.observed_unchanged)){
   const actual=file===STAFF_WRITEOFF_OBSERVED_FILE?reverseStaffWriteoffObservedSource(file,read(file)):readFileSync(resolve(root,file));
   expect(sha(actual),file).toBe(hash);
  }
  for(const file of ['workers-ts/src/services/store/StoreOperationsService.ts','workers-ts/src/services/store/StoreManagerScope.ts','workers-ts/src/services/order/CheckoutPickupPolicy.ts',
   'workers-ts/src/services/order/StoreOrderWriteoffService.ts','workers-ts/src/services/system/AttachmentService.ts','workers-ts/src/migrations/runtimeBusinessPrivilegePlan.ts',
   'view/admin-ts/src/utils/auth.ts','view/admin-ts/src/utils/request.ts','view/admin-ts/src/stores/auth.ts'])expect(Object.hasOwn(proof.observed_unchanged,file),file).toBe(true);
 });
 it('composes Staff before the immutable Store layer and preserves all25 import-only old source suites',()=>{
  const ports=proof.sources.filter(row=>row.file.startsWith('workers-ts/test/')&&row.file.endsWith('.test.ts'));expect(ports).toHaveLength(25);
  expect(ports.some(r=>r.file==='workers-ts/test/admin-store-source-binding.test.ts')).toBe(true);
  for(const file of ['workers-ts/src/routes/adminapi.ts','workers-ts/src/routes/v1/index.ts','workers-ts/src/controllers/api/v1/AdminStoreController.ts']){
   const before=reverseStaffSource(file,read(file));expect(readStaffPredecessor(resolve(root,file),'utf8')).toBe(before);expect(readStorePredecessor(resolve(root,file),'utf8')).toBe(reverseStoreSource(file,before));
  }
  expect(proof.full_additions.some(r=>r.file==='workers-ts/test/helpers/staffSourceBinding.ts')).toBe(false);expect(sha(proof.previous_report.raw_utf8)).toBe(storeSourceBinding.current_report.sha256);
 });
 it('rejects generalized reversal of unrelated files and never rewrites accepted Store evidence',()=>{
  const raw='unrelated /merchant/store_staff/author source';expect(reverseStaffSource('not/owned.ts',raw)).toBe(raw);
  expect(proof.sources.some(r=>r.file==='workers-ts/test/helpers/storeSourceBinding.ts')).toBe(false);expect(proof.sources.some(r=>r.file==='workers-ts/audit/store-author-source-binding-20261026.json')).toBe(false);
 });
 it('rebuilds actual748 calls/786 variants while retaining every old741/779 object and adding exactly seven wrappers',()=>{
  const history=buildMembershipAuditHistory(),live=projectAdminProductShippingTemplateReport(history.live),inputs=membershipContractSourceContinuity.report.inputFiles;
  expect(inputs).toHaveLength(329);expect(new Set([...inputs,...membershipLiveAuditProof.sourceChanges].map(row=>row.file)).size).toBe(344);
  expect([sha(pretty(live)),Buffer.byteLength(pretty(live))]).toEqual(['a794ed160972ce9f6549e551bfcf33f32e543693e51f2af223b734a4a7c48588',787227]);
  const d311Report=restoreLegacyBrowserEntryAdminReport(Buffer.from(pretty(live)));
  expect([sha(d311Report),d311Report.byteLength]).toEqual(['cccace6aacce89ce52bfb59a9554ea5146960d760efa9a0b2adcdfb346150de1',786753]);
  expect(JSON.parse(decodeMembershipAuditBytes(d311Report)).backend.registeredRoutes).toHaveLength(2106);
  const d308Report=restoreD309AdminReadLegacyEntryAdminReport(d311Report);
  expect([sha(d308Report),d308Report.byteLength]).toEqual(['5e849fa045de96e6d7f613287129ba67da71f45af1de8832821a019fa7a67a4a',786285]);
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
  expect([sha(d299Report),d299Report.byteLength]).toEqual(['ce2f89bcfe64d015d35c735f24b378312e81003d7c7c1ae174f51648006f1b20',784782]);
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
  expect((JSON.parse(decodeMembershipAuditBytes(d291Report)) as typeof live).backend.registeredRoutes).toHaveLength(2061);
  const d290Report=restoreD291AdminFormSettingsLogoutAdminReport(d291Report);
  expect([createHash('sha256').update(d290Report).digest('hex'),d290Report.byteLength]).toEqual(['5bc576f3efcbf167f1347a8d0fe6f1b4f326a7d09770f6489ea3d1ff1369e879',776324]);
  const d290Live=JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(d290Report)) as typeof live;
  expect(d290Live.backend.registeredRoutes).toHaveLength(2058);
  expect(live.backend.registeredRoutes).toHaveLength(2108);
  const predecessorReport=restoreSearchDiscoveryAdminReport(d290Report);
  expect([createHash('sha256').update(predecessorReport).digest('hex'),predecessorReport.byteLength]).toEqual(['d2eddc222c619478d4ee45cc0d6db907410c00e43eb2bc21b9b475529f75aefa',776324]);
  const routeFile='workers-ts/src/routes/v1/index.ts',routePhysical=readNativeFileSync(resolve(root,routeFile));
  const routeD313=Buffer.from(projectAdminLegacyOperationsPredecessor(routeFile,decodeMembershipAuditBytes(routePhysical)));
  expect([sha(routeD313),routeD313.byteLength]).toEqual(['94c1665b683c71031bb557f2ccf4cdb5afd2919c8b04fdb8746782d5ab0f7dc3',201356]);
  const d311Route=Buffer.from(projectLegacyBrowserEntryHistoricalInput(routeFile,decodeMembershipAuditBytes(routePhysical)),'utf8');
  expect([sha(d311Route),d311Route.byteLength]).toEqual(['48d10276c40020c0fa599b6d8e97ae862afb9e1b10b75d294e403aa3c3b79889',201205]);
  const d308Route=Buffer.from(projectAdminReadLegacyEntryHistoricalInput(routeFile,decodeMembershipAuditBytes(routePhysical)),'utf8');
  expect([sha(d308Route),d308Route.byteLength]).toEqual(['7ea91458615ec8fb1eaed0eb4636bab3e009d95010997280e7814ee0c099ec19',201058]);
  const d292Route=Buffer.from(projectAdminDecorativeOrderNoticeHistoricalInput(routeFile,decodeMembershipAuditBytes(routePhysical)),'utf8');
  expect([sha(d292Route),d292Route.byteLength]).toEqual(['5c6d8d6afab43012b813604db148838414c67232f05792daf2247e2649f77bd5',200760]);
  const route=Buffer.from(projectD292AdminCmsUserReadHistoricalInput(routeFile,decodeMembershipAuditBytes(d292Route)),'utf8');
  expect(restoreAdminFormSettingsLogoutAdminInput(routeFile,routePhysical)).toEqual(route);
  const priorRoute=restoreSearchDiscoveryAdminInput(routeFile,route);
  for(const altered of [d292Route,routePhysical.subarray(1),Buffer.concat([routePhysical,Buffer.from(' ')])])
   expect(()=>projectAdminDecorativeOrderNoticeHistoricalInput(routeFile,decodeMembershipAuditBytes(altered))).toThrow('complete current source differs');
  for(const altered of [route,d292Route.subarray(1),Buffer.concat([d292Route,Buffer.from(' ')])])
   expect(()=>projectD292AdminCmsUserReadHistoricalInput(routeFile,decodeMembershipAuditBytes(altered))).toThrow('complete current source differs');
  expect([sha(route),route.byteLength]).toEqual(['32eb1e8edb2e831c02007634cbaee070bf4cc6eb04cd4c7c15f895daacc4e390',200487]);
  expect([sha(priorRoute),priorRoute.byteLength]).toEqual(['1a8b67e4f9cbce8ce384635daab6e5e109b20168be22eaddb45f710917e35be9',200471]);
  expect(live.backend.rootRouteSources[2]).toEqual({file:routeFile,sha256:sha(routeD313)});
  expect(d292Live.backend.rootRouteSources[2]).toEqual({file:routeFile,sha256:sha(d292Route)});
  expect((JSON.parse(decodeMembershipAuditBytes(d291Report)) as typeof live).backend.rootRouteSources[2]).toEqual({file:routeFile,sha256:sha(route)});
  const only=structuredClone(d290Live);only.backend.rootRouteSources[2]!.sha256=sha(priorRoute);
  expect(Buffer.from(pretty(only))).toEqual(predecessorReport);
  for(const altered of [priorRoute,route.subarray(1),Buffer.concat([route,Buffer.from(' ')]),Buffer.from(decodeMembershipAuditBytes(route).replace('readOnly: true','readOnly:false'))]){
   expect(sha(altered)).not.toBe(sha(route));expect(()=>restoreSearchDiscoveryAdminInput(routeFile,altered)).toThrow('complete current source differs');
  }
  expect(restoreSearchDiscoveryAdminInput('unrelated.ts',route)).toBe(route);
  const currentReport=d290Report,alteredReport=structuredClone(d290Live);alteredReport.backend.rootRouteSources[2]!.sha256='0'.repeat(64);
  for(const altered of [predecessorReport,currentReport.subarray(1),Buffer.concat([currentReport,Buffer.from(' ')]),Buffer.from(pretty(alteredReport))]){
   expect(sha(altered)).not.toBe(sha(currentReport));expect(()=>restoreSearchDiscoveryAdminReport(altered)).toThrow('complete current source differs');
  }
  expect(live.counts).toEqual({callSites:831,pathVariants:869,registered:869,executable:869,controlledUnavailable:0,unregistered:0,unresolved:0});
  for(const row of [{file:history.live.backend.file,sha256:history.live.backend.sha256},...history.live.backend.rootRouteSources,...history.live.frontendSources])
   expect(sha(decodeMembershipAuditBytes(readNativeFileSync(resolve(root,row.file))).replace(/\r\n?/gu,'\n')),row.file).toBe(row.sha256);
  expect(sha(pretty(history.dated))).toBe(membershipContractSourceContinuity.report.current.sha256);
  expect(sha(pretty(history.historical))).toBe(membershipContractSourceContinuity.report.historical.sha256);
  const app=projectAcceptedCheckpointReport(history.historical);
  expect(sha(pretty(app))).toBe('a4793dc65c2eb4b66616d9a0b392c9c7d218f86355cac09b071816d8695b156e');
  const changed=structuredClone(history.live);changed.counts.registered++;expect(()=>verifyWorkHistoryAdminReport(Buffer.from(pretty(changed)))).toThrow();
  const current=buildAdminFrontendApiAuditReport(),before=buildStaffPredecessorApiAuditReport(),raw=read(proof.current_report.file);
  expect(JSON.stringify(current,null,2)+'\n').toBe(raw);expect(sha(raw)).toBe(proof.current_report.sha256);
  expect(before.counts).toEqual({callSites:741,pathVariants:779,registered:779,executable:779,controlledUnavailable:0,unregistered:0,unresolved:0});
  expect(current.counts).toEqual({callSites:748,pathVariants:786,registered:786,executable:786,controlledUnavailable:0,unregistered:0,unresolved:0});
  expect(proof.retired_api_calls).toEqual([]);for(const call of before.calls)expect(current.calls).toContainEqual(call);
  expect(current.calls.filter(c=>c.source==='view/admin-ts/src/api/staffAuthor.ts').map(c=>[c.method,c.path])).toEqual([
   ['GET','/merchant/store_staff/author/catalog'],['POST','/merchant/store_staff/author/commit'],['GET','/merchant/store_staff/author/receipt/:param'],['POST','/merchant/store_staff/author/resolve'],
   ['GET','/merchant/store_staff/author/attachment-categories'],['GET','/merchant/store_staff/author/attachment-options'],['GET','/merchant/store_staff/author/users']]);
 },90_000);
 it('pins the actual PHP clerk route and six active controls with hidden uid/avatar instead of separate manager credentials',()=>{
  const routes=php('view/admin/src/router/modules/setting.js'),service=php('app/services/store/SystemStoreStaffServices.php');
  expect(routes).toContain('merchant/system_store_staff/index');expect(routes).toContain('@/pages/setting/clerkList/index');
  const start=service.indexOf('    public function createStaffForm('),end=service.indexOf('    public function createForm(',start),form=service.slice(start,end);
  expect(start).toBeGreaterThanOrEqual(0);for(const field of ['image','uid','avatar','store_id','staff_name','phone','verify_status','status'])expect(form).toContain(`'${field}'`);
  expect(form).not.toContain("'password'");expect(form).not.toContain("'is_admin'");expect(form).toContain('商城用户');expect(form).toContain('更换头像');
 });
 it('keeps seven raw stored fields and an explicit selection with no avatar preview or metadata in the payload',()=>{
  expect(STAFF_FIELDS).toEqual(['uid','avatar','store_id','staff_name','phone','verify_status','status']);
  expect(newStaffValues()).toEqual({uid:0,avatar:'',store_id:0,staff_name:'',phone:'',verify_status:1,status:1,user_selection:''});
  const v={...newStaffValues(),uid:11,store_id:20,avatar:'http://legacy.example/avatar.png',verify_status:7,user_selection:'c'.repeat(64)};
  const a:StaffAction={operation_id:'40000000-0000-4000-8000-000000000001',actor_id:1,operation:'create',target_id:0,revision:'a'.repeat(64),payload:v,payload_hash:'b'.repeat(64)};
  expect(staffAction(a,1)).toEqual(a);expect(()=>staffAction({...a,payload:{...v,preview:'/api/assets/1?signature=bad'}},1)).toThrow();
 });
 it('binds the exact domain and original request to a canonical seven-value action',()=>{
  const a:StaffAction={operation_id:'40000000-0000-4000-8000-000000000001',actor_id:1,operation:'update',target_id:20,revision:'a'.repeat(64),payload:{...newStaffValues(),uid:11,store_id:20},payload_hash:'b'.repeat(64)};
  expect(staffCanonical(a)).toEqual({domain:'staff-author-v1',actor_id:1,operation_id:a.operation_id,operation:'update',target_id:20,revision:a.revision,payload:a.payload});
 });
 it('rejects foreign owner, unknown operation, target and unexpected action fields',()=>{
  const a:StaffAction={operation_id:'40000000-0000-4000-8000-000000000001',actor_id:1,operation:'status',target_id:20,revision:'a'.repeat(64),payload:{status:0},payload_hash:'b'.repeat(64)};
  for(const value of [{...a,actor_id:2},{...a,operation:'restore'},{...a,target_id:0},{...a,extra:1}])expect(()=>staffAction(value,1)).toThrow();
 });
 it('accepts only operation-consistent committed receipts before declaring a successful write',()=>{
  const a:StaffAction={operation_id:'40000000-0000-4000-8000-000000000001',actor_id:1,operation:'update',target_id:20,revision:'a'.repeat(64),payload:{...newStaffValues(),uid:11,store_id:20},payload_hash:'b'.repeat(64)}, {payload:_,...meta}=a;
  const result={id:20,created:0,updated:1,count:1,revision:'c'.repeat(64)};expect(staffReceipt({...meta,state:'committed',result},a).state).toBe('committed');
  for(const patch of [{id:21},{created:1},{updated:0}])expect(()=>staffReceipt({...meta,state:'committed',result:{...result,...patch}},a)).toThrow();
 });
 it('distinguishes exact not_applied sealing from unknown or contradictory state',()=>{
  const a:StaffAction={operation_id:'40000000-0000-4000-8000-000000000001',actor_id:1,operation:'delete',target_id:20,revision:'a'.repeat(64),payload:{},payload_hash:'b'.repeat(64)}, {payload:_,...meta}=a;
  const result={id:20,created:0,updated:0,count:0,revision:a.revision};expect(staffReceipt({...meta,state:'not_applied',result},a).state).toBe('not_applied');
  for(const state of ['queued','unknown',''])expect(()=>staffReceipt({...meta,state,result},a)).toThrow();expect(()=>staffReceipt({...meta,state:'not_applied',result:{...result,revision:'c'.repeat(64)}},a)).toThrow();
 });
 it('records live authority and original UUID-before-version owner recovery boundaries',()=>{
  expect(proof.boundaries.authority).toContain('store.manage');expect(proof.boundaries.recovery).toContain('UUID before');expect(proof.boundaries.recovery).toContain('unknown');
  const service=read('workers-ts/src/services/admin/AdminStaffAuthorService.ts');expect(service.indexOf('await this.prior(tx,a)')).toBeLessThan(service.indexOf('a.revision!==before.revision'));
 });
 it('records old consumer compatible lock order without broadening runtime business DML',()=>{
  expect(proof.boundaries.concurrency).toContain('8214001,0');expect(proof.boundaries.concurrency).toContain('731745,1');expect(proof.boundaries.concurrency).toContain('ACCESS EXCLUSIVE NOWAIT');
  expect(proof.boundaries.database).toContain('Admin SELECT/INSERT');
 });
 it('records selected-user row locks and the complete source stamp as evidence rather than authorization',()=>{
  expect(proof.boundaries.selection).toContain('FOR SHARE NOWAIT');expect(proof.boundaries.selection).toContain('xmin');expect(proof.boundaries.selection).toContain('not an authorization token');
  const service=read('workers-ts/src/services/admin/AdminStaffSupportService.ts');expect(service).toContain("domain: 'staff-user-selection-v1'");
 });
 it('records full hidden metadata preservation and explicit raw user256/staff255 handling',()=>{
  expect(proof.boundaries.values).toContain('seven');expect(proof.boundaries.values).toContain('256');expect(proof.boundaries.values).toContain('255');
  expect(proof.boundaries.readback).toContain('full');expect(proof.boundaries.readback).toContain('credential');
 });
 it('records one staff avatar slot with independent platform versus exact current user media ownership',()=>{
  expect(proof.boundaries.assets).toContain('type3');expect(proof.boundaries.assets).toContain('exact');expect(proof.boundaries.assets).toContain('no entity decoding');
  expect(STAFF_FIELDS.filter(field=>field==='avatar')).toHaveLength(1);
 });
 it('records privacy-minimal read-only users and explicit complete SQL pagination instead of a5000-page cap',()=>{
  expect(proof.boundaries.support).toContain('2147483647');expect(proof.boundaries.support).toContain('count/list');expect(proof.boundaries.support).toContain('nickname');expect(proof.boundaries.support).toContain('no phone/account');
 });
 it('records legacy image-object normalization without replaying the original hidden-uid authorization bug',()=>{
  const controller=php('app/controller/admin/v1/merchant/SystemStoreStaff.php');expect(controller).toContain("$data['uid'] = $data['image']['uid']");
  expect(proof.boundaries.legacy).toContain('store_id=0');expect(proof.boundaries.legacy).toContain('conflict');expect(proof.boundaries.legacy).toContain('live');
 });
 it('records actual old consumer native contention and independent addon commissioning as separate runtime evidence',()=>{
  expect(proof.full_additions.some(row=>row.file==='workers-ts/test/admin-staff-native.test.ts')).toBe(true);
  expect(proof.boundaries.native).toContain('independent LOGIN');expect(proof.boundaries.native).toContain('real');expect(proof.boundaries.native).toContain('not deployment');
 });
 it('records loop-local cacheHandlers callbacks, owner journals and explicit whole-source capacity',()=>{
  expect(proof.boundaries.frontend).toContain('cacheHandlers:true');expect(proof.boundaries.frontend).toContain('per-owner UUID');expect(proof.boundaries.frontend).toContain('can_create');
  expect(proof.boundaries.frontend).toContain('raw');
 });
 it('does not claim source evidence as GUI, provider, database deployment or full migration acceptance',()=>{
  expect(proof.boundaries.evidence).toContain('source-only');expect(proof.boundaries.evidence).toContain('not acceptance');expect(proof.boundaries.evidence).toContain('25');
  expect(proof.boundaries.scope).toContain('No delivery');
 });
});
