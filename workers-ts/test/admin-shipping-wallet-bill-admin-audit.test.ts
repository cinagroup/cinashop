import {projectAdminReadLegacyEntryHistoricalInput} from './helpers/adminReadLegacyEntryHistoricalInput';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,it,expect} from 'vitest';
import {buildAdminFrontendApiAuditReport} from '../scripts/admin-frontend-api-audit';
import {decodeMembershipAuditBytes} from './helpers/membershipAuditReaderSourceBinding';
import {restoreD294AdminShippingWalletBillAdminReport} from './helpers/adminShippingWalletBillAdminAudit';
import {restoreAdminIntegralDiscountGrowthRecordsAdminReport} from './helpers/adminIntegralDiscountGrowthRecordsAdminAudit';
import {projectD294AdminShippingWalletBillHistoricalInput} from './helpers/adminShippingWalletBillHistoricalInput';
import {projectAdminIntegralDiscountGrowthRecordsHistoricalInput} from './helpers/adminIntegralDiscountGrowthRecordsHistoricalInput';
import {verifyWorkHistoryAdminReport} from './helpers/workHistoryAdminAudit';

const root=resolve(import.meta.dirname,'../..');
const sha=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex');
const encode=(v:unknown)=>Buffer.from(JSON.stringify(v,null,2)+'\n');
let cached:ReturnType<typeof buildAdminFrontendApiAuditReport>|undefined;
const physicalLive=()=>structuredClone(cached??=buildAdminFrontendApiAuditReport());
const live=()=>JSON.parse(decodeMembershipAuditBytes(restoreAdminIntegralDiscountGrowthRecordsAdminReport(encode(physicalLive())))) as ReturnType<typeof buildAdminFrontendApiAuditReport>;
describe('actual Admin shipping reads and wallet notice source audit successor',()=>{
 it('binds all2071 real backend AST route rows and the three shipping reads while retaining every previous executable call variant',()=>{
  const report=live(),raw=encode(report);
  expect([sha(raw),raw.byteLength]).toEqual(['434a6333541b3a4099e5427861bb8b22856dbe302e664e3e25b88f5c122779a4',779041]);
  expect(report.backend.registeredRoutes).toHaveLength(2071);
  expect(report.backend.registeredRoutes.slice(866,869).map(r=>[r.method,r.path,r.handler,r.availability])).toEqual([
   ['GET','/setting/shipping_templates/list','AdminShippingReadCompatibility.list','executable'],
   ['GET','/setting/shipping_templates/:id/edit','AdminShippingReadCompatibility.detail','executable'],
   ['GET','/setting/shipping_templates/city_list','AdminShippingReadCompatibility.cities','executable'],
  ]);
  expect(report.counts).toEqual({callSites:831,pathVariants:869,registered:869,executable:869,controlledUnavailable:0,unregistered:0,unresolved:0});
  for(const row of [{file:report.backend.file,sha256:report.backend.sha256},...report.backend.rootRouteSources,...report.frontendSources]){
   const physical=readFileSync(resolve(root,row.file),'utf8');
   const source=projectAdminIntegralDiscountGrowthRecordsHistoricalInput(row.file,physical).replace(/\r\n?/gu,'\n');
   expect(sha(Buffer.from(source)),row.file).toBe(row.sha256);
  }
  expect(report.frontendSources).toHaveLength(130);
  const prior=restoreD294AdminShippingWalletBillAdminReport(raw);
  expect([sha(prior),prior.byteLength]).toEqual(['14e831af407dd9f37b9cd6d78d618d7415d746527617b55bd1d80691f8861324',778394]);
  const restored=JSON.parse(decodeMembershipAuditBytes(prior)) as typeof report;
  expect(restored.backend.registeredRoutes).toHaveLength(2068);
  expect(restored.calls).toEqual(report.calls);expect(restored.frontendSources).toEqual(report.frontendSources);
  expect(restored.backend.rootRouteSources).toEqual(report.backend.rootRouteSources);
  expect(sha(encode(report))).toBe(sha(raw));expect(()=>verifyWorkHistoryAdminReport(encode(physicalLive()))).not.toThrow();
 });
 it('requires the complete actual D294 report, rejecting prior, extra, reordered, shifted, root-source and unknown report bodies',()=>{
  const raw=encode(live()),prior=restoreD294AdminShippingWalletBillAdminReport(raw);
  const missing=live();missing.backend.registeredRoutes.splice(866,1);
  const extra=live();extra.backend.registeredRoutes.push(extra.backend.registeredRoutes[866]!);
  const shifted=live();shifted.backend.registeredRoutes[0]!.line++;
  const reordered=live();reordered.backend.registeredRoutes.reverse();
  const rootChanged=live();rootChanged.backend.rootRouteSources[2]!.sha256='0'.repeat(64);
  const currentChanged=live();currentChanged.backend.sha256='0'.repeat(64);
  for(const invalid of [prior,encode(missing),encode(extra),encode(shifted),encode(reordered),encode(rootChanged),encode(currentChanged),Buffer.concat([raw,Buffer.from('\n')])])
   expect(()=>restoreD294AdminShippingWalletBillAdminReport(invalid)).toThrow();
 });
 it('checks the sole changed physical Admin AST source before D293 projection and leaves the exact existing v1 route source unchanged',()=>{
  const file='workers-ts/src/routes/adminapi.ts',physical=projectAdminIntegralDiscountGrowthRecordsHistoricalInput(file,readFileSync(resolve(root,file),'utf8'));
  expect([Buffer.byteLength(physical),sha(Buffer.from(physical))]).toEqual([132241,'a0b6c759c7af6b79452b05e4b0878212f1d2b1a47e94a748c5c6290fd7fb70f9']);
  const prior=projectD294AdminShippingWalletBillHistoricalInput(file,physical);
  expect([Buffer.byteLength(prior),sha(Buffer.from(prior))]).toEqual([131659,'a2255699423b75eeedf1f9257b98074f03064fab8d4f1f2621e5bc28c818ec4e']);
  for(const invalid of [prior,physical+'\n',physical.slice(1),''])expect(()=>projectD294AdminShippingWalletBillHistoricalInput(file,invalid)).toThrow('complete current source differs');
  const v1='workers-ts/src/routes/v1/index.ts',physicalV1=readFileSync(resolve(root,v1),'utf8');
  const unchanged=projectAdminReadLegacyEntryHistoricalInput(v1,physicalV1);
  expect([Buffer.byteLength(unchanged),sha(Buffer.from(unchanged))]).toEqual([201058,'7ea91458615ec8fb1eaed0eb4636bab3e009d95010997280e7814ee0c099ec19']);
  expect(projectD294AdminShippingWalletBillHistoricalInput(v1,unchanged)).toBe(unchanged);
 });
});
