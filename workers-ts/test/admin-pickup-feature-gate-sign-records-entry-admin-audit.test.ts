import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,it,expect} from 'vitest';
import {buildAdminFrontendApiAuditReport} from '../scripts/admin-frontend-api-audit';
import {decodeMembershipAuditBytes} from './helpers/membershipAuditReaderSourceBinding';
import {restoreAdminPickupFeatureGateSignRecordsEntryAdminReport} from './helpers/adminPickupFeatureGateSignRecordsEntryAdminAudit';
import {projectAdminPickupFeatureGateSignRecordsEntryHistoricalInput} from './helpers/adminPickupFeatureGateSignRecordsEntryHistoricalInput';
import {verifyWorkHistoryAdminReport} from './helpers/workHistoryAdminAudit';
const root=resolve(import.meta.dirname,'../..');
const sha=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex');
const encode=(v:unknown)=>Buffer.from(JSON.stringify(v,null,2)+'\n');
let cached:ReturnType<typeof buildAdminFrontendApiAuditReport>|undefined;
const live=()=>structuredClone(cached??=buildAdminFrontendApiAuditReport());
describe('actual Admin pickup feature gate definition read and legacy sign records entry audit successor',()=>{
 it('binds all2104 actual backend AST route rows and the one bounded pickup feature gate definition read while retaining every previous executable call variant',()=>{
  const report=live(),raw=encode(report);
  expect([sha(raw),raw.byteLength]).toEqual(['5e849fa045de96e6d7f613287129ba67da71f45af1de8832821a019fa7a67a4a',786285]);
  expect(report.backend.registeredRoutes).toHaveLength(2104);
  const additions=[['GET','/diy/get_store_status','AdminPickupFeatureGateCompatibility.status','executable']];
  expect([957].map(i=>{const r=report.backend.registeredRoutes[i]!;return [r.method,r.path,r.handler,r.availability];})).toEqual(additions);
  expect(report.backend.registeredRoutes.filter(r=>r.handler.startsWith('AdminPickupFeatureGateCompatibility.')).map(r=>[r.method,r.path,r.handler,r.availability])).toEqual(additions);
  expect(report.counts).toEqual({callSites:831,pathVariants:869,registered:869,executable:869,controlledUnavailable:0,unregistered:0,unresolved:0});
  for(const row of [{file:report.backend.file,sha256:report.backend.sha256},...report.backend.rootRouteSources,...report.frontendSources]){
   const source=readFileSync(resolve(root,row.file),'utf8').replace(/\r\n?/gu,'\n');expect(sha(Buffer.from(source)),row.file).toBe(row.sha256);
  }
  expect(report.frontendSources).toHaveLength(130);
  const prior=restoreAdminPickupFeatureGateSignRecordsEntryAdminReport(raw);
  expect([sha(prior),prior.byteLength]).toEqual(['3c2c49aa42a470e37308d7aebc7179a87b24c1130c77c0c57218326499798f4f',786078]);
  const restored=JSON.parse(decodeMembershipAuditBytes(prior)) as typeof report;
  expect(restored.backend.registeredRoutes).toHaveLength(2103);
  expect(restored.calls).toEqual(report.calls);expect(restored.frontendSources).toEqual(report.frontendSources);expect(restored.backend.rootRouteSources).toEqual(report.backend.rootRouteSources);
  expect(restored.backend.registeredRoutes.some(row=>row.handler.startsWith('AdminPickupFeatureGateCompatibility.'))).toBe(false);
  expect(sha(encode(report))).toBe(sha(raw));expect(()=>verifyWorkHistoryAdminReport(raw)).not.toThrow();
 });
 it('requires the complete actual D303 audit report, refusing predecessor, extra, duplicate, reordered, shifted and unknown report bodies',()=>{
  const raw=encode(live()),prior=restoreAdminPickupFeatureGateSignRecordsEntryAdminReport(raw);
  const missing=live();missing.backend.registeredRoutes.splice(957,1);
  const extra=live();extra.backend.registeredRoutes.push(extra.backend.registeredRoutes[957]!);
  const shifted=live();shifted.backend.registeredRoutes[0]!.line++;
  const reordered=live();reordered.backend.registeredRoutes.reverse();
  const rootChanged=live();rootChanged.backend.rootRouteSources[2]!.sha256='0'.repeat(64);
  const currentChanged=live();currentChanged.backend.sha256='0'.repeat(64);
  const frontendChanged=live();frontendChanged.frontendSources[0]!.sha256='0'.repeat(64);
  const methodChanged=live();methodChanged.backend.registeredRoutes[957]!.method='POST';
  for(const invalid of [prior,encode(missing),encode(extra),encode(shifted),encode(reordered),encode(rootChanged),encode(currentChanged),encode(frontendChanged),encode(methodChanged),Buffer.concat([raw,Buffer.from('\n')])])
   expect(()=>restoreAdminPickupFeatureGateSignRecordsEntryAdminReport(invalid)).toThrow();
 });
 it('checks the sole changed physical Admin AST source before D302 projection and leaves the exact existing v1 route source unchanged',()=>{
  const file='workers-ts/src/routes/adminapi.ts',physical=readFileSync(resolve(root,file),'utf8');
  expect([Buffer.byteLength(physical),sha(Buffer.from(physical))]).toEqual([139342,'164d5c4d916740faea1f2a9194b2fb46ba5bc27b6bf0c2638ede9173294af198']);
  const prior=projectAdminPickupFeatureGateSignRecordsEntryHistoricalInput(file,physical);
  expect([Buffer.byteLength(prior),sha(Buffer.from(prior))]).toEqual([138983,'81b3c88ef9c72a0925605b84ad860f3ef64f1681cb9325a19a4b5e80c59d121c']);
  for(const invalid of [prior,physical+'\n',physical.slice(1),''])expect(()=>projectAdminPickupFeatureGateSignRecordsEntryHistoricalInput(file,invalid)).toThrow('complete current source differs');
  const v1='workers-ts/src/routes/v1/index.ts',unchanged=readFileSync(resolve(root,v1),'utf8');
  expect([Buffer.byteLength(unchanged),sha(Buffer.from(unchanged))]).toEqual([201058,'7ea91458615ec8fb1eaed0eb4636bab3e009d95010997280e7814ee0c099ec19']);
  expect(projectAdminPickupFeatureGateSignRecordsEntryHistoricalInput(v1,unchanged)).toBe(unchanged);
 });
});
