import {projectAdminReadLegacyEntryHistoricalInput} from './helpers/adminReadLegacyEntryHistoricalInput';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,it,expect} from 'vitest';
import {buildAdminFrontendApiAuditReport} from '../scripts/admin-frontend-api-audit';
import {decodeMembershipAuditBytes} from './helpers/membershipAuditReaderSourceBinding';
import {restoreD295AdminIntegralDiscountGrowthRecordsAdminReport} from './helpers/adminIntegralDiscountGrowthRecordsAdminAudit';
import {restoreAdminSeckillWechatMemberClauseAdminReport} from './helpers/adminSeckillWechatMemberClauseAdminAudit';
import {projectD295AdminIntegralDiscountGrowthRecordsHistoricalInput} from './helpers/adminIntegralDiscountGrowthRecordsHistoricalInput';
import {projectAdminSeckillWechatMemberClauseHistoricalInput} from './helpers/adminSeckillWechatMemberClauseHistoricalInput';
import {verifyWorkHistoryAdminReport} from './helpers/workHistoryAdminAudit';

const root=resolve(import.meta.dirname,'../..');
const sha=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex');
const encode=(v:unknown)=>Buffer.from(JSON.stringify(v,null,2)+'\n');
let cached:ReturnType<typeof buildAdminFrontendApiAuditReport>|undefined;
const physicalLive=()=>structuredClone(cached??=buildAdminFrontendApiAuditReport());
const live=()=>JSON.parse(decodeMembershipAuditBytes(restoreAdminSeckillWechatMemberClauseAdminReport(encode(physicalLive())))) as ReturnType<typeof buildAdminFrontendApiAuditReport>;
describe('actual Admin integral and discount reads and growth-records source audit successor',()=>{
 it('binds all2075 real backend AST route rows and the four integral and discount reads while retaining every previous executable call variant',()=>{
  const report=live(),raw=encode(report);
  expect([sha(raw),raw.byteLength]).toEqual(['bb37dd5169b1cb09c4c8ff24ad371a884d7f24d4a88464aa3bc5fa7fa8d0ca93',779938]);
  expect(report.backend.registeredRoutes).toHaveLength(2075);
  expect([529,530,609,610].map(i=>{const r=report.backend.registeredRoutes[i]!;return [r.method,r.path,r.handler,r.availability];})).toEqual([
   ['GET','/marketing/integral/category','AdminIntegralDiscountReadCompatibility.integralList','executable'],
   ['GET','/marketing/integral/category/:id','AdminIntegralDiscountReadCompatibility.integralDetail','executable'],
   ['GET','/marketing/discounts/list','AdminIntegralDiscountReadCompatibility.discountList','executable'],
   ['GET','/marketing/discounts/info/:id','AdminIntegralDiscountReadCompatibility.discountDetail','executable'],
  ]);
  expect(report.counts).toEqual({callSites:831,pathVariants:869,registered:869,executable:869,controlledUnavailable:0,unregistered:0,unresolved:0});
  for(const row of [{file:report.backend.file,sha256:report.backend.sha256},...report.backend.rootRouteSources,...report.frontendSources]){
   const physical=readFileSync(resolve(root,row.file),'utf8');
   const source=projectAdminSeckillWechatMemberClauseHistoricalInput(row.file,physical).replace(/\r\n?/gu,'\n');
   expect(sha(Buffer.from(source)),row.file).toBe(row.sha256);
  }
  expect(report.frontendSources).toHaveLength(130);
  const prior=restoreD295AdminIntegralDiscountGrowthRecordsAdminReport(raw);
  expect([sha(prior),prior.byteLength]).toEqual(['434a6333541b3a4099e5427861bb8b22856dbe302e664e3e25b88f5c122779a4',779041]);
  const restored=JSON.parse(decodeMembershipAuditBytes(prior)) as typeof report;
  expect(restored.backend.registeredRoutes).toHaveLength(2071);
  expect(restored.calls).toEqual(report.calls);expect(restored.frontendSources).toEqual(report.frontendSources);
  expect(restored.backend.rootRouteSources).toEqual(report.backend.rootRouteSources);
  expect(sha(encode(report))).toBe(sha(raw));expect(()=>verifyWorkHistoryAdminReport(encode(physicalLive()))).not.toThrow();
 });
 it('requires the complete actual D295 report, rejecting prior, extra, reordered, shifted, root-source and unknown report bodies',()=>{
  const raw=encode(live()),prior=restoreD295AdminIntegralDiscountGrowthRecordsAdminReport(raw);
  const missing=live();missing.backend.registeredRoutes.splice(529,1);
  const extra=live();extra.backend.registeredRoutes.push(extra.backend.registeredRoutes[609]!);
  const shifted=live();shifted.backend.registeredRoutes[0]!.line++;
  const reordered=live();reordered.backend.registeredRoutes.reverse();
  const rootChanged=live();rootChanged.backend.rootRouteSources[2]!.sha256='0'.repeat(64);
  const currentChanged=live();currentChanged.backend.sha256='0'.repeat(64);
  for(const invalid of [prior,encode(missing),encode(extra),encode(shifted),encode(reordered),encode(rootChanged),encode(currentChanged),Buffer.concat([raw,Buffer.from('\n')])])
   expect(()=>restoreD295AdminIntegralDiscountGrowthRecordsAdminReport(invalid)).toThrow();
 });
 it('checks the sole changed physical Admin AST source before D294 projection and leaves the exact existing v1 route source unchanged',()=>{
  const file='workers-ts/src/routes/adminapi.ts',physical=projectAdminSeckillWechatMemberClauseHistoricalInput(file,readFileSync(resolve(root,file),'utf8'));
  expect([Buffer.byteLength(physical),sha(Buffer.from(physical))]).toEqual([133064,'53ff77579e5d6f2f23ecc1a7bf779871b73b0702d9077f59dc0ba7af4f354f24']);
  const prior=projectD295AdminIntegralDiscountGrowthRecordsHistoricalInput(file,physical);
  expect([Buffer.byteLength(prior),sha(Buffer.from(prior))]).toEqual([132241,'a0b6c759c7af6b79452b05e4b0878212f1d2b1a47e94a748c5c6290fd7fb70f9']);
  for(const invalid of [prior,physical+'\n',physical.slice(1),''])expect(()=>projectD295AdminIntegralDiscountGrowthRecordsHistoricalInput(file,invalid)).toThrow('complete current source differs');
  const v1='workers-ts/src/routes/v1/index.ts',physicalV1=readFileSync(resolve(root,v1),'utf8');
  const unchanged=projectAdminReadLegacyEntryHistoricalInput(v1,physicalV1);
  expect([Buffer.byteLength(unchanged),sha(Buffer.from(unchanged))]).toEqual([201058,'7ea91458615ec8fb1eaed0eb4636bab3e009d95010997280e7814ee0c099ec19']);
  expect(projectD295AdminIntegralDiscountGrowthRecordsHistoricalInput(v1,unchanged)).toBe(unchanged);
 });
});
