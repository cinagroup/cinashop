import {projectAdminReadLegacyEntryHistoricalInput} from './helpers/adminReadLegacyEntryHistoricalInput';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,it,expect} from 'vitest';
import {buildAdminFrontendApiAuditReport} from '../scripts/admin-frontend-api-audit';
import {decodeMembershipAuditBytes} from './helpers/membershipAuditReaderSourceBinding';
import {restoreD298AdminCombinationBargainAgreementIndexAdminReport} from './helpers/adminCombinationBargainAgreementIndexAdminAudit';
import {restoreAdminIntegralCouponLegalContentAdminReport} from './helpers/adminIntegralCouponLegalContentAdminAudit';
import {projectD298AdminCombinationBargainAgreementIndexHistoricalInput} from './helpers/adminCombinationBargainAgreementIndexHistoricalInput';
import {projectAdminIntegralCouponLegalContentHistoricalInput} from './helpers/adminIntegralCouponLegalContentHistoricalInput';
import {verifyWorkHistoryAdminReport} from './helpers/workHistoryAdminAudit';

const root=resolve(import.meta.dirname,'../..');
const sha=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex');
const encode=(v:unknown)=>Buffer.from(JSON.stringify(v,null,2)+'\n');
let cached:ReturnType<typeof buildAdminFrontendApiAuditReport>|undefined;
const physicalLive=()=>structuredClone(cached??=buildAdminFrontendApiAuditReport());
const live=()=>JSON.parse(decodeMembershipAuditBytes(restoreAdminIntegralCouponLegalContentAdminReport(encode(physicalLive())))) as ReturnType<typeof buildAdminFrontendApiAuditReport>;
describe('actual Admin combination and bargain definition reads and legacy agreement index source audit successor',()=>{
 it('binds all2093 actual backend AST route rows and the four bounded combination and bargain definition reads while retaining every previous executable call variant',()=>{
  const report=live(),raw=encode(report);
  expect([sha(raw),raw.byteLength]).toEqual(['03e6500066a20cb309b5ebbe03cd520dca2d5cc0d1209aef404a2381d181e292',783916]);
  expect(report.backend.registeredRoutes).toHaveLength(2093);
  expect([759,760,761,762].map(i=>{const r=report.backend.registeredRoutes[i]!;return [r.method,r.path,r.handler,r.availability];})).toEqual([
   ['GET','/marketing/bargain','AdminCombinationBargainReadCompatibility.bargainList','executable'],
   ['GET','/marketing/bargain/:id','AdminCombinationBargainReadCompatibility.bargainDetail','executable'],
   ['GET','/marketing/combination','AdminCombinationBargainReadCompatibility.combinationList','executable'],
   ['GET','/marketing/combination/:id','AdminCombinationBargainReadCompatibility.combinationDetail','executable'],
  ]);
  expect(report.counts).toEqual({callSites:831,pathVariants:869,registered:869,executable:869,controlledUnavailable:0,unregistered:0,unresolved:0});
  for(const row of [{file:report.backend.file,sha256:report.backend.sha256},...report.backend.rootRouteSources,...report.frontendSources]){
   const source=projectAdminIntegralCouponLegalContentHistoricalInput(row.file,readFileSync(resolve(root,row.file),'utf8')).replace(/\r\n?/gu,'\n');
   expect(sha(Buffer.from(source)),row.file).toBe(row.sha256);
  }
  expect(report.frontendSources).toHaveLength(130);
  const prior=restoreD298AdminCombinationBargainAgreementIndexAdminReport(raw);
  expect([sha(prior),prior.byteLength]).toEqual(['79da7f768cadbab9f6b966947d6174eb38172af5f09414dd799ac09461e8ecd2',783031]);
  const restored=JSON.parse(decodeMembershipAuditBytes(prior)) as typeof report;
  expect(restored.backend.registeredRoutes).toHaveLength(2089);
  expect(restored.calls).toEqual(report.calls);expect(restored.frontendSources).toEqual(report.frontendSources);
  expect(restored.backend.rootRouteSources).toEqual(report.backend.rootRouteSources);
  const stats=(r:typeof report)=>r.backend.registeredRoutes.filter(row=>row.path.startsWith('/marketing/bargain/statistics/')).map(({line,...row})=>row);
  expect(stats(report)).toEqual(stats(restored));expect(stats(report)).toHaveLength(3);
  expect(sha(encode(report))).toBe(sha(raw));expect(()=>verifyWorkHistoryAdminReport(encode(physicalLive()))).not.toThrow();
 });
 it('requires the complete actual D298 report, refusing predecessor, extra, duplicate, reordered, shifted, root-source and unknown report bodies',()=>{
  const raw=encode(live()),prior=restoreD298AdminCombinationBargainAgreementIndexAdminReport(raw);
  const missing=live();missing.backend.registeredRoutes.splice(759,1);
  const extra=live();extra.backend.registeredRoutes.push(extra.backend.registeredRoutes[760]!);
  const shifted=live();shifted.backend.registeredRoutes[0]!.line++;
  const reordered=live();reordered.backend.registeredRoutes.reverse();
  const rootChanged=live();rootChanged.backend.rootRouteSources[2]!.sha256='0'.repeat(64);
  const currentChanged=live();currentChanged.backend.sha256='0'.repeat(64);
  for(const invalid of [prior,encode(missing),encode(extra),encode(shifted),encode(reordered),encode(rootChanged),encode(currentChanged),Buffer.concat([raw,Buffer.from('\n')])])
   expect(()=>restoreD298AdminCombinationBargainAgreementIndexAdminReport(invalid)).toThrow();
 });
 it('checks the sole changed physical Admin AST source before D297 projection and leaves the exact existing v1 route source unchanged',()=>{
  const file='workers-ts/src/routes/adminapi.ts',physical=projectAdminIntegralCouponLegalContentHistoricalInput(file,readFileSync(resolve(root,file),'utf8'));
  expect([Buffer.byteLength(physical),sha(Buffer.from(physical))]).toEqual([136520,'0701cdebc4d42723df83ec3524622470fee3322a8f1cadeec3426070f797dcb0']);
  const prior=projectD298AdminCombinationBargainAgreementIndexHistoricalInput(file,physical);
  expect([Buffer.byteLength(prior),sha(Buffer.from(prior))]).toEqual([135699,'9dab854e9ae3324477e0604c51e22b26fb6e30ca170510abb642d8d21cd9528d']);
  for(const invalid of [prior,physical+'\n',physical.slice(1),''])expect(()=>projectD298AdminCombinationBargainAgreementIndexHistoricalInput(file,invalid)).toThrow('complete current source differs');
  const v1='workers-ts/src/routes/v1/index.ts',physicalV1=readFileSync(resolve(root,v1),'utf8');
  const unchanged=projectAdminReadLegacyEntryHistoricalInput(v1,physicalV1);
  expect([Buffer.byteLength(unchanged),sha(Buffer.from(unchanged))]).toEqual([201058,'7ea91458615ec8fb1eaed0eb4636bab3e009d95010997280e7814ee0c099ec19']);
  expect(projectD298AdminCombinationBargainAgreementIndexHistoricalInput(v1,unchanged)).toBe(unchanged);
 });
});
