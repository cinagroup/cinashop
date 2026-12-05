import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,it,expect} from 'vitest';
import {buildAdminFrontendApiAuditReport} from '../scripts/admin-frontend-api-audit';
import {restoreAdminCmsUserReadAdminReport} from './helpers/adminCmsUserReadAdminAudit';
import {verifyWorkHistoryAdminReport} from './helpers/workHistoryAdminAudit';
const root=resolve(import.meta.dirname,'../..');
const sha=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex');
const encode=(v:unknown)=>Buffer.from(JSON.stringify(v,null,2)+'\n');
let cached:ReturnType<typeof buildAdminFrontendApiAuditReport>|undefined;
const live=()=>structuredClone(cached??=buildAdminFrontendApiAuditReport());
describe('actual Admin CMS plus signed customer refund source audit successor',()=>{
 it('binds all2064 real backend AST route rows and exactly three added CMS reads, retaining all previous 869 executable call variants',()=>{
  const report=live(),raw=encode(report);
  expect([sha(raw),raw.byteLength]).toEqual(['4a575229c4d7ffb874ae714a634bd6edf134c625439d101dfc6442fbbdbfbc93',777497]);
  expect(report.backend.registeredRoutes).toHaveLength(2064);
  expect(report.backend.registeredRoutes.slice(936,939).map(r=>[r.method,r.path,r.handler,r.availability])).toEqual([
   ['GET','/cms/cms','AdminCmsReadCompatibility.list','executable'],
   ['GET','/cms/cms/:id','AdminCmsReadCompatibility.detail','executable'],
   ['GET','/cms/category','AdminCmsReadCompatibility.category','executable'],
  ]);
  expect(report.counts).toEqual({callSites:831,pathVariants:869,registered:869,executable:869,controlledUnavailable:0,unregistered:0,unresolved:0});
  for(const row of [{file:report.backend.file,sha256:report.backend.sha256},...report.backend.rootRouteSources,...report.frontendSources]){
   const source=readFileSync(resolve(root,row.file),'utf8').replace(/\r\n?/gu,'\n');
   expect(sha(Buffer.from(source)),row.file).toBe(row.sha256);
  }
  const prior=restoreAdminCmsUserReadAdminReport(raw);
  expect([sha(prior),prior.byteLength]).toEqual(['18e8776c84e6bcce910fa023f406beadaf9df1f44dafcfe567a5d4a41205d818',776935]);
  const restored=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(prior)) as typeof report;
  expect(restored.backend.registeredRoutes).toHaveLength(2061);
  expect(restored.calls).toEqual(report.calls);expect(restored.frontendSources).toEqual(report.frontendSources);
  expect(restored.backend.rootRouteSources.slice(0,2)).toEqual(report.backend.rootRouteSources.slice(0,2));
  expect(report.backend.rootRouteSources[2]).toEqual({file:'workers-ts/src/routes/v1/index.ts',sha256:'5c6d8d6afab43012b813604db148838414c67232f05792daf2247e2649f77bd5'});
  expect(restored.backend.rootRouteSources[2]).toEqual({file:'workers-ts/src/routes/v1/index.ts',sha256:'32eb1e8edb2e831c02007634cbaee070bf4cc6eb04cd4c7c15f895daacc4e390'});
  expect(sha(encode(report))).toBe(sha(raw));expect(()=>verifyWorkHistoryAdminReport(raw)).not.toThrow();
 });
 it('requires the exact complete real report before projection, refusing prior, extra, reordered, shifted, root-source or unknown report data',()=>{
  const raw=encode(live()),prior=restoreAdminCmsUserReadAdminReport(raw);
  const missing=live();missing.backend.registeredRoutes.splice(936,1);
  const extra=live();extra.backend.registeredRoutes.push(extra.backend.registeredRoutes[936]!);
  const shifted=live();shifted.backend.registeredRoutes[0]!.line++;
  const reordered=live();reordered.backend.registeredRoutes.reverse();
  const rootChanged=live();rootChanged.backend.rootRouteSources[2]!.sha256='0'.repeat(64);
  const currentChanged=live();currentChanged.backend.sha256='0'.repeat(64);
  for(const invalid of [prior,encode(missing),encode(extra),encode(shifted),encode(reordered),encode(rootChanged),encode(currentChanged),Buffer.concat([raw,Buffer.from('\n')])])
   expect(()=>restoreAdminCmsUserReadAdminReport(invalid)).toThrow();
 });
});
