import {projectAdminReadLegacyEntryHistoricalInput} from './helpers/adminReadLegacyEntryHistoricalInput';
import {restoreAdminGeographicPaidMembershipRightsEntryAdminReport} from './helpers/adminGeographicPaidMembershipRightsEntryAdminAudit';
import {projectAdminGeographicPaidMembershipRightsEntryHistoricalInput} from './helpers/adminGeographicPaidMembershipRightsEntryHistoricalInput';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,it,expect} from 'vitest';
import {buildAdminFrontendApiAuditReport} from '../scripts/admin-frontend-api-audit';
import {decodeMembershipAuditBytes} from './helpers/membershipAuditReaderSourceBinding';
import {restoreD300AdminPaidMembershipSpendingEntryAdminReport} from './helpers/adminPaidMembershipSpendingEntryAdminAudit';
import {projectD300AdminPaidMembershipSpendingEntryHistoricalInput} from './helpers/adminPaidMembershipSpendingEntryHistoricalInput';
import {verifyWorkHistoryAdminReport} from './helpers/workHistoryAdminAudit';

const root=resolve(import.meta.dirname,'../..');
const sha=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex');
const encode=(v:unknown)=>Buffer.from(JSON.stringify(v,null,2)+'\n');
let cached:ReturnType<typeof buildAdminFrontendApiAuditReport>|undefined;
const physicalLive=()=>structuredClone(cached??=buildAdminFrontendApiAuditReport());
const live=()=>JSON.parse(decodeMembershipAuditBytes(restoreAdminGeographicPaidMembershipRightsEntryAdminReport(encode(physicalLive())))) as ReturnType<typeof buildAdminFrontendApiAuditReport>;
describe('actual Admin paid membership definition reads and legacy spending entry source audit successor',()=>{
 it('binds all2101 actual backend AST route rows and the four bounded membership definition reads while retaining every previous executable call variant',()=>{
  const report=live(),raw=encode(report);
  expect([sha(raw),raw.byteLength]).toEqual(['2e75c4a57f37b99b39c39f48bcafff4901493cf3e3892174d8fdec7fcf343204',785652]);
  expect(report.backend.registeredRoutes).toHaveLength(2101);
  const additions=[
   ['GET','/user/member/ship','AdminPaidMembershipDefinitionCompatibility.plans','executable'],
   ['GET','/user/member/ship_select','AdminPaidMembershipDefinitionCompatibility.planSelect','executable'],
   ['GET','/user/member/agreement','AdminPaidMembershipDefinitionCompatibility.membershipAgreement','executable'],
   ['GET','/user/member/right','AdminPaidMembershipDefinitionCompatibility.rights','executable'],
  ];
  expect([384,385,386,387].map(i=>{const r=report.backend.registeredRoutes[i]!;return [r.method,r.path,r.handler,r.availability];})).toEqual(additions);
  expect(report.backend.registeredRoutes.filter(r=>r.handler.startsWith('AdminPaidMembershipDefinitionCompatibility.')).map(r=>[r.method,r.path,r.handler,r.availability])).toEqual(additions);
  expect(report.counts).toEqual({callSites:831,pathVariants:869,registered:869,executable:869,controlledUnavailable:0,unregistered:0,unresolved:0});
  for(const row of [{file:report.backend.file,sha256:report.backend.sha256},...report.backend.rootRouteSources,...report.frontendSources]){
   const source=projectAdminGeographicPaidMembershipRightsEntryHistoricalInput(row.file,readFileSync(resolve(root,row.file),'utf8')).replace(/\r\n?/gu,'\n');
   expect(sha(Buffer.from(source)),row.file).toBe(row.sha256);
  }
  expect(report.frontendSources).toHaveLength(130);
  const prior=restoreD300AdminPaidMembershipSpendingEntryAdminReport(raw);
  expect([sha(prior),prior.byteLength]).toEqual(['ce2f89bcfe64d015d35c735f24b378312e81003d7c7c1ae174f51648006f1b20',784782]);
  const restored=JSON.parse(decodeMembershipAuditBytes(prior)) as typeof report;
  expect(restored.backend.registeredRoutes).toHaveLength(2097);
  expect(restored.calls).toEqual(report.calls);expect(restored.frontendSources).toEqual(report.frontendSources);
  expect(restored.backend.rootRouteSources).toEqual(report.backend.rootRouteSources);
  const existing=(r:typeof report)=>r.backend.registeredRoutes.filter(row=>row.handler.startsWith('AdminPaidMembership.')||row.handler.startsWith('AdminPaidMembershipConfig.')).map(({line,...row})=>row);
  expect(existing(report)).toEqual(existing(restored));expect(existing(report).length).toBeGreaterThan(10);
  expect(restored.backend.registeredRoutes.some(row=>row.handler.startsWith('AdminPaidMembershipDefinitionCompatibility.'))).toBe(false);
  expect(sha(encode(report))).toBe(sha(raw));expect(()=>verifyWorkHistoryAdminReport(encode(physicalLive()))).not.toThrow();
 });
 it('requires the complete actual D300 report, refusing predecessor, extra, duplicate, reordered, shifted, root-source and unknown report bodies',()=>{
  const raw=encode(live()),prior=restoreD300AdminPaidMembershipSpendingEntryAdminReport(raw);
  const missing=live();missing.backend.registeredRoutes.splice(384,1);
  const extra=live();extra.backend.registeredRoutes.push(extra.backend.registeredRoutes[385]!);
  const shifted=live();shifted.backend.registeredRoutes[0]!.line++;
  const reordered=live();reordered.backend.registeredRoutes.reverse();
  const rootChanged=live();rootChanged.backend.rootRouteSources[2]!.sha256='0'.repeat(64);
  const currentChanged=live();currentChanged.backend.sha256='0'.repeat(64);
  const frontendChanged=live();frontendChanged.frontendSources[0]!.sha256='0'.repeat(64);
  const methodChanged=live();methodChanged.backend.registeredRoutes[384]!.method='POST';
  for(const invalid of [prior,encode(missing),encode(extra),encode(shifted),encode(reordered),encode(rootChanged),encode(currentChanged),encode(frontendChanged),encode(methodChanged),Buffer.concat([raw,Buffer.from('\n')])])
   expect(()=>restoreD300AdminPaidMembershipSpendingEntryAdminReport(invalid)).toThrow();
 });
 it('checks the sole changed physical Admin AST source before D299 projection and leaves the exact existing v1 route source unchanged',()=>{
  const file='workers-ts/src/routes/adminapi.ts',physical=projectAdminGeographicPaidMembershipRightsEntryHistoricalInput(file,readFileSync(resolve(root,file),'utf8'));
  expect([Buffer.byteLength(physical),sha(Buffer.from(physical))]).toEqual([138210,'dfed66d63096baa1a0323e4226c6ab1ea8211540b0fac5af8acc915576527d7b']);
  const prior=projectD300AdminPaidMembershipSpendingEntryHistoricalInput(file,physical);
  expect([Buffer.byteLength(prior),sha(Buffer.from(prior))]).toEqual([137293,'c510be50ddd601f57a5a8981ae2a3825a46652aed8a75d072a6915aa0f2bad1c']);
  for(const invalid of [prior,physical+'\n',physical.slice(1),''])expect(()=>projectD300AdminPaidMembershipSpendingEntryHistoricalInput(file,invalid)).toThrow('complete current source differs');
  const v1='workers-ts/src/routes/v1/index.ts',physicalV1=readFileSync(resolve(root,v1),'utf8');
  const unchanged=projectAdminReadLegacyEntryHistoricalInput(v1,physicalV1);
  expect([Buffer.byteLength(unchanged),sha(Buffer.from(unchanged))]).toEqual([201058,'7ea91458615ec8fb1eaed0eb4636bab3e009d95010997280e7814ee0c099ec19']);
  expect(projectD300AdminPaidMembershipSpendingEntryHistoricalInput(v1,unchanged)).toBe(unchanged);
 });
});
