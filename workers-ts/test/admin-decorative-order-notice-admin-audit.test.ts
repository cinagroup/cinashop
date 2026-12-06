import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,it,expect} from 'vitest';
import {buildAdminFrontendApiAuditReport} from '../scripts/admin-frontend-api-audit';
import {decodeMembershipAuditBytes} from './helpers/membershipAuditReaderSourceBinding';
import {restoreD293AdminDecorativeOrderNoticeAdminReport} from './helpers/adminDecorativeOrderNoticeAdminAudit';
import {restoreAdminShippingWalletBillAdminReport} from './helpers/adminShippingWalletBillAdminAudit';
import {projectD293AdminDecorativeOrderNoticeHistoricalInput} from './helpers/adminDecorativeOrderNoticeHistoricalInput';
import {projectAdminShippingWalletBillHistoricalInput} from './helpers/adminShippingWalletBillHistoricalInput';
import {verifyWorkHistoryAdminReport} from './helpers/workHistoryAdminAudit';

const root=resolve(import.meta.dirname,'../..');
const sha=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex');
const encode=(v:unknown)=>Buffer.from(JSON.stringify(v,null,2)+'\n');
let cached:ReturnType<typeof buildAdminFrontendApiAuditReport>|undefined;
const physicalLive=()=>structuredClone(cached??=buildAdminFrontendApiAuditReport());
const live=()=>JSON.parse(decodeMembershipAuditBytes(restoreAdminShippingWalletBillAdminReport(encode(physicalLive())))) as ReturnType<typeof buildAdminFrontendApiAuditReport>;
describe('actual Admin decorative reads and signed customer order notice source audit successor',()=>{
 it('binds all2068 real backend AST route rows and exactly four added decorative reads, retaining all previous 869 executable call variants',()=>{
  const report=live(),raw=encode(report);
  expect([sha(raw),raw.byteLength]).toEqual(['14e831af407dd9f37b9cd6d78d618d7415d746527617b55bd1d80691f8861324',778394]);
  expect(report.backend.registeredRoutes).toHaveLength(2068);
  expect([1083,1084,1094,1095].map(i=>{const r=report.backend.registeredRoutes[i]!;return [r.method,r.path,r.handler,r.availability];})).toEqual([
   ['GET','/marketing/activity_frame/list','AdminDecorativeReadCompatibility.frameList','executable'],
   ['GET','/marketing/activity_frame/info/:id','AdminDecorativeReadCompatibility.frameDetail','executable'],
   ['GET','/marketing/activity_background/list','AdminDecorativeReadCompatibility.backgroundList','executable'],
   ['GET','/marketing/activity_background/info/:id','AdminDecorativeReadCompatibility.backgroundDetail','executable'],
  ]);
  expect(report.counts).toEqual({callSites:831,pathVariants:869,registered:869,executable:869,controlledUnavailable:0,unregistered:0,unresolved:0});
  for(const row of [{file:report.backend.file,sha256:report.backend.sha256},...report.backend.rootRouteSources,...report.frontendSources]){
   const physical=readFileSync(resolve(root,row.file),'utf8');
   const source=projectAdminShippingWalletBillHistoricalInput(row.file,physical).replace(/\r\n?/gu,'\n');
   expect(sha(Buffer.from(source)),row.file).toBe(row.sha256);
  }
  const prior=restoreD293AdminDecorativeOrderNoticeAdminReport(raw);
  expect([sha(prior),prior.byteLength]).toEqual(['4a575229c4d7ffb874ae714a634bd6edf134c625439d101dfc6442fbbdbfbc93',777497]);
  const restored=JSON.parse(decodeMembershipAuditBytes(prior)) as typeof report;
  expect(restored.backend.registeredRoutes).toHaveLength(2064);
  expect(restored.calls).toEqual(report.calls);expect(restored.frontendSources).toEqual(report.frontendSources);
  expect(restored.backend.rootRouteSources.slice(0,2)).toEqual(report.backend.rootRouteSources.slice(0,2));
  expect(report.backend.rootRouteSources[2]).toEqual({file:'workers-ts/src/routes/v1/index.ts',sha256:'7ea91458615ec8fb1eaed0eb4636bab3e009d95010997280e7814ee0c099ec19'});
  expect(restored.backend.rootRouteSources[2]).toEqual({file:'workers-ts/src/routes/v1/index.ts',sha256:'5c6d8d6afab43012b813604db148838414c67232f05792daf2247e2649f77bd5'});
  expect(sha(encode(report))).toBe(sha(raw));expect(()=>verifyWorkHistoryAdminReport(encode(physicalLive()))).not.toThrow();
 });
 it('requires the exact complete actual D293 report before projection, rejecting prior, extra, reordered, shifted, root-source or unknown report data',()=>{
  const raw=encode(live()),prior=restoreD293AdminDecorativeOrderNoticeAdminReport(raw);
  const missing=live();missing.backend.registeredRoutes.splice(1083,1);
  const extra=live();extra.backend.registeredRoutes.push(extra.backend.registeredRoutes[1094]!);
  const shifted=live();shifted.backend.registeredRoutes[0]!.line++;
  const reordered=live();reordered.backend.registeredRoutes.reverse();
  const rootChanged=live();rootChanged.backend.rootRouteSources[2]!.sha256='0'.repeat(64);
  const currentChanged=live();currentChanged.backend.sha256='0'.repeat(64);
  for(const invalid of [prior,encode(missing),encode(extra),encode(shifted),encode(reordered),encode(rootChanged),encode(currentChanged),Buffer.concat([raw,Buffer.from('\n')])])
   expect(()=>restoreD293AdminDecorativeOrderNoticeAdminReport(invalid)).toThrow();
 });
 it('checks both complete physical changed AST source images before exact D292 projection, refusing forged or already historical inputs',()=>{
  for(const [file,currentBytes,currentSha,priorBytes,priorSha] of [
   ['workers-ts/src/routes/adminapi.ts',131659,'a2255699423b75eeedf1f9257b98074f03064fab8d4f1f2621e5bc28c818ec4e',130874,'1c24111dcc330b3acfb2829d616ae427be5ccbbc85690a473c699fbc15fe0cdd'],
   ['workers-ts/src/routes/v1/index.ts',201058,'7ea91458615ec8fb1eaed0eb4636bab3e009d95010997280e7814ee0c099ec19',200760,'5c6d8d6afab43012b813604db148838414c67232f05792daf2247e2649f77bd5'],
  ] as const){
   const physical=projectAdminShippingWalletBillHistoricalInput(file,readFileSync(resolve(root,file),'utf8'));
   expect([Buffer.byteLength(physical),sha(Buffer.from(physical))]).toEqual([currentBytes,currentSha]);
   const prior=projectD293AdminDecorativeOrderNoticeHistoricalInput(file,physical);
   expect([Buffer.byteLength(prior),sha(Buffer.from(prior))]).toEqual([priorBytes,priorSha]);
   for(const invalid of [prior,physical+'\n',physical.slice(1),''])expect(()=>projectD293AdminDecorativeOrderNoticeHistoricalInput(file,invalid)).toThrow('complete current source differs');
  }
 });
});
