/** Real current AST report plus an exact test-only inverse to the observed D308 report. */
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {buildAdminFrontendApiAuditReport} from '../scripts/admin-frontend-api-audit';
import {decodeMembershipAuditBytes} from './helpers/membershipAuditReaderSourceBinding';
import {restoreD309AdminReadLegacyEntryAdminReport as restore} from './helpers/adminReadLegacyEntryAdminAudit';
import {restoreLegacyBrowserEntryAdminReport} from './helpers/legacyBrowserEntryAdminAudit';
import {verifyWorkHistoryAdminReport} from './helpers/workHistoryAdminAudit';
import {projectD309AdminReadLegacyEntryHistoricalInput as project} from './helpers/adminReadLegacyEntryHistoricalInput';
import {projectLegacyBrowserEntryHistoricalInput as projectD313} from './helpers/legacyBrowserEntryHistoricalInput';
const root=resolve(import.meta.dirname,'../..');
const sha=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
const encode=(value:unknown)=>Buffer.from(JSON.stringify(value,null,2)+'\n');
let cached:ReturnType<typeof buildAdminFrontendApiAuditReport>|undefined;
const physicalLive=()=>structuredClone(cached??=buildAdminFrontendApiAuditReport());
const live=()=>JSON.parse(decodeMembershipAuditBytes(restoreLegacyBrowserEntryAdminReport(encode(physicalLive())))) as ReturnType<typeof buildAdminFrontendApiAuditReport>;
const identities=[
 ['GET','/diy/get_product_detail','AdminProductDetailDesign.legacyRead','executable',null],
 ['GET','/api/admin/diy/get_product_detail','AdminProductDetailDesign.legacyRead','executable','workers-ts/src/routes/v1/index.ts'],
];
describe('D309 actual legacy product-detail design GET route audit',()=>{
 it('binds both actual added mounted GETs, every route and all existing executable Admin request calls',()=>{
  const report=live(),raw=encode(report);
  expect([sha(raw),raw.byteLength]).toEqual(['cccace6aacce89ce52bfb59a9554ea5146960d760efa9a0b2adcdfb346150de1',786753]);
  expect(report.backend.registeredRoutes).toHaveLength(2106);
  const identity=(row:(typeof report.backend.registeredRoutes)[number])=>[row.method,row.path,row.handler,row.availability,row.source??null];
  expect([584,1539].map(i=>identity(report.backend.registeredRoutes[i]!))).toEqual(identities);
  expect(report.backend.registeredRoutes.filter(row=>row.handler==='AdminProductDetailDesign.legacyRead').map(identity)).toEqual(identities);
  expect(report.counts).toEqual({callSites:831,pathVariants:869,registered:869,executable:869,controlledUnavailable:0,unregistered:0,unresolved:0});
  expect(report.frontendSources).toHaveLength(130);
  for(const row of [{file:report.backend.file,sha256:report.backend.sha256},...report.backend.rootRouteSources,...report.frontendSources]){
   const physical=projectD313(row.file,readFileSync(resolve(root,row.file),'utf8')).replace(/\r\n?/gu,'\n');
   expect(sha(Buffer.from(physical)),row.file).toBe(row.sha256);
  }
  const prior=restore(raw);
  expect([sha(prior),prior.byteLength]).toEqual(['5e849fa045de96e6d7f613287129ba67da71f45af1de8832821a019fa7a67a4a',786285]);
  const d308=JSON.parse(decodeMembershipAuditBytes(prior)) as typeof report;
  expect(d308.backend.registeredRoutes).toHaveLength(2104);
  expect(d308.backend.registeredRoutes.some(row=>row.handler==='AdminProductDetailDesign.legacyRead')).toBe(false);
  expect(d308.calls).toEqual(report.calls);
  expect(d308.frontendSources).toEqual(report.frontendSources);
  expect(d308.backend.rootRouteSources.slice(0,2)).toEqual(report.backend.rootRouteSources.slice(0,2));
  for(const row of [{file:d308.backend.file,sha256:d308.backend.sha256},d308.backend.rootRouteSources[2]!]){
   const physical=projectD313(row.file,readFileSync(resolve(root,row.file),'utf8'));
   expect(sha(Buffer.from(project(row.file,physical))),row.file).toBe(row.sha256);
  }
  expect(sha(encode(report))).toBe(sha(raw));
  expect(()=>verifyWorkHistoryAdminReport(encode(physicalLive()))).not.toThrow();
 });
 it('rejects old, missing, reordered, duplicate, shifted, root or frontend changed metadata and altered complete reports',()=>{
  const raw=encode(live()),prior=restore(raw);
  const missing=live();missing.backend.registeredRoutes.splice(584,1);
  const extra=live();extra.backend.registeredRoutes.push(extra.backend.registeredRoutes[1539]!);
  const shifted=live();shifted.backend.registeredRoutes[0]!.line++;
  const reordered=live();reordered.backend.registeredRoutes.reverse();
  const root=live();root.backend.rootRouteSources[2]!.sha256='0'.repeat(64);
  const backend=live();backend.backend.sha256='0'.repeat(64);
  const frontend=live();frontend.frontendSources[0]!.sha256='0'.repeat(64);
  const method=live();method.backend.registeredRoutes[1539]!.method='POST';
  for(const bytes of [prior,encode(missing),encode(extra),encode(shifted),encode(reordered),encode(root),encode(backend),encode(frontend),encode(method),Buffer.concat([raw,Buffer.from('\n')])])
   expect(()=>restore(bytes)).toThrow();
 });
});
