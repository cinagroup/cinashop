import {projectAdminReadLegacyEntryHistoricalInput} from './helpers/adminReadLegacyEntryHistoricalInput';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,it,expect} from 'vitest';
import {buildAdminFrontendApiAuditReport} from '../scripts/admin-frontend-api-audit';
import {decodeMembershipAuditBytes} from './helpers/membershipAuditReaderSourceBinding';
import {restoreD297AdminSpeechcraftWechatCategoryAgentExplanationAdminReport} from './helpers/adminSpeechcraftWechatCategoryAgentExplanationAdminAudit';
import {restoreAdminCombinationBargainAgreementIndexAdminReport} from './helpers/adminCombinationBargainAgreementIndexAdminAudit';
import {projectD297AdminSpeechcraftWechatCategoryAgentExplanationHistoricalInput} from './helpers/adminSpeechcraftWechatCategoryAgentExplanationHistoricalInput';
import {projectAdminCombinationBargainAgreementIndexHistoricalInput} from './helpers/adminCombinationBargainAgreementIndexHistoricalInput';
import {verifyWorkHistoryAdminReport} from './helpers/workHistoryAdminAudit';

const root=resolve(import.meta.dirname,'../..');
const sha=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex');
const encode=(v:unknown)=>Buffer.from(JSON.stringify(v,null,2)+'\n');
let cached:ReturnType<typeof buildAdminFrontendApiAuditReport>|undefined;
const physicalLive=()=>structuredClone(cached??=buildAdminFrontendApiAuditReport());
const live=()=>JSON.parse(decodeMembershipAuditBytes(restoreAdminCombinationBargainAgreementIndexAdminReport(encode(physicalLive())))) as ReturnType<typeof buildAdminFrontendApiAuditReport>;
describe('actual Admin speechcraft and WeChat category definition reads and agent-explanation source audit successor',()=>{
 it('binds all2089 real backend AST route rows and the seven speechcraft and local WeChat category definition reads while retaining every previous executable call variant',()=>{
  const report=live(),raw=encode(report);
  expect([sha(raw),raw.byteLength]).toEqual(['79da7f768cadbab9f6b966947d6174eb38172af5f09414dd799ac09461e8ecd2',783031]);
  expect(report.backend.registeredRoutes).toHaveLength(2089);
  expect([640,641,642,643,644,710,711].map(i=>{const r=report.backend.registeredRoutes[i]!;return [r.method,r.path,r.handler,r.availability];})).toEqual([
   ['GET','/app/wechat/speechcraft','AdminSpeechcraftCategoryReadCompatibility.speechList','executable'],
   ['GET','/app/wechat/speechcraft/:id','AdminSpeechcraftCategoryReadCompatibility.speechDetail','executable'],
   ['GET','/app/wechat/speechcraft/:id/edit','AdminSpeechcraftCategoryReadCompatibility.speechEditDetail','executable'],
   ['GET','/app/wechat/speechcraftcate','AdminSpeechcraftCategoryReadCompatibility.categoryList','executable'],
   ['GET','/app/wechat/speechcraftcate/:id','AdminSpeechcraftCategoryReadCompatibility.categoryDetail','executable'],
   ['GET','/app/wechat_qrcode/cate/list','AdminSpeechcraftCategoryReadCompatibility.qrCategoryList','executable'],
   ['GET','/app/wechat_qrcode/cate/create/:id','AdminSpeechcraftCategoryReadCompatibility.qrCategoryDetail','executable'],
  ]);
  expect(report.counts).toEqual({callSites:831,pathVariants:869,registered:869,executable:869,controlledUnavailable:0,unregistered:0,unresolved:0});
  for(const row of [{file:report.backend.file,sha256:report.backend.sha256},...report.backend.rootRouteSources,...report.frontendSources]){
   const source=projectAdminCombinationBargainAgreementIndexHistoricalInput(row.file,readFileSync(resolve(root,row.file),'utf8')).replace(/\r\n?/gu,'\n');
   expect(sha(Buffer.from(source)),row.file).toBe(row.sha256);
  }
  expect(report.frontendSources).toHaveLength(130);
  const prior=restoreD297AdminSpeechcraftWechatCategoryAgentExplanationAdminReport(raw);
  expect([sha(prior),prior.byteLength]).toEqual(['ba8679cbe4d21bae03bee3e50e38995cae9021402e2e531b9e835ebc0910333a',781432]);
  const restored=JSON.parse(decodeMembershipAuditBytes(prior)) as typeof report;
  expect(restored.backend.registeredRoutes).toHaveLength(2082);
  expect(restored.calls).toEqual(report.calls);expect(restored.frontendSources).toEqual(report.frontendSources);
  expect(restored.backend.rootRouteSources).toEqual(report.backend.rootRouteSources);
  expect(sha(encode(report))).toBe(sha(raw));expect(()=>verifyWorkHistoryAdminReport(encode(physicalLive()))).not.toThrow();
 });
 it('requires the complete actual D297 report, rejecting prior, extra, reordered, shifted, root-source and unknown report bodies',()=>{
  const raw=encode(live()),prior=restoreD297AdminSpeechcraftWechatCategoryAgentExplanationAdminReport(raw);
  const missing=live();missing.backend.registeredRoutes.splice(640,1);
  const extra=live();extra.backend.registeredRoutes.push(extra.backend.registeredRoutes[710]!);
  const shifted=live();shifted.backend.registeredRoutes[0]!.line++;
  const reordered=live();reordered.backend.registeredRoutes.reverse();
  const rootChanged=live();rootChanged.backend.rootRouteSources[2]!.sha256='0'.repeat(64);
  const currentChanged=live();currentChanged.backend.sha256='0'.repeat(64);
  for(const invalid of [prior,encode(missing),encode(extra),encode(shifted),encode(reordered),encode(rootChanged),encode(currentChanged),Buffer.concat([raw,Buffer.from('\n')])])
   expect(()=>restoreD297AdminSpeechcraftWechatCategoryAgentExplanationAdminReport(invalid)).toThrow();
 });
 it('checks the sole changed physical Admin AST source before D296 projection and leaves the exact existing v1 route source unchanged',()=>{
  const file='workers-ts/src/routes/adminapi.ts',physical=projectAdminCombinationBargainAgreementIndexHistoricalInput(file,readFileSync(resolve(root,file),'utf8'));
  expect([Buffer.byteLength(physical),sha(Buffer.from(physical))]).toEqual([135699,'9dab854e9ae3324477e0604c51e22b26fb6e30ca170510abb642d8d21cd9528d']);
  const prior=projectD297AdminSpeechcraftWechatCategoryAgentExplanationHistoricalInput(file,physical);
  expect([Buffer.byteLength(prior),sha(Buffer.from(prior))]).toEqual([134302,'de885d9287eab38e485e9d60177d3828781c9ca75ad4bcb565fae2553234c754']);
  for(const invalid of [prior,physical+'\n',physical.slice(1),''])expect(()=>projectD297AdminSpeechcraftWechatCategoryAgentExplanationHistoricalInput(file,invalid)).toThrow('complete current source differs');
  const v1='workers-ts/src/routes/v1/index.ts',physicalV1=readFileSync(resolve(root,v1),'utf8');
  const unchanged=projectAdminReadLegacyEntryHistoricalInput(v1,physicalV1);
  expect([Buffer.byteLength(unchanged),sha(Buffer.from(unchanged))]).toEqual([201058,'7ea91458615ec8fb1eaed0eb4636bab3e009d95010997280e7814ee0c099ec19']);
  expect(projectD297AdminSpeechcraftWechatCategoryAgentExplanationHistoricalInput(v1,unchanged)).toBe(unchanged);
 });
});
