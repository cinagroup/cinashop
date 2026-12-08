import {projectAdminReadLegacyEntryHistoricalInput} from './helpers/adminReadLegacyEntryHistoricalInput';
import {restoreAdminRefundReasonPointsLedgerEntryAdminReport} from './helpers/adminRefundReasonPointsLedgerEntryAdminAudit';
import {projectAdminRefundReasonPointsLedgerEntryHistoricalInput} from './helpers/adminRefundReasonPointsLedgerEntryHistoricalInput';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,it,expect} from 'vitest';
import {buildAdminFrontendApiAuditReport} from '../scripts/admin-frontend-api-audit';
import {decodeMembershipAuditBytes} from './helpers/membershipAuditReaderSourceBinding';
import {restoreD301AdminGeographicPaidMembershipRightsEntryAdminReport} from './helpers/adminGeographicPaidMembershipRightsEntryAdminAudit';
import {projectD301AdminGeographicPaidMembershipRightsEntryHistoricalInput} from './helpers/adminGeographicPaidMembershipRightsEntryHistoricalInput';
import {verifyWorkHistoryAdminReport} from './helpers/workHistoryAdminAudit';
const root=resolve(import.meta.dirname,'../..');
const sha=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex');
const encode=(v:unknown)=>Buffer.from(JSON.stringify(v,null,2)+'\n');
let cached:ReturnType<typeof buildAdminFrontendApiAuditReport>|undefined;
const physicalLive=()=>structuredClone(cached??=buildAdminFrontendApiAuditReport());
const live=()=>JSON.parse(decodeMembershipAuditBytes(restoreAdminRefundReasonPointsLedgerEntryAdminReport(encode(physicalLive())))) as ReturnType<typeof buildAdminFrontendApiAuditReport>;
describe('actual Admin geographic definition read and legacy paid membership rights entry audit successor',()=>{
 it('binds all2102 actual backend AST route rows and the one bounded geographic definition read while retaining every previous executable call variant',()=>{
  const report=live(),raw=encode(report);
  expect([sha(raw),raw.byteLength]).toEqual(['5ed0925a0ab27ffb08a42a80e8f22bb9dcfabafc651ba50df82a0f1e7443fde3',785872]);
  expect(report.backend.registeredRoutes).toHaveLength(2102);
  const additions=[['GET','/setting/city/list/:parent_id','AdminGeographicDefinitionCompatibility.children','executable']];
  expect([897].map(i=>{const r=report.backend.registeredRoutes[i]!;return [r.method,r.path,r.handler,r.availability];})).toEqual(additions);
  expect(report.backend.registeredRoutes.filter(r=>r.handler.startsWith('AdminGeographicDefinitionCompatibility.')).map(r=>[r.method,r.path,r.handler,r.availability])).toEqual(additions);
  expect(report.counts).toEqual({callSites:831,pathVariants:869,registered:869,executable:869,controlledUnavailable:0,unregistered:0,unresolved:0});
  for(const row of [{file:report.backend.file,sha256:report.backend.sha256},...report.backend.rootRouteSources,...report.frontendSources]){
   const source=projectAdminRefundReasonPointsLedgerEntryHistoricalInput(row.file,readFileSync(resolve(root,row.file),'utf8')).replace(/\r\n?/gu,'\n');expect(sha(Buffer.from(source)),row.file).toBe(row.sha256);
  }
  expect(report.frontendSources).toHaveLength(130);
  const prior=restoreD301AdminGeographicPaidMembershipRightsEntryAdminReport(raw);
  expect([sha(prior),prior.byteLength]).toEqual(['2e75c4a57f37b99b39c39f48bcafff4901493cf3e3892174d8fdec7fcf343204',785652]);
  const restored=JSON.parse(decodeMembershipAuditBytes(prior)) as typeof report;
  expect(restored.backend.registeredRoutes).toHaveLength(2101);
  expect(restored.calls).toEqual(report.calls);expect(restored.frontendSources).toEqual(report.frontendSources);expect(restored.backend.rootRouteSources).toEqual(report.backend.rootRouteSources);
  expect(restored.backend.registeredRoutes.some(row=>row.handler.startsWith('AdminGeographicDefinitionCompatibility.'))).toBe(false);
  expect(sha(encode(report))).toBe(sha(raw));expect(()=>verifyWorkHistoryAdminReport(encode(physicalLive()))).not.toThrow();
 });
 it('requires the complete actual D301 audit report, refusing predecessor, extra, duplicate, reordered, shifted and unknown report bodies',()=>{
  const raw=encode(live()),prior=restoreD301AdminGeographicPaidMembershipRightsEntryAdminReport(raw);
  const missing=live();missing.backend.registeredRoutes.splice(897,1);
  const extra=live();extra.backend.registeredRoutes.push(extra.backend.registeredRoutes[897]!);
  const shifted=live();shifted.backend.registeredRoutes[0]!.line++;
  const reordered=live();reordered.backend.registeredRoutes.reverse();
  const rootChanged=live();rootChanged.backend.rootRouteSources[2]!.sha256='0'.repeat(64);
  const currentChanged=live();currentChanged.backend.sha256='0'.repeat(64);
  const frontendChanged=live();frontendChanged.frontendSources[0]!.sha256='0'.repeat(64);
  const methodChanged=live();methodChanged.backend.registeredRoutes[897]!.method='POST';
  for(const invalid of [prior,encode(missing),encode(extra),encode(shifted),encode(reordered),encode(rootChanged),encode(currentChanged),encode(frontendChanged),encode(methodChanged),Buffer.concat([raw,Buffer.from('\n')])])
   expect(()=>restoreD301AdminGeographicPaidMembershipRightsEntryAdminReport(invalid)).toThrow();
 });
 it('checks the sole changed physical Admin AST source before D300 projection and leaves the exact existing v1 route source unchanged',()=>{
  const file='workers-ts/src/routes/adminapi.ts',physical=projectAdminRefundReasonPointsLedgerEntryHistoricalInput(file,readFileSync(resolve(root,file),'utf8'));
  expect([Buffer.byteLength(physical),sha(Buffer.from(physical))]).toEqual([138613,'4635f5a5346f78615ccbc725bf2df37178e61c951b47615313b6358d462bb501']);
  const prior=projectD301AdminGeographicPaidMembershipRightsEntryHistoricalInput(file,physical);
  expect([Buffer.byteLength(prior),sha(Buffer.from(prior))]).toEqual([138210,'dfed66d63096baa1a0323e4226c6ab1ea8211540b0fac5af8acc915576527d7b']);
  for(const invalid of [prior,physical+'\n',physical.slice(1),''])expect(()=>projectD301AdminGeographicPaidMembershipRightsEntryHistoricalInput(file,invalid)).toThrow('complete current source differs');
  const v1='workers-ts/src/routes/v1/index.ts',physicalV1=readFileSync(resolve(root,v1),'utf8');
  const unchanged=projectAdminReadLegacyEntryHistoricalInput(v1,physicalV1);
  expect([Buffer.byteLength(unchanged),sha(Buffer.from(unchanged))]).toEqual([201058,'7ea91458615ec8fb1eaed0eb4636bab3e009d95010997280e7814ee0c099ec19']);
  expect(projectD301AdminGeographicPaidMembershipRightsEntryHistoricalInput(v1,unchanged)).toBe(unchanged);
 });
});
