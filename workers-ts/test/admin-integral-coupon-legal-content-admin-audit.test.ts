import {projectAdminReadLegacyEntryHistoricalInput} from './helpers/adminReadLegacyEntryHistoricalInput';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,it,expect} from 'vitest';
import {buildAdminFrontendApiAuditReport} from '../scripts/admin-frontend-api-audit';
import {decodeMembershipAuditBytes} from './helpers/membershipAuditReaderSourceBinding';
import {restoreD299AdminIntegralCouponLegalContentAdminReport} from './helpers/adminIntegralCouponLegalContentAdminAudit';
import {projectD299AdminIntegralCouponLegalContentHistoricalInput} from './helpers/adminIntegralCouponLegalContentHistoricalInput';
import {restoreAdminPaidMembershipSpendingEntryAdminReport} from './helpers/adminPaidMembershipSpendingEntryAdminAudit';
import {projectAdminPaidMembershipSpendingEntryHistoricalInput} from './helpers/adminPaidMembershipSpendingEntryHistoricalInput';
import {verifyWorkHistoryAdminReport} from './helpers/workHistoryAdminAudit';

const root=resolve(import.meta.dirname,'../..');
const sha=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex');
const encode=(v:unknown)=>Buffer.from(JSON.stringify(v,null,2)+'\n');
let cached:ReturnType<typeof buildAdminFrontendApiAuditReport>|undefined;
const physicalLive=()=>structuredClone(cached??=buildAdminFrontendApiAuditReport());
const live=()=>JSON.parse(decodeMembershipAuditBytes(restoreAdminPaidMembershipSpendingEntryAdminReport(encode(physicalLive())))) as ReturnType<typeof buildAdminFrontendApiAuditReport>;
describe('actual Admin integral and coupon definition reads and legacy legal content source audit successor',()=>{
 it('binds all2097 actual backend AST route rows and the four bounded integral and coupon definition reads while retaining every previous executable call variant',()=>{
  const report=live(),raw=encode(report);
  expect([sha(raw),raw.byteLength]).toEqual(['ce2f89bcfe64d015d35c735f24b378312e81003d7c7c1ae174f51648006f1b20',784782]);
  expect(report.backend.registeredRoutes).toHaveLength(2097);
  expect([600,601,1080,1170].map(i=>{const r=report.backend.registeredRoutes[i]!;return [r.method,r.path,r.handler,r.availability];})).toEqual([
   ['GET','/marketing/integral_product','AdminIntegralCouponDefinitionRead.integralList','executable'],
   ['GET','/marketing/integral/:id{[0-9]+}','AdminIntegralCouponDefinitionRead.integralDetail','executable'],
   ['GET','/marketing/coupon/list','AdminIntegralCouponDefinitionRead.templateList','executable'],
   ['GET','/marketing/coupon/released','AdminIntegralCouponDefinitionRead.issueList','executable'],
  ]);
  expect(report.counts).toEqual({callSites:831,pathVariants:869,registered:869,executable:869,controlledUnavailable:0,unregistered:0,unresolved:0});
  for(const row of [{file:report.backend.file,sha256:report.backend.sha256},...report.backend.rootRouteSources,...report.frontendSources]){
   const source=projectAdminPaidMembershipSpendingEntryHistoricalInput(row.file,readFileSync(resolve(root,row.file),'utf8')).replace(/\r\n?/gu,'\n');
   expect(sha(Buffer.from(source)),row.file).toBe(row.sha256);
  }
  expect(report.frontendSources).toHaveLength(130);
  const prior=restoreD299AdminIntegralCouponLegalContentAdminReport(raw);
  expect([sha(prior),prior.byteLength]).toEqual(['03e6500066a20cb309b5ebbe03cd520dca2d5cc0d1209aef404a2381d181e292',783916]);
  const restored=JSON.parse(decodeMembershipAuditBytes(prior)) as typeof report;
  expect(restored.backend.registeredRoutes).toHaveLength(2093);
  expect(restored.calls).toEqual(report.calls);expect(restored.frontendSources).toEqual(report.frontendSources);
  expect(restored.backend.rootRouteSources).toEqual(report.backend.rootRouteSources);
  const existing=(r:typeof report)=>r.backend.registeredRoutes.filter(row=>row.path.startsWith('/marketing/integral/category')||row.path.startsWith('/marketing/coupon-records')||row.path.startsWith('/activity/integral-batch')).map(({line,...row})=>row);
  expect(existing(report)).toEqual(existing(restored));expect(existing(report).length).toBeGreaterThan(2);
  expect(report.backend.registeredRoutes.some(row=>row.path==='/marketing/integral')).toBe(false);
  expect(sha(encode(report))).toBe(sha(raw));expect(()=>verifyWorkHistoryAdminReport(encode(physicalLive()))).not.toThrow();
 });
 it('requires the complete actual D299 report, refusing predecessor, extra, duplicate, reordered, shifted, root-source and unknown report bodies',()=>{
  const raw=encode(live()),prior=restoreD299AdminIntegralCouponLegalContentAdminReport(raw);
  const missing=live();missing.backend.registeredRoutes.splice(600,1);
  const extra=live();extra.backend.registeredRoutes.push(extra.backend.registeredRoutes[601]!);
  const shifted=live();shifted.backend.registeredRoutes[0]!.line++;
  const reordered=live();reordered.backend.registeredRoutes.reverse();
  const rootChanged=live();rootChanged.backend.rootRouteSources[2]!.sha256='0'.repeat(64);
  const currentChanged=live();currentChanged.backend.sha256='0'.repeat(64);
  for(const invalid of [prior,encode(missing),encode(extra),encode(shifted),encode(reordered),encode(rootChanged),encode(currentChanged),Buffer.concat([raw,Buffer.from('\n')])])
   expect(()=>restoreD299AdminIntegralCouponLegalContentAdminReport(invalid)).toThrow();
 });
 it('checks the sole changed physical Admin AST source before D298 projection and leaves the exact existing v1 route source unchanged',()=>{
  const file='workers-ts/src/routes/adminapi.ts',physical=projectAdminPaidMembershipSpendingEntryHistoricalInput(file,readFileSync(resolve(root,file),'utf8'));
  expect([Buffer.byteLength(physical),sha(Buffer.from(physical))]).toEqual([137293,'c510be50ddd601f57a5a8981ae2a3825a46652aed8a75d072a6915aa0f2bad1c']);
  const prior=projectD299AdminIntegralCouponLegalContentHistoricalInput(file,physical);
  expect([Buffer.byteLength(prior),sha(Buffer.from(prior))]).toEqual([136520,'0701cdebc4d42723df83ec3524622470fee3322a8f1cadeec3426070f797dcb0']);
  for(const invalid of [prior,physical+'\n',physical.slice(1),''])expect(()=>projectD299AdminIntegralCouponLegalContentHistoricalInput(file,invalid)).toThrow('complete current source differs');
  const v1='workers-ts/src/routes/v1/index.ts',physicalV1=readFileSync(resolve(root,v1),'utf8');
  const unchanged=projectAdminReadLegacyEntryHistoricalInput(v1,physicalV1);
  expect([Buffer.byteLength(unchanged),sha(Buffer.from(unchanged))]).toEqual([201058,'7ea91458615ec8fb1eaed0eb4636bab3e009d95010997280e7814ee0c099ec19']);
  expect(projectD299AdminIntegralCouponLegalContentHistoricalInput(v1,unchanged)).toBe(unchanged);
 });
});
