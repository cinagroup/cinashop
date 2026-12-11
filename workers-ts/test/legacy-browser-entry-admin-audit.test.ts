/** Real current AST report plus an exact test-only inverse to the observed D311 report. */
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {buildAdminFrontendApiAuditReport} from '../scripts/admin-frontend-api-audit';
import {decodeMembershipAuditBytes} from './helpers/membershipAuditReaderSourceBinding';
import {restoreD313LegacyBrowserEntryAdminReport as restore} from './helpers/legacyBrowserEntryAdminAudit';
import {projectAdminProductShippingTemplatePredecessor, projectAdminProductShippingTemplateReport, restoreAdminProductShippingTemplateReport} from './helpers/adminProductShippingTemplateAdminAudit';
import {verifyWorkHistoryAdminReport} from './helpers/workHistoryAdminAudit';
import {projectLegacyBrowserEntryHistoricalInput as project} from './helpers/legacyBrowserEntryHistoricalInput';
const root=resolve(import.meta.dirname,'../..');
const sha=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
const encode=(value:unknown)=>Buffer.from(JSON.stringify(value,null,2)+'\n');
let cached:ReturnType<typeof buildAdminFrontendApiAuditReport>|undefined;
const physicalLive=()=>structuredClone(cached??=buildAdminFrontendApiAuditReport());
const live=()=>projectAdminProductShippingTemplateReport(physicalLive());
const identities=[
 ['GET','/diy/get_product_category','AdminProductCategoryStyle.legacyRead','executable',null],
 ['GET','/api/admin/diy/get_product_category','AdminProductCategoryStyle.legacyRead','executable','workers-ts/src/routes/v1/index.ts'],
];
describe('D313 actual legacy product-category style GET route audit',()=>{
 it('binds both actual added mounted GETs, every route and all existing executable Admin request calls',()=>{
  const report=live(),raw=encode(report);
  expect([sha(raw),raw.byteLength]).toEqual(['a794ed160972ce9f6549e551bfcf33f32e543693e51f2af223b734a4a7c48588',787227]);
  expect(report.backend.registeredRoutes).toHaveLength(2108);
  const identity=(row:(typeof report.backend.registeredRoutes)[number])=>[row.method,row.path,row.handler,row.availability,row.source??null];
  expect([583,1539].map(i=>identity(report.backend.registeredRoutes[i]!))).toEqual(identities);
  expect(report.backend.registeredRoutes.filter(row=>row.handler==='AdminProductCategoryStyle.legacyRead').map(identity)).toEqual(identities);
  expect(report.counts).toEqual({callSites:831,pathVariants:869,registered:869,executable:869,controlledUnavailable:0,unregistered:0,unresolved:0});
  expect(report.frontendSources).toHaveLength(130);
  for(const row of [{file:report.backend.file,sha256:report.backend.sha256},...report.backend.rootRouteSources,...report.frontendSources]){
   const physical=readFileSync(resolve(root,row.file),'utf8');
   const predecessor=projectAdminProductShippingTemplatePredecessor(row.file,physical).replace(/\r\n?/gu,'\n');
   expect(sha(Buffer.from(predecessor)),row.file).toBe(row.sha256);
  }
  const prior=restore(raw);
  expect([sha(prior),prior.byteLength]).toEqual(['cccace6aacce89ce52bfb59a9554ea5146960d760efa9a0b2adcdfb346150de1',786753]);
  const d311=JSON.parse(decodeMembershipAuditBytes(prior)) as typeof report;
  expect(d311.backend.registeredRoutes).toHaveLength(2106);
  expect(d311.backend.registeredRoutes.some(row=>row.handler==='AdminProductCategoryStyle.legacyRead')).toBe(false);
  expect(d311.calls).toEqual(report.calls);
  expect(d311.frontendSources).toEqual(report.frontendSources);
  expect(d311.backend.rootRouteSources.slice(0,2)).toEqual(report.backend.rootRouteSources.slice(0,2));
  for(const row of [{file:d311.backend.file,sha256:d311.backend.sha256},d311.backend.rootRouteSources[2]!]){
   const physical=readFileSync(resolve(root,row.file),'utf8');
   expect(sha(Buffer.from(project(row.file,physical))),row.file).toBe(row.sha256);
  }
  expect(sha(encode(report))).toBe(sha(raw));
  expect(()=>verifyWorkHistoryAdminReport(encode(physicalLive()))).not.toThrow();
 });
 it('rejects old, missing, reordered, duplicate, shifted, root or frontend changed metadata and altered complete reports',()=>{
  const raw=encode(live()),prior=restore(raw);
  const missing=live();missing.backend.registeredRoutes.splice(583,1);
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

it('binds the exact D322 freight-template GET and every unchanged source and route to D316',()=>{
 const current=physicalLive(),raw=encode(current);
 const predecessorBytes=restoreAdminProductShippingTemplateReport(raw);
 const predecessor=JSON.parse(decodeMembershipAuditBytes(predecessorBytes)) as typeof current;
 const added={method:'GET',path:'/product/product/get_template',line:507,handler:'AdminProductShippingTemplateOptions.legacy',availability:'executable'};
 expect(current.backend.registeredRoutes).toHaveLength(2109);
 expect(predecessor.backend.registeredRoutes).toHaveLength(2108);
 expect(current.backend.registeredRoutes.filter(row=>row.handler===added.handler)).toStrictEqual([added]);
 expect(current.backend.registeredRoutes[248]).toStrictEqual(added);
 for(const row of [{file:current.backend.file,sha256:current.backend.sha256},...current.backend.rootRouteSources,...current.frontendSources]){
  expect(sha(Buffer.from(readFileSync(resolve(root,row.file),'utf8').replace(/\r\n?/gu,'\n'))),row.file).toBe(row.sha256);
 }
 const retained=current.backend.registeredRoutes.filter((_,index)=>index!==248);
 expect(retained.map((row,index)=>({...row,line:row.line-(index<248?1:index<1190?2:0)}))).toEqual(predecessor.backend.registeredRoutes);
 expect(current.backend.rootRouteSources).toEqual(predecessor.backend.rootRouteSources);
 expect(current.frontendSources).toEqual(predecessor.frontendSources);
 expect(current.calls).toEqual(predecessor.calls);
 expect(current.counts).toEqual(predecessor.counts);

 const file=current.backend.file,source=readFileSync(resolve(root,file),'utf8');
 const priorSource=projectAdminProductShippingTemplatePredecessor(file,source);
 expect(sha(Buffer.from(priorSource))).toBe(predecessor.backend.sha256);
 expect(priorSource).toBe(source
  .replace("import * as AdminProductShippingTemplateOptions from '@/controllers/api/v1/AdminProductShippingTemplateOptionsController';\n",'')
  .replace("adminapiRoutes.get('/product/product/get_template', adminAuth, AdminProductShippingTemplateOptions.legacy);\n",''));
 expect(projectAdminProductShippingTemplatePredecessor('./'+file,source)).toBe(source);
 for(const bad of [priorSource,source+'\n',source+'\ud800'])
  expect(()=>projectAdminProductShippingTemplatePredecessor(file,bad)).toThrow('Freight template complete current source differs');
 const shifted=physicalLive();shifted.backend.registeredRoutes[248]!.line++;
 for(const bad of [predecessorBytes,encode(shifted),Buffer.concat([raw,Buffer.from('\n')])])
  expect(()=>restoreAdminProductShippingTemplateReport(bad)).toThrow('complete current source differs');
 expect(readFileSync(resolve(root,file),'utf8')).toBe(source);
});
