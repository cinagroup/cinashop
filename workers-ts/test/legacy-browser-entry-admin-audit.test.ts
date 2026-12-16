/** Real current AST report plus an exact test-only inverse to the observed D311 report. */
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {buildAdminFrontendApiAuditReport} from '../scripts/admin-frontend-api-audit';
import {decodeMembershipAuditBytes} from './helpers/membershipAuditReaderSourceBinding';
import {restoreD313LegacyBrowserEntryAdminReport as restore} from './helpers/legacyBrowserEntryAdminAudit';
import {
  restoreGroupHistoryReport, restoreOrderImagesReport,
  projectWaybillCouponPredecessor, restoreWaybillCouponReport, restoreD336Integration, restoreCardTemplateReport, restoreChatStatisticsReport,
  restoreLegacyImageBase64Report, projectLegacyImageBase64Predecessor,
  restoreAdminLegacyOperationsReport, projectAdminLegacyOperationsPredecessor,
  restoreAdminCombinationStatisticsReport, projectAdminCombinationStatisticsPredecessor,
  projectAdminProductShippingTemplatePredecessor, projectAdminProductShippingTemplateReport,
  restoreD322FreightReport, restoreAdminPromoterListReport, projectAdminPromoterListPredecessor,
} from './helpers/adminProductShippingTemplateAdminAudit';
import {verifyWorkHistoryAdminReport} from './helpers/workHistoryAdminAudit';
import {projectLegacyBrowserEntryHistoricalInput as project} from './helpers/legacyBrowserEntryHistoricalInput';
const root=resolve(import.meta.dirname,'../..');
const sha=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
const encode=(value:unknown)=>Buffer.from(JSON.stringify(value,null,2)+'\n');
let cached:ReturnType<typeof buildAdminFrontendApiAuditReport>|undefined;
const physicalLive=()=>structuredClone(cached??=buildAdminFrontendApiAuditReport());
const operationsLive=()=>JSON.parse(decodeMembershipAuditBytes(restoreLegacyImageBase64Report(encode(physicalLive())))) as ReturnType<typeof physicalLive>;
const d336Live=()=>JSON.parse(decodeMembershipAuditBytes(restoreAdminLegacyOperationsReport(encode(operationsLive())))) as ReturnType<typeof physicalLive>;
const d336Source=(file:string,source:string)=>projectAdminLegacyOperationsPredecessor(file,projectLegacyImageBase64Predecessor(file,source));
const d329Live=()=>JSON.parse(decodeMembershipAuditBytes(restoreAdminCombinationStatisticsReport(encode(d336Live())))) as ReturnType<typeof physicalLive>;
const d322Source=(file:string,source:string)=>projectAdminPromoterListPredecessor(file,projectAdminCombinationStatisticsPredecessor(file,d336Source(file,source)));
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
   const freightSource=d322Source(row.file,physical);
   const predecessor=projectAdminProductShippingTemplatePredecessor(row.file,freightSource).replace(/\r\n?/gu,'\n');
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
 const raw=restoreAdminPromoterListReport(encode(d329Live()));
 const current=JSON.parse(decodeMembershipAuditBytes(raw)) as ReturnType<typeof physicalLive>;
 const predecessorBytes=restoreD322FreightReport(raw);
 const predecessor=JSON.parse(decodeMembershipAuditBytes(predecessorBytes)) as typeof current;
 const added={method:'GET',path:'/product/product/get_template',line:507,handler:'AdminProductShippingTemplateOptions.legacy',availability:'executable'};
 expect(current.backend.registeredRoutes).toHaveLength(2109);
 expect(predecessor.backend.registeredRoutes).toHaveLength(2108);
 expect(current.backend.registeredRoutes.filter(row=>row.handler===added.handler)).toStrictEqual([added]);
 expect(current.backend.registeredRoutes[248]).toStrictEqual(added);
 for(const row of [{file:current.backend.file,sha256:current.backend.sha256},...current.backend.rootRouteSources,...current.frontendSources]){
  expect(sha(Buffer.from(d322Source(row.file,readFileSync(resolve(root,row.file),'utf8')).replace(/\r\n?/gu,'\n'))),row.file).toBe(row.sha256);
 }
 const retained=current.backend.registeredRoutes.filter((_,index)=>index!==248);
 expect(retained.map((row,index)=>({...row,line:row.line-(index<248?1:index<1190?2:0)}))).toEqual(predecessor.backend.registeredRoutes);
 expect(current.backend.rootRouteSources).toEqual(predecessor.backend.rootRouteSources);
 expect(current.frontendSources).toEqual(predecessor.frontendSources);
 expect(current.calls).toEqual(predecessor.calls);
 expect(current.counts).toEqual(predecessor.counts);

 const file=current.backend.file,physical=readFileSync(resolve(root,file),'utf8'),source=d322Source(file,physical);
 const priorSource=projectAdminProductShippingTemplatePredecessor(file,source);
 expect(sha(Buffer.from(priorSource))).toBe(predecessor.backend.sha256);
 expect(priorSource).toBe(source
  .replace("import * as AdminProductShippingTemplateOptions from '@/controllers/api/v1/AdminProductShippingTemplateOptionsController';\n",'')
  .replace("adminapiRoutes.get('/product/product/get_template', adminAuth, AdminProductShippingTemplateOptions.legacy);\n",''));
 expect(projectAdminProductShippingTemplatePredecessor('./'+file,source)).toBe(source);
 for(const bad of [priorSource,source+'\n',source+'\ud800'])
  expect(()=>projectAdminProductShippingTemplatePredecessor(file,bad)).toThrow('Freight template complete current source differs');
 const shifted=structuredClone(current);shifted.backend.registeredRoutes[248]!.line++;
 for(const bad of [predecessorBytes,encode(shifted),Buffer.concat([raw,Buffer.from('\n')])])
  expect(()=>restoreD322FreightReport(bad)).toThrow('complete current source differs');
 expect(readFileSync(resolve(root,file),'utf8')).toBe(physical);
});

it('retains only the promoter application list read and preserves the full D322 Admin inventory',()=>{
 const current=d329Live(), raw=encode(current), bytes=restoreAdminPromoterListReport(raw);
 const prior=JSON.parse(decodeMembershipAuditBytes(bytes)) as typeof current;
 const added={method:'GET',path:'/agent/promoter/apply/list',line:1430,handler:'PromoterApplicationController.adminList',availability:'executable'};
 const routes=current.backend.registeredRoutes;
 expect(routes).toHaveLength(2110);
 expect(routes[990]).toEqual(added);
 expect(routes.filter(row=>row.path.startsWith('/agent/promoter/'))).toEqual([added]);
 const retained=routes.filter((_,index)=>index!==990);
 expect(retained.map((row,index)=>({...row,line:row.line-(index<990?1:index<1191?2:0)}))).toEqual(prior.backend.registeredRoutes);
 expect(current.backend.rootRouteSources).toEqual(prior.backend.rootRouteSources);
 expect(current.frontendSources).toEqual(prior.frontendSources);
 expect(current.calls).toEqual(prior.calls);
 expect(current.counts).toEqual(prior.counts);
 const file=current.backend.file, source=projectAdminCombinationStatisticsPredecessor(file,d336Source(file,readFileSync(resolve(root,file),'utf8')));
 expect(sha(Buffer.from(source))).toBe(current.backend.sha256);
 const before=projectAdminPromoterListPredecessor(file,source);
 expect(sha(Buffer.from(before))).toBe(prior.backend.sha256);
 expect(before).toBe(source
   .replace('import { privateExactAdminRead } from "@/middleware/private-exact-admin-read";\n','')
   .replace('adminapiRoutes.get("/agent/promoter/apply/list", privateExactAdminRead, adminAuth, PromoterApplicationController.adminList);\n',''));
 const permission='workers-ts/src/services/admin/AdminPermissionService.ts';
 const auth=d336Source(permission,readFileSync(resolve(root,permission),'utf8'));
 const previousAuth=projectAdminPromoterListPredecessor(permission,auth);
 expect(sha(Buffer.from(previousAuth))).toBe('33ee688d001b2324c33e97498848799806d9ba0e574fc35bac66c76461fcbbc0');
 for(const [name,liveSource,old] of [[file,source,before],[permission,auth,previousAuth]] as const){
  expect(projectAdminPromoterListPredecessor('./'+name,liveSource)).toBe(liveSource);
  for(const bad of [old,liveSource+'\n',liveSource.slice(1)])
   expect(()=>projectAdminPromoterListPredecessor(name,bad)).toThrow('complete current source differs');
 }
 const changed=d329Live();changed.backend.registeredRoutes[990]!.method='POST';
 const missing=d329Live();missing.backend.registeredRoutes.splice(990,1);
 const shifted=d329Live();shifted.backend.registeredRoutes[0]!.line++;
 for(const bad of [bytes,encode(changed),encode(missing),encode(shifted),Buffer.concat([raw,Buffer.from('\n')])])
  expect(()=>restoreAdminPromoterListReport(bad)).toThrow('complete current source differs');
});

it('adds only the six private combination GETs before the legacy detail wildcard and preserves D329',()=>{
 const current=d336Live(), raw=encode(current), bytes=restoreAdminCombinationStatisticsReport(raw);
 const prior=JSON.parse(decodeMembershipAuditBytes(bytes)) as typeof current;
 const expected=[
  ['statistics','globalHead'],['combine/list','groups'],['order_pink/:id','legacyMembers'],
  ['statistics/head/:id','head'],['statistics/list/:id','activityGroups'],['statistics/order/:id','orders'],
 ].map(([suffix,method],index)=>({
  method:'GET',path:'/marketing/combination/'+suffix,line:1177+index,
  handler:'AdminCombinationStatistics.'+method,availability:'executable',
 }));
 const routes=current.backend.registeredRoutes;
 expect(routes).toHaveLength(2116);
 expect(routes.slice(772,778)).toStrictEqual(expected);
 expect(routes[778]?.path).toBe('/marketing/combination/:id');
 const retained=routes.filter((_,index)=>index<772||index>=778);
 expect(retained.map((row,index)=>({...row,line:row.line-(index>=772&&index<1192?6:0)}))).toEqual(prior.backend.registeredRoutes);
 expect(current.backend.rootRouteSources).toEqual(prior.backend.rootRouteSources);
 expect(current.frontendSources).toEqual(prior.frontendSources);
 expect(current.calls).toEqual(prior.calls);
 expect(current.counts).toEqual(prior.counts);
 const file=current.backend.file,source=d336Source(file,readFileSync(resolve(root,file),'utf8'));
 const previous=projectAdminCombinationStatisticsPredecessor(file,source);
 expect(sha(Buffer.from(source))).toBe(current.backend.sha256);
 expect(sha(Buffer.from(previous))).toBe(prior.backend.sha256);
 const inserted=expected.map(row=>'adminapiRoutes.get("'+row.path+'", privateExactAdminRead, adminAuth, '+row.handler+');\n').join('');
 expect(source).toContain(inserted);
 expect(previous).toBe(source.replace(inserted,''));
 expect(projectAdminCombinationStatisticsPredecessor('./'+file,source)).toBe(source);
 for(const bad of [previous,source+'\n',source.slice(1),source.replace(inserted,inserted.replace('adminAuth','wrongAuth'))])
  expect(()=>projectAdminCombinationStatisticsPredecessor(file,bad)).toThrow('complete current source differs');
 const changed=d336Live();changed.backend.registeredRoutes[772]!.method='POST';
 const missing=d336Live();missing.backend.registeredRoutes.splice(777,1);
 const shifted=d336Live();shifted.backend.registeredRoutes[778]!.line++;
 const reordered=d336Live();reordered.backend.registeredRoutes.splice(772,6,...routes.slice(772,778).reverse());
 for(const bad of [bytes,encode(changed),encode(missing),encode(shifted),encode(reordered),Buffer.concat([raw,Buffer.from('\n')])])
  expect(()=>restoreAdminCombinationStatisticsReport(bad)).toThrow('complete current source differs');
});

it('verifies every new executable Admin operation against the frozen authority and reconstructs the complete D336 report', () => {
  const current = operationsLive(), previous = d336Live();
  const operations = JSON.parse(readFileSync(resolve(import.meta.dirname, 'fixtures/admin-legacy-operations-predecessor-20261211.json'), 'utf8')) as {
    sources: { file: string; current: { sha256: string }; predecessor: { sha256: string } }[];
    report: { insertions: { index: number; route: typeof current.backend.registeredRoutes[number] }[] };
  };
  const authority = JSON.parse(readFileSync(resolve(root, 'workers-ts/audit/legacy-route-authority.json'), 'utf8')) as {
    surfaces: { admin: { method: string; path: string }[] };
  };
  const keys = new Set(authority.surfaces.admin.map(row => row.method + ' ' + row.path));
  const original = previous.backend.registeredRoutes;
  const inserted = new Set<number>();
  const paths = new Set<string>();
  const physical = projectWaybillCouponPredecessor(current.backend.file, readFileSync(resolve(root, current.backend.file), 'utf8')).split('\n');
  for (const { index, route } of operations.report.insertions) {
    expect(current.backend.registeredRoutes[index]).toStrictEqual(route);
    expect(route.availability).toBe('executable');
    const key = route.method + ' /adminapi' + route.path;
    expect(keys.has(key), key).toBe(true);
    expect(paths.has(key), key).toBe(false);
    expect(original.some(row => row.method === route.method && row.path === route.path)).toBe(false);
    expect(physical[route.line - 1]).toContain('adminAuth, ' + route.handler + ');');
    inserted.add(index);
    paths.add(key);
  }
  expect(sha(encode(previous))).toBe('181d5d2922d441fcec7b4ce1de15b883060806cce32447d8d4f576f445dff0e0');
  const withoutLine = (row: typeof original[number]) => ({...row, line: 0});
  expect(current.backend.registeredRoutes.filter((_, i) => !inserted.has(i)).map(withoutLine)).toStrictEqual(original.map(withoutLine));
  expect(current.backend.rootRouteSources).toStrictEqual(previous.backend.rootRouteSources);
  expect(current.frontendSources).toStrictEqual(previous.frontendSources);
  expect(current.calls).toStrictEqual(previous.calls);
  expect(current.counts).toStrictEqual(previous.counts);
  for (const row of operations.sources) {
    const input = readFileSync(resolve(root, row.file), 'utf8'), prior = d336Source(row.file, input);
    expect(sha(Buffer.from(projectWaybillCouponPredecessor(row.file, input)))).toBe(row.current.sha256);
    expect(sha(Buffer.from(prior))).toBe(row.predecessor.sha256);
    for (const corrupt of [input.slice(1), input + '\n', prior]) {
      expect(() => d336Source(row.file, corrupt)).toThrow('complete current source differs');
    }
  }
  const index = operations.report.insertions[0]!.index;
  const missing = operationsLive(), wrong = operationsLive(), reordered = operationsLive();
  missing.backend.registeredRoutes.splice(index, 1);
  wrong.backend.registeredRoutes[index]!.handler = 'wrong';
  reordered.backend.registeredRoutes.reverse();
  for (const bad of [previous, missing, wrong, reordered])
    expect(() => restoreAdminLegacyOperationsReport(encode(bad))).toThrow('complete current source differs');
});

it('binds four explicit template reads and the consumer coupon suffix to the prior full report', () => {
  const report = physicalLive();
  const previous = JSON.parse(decodeMembershipAuditBytes(restoreD336Integration(encode(report)))) as typeof report;
  const integrated = JSON.parse(decodeMembershipAuditBytes(restoreCardTemplateReport(encode(report)))) as typeof report;
  expect(integrated.backend.registeredRoutes.length - previous.backend.registeredRoutes.length).toBe(64);
  const card = JSON.parse(decodeMembershipAuditBytes(restoreChatStatisticsReport(encode(report)))) as typeof report;
  expect(card.backend.registeredRoutes.length - integrated.backend.registeredRoutes.length).toBe(1);
  const chat = JSON.parse(decodeMembershipAuditBytes(restoreGroupHistoryReport(encode(report)))) as typeof report;
  expect(chat.backend.registeredRoutes.length - card.backend.registeredRoutes.length).toBe(1);
  const groups = JSON.parse(decodeMembershipAuditBytes(restoreOrderImagesReport(encode(report)))) as typeof report;
  expect(groups.backend.registeredRoutes.length - chat.backend.registeredRoutes.length).toBe(8);
  expect(report.backend.registeredRoutes.length - groups.backend.registeredRoutes.length).toBe(6);
  expect(report.backend.registeredRoutes.filter(r => r.handler.startsWith('AdminOrderImages.')).map(r => r.method))
    .toEqual(['GET', 'GET', 'POST', 'PUT', 'PUT', 'DELETE']);
  expect(report.backend.registeredRoutes.filter(r => r.handler.startsWith('AdminGroupHistory.')).map(r => r.path)).toEqual(
    ['order', 'poster', 'seckill', 'usermenu'].flatMap(name => [`/setting/${name}_data/header`, `/setting/${name}_data`]));
  expect(report.backend.registeredRoutes.filter(r => r.path === '/work/group_chat/statistics')).toEqual([
    expect.objectContaining({ method: 'GET', handler: 'AdminWorkHistory.statistics', availability: 'executable' }),
  ]);
  expect(report.backend.registeredRoutes.filter(r => r.path === '/export/storeProductCardTemplate')).toEqual([
    expect.objectContaining({ method: 'GET', handler: 'AdminLegacyProductExport.storeProductCardTemplate', availability: 'executable' }),
  ]);
  const routes = report.backend.registeredRoutes.filter(r => r.handler.startsWith('AdminLegacyWaybill.') && r.path.endsWith('/temp'));
  expect(routes.map(r => [r.method, r.path, r.availability])).toEqual([
    '/order/express/temp', '/order/expr/temp', '/supplier/order/express/temp', '/supplier/order/expr/temp',
  ].map(path => ['GET', path, 'executable']));
  const native = readFileSync(resolve(root, report.backend.file), 'utf8').split('\n');
  for (const row of routes) {
    expect(native[row.line - 1]).toContain('privateExactAdminRead,');
    expect(native[row.line - 1]).toContain(`adminAuth, ${row.handler});`);
  }
  expect(sha(restoreWaybillCouponReport(encode(report)))).toBe('2b273b7613a150eaf2d8e186901a4630701f1d5f82f34e9b3d850fb6cbced81a');
  routes[0]!.handler = 'changed';
  expect(() => restoreWaybillCouponReport(encode(report))).toThrow('complete current source differs');
});

it('binds the image POST to exactly one changed v1 digest and the full previous Admin operation inventory', () => {
  const current = JSON.parse(decodeMembershipAuditBytes(restoreWaybillCouponReport(encode(physicalLive())))) as ReturnType<typeof physicalLive>;
  const previous = operationsLive();
  const file = 'workers-ts/src/routes/v1/index.ts';
  const actual = readFileSync(resolve(root, file), 'utf8');
  const native = projectWaybillCouponPredecessor(file, actual);
  expect(actual).toBe(native + "v1Routes.post('/coupon/receive/batch', authMiddleware({ force: true }), UserActivityController.couponReceiveBatch);\n");
  const before = projectLegacyImageBase64Predecessor(file, actual);
  const suffix = "import * as LegacyImageBase64 from '@/controllers/api/v1/LegacyImageBase64Controller';\n"
    + "v1Routes.post('/image_base64', LegacyImageBase64.convert);\n";
  expect(native).toBe(before + suffix);
  expect(before).not.toContain('LegacyImageBase64');
  expect(current.backend.rootRouteSources[2]).toStrictEqual({ file, sha256: sha(Buffer.from(native)) });
  expect(previous.backend.rootRouteSources[2]).toStrictEqual({ file, sha256: sha(Buffer.from(before)) });
  expect(current.backend.registeredRoutes).toHaveLength(2434);
  const expected = structuredClone(previous);
  expected.backend.rootRouteSources[2]!.sha256 = sha(Buffer.from(native));
  expect(encode(current).equals(encode(expected))).toBe(true);
  expect(sha(encode(previous))).toBe('926ddd494bfd206ed36a10253380b7901900e19d21cf5df41acc356ba2090283');
  const wrongRoot = physicalLive(), changed = physicalLive(), shifted = physicalLive();
  wrongRoot.backend.rootRouteSources.reverse();
  changed.backend.rootRouteSources[2]!.sha256 = '0'.repeat(64);
  shifted.backend.registeredRoutes[0]!.line++;
  for (const bad of [encode(previous), encode(wrongRoot), encode(changed), encode(shifted), Buffer.concat([encode(current), Buffer.from('\n')])])
    expect(() => restoreLegacyImageBase64Report(bad)).toThrow('complete current source differs');
  expect(() => restoreAdminLegacyOperationsReport(encode(current))).toThrow('complete current source differs');
  for (const name of [file, 'workers-ts/test/admin-staff-source-binding.test.ts']) {
    const input = readFileSync(resolve(root, name), 'utf8');
    const prior = projectLegacyImageBase64Predecessor(name, input);
    expect(projectLegacyImageBase64Predecessor('./' + name, input)).toBe(input);
    for (const drift of [prior, input.slice(1), input + '\ud800', input + '\n', input.replaceAll('\n', '\r\n')])
      expect(() => projectLegacyImageBase64Predecessor(name, drift)).toThrow('complete current source differs');
  }
  for (const drift of [native + suffix, native.replace('LegacyImageBase64.convert', 'LegacyImageBase64.changed')])
    expect(() => projectLegacyImageBase64Predecessor(file, drift)).toThrow('complete current source differs');
});
