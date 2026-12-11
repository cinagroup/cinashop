import {restoreD303AdminPickupFeatureGateSignRecordsEntryAdminReport} from './helpers/adminPickupFeatureGateSignRecordsEntryAdminAudit';
import {restoreD309AdminReadLegacyEntryAdminReport} from './helpers/adminReadLegacyEntryAdminAudit';
import {restoreD313LegacyBrowserEntryAdminReport as restoreLegacyBrowserEntryAdminReport} from './helpers/legacyBrowserEntryAdminAudit';
import { projectAdminProductShippingTemplateReport } from './helpers/adminProductShippingTemplateAdminAudit';
import {restoreD302AdminRefundReasonPointsLedgerEntryAdminReport} from './helpers/adminRefundReasonPointsLedgerEntryAdminAudit';
import {restoreD301AdminGeographicPaidMembershipRightsEntryAdminReport} from './helpers/adminGeographicPaidMembershipRightsEntryAdminAudit';
import {createHash} from 'node:crypto';
import {lstatSync,readFileSync as readNativeFileSync,realpathSync} from 'node:fs';
import {readStaffPredecessor as readFileSync} from './helpers/wechatAppAuthorSourceBinding';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {buildStaffPredecessorApiAuditReport as buildAdminFrontendApiAuditReport} from './helpers/wechatAppAuthorSourceBinding';
import {storeSourceBinding as proof,staffSourceBinding,reverseStoreSource,readStorePredecessor,readUserLabelPredecessor,userLabelSourceBinding,reverseUserLabelSource,buildStorePredecessorApiAuditReport} from './helpers/wechatAppAuthorSourceBinding';
import {readCheckpointAcceptedAuthorView,projectAcceptedCheckpointReport} from './helpers/migrationMergeSourceBinding';
import {adminStoreCheckpointSourceBinding,isAdminStoreCheckpointHistoricalSource,reverseAdminStoreCheckpointSource} from './helpers/adminStoreCheckpointSourceBinding';
import {adminStoreLocalFrozenEvidence,isAdminStoreLocalFrozenEvidence,readAdminStoreLocalFrozenEvidence} from './helpers/adminStoreLocalFrozenEvidence';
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
import {STORE_FIELDS,newStoreValues,storeAction,storeCanonical,storeReceipt,type StoreAction} from '../../view/common/storeAuthor';

const root=resolve(import.meta.dirname,'../..');
const read=(file:string)=>readFileSync(resolve(root,file),'utf8');
const sha=(value:string|Uint8Array)=>createHash('sha256').update(value).digest('hex');
const blob=(value:string)=>createHash('sha1').update(`blob ${Buffer.byteLength(value)}\0`).update(value).digest('hex');
const image=(value:string)=>({bytes:Buffer.byteLength(value),sha256:sha(value),gitBlobSha1:blob(value)});
const pretty=(value:unknown)=>JSON.stringify(value,null,2)+'\n';
function frozenEvidence(file:string,hash:string):Buffer {
 const logical=resolve(root,file);
 if(!isAdminStoreLocalFrozenEvidence(file))return readFileSync(logical);
 // A present logical log must itself be exact. Only an absent logical path
 // may refer to this explicit pre-existing local origin; an absent canonical
 // log, symlink, altered bytes or unknown path remains a failure.
 let stat:ReturnType<typeof lstatSync>;
 try{stat=lstatSync(logical);}catch(error){if((error as {code?:string}).code!=='ENOENT')throw error;return readAdminStoreLocalFrozenEvidence(file,hash);}
 if(!stat.isFile()||stat.isSymbolicLink()||realpathSync(logical)!==logical)throw Error('Admin Store logical frozen-evidence member is not a regular file');
 const bytes=readNativeFileSync(logical),member=adminStoreLocalFrozenEvidence.members.find(row=>row.file===file)!;
 if(hash!==member.sha256||bytes.byteLength!==member.bytes||sha(bytes)!==hash)throw Error('Admin Store logical frozen-evidence member bytes differ');
 return bytes;
}
const stripImports=(value:string)=>value.replace(/^import[\s\S]*?;\n/gmu,'');
function php(file:string){const row=proof.PHP_sources.find(r=>r.file===file);if(!row)throw Error('Missing complete fixed PHP original: '+file);return row.raw_utf8;}

// These checks supplement real restricted SQL/Hono, installed Vue/native-host,
// built-browser and independent PG16 execution; source assertions are not those
// runtime receipts and do not establish deployment or a real map interaction.
describe('pickup-store complete author exact source increment and immutable accepted predecessors',()=>{
 for(const row of proof.sources){
  it('pins the complete current image and exact full predecessor '+row.file,()=>{
   const actual=read(row.file);expect(sha(actual)).toBe(row.after_sha256);
   expect(sha(reverseStoreSource(row.file,actual))).toBe(row.before_sha256);
   expect(sha(readStorePredecessor(resolve(root,row.file)))).toBe(row.before_sha256);
  });
  it('rejects changed bytes and a forged generalized inverse '+row.file,()=>{
   const actual=read(row.file);for(const bad of [actual.slice(1),actual+'\n// unreviewed\n',actual+actual])expect(()=>reverseStoreSource(row.file,bad)).toThrow();
   for(const key of ['before_sha256','after_sha256'] as const){const forged=structuredClone(proof);forged.sources.find(r=>r.file===row.file)![key]='0'.repeat(64);expect(()=>reverseStoreSource(row.file,actual,forged)).toThrow();}
   for(const key of ['before_line','after_line'] as const){const forged=structuredClone(proof);forged.sources.find(r=>r.file===row.file)!.edits[0]![key]=2;expect(()=>reverseStoreSource(row.file,actual,forged)).toThrow();}
   const forged=structuredClone(proof);forged.sources.find(r=>r.file===row.file)!.edits.push({...row.edits[0]!});expect(()=>reverseStoreSource(row.file,actual,forged)).toThrow();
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

 it('pins all five exact checkpoint successor images and every original predecessor image',()=>{
  expect(adminStoreCheckpointSourceBinding.sources.map(row=>[row.file,row.inverseEdits.length])).toEqual([
   ['workers-ts/scripts/run-local-finance-postgres.mjs',6],['workers-ts/src/migrations/auditRuntimeBusinessPrivileges.ts',17],
   ['workers-ts/vitest.config.ts',2],['workers-ts/src/services/order/StoreOrderCreateService.ts',31],['workers-ts/test/helpers/refundRuntimeFixture.ts',3],
  ]);
  for(const row of adminStoreCheckpointSourceBinding.sources){
   const actual=readCheckpointAcceptedAuthorView(resolve(root,row.file),'utf8');expect(image(actual),row.file).toEqual(row.current);
   const previous=reverseAdminStoreCheckpointSource(row.file,actual);expect(image(previous),row.file).toEqual(row.predecessor);
   expect(()=>readFileSync(resolve(root,row.file),'ascii')).toThrow();
  }
  for(const file of ['workers-ts/src/services/order/StoreOrderCreateService.ts','workers-ts/test/helpers/refundRuntimeFixture.ts'])
   expect(sha(read(file))).toBe(proof.observed_unchanged[file]);
  // The old App/Staff chain also pins this modified harness itself. Verify the
  // explicit D278 input inverse actually reaches the Staff predecessor image.
  const own='workers-ts/test/admin-store-source-binding.test.ts',staffRow=staffSourceBinding.sources.find(row=>row.file===own)!;
  expect(sha(read(own))).toBe(staffRow.before_sha256);
 });
 for(const row of adminStoreCheckpointSourceBinding.sources)it('rejects altered checkpoint source bytes, origin or inverse '+row.file,()=>{
  const actual=readCheckpointAcceptedAuthorView(resolve(root,row.file),'utf8'),previous=reverseAdminStoreCheckpointSource(row.file,actual);
  const first=actual.startsWith('a')?'b':'a';
  for(const bad of [previous,actual.slice(1),' '+actual,actual+'\n',first+actual.slice(1),actual.replaceAll('\n','\r\n')])
   expect(()=>reverseAdminStoreCheckpointSource(row.file,bad)).toThrow('Admin Store checkpoint complete current source differs');
  expect(isAdminStoreCheckpointHistoricalSource(row.file+'.other')).toBe(false);
  expect(()=>reverseAdminStoreCheckpointSource(row.file+'.other',actual)).toThrow('Admin Store checkpoint predecessor source absent');
  for(const kind of ['hash','origin','output','position','removed bytes','restored bytes','duplicate','reordered'] as const){
   const forged=structuredClone(adminStoreCheckpointSourceBinding),selected=forged.sources.find(item=>item.file===row.file)!;
   if(kind==='hash')selected.current.sha256='0'.repeat(64);
   if(kind==='origin')selected.currentOrigin.commit='0'.repeat(40);
   if(kind==='output')selected.predecessor.sha256='0'.repeat(64);
   if(kind==='position')selected.inverseEdits[0]!.start++;
   if(kind==='removed bytes')selected.inverseEdits[0]!.removeSha256='0'.repeat(64);
   if(kind==='restored bytes')selected.inverseEdits[0]!.restoreUtf8+=' ';
   if(kind==='duplicate')forged.sources.push(structuredClone(selected));
   if(kind==='reordered')forged.sources.reverse();
   expect(()=>reverseAdminStoreCheckpointSource(row.file,actual,forged)).toThrow('Admin Store checkpoint predecessor inventory differs');
  }
 });
 it('binds exactly 150 historical local log origins and rejects altered relocation metadata',()=>{
  expect(frozen).toHaveLength(1706);expect(adminStoreLocalFrozenEvidence.members).toHaveLength(150);
  for(const member of adminStoreLocalFrozenEvidence.members){
   expect(proof.frozen_predecessor_evidence[member.file],member.file).toBe(member.sha256);
   expect(isAdminStoreLocalFrozenEvidence(member.file)).toBe(true);
   const bytes=frozenEvidence(member.file,member.sha256);expect([bytes.byteLength,sha(bytes)],member.file).toEqual([member.bytes,member.sha256]);
  }
  const row=adminStoreLocalFrozenEvidence.members[0]!;
  expect(()=>readAdminStoreLocalFrozenEvidence(row.file,'0'.repeat(64))).toThrow('member absent or digest differs');
  expect(()=>readAdminStoreLocalFrozenEvidence('../'+row.file,row.sha256)).toThrow('member absent or digest differs');
  expect(()=>readAdminStoreLocalFrozenEvidence(row.file+'.other',row.sha256)).toThrow('member absent or digest differs');
  for(const kind of ['root','path','bytes','digest','duplicate','order'] as const){
   const forged=structuredClone(adminStoreLocalFrozenEvidence),first=forged.members[0]!;
   if(kind==='root')forged.canonicalRoot='/tmp';if(kind==='path')first.file='../'+first.file;
   if(kind==='bytes')first.bytes++;if(kind==='digest')first.sha256='0'.repeat(64);
   if(kind==='duplicate')forged.members.push(structuredClone(first));if(kind==='order')forged.members.reverse();
   expect(()=>readAdminStoreLocalFrozenEvidence(row.file,row.sha256,forged)).toThrow('Admin Store frozen-evidence inventory differs');
  }
 });
 it('retains mature checkout, store-manager, credential, attachment and business privilege implementations',()=>{
  for(const[file,hash]of Object.entries(proof.observed_unchanged))expect(sha(readFileSync(resolve(root,file))),file).toBe(hash);
  for(const file of ['workers-ts/src/services/order/CheckoutPickupPolicy.ts','workers-ts/src/services/order/StoreOrderCreateService.ts',
   'workers-ts/src/services/store/StoreManagerScope.ts','workers-ts/src/services/store/StoreOperationsService.ts',
   'workers-ts/src/services/system/AttachmentService.ts','workers-ts/src/migrations/runtimeBusinessPrivilegePlan.ts',
   'workers-ts/src/services/admin/AdminAuthorityWriteService.ts','workers-ts/src/middleware/admin-auth.ts',
   'workers-ts/src/middleware/admin-runtime-auth.ts','view/admin-ts/src/utils/auth.ts','view/admin-ts/src/utils/request.ts',
   'view/admin-ts/src/stores/auth.ts','view/admin-ts/src/api/store.ts'])expect(Object.hasOwn(proof.observed_unchanged,file),file).toBe(true);
 });
 it('composes the Store inverse outside Label and keeps exactly 24 import-only predecessor read ports',()=>{
  for(const file of ['workers-ts/src/routes/adminapi.ts','workers-ts/src/routes/v1/index.ts','workers-ts/src/controllers/api/v1/AdminStoreController.ts',
   'workers-ts/src/services/admin/AdminPermissionService.ts','workers-ts/src/migrations/auditRuntimeBusinessPrivileges.ts']){
   const prior=reverseStoreSource(file,read(file));expect(readStorePredecessor(resolve(root,file),'utf8')).toBe(prior);
   expect(readUserLabelPredecessor(resolve(root,file),'utf8')).toBe(reverseUserLabelSource(file,prior));
  }
  const ports=proof.sources.filter(r=>r.file.startsWith('workers-ts/test/')&&r.file.endsWith('.test.ts'));
  expect(ports).toHaveLength(24);expect(ports.some(r=>r.file==='workers-ts/test/admin-user-label-source-binding.test.ts')).toBe(true);
  expect(proof.full_additions.some(r=>r.file==='workers-ts/test/helpers/storeSourceBinding.ts')).toBe(false);
  expect(proof.frozen_predecessor_evidence['workers-ts/test/helpers/userLabelSourceBinding.ts']).toBe(sha(read('workers-ts/test/helpers/userLabelSourceBinding.ts')));
  expect(sha(proof.previous_report.raw_utf8)).toBe(userLabelSourceBinding.current_report.sha256);
 });
 it('does not apply an inverse to an unrelated source or edit any earlier proof/helper',()=>{
  const raw='unrelated /merchant/store/author source';expect(reverseStoreSource('unrelated.ts',raw)).toBe(raw);
  expect(proof.sources.some(r=>r.file.endsWith('userLabelSourceBinding.ts'))).toBe(false);
  expect(proof.sources.some(r=>r.file==='workers-ts/audit/user-label-author-source-binding-20261026.json')).toBe(false);
 });
 it('rebuilds the actual inventory with eight new executable wrappers and every predecessor call unchanged',()=>{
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
  expect(JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(d291Report)).backend.registeredRoutes).toHaveLength(2061);
  const d290Report=restoreD291AdminFormSettingsLogoutAdminReport(d291Report);
  expect([createHash('sha256').update(d290Report).digest('hex'),d290Report.byteLength]).toEqual(['5bc576f3efcbf167f1347a8d0fe6f1b4f326a7d09770f6489ea3d1ff1369e879',776324]);
  const d290Live=JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(d290Report)) as typeof live;
  expect(d290Live.backend.registeredRoutes).toHaveLength(2058);
  expect(live.backend.registeredRoutes).toHaveLength(2108);
  const predecessorReport=restoreSearchDiscoveryAdminReport(d290Report);
  expect([createHash('sha256').update(predecessorReport).digest('hex'),predecessorReport.byteLength]).toEqual(['d2eddc222c619478d4ee45cc0d6db907410c00e43eb2bc21b9b475529f75aefa',776324]);
  expect(live.counts).toEqual({callSites:831,pathVariants:869,registered:869,executable:869,controlledUnavailable:0,unregistered:0,unresolved:0});
  for(const row of [{file:history.live.backend.file,sha256:history.live.backend.sha256},...history.live.backend.rootRouteSources,...history.live.frontendSources])
   expect(sha(decodeMembershipAuditBytes(readNativeFileSync(resolve(root,row.file))).replace(/\r\n?/gu,'\n')),row.file).toBe(row.sha256);
  expect(sha(pretty(history.dated))).toBe(membershipContractSourceContinuity.report.current.sha256);
  expect(sha(pretty(history.historical))).toBe(membershipContractSourceContinuity.report.historical.sha256);
  const app=projectAcceptedCheckpointReport(history.historical);
  expect(sha(pretty(app))).toBe('a4793dc65c2eb4b66616d9a0b392c9c7d218f86355cac09b071816d8695b156e');
  expect(app.counts).toEqual({callSites:821,pathVariants:859,registered:859,executable:859,controlledUnavailable:0,unregistered:0,unresolved:0});
  const altered=structuredClone(history.live);altered.counts.registered++;expect(()=>verifyWorkHistoryAdminReport(Buffer.from(pretty(altered)))).toThrow();
  const current=buildAdminFrontendApiAuditReport(),raw=read(proof.current_report.file),before=buildStorePredecessorApiAuditReport();
  expect(JSON.stringify(current,null,2)+'\n').toBe(raw);expect(sha(raw)).toBe(proof.current_report.sha256);
  expect(before.counts).toEqual({callSites:733,pathVariants:771,registered:771,executable:771,controlledUnavailable:0,unregistered:0,unresolved:0});
  expect(current.counts).toEqual({callSites:741,pathVariants:779,registered:779,executable:779,controlledUnavailable:0,unregistered:0,unresolved:0});
  expect(proof.retired_api_calls).toEqual([]);for(const call of before.calls)expect(current.calls).toContainEqual(call);
  const added=current.calls.filter(c=>c.source==='view/admin-ts/src/api/storeAuthor.ts');expect(added).toHaveLength(8);
  expect(added.map(c=>[c.method,c.path])).toEqual([['GET','/merchant/store/author/catalog'],['POST','/merchant/store/author/commit'],
   ['GET','/merchant/store/author/receipt/:param'],['POST','/merchant/store/author/resolve'],['GET','/merchant/store/author/attachment-categories'],
   ['GET','/merchant/store/author/attachment-options'],['GET','/merchant/store/author/regions'],['GET','/merchant/store/author/map-config']]);
 },90_000);
 it('binds the routed PHP component and active time/name-path/image/map controls rather than commented validity UI',()=>{
  const page=php('view/admin/src/components/systemStore/index.vue'),list=php('view/admin/src/pages/setting/storeList/index.vue');
  expect(list).toContain('@/components/systemStore');
  for(const field of ['name','introduction','phone','address','detailed_address','day_time','image','latlng'])expect(page).toContain(`formItem.${field}`);
  expect(page).toContain('type="timerange"');expect(page).toContain('format="HH:mm:ss"');expect(page).toContain('<!--<DatePicker');
  expect(page).toContain('selectedData.map(o => o.label)');expect(page).toContain('this.formItem.image = pc.att_dir');
  expect(page).toContain('https://apis.map.qq.com/tools/locpicker?type=1&key=${keys}&referer=myapp');
  expect(page).toContain("loc.module === 'locationPicker'");expect(page).toContain("data.latlng.lat + ',' + data.latlng.lng");
 });
 it('keeps the twelve current values, raw history and strict terminal receipt meanings',()=>{
  expect(STORE_FIELDS).toEqual(['name','introduction','phone','address','detailed_address','latitude','longitude','day_time','image','valid_range','is_show','is_store']);
  const a:StoreAction={operation_id:'40000000-0000-4000-8000-000000000001',actor_id:1,operation:'update',target_id:20,revision:'a'.repeat(64),payload:{...newStoreValues(),name:'N',valid_range:-7,is_show:2},payload_hash:'b'.repeat(64)};
  expect(storeAction(a,1)).toEqual(a);expect(storeCanonical(a)).toMatchObject({domain:'store-author-v1',actor_id:1,payload:a.payload});
  const {payload:_,...meta}=a,result={id:20,created:0,updated:1,count:1,revision:'c'.repeat(64)};
  expect(storeReceipt({...meta,state:'committed',result},a).state).toBe('committed');
  for(const bad of [{...result,id:21},{...result,created:1},{...result,updated:0}])expect(()=>storeReceipt({...meta,state:'committed',result:bad},a)).toThrow();
  expect(storeReceipt({...meta,state:'not_applied',result:{id:20,created:0,updated:0,count:0,revision:a.revision}},a).state).toBe('not_applied');
  expect(()=>storeReceipt({...meta,state:'not_applied',result},a)).toThrow();expect(()=>storeReceipt({...meta,state:'queued',result},a)).toThrow();
 });
 it('binds live read/write authority, established ERP lock order and complete store/staff serialization',()=>{
  const service=read('workers-ts/src/services/admin/AdminStoreAuthorService.ts');
  expect(service).toContain('acquireAdminAuthorityWriteBarrier(tx)');expect(service).toContain("loadAdminAuthorityLiveActor(tx,a,'store.manage')");
  expect(service).toContain("authorizeAdminLegacyProductRead(tx,a,'store.view')");expect(service).toContain('assertAdminLegacyProductReadDeadline(tx,a)');
  const erp=service.indexOf('pg_try_advisory_xact_lock(731745,1)'),store=service.indexOf('LOCK TABLE ONLY public.system_store IN ACCESS EXCLUSIVE MODE NOWAIT');
  expect(erp).toBeGreaterThanOrEqual(0);expect(erp).toBeLessThan(store);expect(service).toContain('LOCK TABLE ONLY public.system_store_staff IN SHARE ROW EXCLUSIVE MODE NOWAIT');
  expect(service).toContain('pg_advisory_xact_lock(731631,1)');expect(service).toContain('LOCK TABLE ONLY public.store_order IN SHARE ROW EXCLUSIVE MODE NOWAIT');
 });
 it('binds both explicit schema profiles and complete write readback without installing a city forward at request time',()=>{
  const service=read('workers-ts/src/services/admin/AdminStoreAuthorService.ts');
  expect(service).toContain('FROM pg_attribute');expect(service).toContain("names.includes('city_shop_id')");expect(service).toContain("names.includes('business')");
  expect(service).toContain('city!==business');expect(service).toContain("profile:profile.city?'customer-city':'base'");expect(service).toContain('before.profile.projection');
  expect(service).toContain('INSERT INTO public.system_store');expect(service).toContain('RETURNING ${sql.join(');
  expect(service).toContain('Object.entries(insert).some(');expect(service).toContain('before.rows.map(');expect(service).toContain('before.staff.map(');
  expect(service).toContain('after.rows.map(');expect(service).toContain('after.staff.map(');expect(service).toContain('完整写后回读不一致');
  expect(service).toContain('.limit(5001)');expect(service).toContain('.limit(20001)');expect(service).toContain('8*1024*1024');
  expect(service).not.toContain('ALTER TABLE');expect(service).not.toContain('runAdminStoreUpgrade');
 });
 it('binds UUID recovery before source revision, irreversible not-applied and retained legacy adapters',()=>{
  const service=read('workers-ts/src/services/admin/AdminStoreAuthorService.ts'),mutate=service.slice(service.indexOf(' mutate(value:unknown'));
  expect(mutate.indexOf('await this.prior(tx,a)')).toBeLessThan(mutate.indexOf('a.revision!==before.revision'));
  expect(service).toContain('this.transaction(actor,true,true');expect(service).toContain('this.transaction(a,false,true');expect(service).toContain('loadAdminProfileActor(tx,a)');
  expect(service).toContain("prior.state!=='committed'");expect(service).toContain("'not_applied',{id:a.target_id,created:0,updated:0,count:0,revision:a.revision}");
  expect(service).toContain("inArray(storeOrder.status,[0,1,5])");expect(service).toContain('expected.get(id)!.isShow=0');expect(service).toContain('restoring?{isDel}:{isDel,isShow:0}');
  expect(service).toContain('const readonly=');expect(service).toContain('未显示的提货点元数据不可修改');
  const controller=read('workers-ts/src/controllers/api/v1/AdminStoreController.ts');for(const method of ['legacyList','legacyHeader','legacyDetail','legacySave','legacyShow','legacyDelete','legacyOptions'])expect(controller).toContain(`)).${method}(c)`);
 });
 it('binds dedicated store.manage support reads and a complete validated region directory',()=>{
  const support=read('workers-ts/src/services/admin/AdminStoreSupportService.ts');
  expect(support).toContain("'store.manage'");expect(support).toContain('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');expect(support).toContain('assertAdminLegacyProductReadDeadline(tx, actor)');
  expect(support).toContain('checkedStoreRegionDirectory');expect(support).toContain('REGION_CAPACITY = 10000');expect(support).toContain('.limit(REGION_CAPACITY + 1)');expect(support).toContain('inArray(cityArea.level, [1, 2, 3])');
  expect(support).toContain('tengxun_map_key');expect(support).toContain('https://apis.map.qq.com');expect(support).toContain('/tools/locpicker');
  expect(support).not.toContain('SystemConfigService');expect(support).not.toContain('fetch(');
 });
 it('authorizes only image and separately projects both existing public business images with present metadata',()=>{
  const policy=read('workers-ts/src/services/store/StoreAssetPolicy.ts'),consumer=read('workers-ts/src/services/system/PublicLocationStoreService.ts');
  expect(policy).toContain('if (old !== null && old === next) return');expect(policy).toContain('row.path === `/api/assets/${row.id}`');
  expect(policy).toContain("query.for('share', { noWait: true })");expect(policy).toContain('publicProductPictures(db, canonical.map(');
  expect(policy).toContain('row => displayReference(row.image)');expect(policy).not.toContain('row.oblong');expect(policy).not.toContain('decodeURIComponent');expect(policy).not.toContain('fetch(');
  expect(consumer).toContain('rows.flatMap(row => [{ image: row.image }, { image: row.oblongImage }])');
  expect(consumer).toContain('renderStoreImageReferences(this.env.APP_KEY, references)');
  expect(STORE_FIELDS).not.toContain('oblong_image');
 });
 it('binds the immutable append-only addon and explicit PG16 installation without widening business grants',()=>{
  const addon=read('workers-ts/src/migrations/adminStoreOperation.ts'),upgrade=read('workers-ts/src/migrations/runAdminStoreUpgrade.ts');
  expect(addon).toContain("app: [], admin: ['SELECT', 'INSERT']");expect(addon).toContain('CREATE TABLE public.admin_store_operation');
  expect(addon).toContain("'create','update','show','delete','restore'");expect(addon).toContain('BEFORE UPDATE OR DELETE');expect(addon).toContain('BEFORE TRUNCATE');expect(addon).toContain('SECURITY INVOKER');
  expect(addon).toContain('pg_try_advisory_xact_lock_shared(731626,18)');expect(addon).toContain('current_user=session_user');
  expect(upgrade).toContain('pg_try_advisory_xact_lock(731626,18)');expect(upgrade).toContain("isolationLevel: 'read committed'");expect(upgrade).toContain('GRANT SELECT, INSERT ON TABLE public.admin_store_operation');
  expect(upgrade).not.toMatch(/GRANT[^;]*ON (?:TABLE )?public\.system_store\b/u);
 });
 it('binds strict per-owner UUID journals before I/O and late context guards around receipt restoration',()=>{
  const page=read('view/admin-ts/src/pages/operations/StoreCatalogAuthor.vue'),state=read('view/admin-ts/src/utils/storeAuthorState.ts');
  expect(page).toContain('cinashop_store_pending_v1_');expect(page).toContain('localStorage.length');expect(page).toContain('localStorage.key(');
  expect(page).toContain("window.addEventListener('storage'");expect(page).toContain("window.removeEventListener('storage'");
  expect(state.indexOf('deps.persist(s.actor, a)')).toBeLessThan(state.lastIndexOf('void run(a)'));expect(state).toContain('deps.persist(s.actor, null, a)');
  expect(state).toContain('await restore(s); if (current(s)) await load()');expect(state).toContain("if (receipt.state === 'committed') deps.changed?.()");
  expect(state).toContain('JSON.stringify(state.pending) !== JSON.stringify(a)');expect(state).toContain('state.retryReady = !resolve && status(e) === 404');
 });
 it('binds stable scoped native callbacks, input revisions and actor/tab/route/unmount retirement',()=>{
  const page=read('view/admin-ts/src/pages/operations/StoreCatalogAuthor.vue'),state=read('view/admin-ts/src/utils/storeAuthorState.ts');
  for(const fragment of ['v-for="screen in screens"','v-for="item in rows"','v-for="editor in editors"','v-for="field in editor.fields"','v-for="map in maps"','v-for="confirmation in confirmations"'])expect(page).toContain(fragment);
  expect(page).toContain('props.active');expect(page).toContain('onBeforeUnmount(');expect(page).toContain('model.dispose()');expect(page).toContain('route.fullPath');expect(page).toContain("name === 'login'");
  expect(state).toContain('state.epoch++');expect(state).toContain('requests.forEach(c => c.abort())');expect(state).toContain('e.version++');expect(state).toContain('source === state.source');
  expect(state).toContain('e.version !== version');expect(state).toContain('JSON.stringify(row) === raw');
 });
 it('requires the live iframe identity, exact official origin and explicit candidate confirmation',()=>{
  const page=read('view/admin-ts/src/pages/operations/StoreCatalogAuthor.vue'),state=read('view/admin-ts/src/utils/storeAuthorState.ts');
  expect(page).toContain('frames.get(control.key)?.contentWindow');expect(page).toContain('removeMessage(); frames.clear()');expect(page).toContain(':key="map.key"');
  expect(state).toContain('nonce: crypto.randomUUID()');expect(state).toContain('event.origin !== MAP_ORIGIN || event.source !== frameWindow');
  expect(state).toContain(".module !== 'locationPicker'");expect(state).toContain('!Number.isFinite(lat)');expect(state).toContain('Math.abs(lat) > 90 || Math.abs(lng) > 180');
  expect(state).toContain('m.candidate = { lat, lng }; m.version++');expect(state).toContain('candidate && selected === m.version');expect(state).toContain('e.draft.latitude = decimal(candidate.lat)');
  expect(state).not.toContain('event.data.nonce');expect(state).not.toContain('window.parent');
 });
 it('preserves raw second-level clock history and named natural region leaves until an explicit edit',()=>{
  const state=read('view/admin-ts/src/utils/storeAuthorState.ts'),service=read('workers-ts/src/services/admin/AdminStoreAuthorService.ts');
  expect(state).toContain('originalTimes(row?.day_time');expect(state).toContain('e.timeDirty = true');expect(state).toContain('`${start} - ${end}`');expect(state).not.toContain('new Date(');
  expect(state).toContain("e.draft.address = path.map(row => row.name).join(',')");expect(state).toContain('selection === r.version');
  expect(service).toContain("const path=v.address.split(',')");expect(service).toContain('regions.some(r=>r.pid===parent)');expect(service).toContain("if(changed('day_time'))");
 });
 it('binds both authenticated route families, support ACL and the parent store tab without retiring old consumers',()=>{
  for(const[file,prefix]of [['workers-ts/src/routes/adminapi.ts',''],['workers-ts/src/routes/v1/index.ts','/admin']] as const){
   const routes=read(file);for(const[path,handler]of [['catalog','catalog'],['commit','commit'],['receipt/:operationId','receipt'],['resolve','resolve'],['attachment-categories','attachmentCategories'],['attachment-options','attachmentOptions'],['regions','regions'],['map-config','mapConfig']])expect(routes).toContain(`"${prefix}/merchant/store/author/${path}", adminAuth, StoreAuthor.${handler}`);
   expect(routes).toContain(`"${prefix}/merchant/store/address", adminAuth, StoreAuthor.legacyAddress`);
  }
  const permission=read('workers-ts/src/services/admin/AdminPermissionService.ts');expect(permission).toContain('isAdminStoreRecoveryRoute(method,routePath)');expect(permission).toContain("return 'store.manage'");
  const parent=read('view/admin-ts/src/pages/operations/StoreOperations.vue');expect(parent).toContain('<StoreCatalogAuthor :active="activeTab === \'stores\'" @changed="refreshStoreReferences"');
  expect(read('workers-ts/package.json')).toContain('test/admin-store-source-binding.test.ts');expect(read('view/admin-ts/package.json')).toContain('scripts/store-author-page-runtime.test.cjs');
  expect(read('.github/workflows/workers-runtime-linux.yml')).toContain('npm run test:store-author');
 });
 it('binds actual old checkout SQL contention and separate base/current native schema evidence',()=>{
  const native=read('workers-ts/test/admin-store-native.test.ts');
  expect(native).toContain('lockCheckoutPickupStore(pauseFirstStoreRead(');expect(native).toContain("mode='RowShareLock'");expect(native).toContain('await tx.insert(storeOrder).values(');
  expect(native).toContain('readStoreManagerIdentities(app.db, uid)');expect(native).toContain('for (const status of [0, 1, 5])');
  expect(native).toContain('getTableColumns(systemStore)');expect(native).toContain('expect(await optionalShape()).toEqual([])');
  const base=native.indexOf("const recycleAction = await intent('delete', id)"),current=native.indexOf('ALTER TABLE public.system_store ADD COLUMN city_shop_id');expect(base).toBeGreaterThanOrEqual(0);expect(base).toBeLessThan(current);
  expect(native).toContain('owned_store_city_failure');expect(native).toContain('currentStable');expect(native).toContain('pg_advisory_xact_lock(731745,1)');
 });
});
