/** Real current AST report plus an exact test-only inverse to the observed D311 report. */
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,expect,it} from 'vitest';
import {buildAdminFrontendApiAuditReport} from '../scripts/admin-frontend-api-audit';
import {decodeMembershipAuditBytes} from './helpers/membershipAuditReaderSourceBinding';
import {restoreD313LegacyBrowserEntryAdminReport as restore} from './helpers/legacyBrowserEntryAdminAudit';
import {projectReadAssemblyPredecessor, restoreConsumerRouteReport, restoreAdminLegacyOperationsReport, projectAdminLegacyOperationsPredecessor, restoreAdminCombinationStatisticsReport, projectAdminCombinationStatisticsPredecessor, projectAdminProductShippingTemplatePredecessor, projectAdminProductShippingTemplateReport, restoreD322FreightReport, restoreAdminPromoterListReport, projectAdminPromoterListPredecessor} from './helpers/adminProductShippingTemplateAdminAudit';
import {verifyWorkHistoryAdminReport} from './helpers/workHistoryAdminAudit';
import {projectLegacyBrowserEntryHistoricalInput as project} from './helpers/legacyBrowserEntryHistoricalInput';
const root=resolve(import.meta.dirname,'../..');
const sha=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
const encode=(value:unknown)=>Buffer.from(JSON.stringify(value,null,2)+'\n');
let cached:ReturnType<typeof buildAdminFrontendApiAuditReport>|undefined;
const physicalLive=()=>structuredClone(cached??=buildAdminFrontendApiAuditReport());
const d336Live=()=>JSON.parse(decodeMembershipAuditBytes(restoreAdminLegacyOperationsReport(encode(physicalLive())))) as ReturnType<typeof physicalLive>;
const d336Source=projectAdminLegacyOperationsPredecessor;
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
  const current = JSON.parse(decodeMembershipAuditBytes(restoreConsumerRouteReport(encode(physicalLive())))) as ReturnType<typeof physicalLive>;
  const previous = d336Live();
  const operations = JSON.parse(readFileSync(resolve(import.meta.dirname, 'fixtures/admin-legacy-operations-predecessor-20261211.json'), 'utf8')) as {
    sources: { file: string; current: { sha256: string }; predecessor: { sha256: string } }[];
    report: { insertions: { index: number; route: typeof current.backend.registeredRoutes[number] }[] };
  };
  const authority = JSON.parse(readFileSync(resolve(root, 'workers-ts/audit/legacy-route-authority.json'), 'utf8')) as {
    surfaces: { admin: { method: string; path: string }[] };
  };
  const keys = new Set(authority.surfaces.admin.map(row => row.method + ' ' + row.path));
  const supportingReads = new Map([
    ['GET /adminapi/work/welcome/context', 'AdminWelcomeRead.context'],
    ['GET /adminapi/work/welcome/reservation', 'AdminWelcomeRead.reservation'],
  ]);
  const original = previous.backend.registeredRoutes;
  const inserted = new Set<number>();
  const paths = new Set<string>();
  const physical = readFileSync(resolve(root, current.backend.file), 'utf8').split('\n');
  for (const { index, route } of operations.report.insertions) {
    expect(current.backend.registeredRoutes[index]).toStrictEqual(route);
    expect(route.availability).toBe('executable');
    const key = route.method + ' /adminapi' + route.path;
    const helper = supportingReads.get(key);
    if (key === 'POST /adminapi/diy/save/:id') {
      expect(keys.has(key)).toBe(false);
      expect(keys.has('POST /adminapi/diy/save/[:id]')).toBe(true);
      expect(route.handler).toBe('AdminLegacyDiySave.save');
      expect(physical[route.line - 1]).toBe('adminapiRoutes.post("/diy/save/:id?", AdminLegacyDiySave.exact, adminAuth, AdminLegacyDiySave.save);');
    } else if (key === 'POST /adminapi/product/product/import_card/file') {
      expect(keys.has(key)).toBe(false);
      expect(route.handler).toBe('AdminCardFile.upload');
      expect(physical[route.line - 1]).toBe('adminapiRoutes.post("/product/product/import_card/file", privateExactAdminWrite, adminAuth, AdminCardFile.upload);');
    } else if (helper) {
      expect(keys.has(key), key).toBe(false);
      expect(route.handler).toBe(helper);
      expect(physical[route.line - 1]).toBe('adminapiRoutes.get("' + route.path + '", privateExactAdminRead, adminAuth, ' + helper + ');');
      supportingReads.delete(key);
    } else {
      expect(keys.has(key), key).toBe(true);
    }
    expect(paths.has(key), key).toBe(false);
    expect(original.some(row => row.method === route.method && row.path === route.path)).toBe(false);
    if (key === 'GET /adminapi/ajcaptcha' || key === 'POST /adminapi/ajcheck') {
      const get = route.method === 'GET';
      expect(route.handler).toBe(get ? 'AdminLoginCaptcha.challenge' : 'AdminLoginCaptcha.verify');
      expect(physical[route.line - 1]).toBe(get
        ? 'adminapiRoutes.get("/ajcaptcha", privateExactAdminRead, AdminLoginCaptcha.challenge);'
        : 'adminapiRoutes.post("/ajcheck", privateExactAdminWrite, AdminLoginCaptcha.verify);');
    } else if (key === 'POST /adminapi/mobile_login' || key === 'POST /adminapi/reset_pwd') {
      const login=route.path==='/mobile_login';
      expect(authority.surfaces.admin.filter(row=>row.method+' '+row.path===key))
        .toMatchObject([login ? {line:34,target:'Login/mobileLogin'} : {line:36,target:'Login/resetPwd'}]);
      expect(route.handler).toBe(login?'AdminPhoneAccess.login':'AdminPhoneAccess.reset');
      expect(physical[route.line-1]).toBe(login
        ? 'adminapiRoutes.post("/mobile_login", privateExactAdminWrite, AdminPhoneAccess.login);'
        : 'adminapiRoutes.post("/reset_pwd", privateExactAdminWrite, AdminPhoneAccess.reset);');
    } else if (key === 'POST /adminapi/login/secure' || key === 'POST /adminapi/verify') {
      const secure = route.path === '/login/secure';
      expect(authority.surfaces.admin.filter(row => row.method + ' ' + row.path === key))
        .toMatchObject([secure ? {line:40,target:'Login/secure'} : {line:42,target:'Login/verify'}]);
      expect(route.handler).toBe(secure ? 'AdminController.loginSecure' : 'AdminController.loginVerify');
      expect(physical[route.line - 1]).toBe(secure
        ? 'adminapiRoutes.post("/login/secure", privateExactAdminWrite, AdminController.loginSecure);'
        : 'adminapiRoutes.post("/verify", privateExactAdminWrite, AdminController.loginVerify);');
    } else if (key === 'GET /adminapi/captcha_pro') {
      expect(authority.surfaces.admin.filter(row => row.method + ' ' + row.path === key))
        .toMatchObject([{ line: 48, target: 'Login/captcha' }]);
      expect(route.handler).toBe('AdminLoginCaptcha.imageCode');
      expect(physical[route.line - 1]).toBe('adminapiRoutes.get("/captcha_pro", privateExactAdminRead, AdminLoginCaptcha.imageCode);');
    } else if (key === 'GET /adminapi/login/info') {
      expect(route.handler).toBe('AdminLoginBranding.info');
      expect(physical[route.line - 1]).toBe('adminapiRoutes.get("/login/info", privateExactAdminRead, AdminLoginBranding.info);');
    } else if (key === 'POST /adminapi/file/scan/upload') {
      expect(authority.surfaces.admin.filter(row => row.method + ' ' + row.path === key))
        .toMatchObject([{ line: 56, target: 'PublicController/scanUpload' }]);
      expect(route.handler).toBe('AdminScan.upload');
      expect(physical[route.line - 1]).toBe('adminapiRoutes.post("/file/scan/upload", AdminScan.privacy, AdminScan.ticketAuth, AdminScan.upload);');
    } else {
      expect(physical[route.line - 1]).toContain('adminAuth, ' + route.handler + ');');
    }
    inserted.add(index);
    paths.add(key);
  }
  expect(supportingReads.size).toBe(0);
  expect(sha(encode(previous))).toBe('181d5d2922d441fcec7b4ce1de15b883060806cce32447d8d4f576f445dff0e0');
  const withoutLine = (row: typeof original[number]) => ({...row, line: 0});
  expect(current.backend.registeredRoutes.filter((_, i) => !inserted.has(i)).map(withoutLine)).toStrictEqual(original.map(withoutLine));
  expect(current.backend.rootRouteSources).toStrictEqual(previous.backend.rootRouteSources);
  expect(current.frontendSources).toStrictEqual(previous.frontendSources);
  expect(current.calls).toStrictEqual(previous.calls);
  expect(current.counts).toStrictEqual(previous.counts);
  for (const row of operations.sources) {
    const input = readFileSync(resolve(root, row.file), 'utf8'), prior = d336Source(row.file, input);
    expect(sha(Buffer.from(projectReadAssemblyPredecessor(row.file, input)))).toBe(row.current.sha256);
    expect(sha(Buffer.from(prior))).toBe(row.predecessor.sha256);
    for (const corrupt of [input.slice(1), input + '\n', prior]) {
      expect(() => d336Source(row.file, corrupt)).toThrow('complete current source differs');
    }
  }
  const index = operations.report.insertions[0]!.index;
  const missing = physicalLive(), wrong = physicalLive(), reordered = physicalLive();
  missing.backend.registeredRoutes.splice(index, 1);
  wrong.backend.registeredRoutes[index]!.handler = 'wrong';
  reordered.backend.registeredRoutes.reverse();
  for (const bad of [previous, missing, wrong, reordered])
    expect(() => restoreAdminLegacyOperationsReport(encode(bad))).toThrow('complete current source differs');
});

it('binds the three consumer POSTs and the exact Staff reader without changing Admin calls', () => {
  const raw = readFileSync(resolve(import.meta.dirname, 'fixtures/consumer-coupon-image-predecessor-20261218.json'));
  expect(sha(raw)).toBe('145fb029c66900bdc0f18ccb3eab2390b215ba7ac5f6fddc95fdb210fde97122');
  const proof = JSON.parse(decodeMembershipAuditBytes(raw)) as {
    sources: { file: string; current: { sha256: string }; predecessor: { sha256: string } }[];
  };
  for (const row of proof.sources) {
    const source = readFileSync(resolve(root, row.file), 'utf8');
    const prior = d336Source(row.file, source);
    const currentSource = Buffer.from(source);
    if (row.file === 'workers-ts/src/routes/v1/index.ts') {
      expect(sha(currentSource)).toBe('bb08aacc68c6cfac13906b8ed0cf7d0c5051f9c868493bba2a6468f928316036');
      expect(sha(currentSource.subarray(0, 202224))).toBe('64a273a5376bbd54a74d8462212ec0975b5a19d983c957b48f0757d0ac1e4afd');
      expect(sha(currentSource.subarray(0, 201883))).toBe('01f6d7ca7b602fe4799537bb50f52d6654eddc450aa1571187ab9e4c1346f0ad');
      const previous = currentSource.subarray(0, 201671);
      expect(sha(previous)).toBe(row.current.sha256);
      expect(() => d336Source(row.file, previous.toString())).toThrow('complete current source differs');
    } else expect(sha(currentSource)).toBe(row.current.sha256);
    expect(sha(Buffer.from(prior))).toBe(row.predecessor.sha256);
    for (const altered of [prior, source + '\n', source.slice(1)])
      expect(() => d336Source(row.file, altered)).toThrow('complete current source differs');
  }
  const current = physicalLive(), prior = restoreConsumerRouteReport(encode(current));
  expect(sha(prior)).toBe('c74aa8c793bcac13e466ae9ba89e25547e187a3893c86ffd5b181b88174187e3');
  const client = 'view/admin-ts/src/api/virtualCardFile.ts';
  expect(current.frontendSources.filter(row => row.file === client))
    .toEqual([{ file: client, sha256: sha(readFileSync(resolve(root, client))) }]);
  const calls = current.calls.filter(row => row.source === client);
  expect(calls).toStrictEqual([
    { method: 'POST', line: 18, path: '/product/product/import_card/file', matchedHandler: 'AdminCardFile.upload' },
    { method: 'GET', line: 26, path: '/product/product/import_card', matchedHandler: 'AdminCardFile.read' },
  ].map(row => ({ ...row, source: client, registered: true, matchedRoute: row.path, availability: 'executable' })));
  const video = 'view/admin-ts/src/api/productVideoUpload.ts', videoSource = readFileSync(resolve(root, video), 'utf8');
  expect(current.frontendSources.filter(row => row.file === video)).toEqual([{ file: video, sha256: sha(Buffer.from(videoSource)) }]);
  const videoCalls = current.calls.filter(row => row.source === video && row.path === '/product/product/get_temp_keys');
  expect(videoCalls).toStrictEqual([{ method: 'GET', source: video, path: '/product/product/get_temp_keys', line: 110,
    registered: true, matchedRoute: '/product/product/get_temp_keys', matchedHandler: 'AdminProductVideo.tempKeys', availability: 'executable' }]);
  const wechatMemberCardSaveClient='view/admin-ts/src/api/wechatMemberCardSave.ts';
  const wechatMemberCardSaveCalls=[
    {"method":"POST","path":"/app/wechat/card","source":wechatMemberCardSaveClient,"line":23,"registered":true,"matchedRoute":"/app/wechat/card","matchedHandler":"AdminWechatCardSave.save","availability":"executable"},
  ];
  expect(current.counts).toStrictEqual({callSites:985,pathVariants:1023,registered:1023,executable:1023,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  expect(current.frontendSources.filter(row=>row.file===wechatMemberCardSaveClient)).toStrictEqual([
    {file:wechatMemberCardSaveClient,sha256:sha(readFileSync(resolve(root,wechatMemberCardSaveClient)))}]);
  expect(current.calls.filter(row=>row.source===wechatMemberCardSaveClient)).toStrictEqual(wechatMemberCardSaveCalls);
  current.calls=current.calls.filter(row=>row.source!==wechatMemberCardSaveClient);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==wechatMemberCardSaveClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)current.counts[key]-=1;
  const legacySmsPayClient='view/admin-ts/src/api/legacySmsPay.ts';
  const legacySmsPayCalls=[
    {"method":"POST","path":"/notify/sms/pay_code","source":legacySmsPayClient,"line":22,"registered":true,"matchedRoute":"/notify/sms/pay_code","matchedHandler":"AdminLegacySmsPay.issue","availability":"executable"},
  ];
  expect(current.counts).toStrictEqual({callSites:984,pathVariants:1022,registered:1022,executable:1022,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  expect(current.frontendSources.filter(row=>row.file===legacySmsPayClient)).toStrictEqual([
    {file:legacySmsPayClient,sha256:sha(readFileSync(resolve(root,legacySmsPayClient)))}]);
  expect(current.calls.filter(row=>row.source===legacySmsPayClient)).toStrictEqual(legacySmsPayCalls);
  current.calls=current.calls.filter(row=>row.source!==legacySmsPayClient);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==legacySmsPayClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)current.counts[key]-=1;
  const appFile = 'workers-ts/src/app.ts';
  const appSource = readFileSync(resolve(root, appFile), 'utf8');
  expect(current.backend.rootRouteSources[0]).toEqual({file:appFile,sha256:sha(Buffer.from(appSource))});
  current.backend.rootRouteSources[0]!.sha256 = sha(Buffer.from(d336Source(appFile, appSource)));
  const mount = 'workers-ts/src/routes/index.ts';
  const source = readFileSync(resolve(root, mount), 'utf8');
  expect(current.backend.rootRouteSources[1]).toEqual({file:mount,sha256:sha(Buffer.from(source))});
  const restored = d336Source(mount,source);
  expect(sha(Buffer.from(restored))).toBe('4fb655f94e4a4ab20156987d06844bae55e45ff4e71bb063372834325a1f1c93');
  for (const altered of [restored,source+'\n',source.slice(1)])
    expect(()=>d336Source(mount,altered)).toThrow('complete current source differs');
  current.backend.rootRouteSources[1]!.sha256 = sha(Buffer.from(restored));
  const platformCashierClient='view/admin-ts/src/api/platformCashier.ts';
  const platformCashierCalls=[
    {"method":"GET","path":"/supplier/order/scan_list","source":platformCashierClient,"line":32,"registered":true,"matchedRoute":"/supplier/order/scan_list","matchedHandler":"AdminOfflineOrder.platformList","availability":"executable"},
    {"method":"GET","path":"/supplier/order/offline_scan","source":platformCashierClient,"line":44,"registered":true,"matchedRoute":"/supplier/order/offline_scan","matchedHandler":"AdminOfflineOrder.platformScan","availability":"executable"},
  ];
  expect(current.counts).toStrictEqual({callSites:983,pathVariants:1021,registered:1021,executable:1021,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  expect(current.frontendSources.filter(row=>row.file===platformCashierClient)).toStrictEqual([
    {file:platformCashierClient,sha256:sha(readFileSync(resolve(root,platformCashierClient)))}]);
  expect(current.calls.filter(row=>row.source===platformCashierClient)).toStrictEqual(platformCashierCalls);
  current.calls=current.calls.filter(row=>row.source!==platformCashierClient);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==platformCashierClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)current.counts[key]-=2;
  const onePassMealCodeClient='view/admin-ts/src/api/onePassMealCode.ts';
  const onePassMealCodeCalls=[
    {"method":"POST","path":"/serve/pay_meal","source":onePassMealCodeClient,"line":25,"registered":true,"matchedRoute":"/serve/pay_meal","matchedHandler":"AdminOnePassMealCode.issue","availability":"executable"},
  ];
  expect(current.counts).toStrictEqual({callSites:981,pathVariants:1019,registered:1019,executable:1019,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  expect(current.frontendSources.filter(row=>row.file===onePassMealCodeClient)).toStrictEqual([
    {file:onePassMealCodeClient,sha256:sha(readFileSync(resolve(root,onePassMealCodeClient)))}]);
  expect(current.calls.filter(row=>row.source===onePassMealCodeClient)).toStrictEqual(onePassMealCodeCalls);
  current.calls=current.calls.filter(row=>row.source!==onePassMealCodeClient);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==onePassMealCodeClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)current.counts[key]-=1;
  const productErpImportClient='view/admin-ts/src/api/productErpImport.ts';
  const productErpImportCalls=[
    {"method":"POST","path":"/product/import_erp_product","source":productErpImportClient,"line":20,"registered":true,"matchedRoute":"/product/import_erp_product","matchedHandler":"AdminErpProductImport.importSheet","availability":"executable"},
  ];
  expect(current.counts).toStrictEqual({callSites:980,pathVariants:1018,registered:1018,executable:1018,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  expect(current.frontendSources.filter(row=>row.file===productErpImportClient)).toStrictEqual([
    {file:productErpImportClient,sha256:sha(readFileSync(resolve(root,productErpImportClient)))}]);
  expect(current.calls.filter(row=>row.source===productErpImportClient)).toStrictEqual(productErpImportCalls);
  current.calls=current.calls.filter(row=>row.source!==productErpImportClient);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==productErpImportClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)current.counts[key]-=1;
  const productRecycleClearClient='view/admin-ts/src/api/productRecycleClear.ts';
  const productRecycleClearCalls=[
    {"method":"GET","path":"/system/clear/recycle","source":productRecycleClearClient,"line":20,"registered":true,"matchedRoute":"/system/clear/:type","matchedHandler":"AdminRecycleClear.clear","availability":"executable"},
  ];
  expect(current.counts).toStrictEqual({callSites:979,pathVariants:1017,registered:1017,executable:1017,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  expect(current.frontendSources.filter(row=>row.file===productRecycleClearClient)).toStrictEqual([
    {file:productRecycleClearClient,sha256:sha(readFileSync(resolve(root,productRecycleClearClient)))}]);
  expect(current.calls.filter(row=>row.source===productRecycleClearClient)).toStrictEqual(productRecycleClearCalls);
  current.calls=current.calls.filter(row=>row.source!==productRecycleClearClient);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==productRecycleClearClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)current.counts[key]-=1;
  const smsRemindersClient='view/admin-ts/src/api/smsReminders.ts';
  const smsRemindersCalls=[
    {"method":"GET","path":"/serve/sms_config/edit_basics","source":smsRemindersClient,"line":20,"registered":true,"matchedRoute":"/serve/sms_config/edit_basics","matchedHandler":"AdminSmsReminder.form","availability":"executable"},
    {"method":"POST","path":"/serve/sms_config/save_basics","source":smsRemindersClient,"line":29,"registered":true,"matchedRoute":"/serve/sms_config/save_basics","matchedHandler":"AdminSmsReminder.save","availability":"executable"},
  ];
  expect(current.counts).toStrictEqual({callSites:978,pathVariants:1016,registered:1016,executable:1016,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  expect(current.frontendSources.filter(row=>row.file===smsRemindersClient)).toStrictEqual([
    {file:smsRemindersClient,sha256:sha(readFileSync(resolve(root,smsRemindersClient)))}]);
  expect(current.calls.filter(row=>row.source===smsRemindersClient)).toStrictEqual(smsRemindersCalls);
  current.calls=current.calls.filter(row=>row.source!==smsRemindersClient);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==smsRemindersClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)current.counts[key]-=2;
  const levelTasksClient='view/admin-ts/src/api/levelTasks.ts';
  const levelTasksCalls=[
    {"method":"GET","path":"/user/user_level/task/:param","source":levelTasksClient,"line":41,"registered":true,"matchedRoute":"/user/user_level/task/:level_id","matchedHandler":"AdminLevelTask.list","availability":"executable"},
    {"method":"GET","path":"/user/user_level/create_task","source":levelTasksClient,"line":44,"registered":true,"matchedRoute":"/user/user_level/create_task","matchedHandler":"AdminLevelTask.form","availability":"executable"},
    {"method":"POST","path":"/user/user_level/save_task","source":levelTasksClient,"line":52,"registered":true,"matchedRoute":"/user/user_level/save_task","matchedHandler":"AdminLevelTask.save","availability":"executable"},
    {"method":"PUT","path":"/user/user_level/set_task/:param","source":levelTasksClient,"line":55,"registered":true,"matchedRoute":"/user/user_level/set_task/:id","matchedHandler":"AdminLevelTask.field","availability":"executable"},
    {"method":"PUT","path":"/user/user_level/set_task_show/:param/:param","source":levelTasksClient,"line":58,"registered":true,"matchedRoute":"/user/user_level/set_task_show/:id/:is_show","matchedHandler":"AdminLevelTask.show","availability":"executable"},
    {"method":"PUT","path":"/user/user_level/set_task_must/:param/:param","source":levelTasksClient,"line":61,"registered":true,"matchedRoute":"/user/user_level/set_task_must/:id/:is_must","matchedHandler":"AdminLevelTask.must","availability":"executable"},
    {"method":"DELETE","path":"/user/user_level/delete_task/:param","source":levelTasksClient,"line":64,"registered":true,"matchedRoute":"/user/user_level/delete_task/:id","matchedHandler":"AdminLevelTask.remove","availability":"executable"},
  ];
  expect(current.counts).toStrictEqual({callSites:976,pathVariants:1014,registered:1014,executable:1014,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  expect(current.frontendSources.filter(row=>row.file===levelTasksClient)).toStrictEqual([
    {file:levelTasksClient,sha256:sha(readFileSync(resolve(root,levelTasksClient)))}]);
  expect(current.calls.filter(row=>row.source===levelTasksClient)).toStrictEqual(levelTasksCalls);
  current.calls=current.calls.filter(row=>row.source!==levelTasksClient);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==levelTasksClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)current.counts[key]-=7;
  const withdrawalCorrectionClient='view/admin-ts/src/api/withdrawalCorrection.ts';
  const withdrawalCorrectionCalls=[
    {method:'GET',path:'/finance/extract/:param/edit',source:withdrawalCorrectionClient,line:19,registered:true,matchedRoute:'/finance/extract/:id/edit',
      matchedHandler:'AdminWithdrawalCorrection.form',availability:'executable'},
    {method:'PUT',path:'/finance/extract/:param',source:withdrawalCorrectionClient,line:35,registered:true,matchedRoute:'/finance/extract/:id',
      matchedHandler:'AdminWithdrawalCorrection.update',availability:'executable'},
  ];
  expect(current.counts).toStrictEqual({callSites:969,pathVariants:1007,registered:1007,executable:1007,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  expect(current.frontendSources.filter(row=>row.file===withdrawalCorrectionClient)).toStrictEqual([
    {file:withdrawalCorrectionClient,sha256:sha(readFileSync(resolve(root,withdrawalCorrectionClient)))}]);
  expect(current.calls.filter(row=>row.source===withdrawalCorrectionClient)).toStrictEqual(withdrawalCorrectionCalls);
  current.calls=current.calls.filter(row=>row.source!==withdrawalCorrectionClient);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==withdrawalCorrectionClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)current.counts[key]-=2;
  const wechatNewsPushClient='view/admin-ts/src/api/wechatNewsPush.ts';
  const wechatNewsPushCalls=[
    {method:'POST',path:'/app/wechat/push',source:wechatNewsPushClient,line:21,registered:true,matchedRoute:'/app/wechat/push',
      matchedHandler:'AdminWechatPush.push',availability:'executable'},
  ];
  expect(current.counts).toStrictEqual({callSites:967,pathVariants:1005,registered:1005,executable:1005,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  expect(current.frontendSources.filter(row=>row.file===wechatNewsPushClient)).toStrictEqual([
    {file:wechatNewsPushClient,sha256:sha(readFileSync(resolve(root,wechatNewsPushClient)))}]);
  expect(current.calls.filter(row=>row.source===wechatNewsPushClient)).toStrictEqual(wechatNewsPushCalls);
  current.calls=current.calls.filter(row=>row.source!==wechatNewsPushClient);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==wechatNewsPushClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)current.counts[key]-=1;
  const legacyPlatformChangeClient='view/admin-ts/src/api/legacyPlatformChange.ts';
  const legacyPlatformChangeCalls=[
    {method:'POST',path:'/serve/update_phone',source:legacyPlatformChangeClient,line:18,registered:true,matchedRoute:'/serve/update_phone',
      matchedHandler:'AdminPlatformChange.phone',availability:'executable'},
    {method:'POST',path:'/serve/modify',source:legacyPlatformChangeClient,line:19,registered:true,matchedRoute:'/serve/modify',
      matchedHandler:'AdminPlatformChange.password',availability:'executable'},
  ];
  expect(current.counts).toStrictEqual({callSites:966,pathVariants:1004,registered:1004,executable:1004,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  expect(current.frontendSources.filter(row=>row.file===legacyPlatformChangeClient)).toStrictEqual([
    {file:legacyPlatformChangeClient,sha256:sha(readFileSync(resolve(root,legacyPlatformChangeClient)))}]);
  expect(current.calls.filter(row=>row.source===legacyPlatformChangeClient)).toStrictEqual(legacyPlatformChangeCalls);
  current.calls=current.calls.filter(row=>row.source!==legacyPlatformChangeClient);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==legacyPlatformChangeClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)current.counts[key]-=2;
  const legacyPlatformRegistrationClient='view/admin-ts/src/api/legacyPlatformRegistration.ts';
  const legacyPlatformRegistrationCalls=[
    {method:'POST',path:'/serve/register',source:legacyPlatformRegistrationClient,line:20,registered:true,matchedRoute:'/serve/register',
      matchedHandler:'AdminSmsRegistration.platform',availability:'executable'},
  ];
  expect(current.counts).toStrictEqual({callSites:964,pathVariants:1002,registered:1002,executable:1002,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  expect(current.frontendSources.filter(row=>row.file===legacyPlatformRegistrationClient)).toStrictEqual([
    {file:legacyPlatformRegistrationClient,sha256:sha(readFileSync(resolve(root,legacyPlatformRegistrationClient)))}]);
  expect(current.calls.filter(row=>row.source===legacyPlatformRegistrationClient)).toStrictEqual(legacyPlatformRegistrationCalls);
  current.calls=current.calls.filter(row=>row.source!==legacyPlatformRegistrationClient);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==legacyPlatformRegistrationClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)current.counts[key]-=1;
  const legacyPlatformLoginClient='view/admin-ts/src/api/legacyPlatformLogin.ts';
  const legacyPlatformLoginCalls=[
    {method:'POST',path:'/serve/login',source:legacyPlatformLoginClient,line:15,registered:true,matchedRoute:'/serve/login',
      matchedHandler:'AdminPlatformLogin.login',availability:'executable'},
  ];
  expect(current.counts).toStrictEqual({callSites:963,pathVariants:1001,registered:1001,executable:1001,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  expect(current.frontendSources.filter(row=>row.file===legacyPlatformLoginClient)).toStrictEqual([
    {file:legacyPlatformLoginClient,sha256:sha(readFileSync(resolve(root,legacyPlatformLoginClient)))}]);
  expect(current.calls.filter(row=>row.source===legacyPlatformLoginClient)).toStrictEqual(legacyPlatformLoginCalls);
  current.calls=current.calls.filter(row=>row.source!==legacyPlatformLoginClient);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==legacyPlatformLoginClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)current.counts[key]-=1;
  const smsRegistrationClient='view/admin-ts/src/api/smsRegistration.ts';
  const smsRegistrationCalls=[
    {method:'POST',path:'/notify/sms/register',source:smsRegistrationClient,line:20,registered:true,matchedRoute:'/notify/sms/register',
      matchedHandler:'AdminSmsRegistration.register',availability:'executable'},
  ];
  expect(current.counts).toStrictEqual({callSites:962,pathVariants:1000,registered:1000,executable:1000,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  expect(current.frontendSources.filter(row=>row.file===smsRegistrationClient)).toStrictEqual([
    {file:smsRegistrationClient,sha256:sha(readFileSync(resolve(root,smsRegistrationClient)))}]);
  expect(current.calls.filter(row=>row.source===smsRegistrationClient)).toStrictEqual(smsRegistrationCalls);
  current.calls=current.calls.filter(row=>row.source!==smsRegistrationClient);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==smsRegistrationClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)current.counts[key]-=1;
  const smsConnectionClient='view/admin-ts/src/api/smsConnection.ts';
  const smsConnectionCalls=[
    {method:'GET',path:'/notify/sms/logout',source:smsConnectionClient,line:21,registered:true,matchedRoute:'/notify/sms/logout',
      matchedHandler:'AdminSmsConnection.logout',availability:'executable'},
    {method:'POST',path:'/notify/sms/config',source:smsConnectionClient,line:22,registered:true,matchedRoute:'/notify/sms/config',
      matchedHandler:'AdminSmsConnection.configure',availability:'executable'},
  ];
  expect(current.counts).toStrictEqual({callSites:961,pathVariants:999,registered:999,executable:999,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  expect(current.frontendSources.filter(row=>row.file===smsConnectionClient)).toStrictEqual([
    {file:smsConnectionClient,sha256:sha(readFileSync(resolve(root,smsConnectionClient)))}]);
  expect(current.calls.filter(row=>row.source===smsConnectionClient)).toStrictEqual(smsConnectionCalls);
  current.calls=current.calls.filter(row=>row.source!==smsConnectionClient);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==smsConnectionClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)current.counts[key]-=2;
  const legacySmsCatalogClient='view/admin-ts/src/api/legacySmsCatalog.ts';
  const legacySmsCatalogCalls=[
    {method:'GET',path:'/notify/sms/public_temp',source:legacySmsCatalogClient,line:18,registered:true,matchedRoute:'/notify/sms/public_temp',
      matchedHandler:'AdminOnePassSms.publicTemplates',availability:'executable'},
    {method:'GET',path:'/notify/sms/price',source:legacySmsCatalogClient,line:19,registered:true,matchedRoute:'/notify/sms/price',
      matchedHandler:'AdminOnePassSms.price',availability:'executable'},
  ];
  expect(current.counts).toStrictEqual({callSites:959,pathVariants:997,registered:997,executable:997,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  expect(current.frontendSources.filter(row=>row.file===legacySmsCatalogClient)).toStrictEqual([
    {file:legacySmsCatalogClient,sha256:sha(readFileSync(resolve(root,legacySmsCatalogClient)))}]);
  expect(current.calls.filter(row=>row.source===legacySmsCatalogClient)).toStrictEqual(legacySmsCatalogCalls);
  current.calls=current.calls.filter(row=>row.source!==legacySmsCatalogClient);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==legacySmsCatalogClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)current.counts[key]-=2;
  const verificationClient='view/admin-ts/src/api/onePassVerification.ts';
  const verificationCalls=[
    {method:'POST',path:'/serve/captcha',source:verificationClient,line:21,registered:true,matchedRoute:'/serve/captcha',
      matchedHandler:'AdminOnePassCode.send',availability:'executable'},
    {method:'POST',path:'/notify/sms/captcha',source:verificationClient,line:23,registered:true,matchedRoute:'/notify/sms/captcha',
      matchedHandler:'AdminOnePassCode.sms',availability:'executable'},
    {method:'POST',path:'/serve/checkCode',source:verificationClient,line:24,registered:true,matchedRoute:'/serve/checkCode',
      matchedHandler:'AdminOnePassCode.check',availability:'executable'},
  ];
  expect(current.counts).toStrictEqual({callSites:957,pathVariants:995,registered:995,executable:995,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  expect(current.frontendSources.filter(row=>row.file===verificationClient)).toStrictEqual([
    {file:verificationClient,sha256:sha(readFileSync(resolve(root,verificationClient)))}]);
  expect(current.calls.filter(row=>row.source===verificationClient)).toStrictEqual(verificationCalls);
  current.calls=current.calls.filter(row=>row.source!==verificationClient);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==verificationClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)current.counts[key]-=3;
  const expressSetupClient='view/admin-ts/src/api/onePassExpressSetup.ts';
  const expressSetupCalls=[
    {method:'POST',path:'/serve/opn_express',source:expressSetupClient,line:10,registered:true,matchedRoute:'/serve/opn_express',
      matchedHandler:'AdminExpressSetup.setup',availability:'executable'},
  ];
  expect(current.counts).toStrictEqual({callSites:954,pathVariants:992,registered:992,executable:992,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  expect(current.frontendSources.filter(row=>row.file===expressSetupClient)).toStrictEqual([
    {file:expressSetupClient,sha256:sha(readFileSync(resolve(root,expressSetupClient)))}]);
  expect(current.calls.filter(row=>row.source===expressSetupClient)).toStrictEqual(expressSetupCalls);
  current.calls=current.calls.filter(row=>row.source!==expressSetupClient);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==expressSetupClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)current.counts[key]-=1;
  const smsSettingClient='view/admin-ts/src/api/onePassSmsSettings.ts';
  const smsSettingCalls=[
    {method:'GET',path:'/serve/sms/open',source:smsSettingClient,line:23,registered:true,matchedRoute:'/serve/sms/open',
      matchedHandler:'AdminSmsSettings.open',availability:'executable'},
    {method:'PUT',path:'/serve/sms/sign',source:smsSettingClient,line:24,registered:true,matchedRoute:'/serve/sms/sign',
      matchedHandler:'AdminSmsSettings.sign',availability:'executable'},
  ];
  expect(current.counts).toStrictEqual({callSites:953,pathVariants:991,registered:991,executable:991,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  expect(current.frontendSources.filter(row=>row.file===smsSettingClient)).toStrictEqual([
    {file:smsSettingClient,sha256:sha(readFileSync(resolve(root,smsSettingClient)))}]);
  expect(current.calls.filter(row=>row.source===smsSettingClient)).toStrictEqual(smsSettingCalls);
  current.calls=current.calls.filter(row=>row.source!==smsSettingClient);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==smsSettingClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)current.counts[key]-=2;
  const activationClient='view/admin-ts/src/api/onePassActivation.ts';
  const activationCalls=[
    {method:'GET',path:'/serve/open',source:activationClient,line:10,registered:true,matchedRoute:'/serve/open',
      matchedHandler:'AdminOnePassActivation.open',availability:'executable'},
  ];
  expect(current.counts).toStrictEqual({callSites:951,pathVariants:989,registered:989,executable:989,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  expect(current.frontendSources.filter(row=>row.file===activationClient)).toStrictEqual([
    {file:activationClient,sha256:sha(readFileSync(resolve(root,activationClient)))}]);
  expect(current.calls.filter(row=>row.source===activationClient)).toStrictEqual(activationCalls);
  current.calls=current.calls.filter(row=>row.source!==activationClient);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==activationClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)current.counts[key]-=1;
  const mealClient='view/admin-ts/src/api/onePassMeals.ts';
  const mealCalls=[
    {method:'GET',path:'/serve/meal_list',source:mealClient,line:13,registered:true,matchedRoute:'/serve/meal_list',
      matchedHandler:'AdminServeExpress.meals',availability:'executable'},
  ];
  expect(current.counts).toStrictEqual({callSites:950,pathVariants:988,registered:988,executable:988,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  expect(current.frontendSources.filter(row=>row.file===mealClient)).toStrictEqual([
    {file:mealClient,sha256:sha(readFileSync(resolve(root,mealClient)))}]);
  expect(current.calls.filter(row=>row.source===mealClient)).toStrictEqual(mealCalls);
  current.calls=current.calls.filter(row=>row.source!==mealClient);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==mealClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)current.counts[key]-=1;
  const smsApplyClient='view/admin-ts/src/api/smsApplication.ts';
  const smsApplyCalls=[
    {method:'POST',path:'/notify/sms/temp',source:smsApplyClient,line:21,registered:true,matchedRoute:'/notify/sms/temp',
      matchedHandler:'AdminSmsApplication.notification',availability:'executable'},
    {method:'POST',path:'/serve/sms/apply',source:smsApplyClient,line:22,registered:true,matchedRoute:'/serve/sms/apply',
      matchedHandler:'AdminSmsApplication.service',availability:'executable'},
  ];
  expect(current.counts).toStrictEqual({callSites:949,pathVariants:987,registered:987,executable:987,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  expect(current.frontendSources.filter(row=>row.file===smsApplyClient)).toStrictEqual([
    {file:smsApplyClient,sha256:sha(readFileSync(resolve(root,smsApplyClient)))}]);
  expect(current.calls.filter(row=>row.source===smsApplyClient)).toStrictEqual(smsApplyCalls);
  current.calls=current.calls.filter(row=>row.source!==smsApplyClient);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==smsApplyClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)current.counts[key]-=2;
  const accountClient='view/admin-ts/src/api/onePassAccount.ts';
  const accountCalls=[
    {method:'GET',path:'/serve/info',source:accountClient,line:21,registered:true,matchedRoute:'/serve/info',
      matchedHandler:'AdminServeExpress.account',availability:'executable'},
    {method:'GET',path:'/serve/dump_open',source:accountClient,line:33,registered:true,matchedRoute:'/serve/dump_open',
      matchedHandler:'AdminServeExpress.dumpOpen',availability:'executable'},
  ];
  expect(current.counts).toStrictEqual({callSites:947,pathVariants:985,registered:985,executable:985,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  expect(current.frontendSources.filter(row=>row.file===accountClient)).toStrictEqual([
    {file:accountClient,sha256:sha(readFileSync(resolve(root,accountClient)))}]);
  expect(current.calls.filter(row=>row.source===accountClient)).toStrictEqual(accountCalls);
  current.calls=current.calls.filter(row=>row.source!==accountClient);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==accountClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)current.counts[key]-=2;
  const promotionMode='view/admin-ts/src/api/promotionMode.ts';
  const promotionCall={method:'GET',path:'/agent/promoter/mode/:param',source:promotionMode,line:23,registered:true,
    matchedRoute:'/agent/promoter/mode/:type',matchedHandler:'AdminPromotionMode.read',availability:'executable'};
  const promotionPage='view/admin-ts/src/pages/agent/AgentList.vue';
  expect(current.counts).toStrictEqual({callSites:945,pathVariants:983,registered:983,executable:983,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  for(const file of [promotionMode,promotionPage])
    expect(current.frontendSources.filter(row=>row.file===file)).toStrictEqual([{file,sha256:sha(readFileSync(resolve(root,file)))}]);
  expect(current.calls.filter(row=>row.source===promotionMode)).toStrictEqual([promotionCall]);
  current.frontendSources.find(row=>row.file===promotionPage)!.sha256=sha(Buffer.from(d336Source(promotionPage,readFileSync(resolve(root,promotionPage),'utf8'))));
  current.calls=current.calls.filter(row=>row.source!==promotionMode);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==promotionMode);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)current.counts[key]--;
  const imageDownload='view/admin-ts/src/api/attachmentDownload.ts';
  const imageDownloadCall={method:'GET',path:'/download',source:imageDownload,line:27,registered:true,
    matchedRoute:'/download',matchedHandler:'AdminAttachmentDownload.download',availability:'executable'};
  expect(current.counts).toStrictEqual({callSites:944,pathVariants:982,registered:982,executable:982,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  expect(current.frontendSources.filter(row=>row.file===imageDownload)).toStrictEqual([
    {file:imageDownload,sha256:sha(readFileSync(resolve(root,imageDownload)))},
  ]);
  expect(current.calls.filter(row=>row.source===imageDownload)).toStrictEqual([imageDownloadCall]);
  current.calls=current.calls.filter(row=>row.source!==imageDownload);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==imageDownload);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)current.counts[key]--;
  const routeDirectory='view/admin-ts/src/api/routeDirectory.ts';
  const routeDirectoryCall={method:'GET',path:'/r',source:routeDirectory,line:7,registered:true,
    matchedRoute:'/r',matchedHandler:'AdminRouteDirectory.list',availability:'executable'};
  expect(current.counts).toStrictEqual({callSites:943,pathVariants:981,registered:981,executable:981,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  expect(current.frontendSources.filter(row=>row.file===routeDirectory)).toStrictEqual([
    {file:routeDirectory,sha256:sha(readFileSync(resolve(root,routeDirectory)))},
  ]);
  expect(current.calls.filter(row=>row.source===routeDirectory)).toStrictEqual([routeDirectoryCall]);
  current.calls=current.calls.filter(row=>row.source!==routeDirectory);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==routeDirectory);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)current.counts[key]--;
  const waybillQueue='view/admin-ts/src/api/queueWaybill.ts';
  const waybillCalls=[
    {method:'GET',path:'/queue/stop/wrong_queue/:param',source:waybillQueue,line:30,registered:true,
      matchedRoute:'/queue/stop/wrong_queue/:id',matchedHandler:'AdminManualQueueRetry.stop',availability:'executable'},
    {method:'GET',path:'/queue/again/do_queue/:param/8',source:waybillQueue,line:31,registered:true,
      matchedRoute:'/queue/again/do_queue/:id/:type',matchedHandler:'AdminManualQueueRetry.retry',availability:'executable'},
  ];
  expect(current.counts).toStrictEqual({callSites:942,pathVariants:980,registered:980,executable:980,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  expect(current.frontendSources.filter(row=>row.file===waybillQueue)).toStrictEqual([
    {file:waybillQueue,sha256:sha(readFileSync(resolve(root,waybillQueue)))},
  ]);
  expect(current.calls.filter(row=>row.source===waybillQueue)).toStrictEqual(waybillCalls);
  current.calls=current.calls.filter(row=>row.source!==waybillQueue);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==waybillQueue);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)current.counts[key]-=2;
  expect(current.counts).toStrictEqual({callSites:940,pathVariants:978,registered:978,executable:978,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const manualQueueRetry='view/admin-ts/src/api/manualQueueRetry.ts';
  expect(current.frontendSources.filter(row=>row.file===manualQueueRetry)).toStrictEqual([
    {file:manualQueueRetry,sha256:sha(readFileSync(resolve(root,manualQueueRetry)))},
  ]);
  expect(current.calls.filter(row=>row.source===manualQueueRetry)).toStrictEqual([{
    source:manualQueueRetry,line:26,method:'GET',path:'/queue/again/do_queue/:param/:param',registered:true,
    matchedRoute:'/queue/again/do_queue/:id/:type',matchedHandler:'AdminManualQueueRetry.retry',availability:'executable'}]);
  current.calls=current.calls.filter(row=>row.source!==manualQueueRetry);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==manualQueueRetry);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)current.counts[key]--;
  expect(current.counts).toStrictEqual({callSites:939,pathVariants:977,registered:977,executable:977,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const storageInventory='view/admin-ts/src/api/storageInventory.ts';
  expect(current.frontendSources.filter(row=>row.file===storageInventory)).toStrictEqual([
    {file:storageInventory,sha256:sha(readFileSync(resolve(root,storageInventory)))},
  ]);
  expect(current.calls.filter(row=>row.source===storageInventory)).toStrictEqual([{
    source:storageInventory,line:21,method:'PUT',path:'/setting/config/storage/synch/:param',registered:true,
    matchedRoute:'/setting/config/storage/synch/:type',matchedHandler:'AdminStorageInventory.sync',availability:'executable'}]);
  current.calls=current.calls.filter(row=>row.source!==storageInventory);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==storageInventory);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)current.counts[key]--;
  expect(current.counts).toStrictEqual({callSites:938,pathVariants:976,registered:976,executable:976,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const cityCancellation='view/admin-ts/src/api/cityCancellation.ts';
  expect(current.frontendSources.filter(row=>row.file===cityCancellation)).toStrictEqual([
    {file:cityCancellation,sha256:sha(readFileSync(resolve(root,cityCancellation)))},
  ]);
  expect(current.calls.filter(row=>row.source===cityCancellation)).toStrictEqual([{
    source:cityCancellation,line:30,method:'POST',path:'/order/delivery_order/cancel/:param',registered:true,
    matchedRoute:'/order/delivery_order/cancel/:id',matchedHandler:'AdminCityCancelForm.cancel',availability:'executable'}]);
  current.calls=current.calls.filter(row=>row.source!==cityCancellation);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==cityCancellation);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)current.counts[key]--;
  expect(current.counts).toStrictEqual({callSites:937,pathVariants:975,registered:975,executable:975,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const scheduleClient='view/admin-ts/src/api/shelfSchedule.ts';
  expect(current.frontendSources.filter(row=>row.file===scheduleClient)).toStrictEqual([
    {file:scheduleClient,sha256:sha(readFileSync(resolve(root,scheduleClient)))},
  ]);
  expect(current.calls.filter(row=>row.source===scheduleClient)).toStrictEqual(['update','save'].map((action,i)=>({
    source:scheduleClient,line:38+i,method:'POST',path:'/system/timer/'+(i?'save':'update/:param'),registered:true,
    matchedRoute:'/system/timer/'+(i?'save':'update/:id'),matchedHandler:'AdminShelfSchedule.'+action,availability:'executable'})));
  current.calls=current.calls.filter(row=>row.source!==scheduleClient);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==scheduleClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const)current.counts[key]-=2;
  expect(current.counts).toStrictEqual({callSites:935,pathVariants:973,registered:973,executable:973,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const shelfTimerClient='view/admin-ts/src/api/shelfTimer.ts';
  expect(current.frontendSources.filter(row=>row.file===shelfTimerClient)).toStrictEqual([
    {file:shelfTimerClient,sha256:sha(readFileSync(resolve(root,shelfTimerClient)))},
  ]);
  expect(current.calls.filter(row=>row.source===shelfTimerClient)).toStrictEqual([{
    source:shelfTimerClient,line:29,method:'GET',path:'/system/timer/set_show/:param/:param',registered:true,
    matchedRoute:'/system/timer/set_show/:id/:is_show',matchedHandler:'AdminShelfTimer.setOpen',availability:'executable'}]);
  current.calls=current.calls.filter(row=>row.source!==shelfTimerClient);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==shelfTimerClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]--;
  expect(current.counts).toStrictEqual({callSites:934,pathVariants:972,registered:972,executable:972,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const warmStockClient='view/admin-ts/src/api/marketingStockWarm.ts';
  expect(current.frontendSources.filter(row=>row.file===warmStockClient)).toStrictEqual([
    {file:warmStockClient,sha256:sha(readFileSync(resolve(root,warmStockClient)))},
  ]);
  expect(current.calls.filter(row=>row.source===warmStockClient)).toStrictEqual([{
    source:warmStockClient,line:15,method:'POST',path:'/system/hot_product_stock',registered:true,
    matchedRoute:'/system/hot_product_stock',matchedHandler:'AdminMarketingStock.warm',availability:'executable'}]);
  current.calls=current.calls.filter(row=>row.source!==warmStockClient);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==warmStockClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]--;
  expect(current.counts).toStrictEqual({callSites:933,pathVariants:971,registered:971,executable:971,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const storeLoginClient='view/admin-ts/src/api/primaryStoreLogin.ts';
  expect(current.frontendSources.filter(row=>row.file===storeLoginClient)).toStrictEqual([
    {file:storeLoginClient,sha256:sha(readFileSync(resolve(root,storeLoginClient)))},
  ]);
  expect(current.calls.filter(row=>row.source===storeLoginClient)).toStrictEqual([{
    source:storeLoginClient,line:15,method:'GET',path:'/store/store/login/:param',registered:true,
    matchedRoute:'/store/store/login/:id',matchedHandler:'PrimaryStoreLogin.entry',availability:'executable'}]);
  current.calls=current.calls.filter(row=>row.source!==storeLoginClient);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==storeLoginClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]--;
  expect(current.counts).toStrictEqual({callSites:932,pathVariants:970,registered:970,executable:970,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const usageClient='view/admin-ts/src/api/onePassUsage.ts';
  expect(current.frontendSources.filter(row=>row.file===usageClient)).toStrictEqual([
    {file:usageClient,sha256:sha(readFileSync(resolve(root,usageClient)))},
  ]);
  expect(current.calls.filter(row=>row.source===usageClient)).toStrictEqual([{
    source:usageClient,line:15,method:'GET',path:'/serve/record',registered:true,
    matchedRoute:'/serve/record',matchedHandler:'AdminServeExpress.records',availability:'executable'}]);
  current.calls=current.calls.filter(row=>row.source!==usageClient);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==usageClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]--;
  expect(current.counts).toStrictEqual({callSites:931,pathVariants:969,registered:969,executable:969,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const directStorageClient='view/admin-ts/src/api/directStorage.ts';
  expect(current.frontendSources.filter(row=>row.file===directStorageClient)).toStrictEqual([
    {file:directStorageClient,sha256:sha(readFileSync(resolve(root,directStorageClient)))},
  ]);
  expect(current.calls.filter(row=>row.source===directStorageClient)).toStrictEqual([{
    source:directStorageClient,line:12,method:'GET',path:'/setting/config/storage/save_type/1',registered:true,
    matchedRoute:'/setting/config/storage/save_type/:type',matchedHandler:'AdminDirectStorage.restore',availability:'executable'}]);
  current.calls=current.calls.filter(row=>row.source!==directStorageClient);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==directStorageClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]--;
  expect(current.counts).toStrictEqual({callSites:930,pathVariants:968,registered:968,executable:968,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const supplierEntryClient='view/admin-ts/src/api/supplierLogin.ts';
  expect(current.frontendSources.filter(row=>row.file===supplierEntryClient)).toStrictEqual([
    {file:supplierEntryClient,sha256:sha(readFileSync(resolve(root,supplierEntryClient)))},
  ]);
  expect(current.calls.filter(row=>row.source===supplierEntryClient)).toStrictEqual([{
    source:supplierEntryClient,line:17,method:'GET',path:'/supplier/supplier/login/:param',registered:true,
    matchedRoute:'/supplier/supplier/login/:id',matchedHandler:'AdminSupplierLogin.entry',availability:'executable'}]);
  current.calls=current.calls.filter(row=>row.source!==supplierEntryClient);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==supplierEntryClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]--;
  expect(current.counts).toStrictEqual({callSites:929,pathVariants:967,registered:967,executable:967,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const serviceEntryClient='view/admin-ts/src/api/serviceLogin.ts';
  expect(current.frontendSources.filter(row=>row.file===serviceEntryClient)).toStrictEqual([
    {file:serviceEntryClient,sha256:sha(readFileSync(resolve(root,serviceEntryClient)))},
  ]);
  expect(current.calls.filter(row=>row.source===serviceEntryClient)).toStrictEqual([{
    source:serviceEntryClient,line:17,method:'GET',path:'/app/wechat/kefu/login/:param',registered:true,
    matchedRoute:'/app/wechat/kefu/login/:id',matchedHandler:'AdminKefuLogin.entry',availability:'executable'}]);
  current.calls=current.calls.filter(row=>row.source!==serviceEntryClient);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==serviceEntryClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]--;
  expect(current.counts).toStrictEqual({callSites:928,pathVariants:966,registered:966,executable:966,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const removalClient='view/admin-ts/src/api/userRemoval.ts';
  expect(current.frontendSources.filter(row=>row.file===removalClient)).toStrictEqual([
    {file:removalClient,sha256:sha(readFileSync(resolve(root,removalClient)))},
  ]);
  expect(current.calls.filter(row=>row.source===removalClient)).toStrictEqual([{
    source:removalClient,line:23,method:'DELETE',path:'/user/user/:param',registered:true,
    matchedRoute:'/user/user/:id',matchedHandler:'AdminUserRemoval.remove',availability:'executable'}]);
  current.calls=current.calls.filter(row=>row.source!==removalClient);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==removalClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]--;
  expect(current.counts).toStrictEqual({callSites:927,pathVariants:965,registered:965,executable:965,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const purge='view/admin-ts/src/api/productPurge.ts';
  expect(current.frontendSources.filter(row=>row.file===purge)).toStrictEqual([
    {file:purge,sha256:sha(readFileSync(resolve(root,purge)))},
  ]);
  expect(current.calls.filter(row=>row.source===purge)).toStrictEqual([{
    source:purge,line:23,method:'DELETE',path:'/product/product/thorough/:param',registered:true,
    matchedRoute:'/product/product/thorough/:id',matchedHandler:'AdminProductPurge.thorough',availability:'executable'}]);
  current.calls=current.calls.filter(row=>row.source!==purge);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==purge);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]--;
  expect(current.counts).toStrictEqual({callSites:926,pathVariants:964,registered:964,executable:964,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const reasons='view/admin-ts/src/api/cityCancelForm.ts';
  expect(current.frontendSources.filter(row=>row.file===reasons)).toStrictEqual([
    {file:reasons,sha256:sha(readFileSync(resolve(root,reasons)))},
  ]);
  expect(current.calls.filter(row=>row.source===reasons)).toStrictEqual([{
    source:reasons,line:22,method:'GET',path:'/order/delivery_order/cancelForm/:param',registered:true,
    matchedRoute:'/order/delivery_order/cancelForm/:id',matchedHandler:'AdminCityCancelForm.form',availability:'executable'}]);
  current.calls=current.calls.filter(row=>row.source!==reasons);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==reasons);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]--;
  expect(current.counts).toStrictEqual({callSites:925,pathVariants:963,registered:963,executable:963,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const points='view/admin-ts/src/api/pointRecord.ts';
  expect(current.frontendSources.filter(row=>row.file===points)).toStrictEqual([
    {file:points,sha256:sha(readFileSync(resolve(root,points)))},
  ]);
  expect(current.calls.filter(row=>row.source===points)).toStrictEqual([
    {line:7,method:'GET',path:'/marketing/point_record',matchedRoute:'/marketing/point_record',matchedHandler:'AdminPointRecord.list'},
    {line:22,method:'POST',path:'/marketing/point_record/remark/:param',matchedRoute:'/marketing/point_record/remark/:id',matchedHandler:'AdminPointRecord.remark'},
  ].map(row=>({...row,source:points,registered:true,availability:'executable'})));
  current.calls=current.calls.filter(row=>row.source!==points);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==points);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]-=2;
  expect(current.counts).toStrictEqual({callSites:923,pathVariants:961,registered:961,executable:961,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const supervision='view/admin-ts/src/api/serviceConversation.ts';
  expect(current.frontendSources.filter(row=>row.file===supervision)).toStrictEqual([
    {file:supervision,sha256:sha(readFileSync(resolve(root,supervision)))},
  ]);
  expect(current.calls.filter(row=>row.source===supervision)).toStrictEqual([
    {line:49,path:'/app/wechat/kefu',matchedRoute:'/app/wechat/kefu',matchedHandler:'AdminServiceDirectory.list'},
    {line:59,path:'/app/wechat/kefu/record/:param',matchedRoute:'/app/wechat/kefu/record/:id',matchedHandler:'AdminServiceConversation.records'},
    {line:73,path:'/app/wechat/kefu/chat_list',matchedRoute:'/app/wechat/kefu/chat_list',matchedHandler:'AdminServiceConversation.dialogue'},
  ].map(row=>({...row,source:supervision,method:'GET',registered:true,availability:'executable'})));
  current.calls=current.calls.filter(row=>row.source!==supervision);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==supervision);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]-=3;
  expect(current.counts).toStrictEqual({callSites:920,pathVariants:958,registered:958,executable:958,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const legacyQueueClear='view/admin-ts/src/api/legacyQueueClear.ts';
  expect(current.frontendSources.filter(row=>row.file===legacyQueueClear)).toStrictEqual([
    {file:legacyQueueClear,sha256:sha(readFileSync(resolve(root,legacyQueueClear)))},
  ]);
  expect(current.calls.filter(row=>row.source===legacyQueueClear)).toStrictEqual([{
    source:legacyQueueClear,line:27,method:'GET',path:'/queue/del/wrong_queue/:param/:param',
    matchedRoute:'/queue/del/wrong_queue/:id/:type',matchedHandler:'AdminLegacyQueueClear.clear',registered:true,availability:'executable'}]);
  current.calls=current.calls.filter(row=>row.source!==legacyQueueClear);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==legacyQueueClear);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]--;
  expect(current.counts).toStrictEqual({callSites:919,pathVariants:957,registered:957,executable:957,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const legacyTimerDeletion='view/admin-ts/src/api/legacyTimerDeletion.ts';
  expect(current.frontendSources.filter(row=>row.file===legacyTimerDeletion)).toStrictEqual([
    {file:legacyTimerDeletion,sha256:sha(readFileSync(resolve(root,legacyTimerDeletion)))},
  ]);
  expect(current.calls.filter(row=>row.source===legacyTimerDeletion)).toStrictEqual([{
    source:legacyTimerDeletion,line:25,method:'GET',path:'/system/timer/del/:param',
    matchedRoute:'/system/timer/del/:id',matchedHandler:'AdminLegacyTimerDeletion.remove',registered:true,availability:'executable'}]);
  current.calls=current.calls.filter(row=>row.source!==legacyTimerDeletion);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==legacyTimerDeletion);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]--;
  expect(current.counts).toStrictEqual({callSites:918,pathVariants:956,registered:956,executable:956,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const cityDeliveryRemoval='view/admin-ts/src/api/cityDeliveryRemoval.ts';
  expect(current.frontendSources.filter(row=>row.file===cityDeliveryRemoval)).toStrictEqual([
    {file:cityDeliveryRemoval,sha256:sha(readFileSync(resolve(root,cityDeliveryRemoval)))},
  ]);
  expect(current.calls.filter(row=>row.source===cityDeliveryRemoval)).toStrictEqual([{
    source:cityDeliveryRemoval,line:25,method:'DELETE',path:'/order/delivery_order/:param',
    matchedRoute:'/order/delivery_order/:id',matchedHandler:'AdminCityDeliveryRemoval.remove',registered:true,availability:'executable'}]);
  current.calls=current.calls.filter(row=>row.source!==cityDeliveryRemoval);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==cityDeliveryRemoval);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]--;
  expect(current.counts).toStrictEqual({callSites:917,pathVariants:955,registered:955,executable:955,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const shipmentCancellation='view/admin-ts/src/api/shipmentCancellation.ts';
  expect(current.frontendSources.filter(row=>row.file===shipmentCancellation)).toStrictEqual([
    {file:shipmentCancellation,sha256:sha(readFileSync(resolve(root,shipmentCancellation)))},
  ]);
  expect(current.calls.filter(row=>row.source===shipmentCancellation)).toStrictEqual([{
    source:shipmentCancellation,line:27,method:'POST',path:'/order/shipment_cancel_order/:param',
    matchedRoute:'/order/shipment_cancel_order/:id',matchedHandler:'AdminLegacyMerchantShipment.cancel',registered:true,availability:'executable'}]);
  current.calls=current.calls.filter(row=>row.source!==shipmentCancellation);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==shipmentCancellation);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]--;
  expect(current.counts).toStrictEqual({callSites:916,pathVariants:954,registered:954,executable:954,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const uploadOrigin='view/admin-ts/src/api/uploadOrigin.ts';
  expect(current.frontendSources.filter(row=>row.file===uploadOrigin)).toStrictEqual([
    {file:uploadOrigin,sha256:sha(readFileSync(resolve(root,uploadOrigin)))},
  ]);
  expect(current.calls.filter(row=>row.source===uploadOrigin)).toStrictEqual([{
    source:uploadOrigin,line:22,method:'POST',path:'/system/replace_site_url',
    matchedRoute:'/system/replace_site_url',matchedHandler:'AdminUploadOrigin.replace',registered:true,availability:'executable'}]);
  current.calls=current.calls.filter(row=>row.source!==uploadOrigin);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==uploadOrigin);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]--;
  expect(current.counts).toStrictEqual({callSites:915,pathVariants:953,registered:953,executable:953,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const logArchive='view/admin-ts/src/api/systemLogArchive.ts';
  expect(current.frontendSources.filter(row=>row.file===logArchive)).toStrictEqual([
    {file:logArchive,sha256:sha(readFileSync(resolve(root,logArchive)))},
  ]);
  expect(current.calls.filter(row=>row.source===logArchive)).toStrictEqual([{
    source:logArchive,line:20,method:'GET',path:'/system/refresh_cache/log',
    matchedRoute:'/system/refresh_cache/log',matchedHandler:'AdminSystemLogArchive.clear',registered:true,availability:'executable'}]);
  current.calls=current.calls.filter(row=>row.source!==logArchive);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==logArchive);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]--;
  expect(current.counts).toStrictEqual({callSites:914,pathVariants:952,registered:952,executable:952,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const rechargeDeletion='view/admin-ts/src/api/rechargeDeletion.ts';
  expect(current.frontendSources.filter(row=>row.file===rechargeDeletion)).toStrictEqual([
    {file:rechargeDeletion,sha256:sha(readFileSync(resolve(root,rechargeDeletion)))},
  ]);
  expect(current.calls.filter(row=>row.source===rechargeDeletion)).toStrictEqual([{
    source:rechargeDeletion,line:23,method:'DELETE',path:'/finance/recharge/:param',
    matchedRoute:'/finance/recharge/:id',matchedHandler:'AdminRechargeDeletion.remove',registered:true,availability:'executable'}]);
  current.calls=current.calls.filter(row=>row.source!==rechargeDeletion);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==rechargeDeletion);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]--;
  expect(current.counts).toStrictEqual({callSites:913,pathVariants:951,registered:951,executable:951,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const storageProfile='view/admin-ts/src/api/storageProfile.ts';
  expect(current.frontendSources.filter(row=>row.file===storageProfile)).toStrictEqual([
    {file:storageProfile,sha256:sha(readFileSync(resolve(root,storageProfile)))},
  ]);
  expect(current.calls.filter(row=>row.source===storageProfile)).toStrictEqual(['form/:param','config'].map((suffix,i)=>({
    source:storageProfile,line:i?26:10,method:i?'POST':'GET',path:'/setting/config/storage/'+suffix,
    matchedRoute:'/setting/config/storage/'+suffix.replace(':param',':type'),
    matchedHandler:'AdminStorageProfile.'+(i?'save':'form'),registered:true,availability:'executable'})));
  current.calls=current.calls.filter(row=>row.source!==storageProfile);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==storageProfile);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]-=2;
  expect(current.counts).toStrictEqual({callSites:911,pathVariants:949,registered:949,executable:949,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const tableArchive='view/admin-ts/src/api/databaseArchive.ts';
  expect(current.frontendSources.filter(row=>row.file===tableArchive)).toStrictEqual([
    {file:tableArchive,sha256:sha(readFileSync(resolve(root,tableArchive)))},
  ]);
  expect(current.calls.filter(row=>row.source===tableArchive)).toStrictEqual(['backup','import'].map((op,i)=>({
    source:tableArchive,line:31+i,method:i?'POST':'PUT',path:'/system/backup/'+op,matchedRoute:'/system/backup/'+op,
    matchedHandler:'AdminDatabaseCatalog.'+(i?'restore':op),registered:true,availability:'executable'})));
  current.calls=current.calls.filter(row=>row.source!==tableArchive);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==tableArchive);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]-=2;
  expect(current.counts).toStrictEqual({callSites:909,pathVariants:947,registered:947,executable:947,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const maintenance='view/admin-ts/src/api/databaseMaintenance.ts';
  expect(current.frontendSources.filter(row=>row.file===maintenance)).toStrictEqual([
    {file:maintenance,sha256:sha(readFileSync(resolve(root,maintenance)))},
  ]);
  expect(current.calls.filter(row=>row.source===maintenance)).toStrictEqual(['optimize','repair'].map((op,i)=>({
    source:maintenance,line:25+i,method:'PUT',path:'/system/backup/'+op,matchedRoute:'/system/backup/'+op,
    matchedHandler:'AdminDatabaseCatalog.'+op,registered:true,availability:'executable'})));
  current.calls=current.calls.filter(row=>row.source!==maintenance);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==maintenance);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]-=2;
  expect(current.counts).toStrictEqual({callSites:907,pathVariants:945,registered:945,executable:945,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const chatCreateFile='view/admin-ts/src/api/workChatCreate.ts';
  expect(current.frontendSources.filter(row=>row.file===chatCreateFile)).toStrictEqual([
    {file:chatCreateFile,sha256:sha(readFileSync(resolve(root,chatCreateFile)))},
  ]);
  expect(current.calls.filter(row=>row.source===chatCreateFile)).toStrictEqual([
    {line:21,method:'GET',matchedHandler:'AdminLegacyWorkDirectory.templates'},
    {line:42,method:'POST',matchedHandler:'AdminLegacyWorkDirectory.createTemplate'},
  ].map(row=>({...row,source:chatCreateFile,path:'/work/group_template_chat',matchedRoute:'/work/group_template_chat',
    registered:true,availability:'executable'})));
  current.calls=current.calls.filter(row=>row.source!==chatCreateFile);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==chatCreateFile);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]-=2;
  expect(current.counts).toStrictEqual({callSites:905,pathVariants:943,registered:943,executable:943,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const channelCreateFile='view/admin-ts/src/api/workChannelCreate.ts';
  expect(current.frontendSources.filter(row=>row.file===channelCreateFile)).toStrictEqual([
    {file:channelCreateFile,sha256:sha(readFileSync(resolve(root,channelCreateFile)))},
  ]);
  expect(current.calls.filter(row=>row.source===channelCreateFile)).toStrictEqual([
    {line:27,method:'GET',matchedHandler:'AdminLegacyWorkDirectory.channels'},
    {line:46,method:'POST',matchedHandler:'AdminLegacyWorkDirectory.createChannel'},
  ].map(row=>({...row,source:channelCreateFile,path:'/work/channel/code',matchedRoute:'/work/channel/code',
    registered:true,availability:'executable'})));
  current.calls=current.calls.filter(row=>row.source!==channelCreateFile);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==channelCreateFile);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]-=2;
  expect(current.counts).toStrictEqual({callSites:903,pathVariants:941,registered:941,executable:941,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const reminderFile='view/admin-ts/src/api/workGroupReminder.ts';
  expect(current.frontendSources.filter(row=>row.file===reminderFile)).toStrictEqual([
    {file:reminderFile,sha256:sha(readFileSync(resolve(root,reminderFile)))},
  ]);
  expect(current.calls.filter(row=>row.source===reminderFile)).toStrictEqual([
    {line:25,method:'GET',matchedRoute:'/work/group_template/:id',matchedHandler:'AdminWorkTemplateHistory.client'},
    {line:26,method:'GET',matchedRoute:'/work/group_template_chat/:id',matchedHandler:'AdminWorkTemplateHistory.chat'},
    {line:52,method:'POST',matchedRoute:'/work/group_template/sendMessage',matchedHandler:'AdminWorkTemplateHistory.remind'},
  ].map(row=>({...row,source:reminderFile,path:row.matchedRoute.replace(':id',':param'),registered:true,availability:'executable'})));
  current.calls=current.calls.filter(row=>row.source!==reminderFile);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==reminderFile);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]-=3;
  expect(current.counts).toStrictEqual({callSites:900,pathVariants:938,registered:938,executable:938,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const chatFile='view/admin-ts/src/api/workChatTemplateDelete.ts';
  expect(current.frontendSources.filter(row=>row.file===chatFile)).toStrictEqual([
    {file:chatFile,sha256:sha(readFileSync(resolve(root,chatFile)))},
  ]);
  expect(current.calls.filter(row=>row.source===chatFile)).toStrictEqual([
    {line:22,method:'GET',matchedHandler:'AdminWorkTemplateHistory.chat'},
    {line:36,method:'DELETE',matchedHandler:'AdminWorkTemplateHistory.remove'},
  ].map(row=>({...row,source:chatFile,path:'/work/group_template_chat/:param',
    matchedRoute:'/work/group_template_chat/:id',registered:true,availability:'executable'})));
  current.calls=current.calls.filter(row=>row.source!==chatFile);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==chatFile);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]-=2;
  expect(current.counts).toStrictEqual({callSites:898,pathVariants:936,registered:936,executable:936,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const eraseFile='view/admin-ts/src/api/backupErase.ts';
  expect(current.frontendSources.filter(row=>row.file===eraseFile)).toStrictEqual([
    {file:eraseFile,sha256:sha(readFileSync(resolve(root,eraseFile)))},
  ]);
  expect(current.calls.filter(row=>row.source===eraseFile)).toStrictEqual([
    {line:21,method:'DELETE',source:eraseFile,path:'/system/backup/del_file',matchedHandler:'AdminDatabaseCatalog.erase',
      matchedRoute:'/system/backup/del_file',registered:true,availability:'executable'},
  ]);
  current.calls=current.calls.filter(row=>row.source!==eraseFile);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==eraseFile);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]--;
  expect(current.counts).toStrictEqual({callSites:897,pathVariants:935,registered:935,executable:935,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const followerFile='view/admin-ts/src/api/wechatFollowerSync.ts';
  expect(current.frontendSources.filter(row=>row.file===followerFile)).toStrictEqual([
    {file:followerFile,sha256:sha(readFileSync(resolve(root,followerFile)))},
  ]);
  expect(current.calls.filter(row=>row.source===followerFile)).toStrictEqual([
    {line:16,method:'GET',source:followerFile,path:'/user/user/syncUsers',matchedHandler:'AdminWechatFollowerSync.sync',
      matchedRoute:'/user/user/syncUsers',registered:true,availability:'executable'},
  ]);
  current.calls=current.calls.filter(row=>row.source!==followerFile);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==followerFile);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]--;
  expect(current.counts).toStrictEqual({callSites:896,pathVariants:934,registered:934,executable:934,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const crawlFile='view/admin-ts/src/api/productCrawl.ts';
  expect(current.frontendSources.filter(row=>row.file===crawlFile)).toStrictEqual([
    {file:crawlFile,sha256:sha(readFileSync(resolve(root,crawlFile)))},
  ]);
  expect(current.calls.filter(row=>row.source===crawlFile)).toStrictEqual([
    {line:12,method:'POST',source:crawlFile,path:'/product/crawl',matchedHandler:'AdminLegacyProductCopyConfig.crawl',
      matchedRoute:'/product/crawl',registered:true,availability:'executable'},
  ]);
  current.calls=current.calls.filter(row=>row.source!==crawlFile);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==crawlFile);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]--;
  expect(current.counts).toStrictEqual({callSites:895,pathVariants:933,registered:933,executable:933,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const pushFile='view/admin-ts/src/api/outPush.ts';
  expect(current.frontendSources.filter(row=>row.file===pushFile)).toStrictEqual([
    {file:pushFile,sha256:sha(readFileSync(resolve(root,pushFile)))},
  ]);
  expect(current.calls.filter(row=>row.source===pushFile)).toStrictEqual([
    {line:18,method:'GET',path:'/setting/system_out/info/:param',matchedHandler:'AdminLegacyOutRead.accountInfo'},
    {line:36,method:'POST',path:'/setting/system_out/text_out_url',matchedHandler:'AdminOutPush.probe'},
    {line:46,method:'PUT',path:'/setting/system_out/set_up/:param',matchedHandler:'AdminOutPush.save'},
  ].map(row=>({...row,source:pushFile,matchedRoute:row.path.replace(':param',':id'),registered:true,availability:'executable'})));
  current.calls=current.calls.filter(row=>row.source!==pushFile);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==pushFile);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]-=3;
  expect(current.counts).toStrictEqual({callSites:892,pathVariants:930,registered:930,executable:930,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const registrationFile='view/admin-ts/src/api/storageCreation.ts';
  expect(current.frontendSources.filter(row=>row.file===registrationFile)).toStrictEqual([
    {file:registrationFile,sha256:sha(readFileSync(resolve(root,registrationFile)))},
  ]);
  expect(current.calls.filter(row=>row.source===registrationFile)).toStrictEqual([
    {line:12,method:'GET',path:'/setting/config/storage/create/:param',matchedHandler:'AdminStorageCreation.form'},
    {line:29,method:'POST',path:'/setting/config/storage/:param',matchedHandler:'AdminStorageCreation.save'},
  ].map(row=>({...row,source:registrationFile,matchedRoute:row.path.replace(':param',':type'),registered:true,availability:'executable'})));
  current.calls=current.calls.filter(row=>row.source!==registrationFile);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==registrationFile);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]-=2;
  expect(current.counts).toStrictEqual({callSites:890,pathVariants:928,registered:928,executable:928,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const offlineFile='view/admin-ts/src/api/orderOffline.ts';
  expect(current.frontendSources.filter(row=>row.file===offlineFile)).toStrictEqual([
    {file:offlineFile,sha256:sha(readFileSync(resolve(root,offlineFile)))},
  ]);
  expect(current.calls.filter(row=>row.source===offlineFile)).toStrictEqual([
    {line:11,path:'/supplier/order/pay_offline/:param',matchedHandler:'AdminLegacyOfflinePayment.confirmSupplier'},
    {line:12,path:'/order/pay_offline/:param',matchedHandler:'AdminLegacyOfflinePayment.confirm'},
  ].map(row=>({...row,method:'POST',source:offlineFile,matchedRoute:row.path.replace(':param',':id'),registered:true,availability:'executable'})));
  current.calls=current.calls.filter(row=>row.source!==offlineFile);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==offlineFile);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]-=2;
  expect(current.counts).toStrictEqual({callSites:888,pathVariants:926,registered:926,executable:926,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const phoneSource='view/admin-ts/src/api/loginSms.ts';
  const phoneCalls=current.calls.filter(row=>row.source===phoneSource && ['/mobile_login','/reset_pwd'].includes(row.path));
  expect(phoneCalls).toStrictEqual([
    {path:'/mobile_login',line:25,matchedHandler:'AdminPhoneAccess.login'},
    {path:'/reset_pwd',line:26,matchedHandler:'AdminPhoneAccess.reset'},
  ].map(row=>({...row,method:'POST',source:phoneSource,matchedRoute:row.path,registered:true,availability:'executable'})));
  current.calls=current.calls.filter(row=>!phoneCalls.includes(row));
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]-=2;
  expect(current.counts).toStrictEqual({callSites:886,pathVariants:924,registered:924,executable:924,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const liveFile = 'view/admin-ts/src/api/liveCatalog.ts';
  expect(current.frontendSources.filter(row=>row.file===liveFile)).toStrictEqual([
    {file:liveFile,sha256:sha(readFileSync(resolve(root,liveFile)))},
  ]);
  expect(current.calls.filter(row=>row.source===liveFile)).toStrictEqual([
    {method:'POST',path:'/live/room/add_goods',line:34,matchedRoute:'/live/room/add_goods',matchedHandler:'AdminLiveCatalog.importGoods'},
    {method:'DELETE',path:'/live/goods/del/:param',line:35,matchedRoute:'/live/goods/del/:id',matchedHandler:'AdminLiveCatalog.remove'},
    {method:'POST',path:'/live/goods/create',line:53,matchedRoute:'/live/goods/create',matchedHandler:'AdminLiveCatalog.create'},
    {method:'POST',path:'/live/goods/add',line:105,matchedRoute:'/live/goods/add',matchedHandler:'AdminLiveCatalog.save'},
    {method:'POST',path:'/live/room/add',line:129,matchedRoute:'/live/room/add',matchedHandler:'AdminLiveCatalog.createRoom'},
  ].map(row=>({...row,source:liveFile,registered:true,availability:'executable'})));
  current.calls=current.calls.filter(row=>row.source!==liveFile || row.path!=='/live/room/add');
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]--;
  expect(current.counts).toStrictEqual({callSites:885,pathVariants:923,registered:923,executable:923,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  current.calls=current.calls.filter(row=>row.source!==liveFile || row.path!=='/live/goods/add');
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]--;
  expect(current.counts).toStrictEqual({callSites:884,pathVariants:922,registered:922,executable:922,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  current.calls=current.calls.filter(row=>row.source!==liveFile || row.path!=='/live/goods/create');
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]--;
  expect(current.counts).toStrictEqual({callSites:883,pathVariants:921,registered:921,executable:921,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  current.calls=current.calls.filter(row=>row.source!==liveFile);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==liveFile);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]-=2;
  expect(current.counts).toStrictEqual({callSites:881,pathVariants:919,registered:919,executable:919,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const reviewFile = 'view/admin-ts/src/api/liveGoodsReview.ts';
  expect(current.frontendSources.filter(row=>row.file===reviewFile)).toStrictEqual([
    {file:reviewFile,sha256:sha(readFileSync(resolve(root,reviewFile)))},
  ]);
  expect(current.calls.filter(row=>row.source===reviewFile)).toStrictEqual([
    {method:'GET',path:'/live/goods/audit/:param',line:25,matchedRoute:'/live/goods/audit/:id',matchedHandler:'AdminLiveGoodsReview.audit'},
    {method:'GET',path:'/live/goods/resestAudit/:param',line:26,matchedRoute:'/live/goods/resestAudit/:id',matchedHandler:'AdminLiveGoodsReview.withdraw'},
  ].map(row=>({...row,source:reviewFile,registered:true,availability:'executable'})));
  current.calls=current.calls.filter(row=>row.source!==reviewFile);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==reviewFile);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]-=2;
  expect(current.counts).toStrictEqual({callSites:879,pathVariants:917,registered:917,executable:917,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const statusFile = 'view/admin-ts/src/api/storageStatus.ts';
  expect(current.frontendSources.filter(row=>row.file===statusFile)).toStrictEqual([
    {file:statusFile,sha256:sha(readFileSync(resolve(root,statusFile)))},
  ]);
  expect(current.calls.filter(row=>row.source===statusFile)).toStrictEqual([
    {method:'GET',path:'/setting/config/storage',line:30,matchedRoute:'/setting/config/storage',matchedHandler:'AdminLegacyStorage.list'},
    {method:'PUT',path:'/setting/config/storage/status/:param',line:42,matchedRoute:'/setting/config/storage/status/:id',matchedHandler:'AdminStorageHistory.status'},
  ].map(row=>({...row,source:statusFile,registered:true,availability:'executable'})));
  current.calls=current.calls.filter(row=>row.source!==statusFile);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==statusFile);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]-=2;
  expect(current.counts).toStrictEqual({callSites:877,pathVariants:915,registered:915,executable:915,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const backupDownload = 'view/admin-ts/src/api/backupDownload.ts';
  expect(current.frontendSources.filter(row=>row.file===backupDownload)).toStrictEqual([
    {file:backupDownload,sha256:sha(readFileSync(resolve(root,backupDownload)))},
  ]);
  expect(current.calls.filter(row=>row.source===backupDownload)).toStrictEqual([{
    method:'GET',path:'/backup/download',line:22,matchedRoute:'/backup/download',
    matchedHandler:'AdminDatabaseCatalog.download',source:backupDownload,registered:true,availability:'executable',
  }]);
  current.calls=current.calls.filter(row=>row.source!==backupDownload);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==backupDownload);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]--;
  expect(current.counts).toStrictEqual({callSites:876,pathVariants:914,registered:914,executable:914,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const syncClient = 'view/admin-ts/src/api/wechatTemplateSync.ts';
  expect(current.frontendSources.filter(row=>row.file===syncClient)).toStrictEqual([
    {file:syncClient,sha256:sha(readFileSync(resolve(root,syncClient)))},
  ]);
  expect(current.calls.filter(row=>row.source===syncClient)).toStrictEqual(['routine','wechat'].map((channel,i)=>({
    method:'GET',path:'/app/'+channel+'/syncSubscribe',line:18+i,matchedRoute:'/app/'+channel+'/syncSubscribe',
    matchedHandler:'AdminWechatTemplateSync.'+channel,source:syncClient,registered:true,availability:'executable',
  })));
  current.calls=current.calls.filter(row=>row.source!==syncClient);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==syncClient);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]-=2;
  expect(current.counts).toStrictEqual({callSites:874,pathVariants:912,registered:912,executable:912,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const cityPurge = 'view/admin-ts/src/api/cityCache.ts';
  expect(current.frontendSources.filter(row=>row.file===cityPurge)).toStrictEqual([
    {file:cityPurge,sha256:sha(readFileSync(resolve(root,cityPurge)))},
  ]);
  expect(current.calls.filter(row=>row.source===cityPurge)).toStrictEqual([
    {method:'GET',path:'/setting/city/clean_cache',line:11,matchedRoute:'/setting/city/clean_cache',
      matchedHandler:'AdminSystemCache.clearCity',source:cityPurge,registered:true,availability:'executable'},
  ]);
  current.calls=current.calls.filter(row=>row.source!==cityPurge);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==cityPurge);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]--;
  expect(current.counts).toStrictEqual({callSites:873,pathVariants:911,registered:911,executable:911,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const delivery = 'view/admin-ts/src/api/membershipCardExport.ts';
  expect(current.frontendSources.filter(row=>row.file===delivery)).toStrictEqual([
    {file:delivery,sha256:sha(readFileSync(resolve(root,delivery)))},
  ]);
  expect(current.calls.filter(row=>row.source===delivery)).toStrictEqual([
    {method:'POST',path:'/user/member_batch/save/0',line:22,matchedRoute:'/user/member_batch/save/:id',
      matchedHandler:'AdminLegacyMembership.batch',source:delivery,registered:true,availability:'executable'},
    {method:'GET',path:'/export/memberCard/:param',line:29,matchedRoute:'/export/memberCard/:id',
      matchedHandler:'AdminLegacyMembership.exportCards',source:delivery,registered:true,availability:'executable'},
  ]);
  current.calls=current.calls.filter(row=>row.source!==delivery);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==delivery);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]-=2;
  expect(current.counts).toStrictEqual({callSites:871,pathVariants:909,registered:909,executable:909,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const loginSms = 'view/admin-ts/src/api/loginSms.ts';
  expect(current.frontendSources.filter(row=>row.file===loginSms)).toStrictEqual([
    {file:loginSms,sha256:sha(readFileSync(resolve(root,loginSms)))},
  ]);
  expect(current.calls.filter(row=>row.source===loginSms)).toStrictEqual([
    ['/login/secure',7,'AdminController.loginSecure'], ['/verify',11,'AdminController.loginVerify'],
    ['/login',18,'AdminController.adminLogin'],
  ].map(([path,line,matchedHandler])=>({method:'POST',path,line,matchedRoute:path,matchedHandler,
    source:loginSms,registered:true,availability:'executable'})));
  current.calls=current.calls.filter(row=>row.source!==loginSms);
  current.frontendSources=current.frontendSources.filter(row=>row.file!==loginSms);
  for(const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key]-=3;
  expect(current.counts).toStrictEqual({callSites:868,pathVariants:906,registered:906,executable:906,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const replyClient = 'view/admin-ts/src/api/replyCode.ts';
  expect(current.frontendSources.filter(row => row.file === replyClient)).toStrictEqual([
    {file:replyClient, sha256:sha(readFileSync(resolve(root,replyClient)))},
  ]);
  expect(current.calls.filter(row => row.source === replyClient)).toStrictEqual([
    {method:'GET',path:'/app/wechat/code_reply/:param',line:21,matchedRoute:'/app/wechat/code_reply/:id',
      matchedHandler:'AdminLegacyWechatContent.replyCode',source:replyClient,registered:true,availability:'executable'},
  ]);
  current.calls = current.calls.filter(row => row.source !== replyClient);
  current.frontendSources = current.frontendSources.filter(row => row.file !== replyClient);
  for (const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key] -= 1;
  expect(current.counts).toStrictEqual({callSites:867,pathVariants:905,registered:905,executable:905,
    controlledUnavailable:0,unregistered:0,unresolved:0});
  const smsLogin = current.calls.filter(row => row.source === 'view/admin-ts/src/api/onePassSms.ts' && row.path === '/notify/sms/is_login');
  expect(smsLogin).toStrictEqual([{method:'GET',path:'/notify/sms/is_login',line:104,matchedRoute:'/notify/sms/is_login',
    matchedHandler:'AdminOnePassSms.login',source:'view/admin-ts/src/api/onePassSms.ts',registered:true,availability:'executable'}]);
  current.calls = current.calls.filter(row=>row!==smsLogin[0]);
  for (const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key] -= 1;
  const captchaClient = 'view/admin-ts/src/api/loginCaptcha.ts';
  expect(current.counts).toStrictEqual({ callSites: 866, pathVariants: 904, registered: 904, executable: 904,
    controlledUnavailable: 0, unregistered: 0, unresolved: 0 });
  expect(current.frontendSources.filter(row => row.file === captchaClient)).toStrictEqual([
    {file:captchaClient,sha256:sha(readFileSync(resolve(root,captchaClient)))},
  ]);
  expect(current.calls.filter(row => row.source === captchaClient)).toStrictEqual([
    ['POST','/is_captcha',14,'AdminLoginCaptcha.enabled'],
    ['GET','/captcha_pro',28,'AdminLoginCaptcha.imageCode'],
    ['GET','/ajcaptcha',29,'AdminLoginCaptcha.challenge'],
    ['POST','/ajcheck',38,'AdminLoginCaptcha.verify'],
    ['POST','/login',48,'AdminController.adminLogin'],
  ].map(([method,path,line,matchedHandler])=>({method,path,line,matchedRoute:path,matchedHandler,
    source:captchaClient,registered:true,availability:'executable'})));
  const policies = current.backend.registeredRoutes.filter(row=>row.path==='/is_captcha');
  expect(policies).toMatchObject([{method:'POST',handler:'AdminLoginCaptcha.enabled',availability:'executable'}]);
  policies[0]!.handler = '(c) =>\n  c.json({ status: 200, msg: "ok", data: { is_captcha: false } })';
  current.calls = current.calls.filter(row=>row.source!==captchaClient);
  current.frontendSources = current.frontendSources.filter(row=>row.file!==captchaClient);
  for (const key of ['callSites','pathVariants','registered','executable'] as const) current.counts[key] -= 5;
  const routineClient = 'view/admin-ts/src/api/routinePackage.ts';
  expect(current.counts).toStrictEqual({ callSites: 861, pathVariants: 899, registered: 899, executable: 899,
    controlledUnavailable: 0, unregistered: 0, unresolved: 0 });
  expect(current.frontendSources.filter(row => row.file === routineClient)).toStrictEqual([
    {file:routineClient,sha256:sha(readFileSync(resolve(root, routineClient)))},
  ]);
  expect(current.calls.filter(row => row.source === routineClient)).toStrictEqual([
    { method:'GET', path:'/app/routine/info', line:16, matchedRoute:'/app/routine/info',
      matchedHandler:'AdminRoutinePackage.info', source:routineClient, registered:true, availability:'executable' },
    { method:'POST', path:'/app/routine/download', line:26, matchedRoute:'/app/routine/download',
      matchedHandler:'AdminRoutinePackage.download', source:routineClient, registered:true, availability:'executable' },
  ]);
  current.calls = current.calls.filter(row => row.source !== routineClient);
  current.frontendSources = current.frontendSources.filter(row => row.file !== routineClient);
  for (const key of ['callSites', 'pathVariants', 'registered', 'executable'] as const) current.counts[key] -= 2;
  const cacheClient = 'view/admin-ts/src/api/systemCache.ts';
  expect(current.counts).toStrictEqual({ callSites: 859, pathVariants: 897, registered: 897, executable: 897,
    controlledUnavailable: 0, unregistered: 0, unresolved: 0 });
  expect(current.frontendSources.filter(row => row.file === cacheClient)).toStrictEqual([
    {file:cacheClient,sha256:sha(readFileSync(resolve(root, cacheClient)))},
  ]);
  expect(current.calls.filter(row => row.source === cacheClient)).toStrictEqual([{ method:'GET', path:'/system/refresh_cache/cache',
    line:12, matchedRoute:'/system/refresh_cache/cache', matchedHandler:'AdminSystemCache.clear', source:cacheClient,
    registered:true, availability:'executable' }]);
  current.calls = current.calls.filter(row => row.source !== cacheClient);
  current.frontendSources = current.frontendSources.filter(row => row.file !== cacheClient);
  for (const key of ['callSites', 'pathVariants', 'registered', 'executable'] as const) current.counts[key] -= 1;
  const saveClient = 'view/admin-ts/src/api/productCollectionSave.ts';
  expect(current.counts).toStrictEqual({ callSites: 858, pathVariants: 896, registered: 896, executable: 896,
    controlledUnavailable: 0, unregistered: 0, unresolved: 0 });
  expect(current.frontendSources.filter(row => row.file === saveClient)).toStrictEqual([
    {file:saveClient,sha256:sha(readFileSync(resolve(root, saveClient)))},
  ]);
  expect(current.calls.filter(row => row.source === saveClient)).toStrictEqual([{ method:'POST', path:'/product/crawl/save',
    line:12, matchedRoute:'/product/crawl/save', matchedHandler:'AdminLegacyProductCopyConfig.save', source:saveClient,
    registered:true, availability:'executable' }]);
  current.calls = current.calls.filter(row => row.source !== saveClient);
  current.frontendSources = current.frontendSources.filter(row => row.file !== saveClient);
  for (const key of ['callSites', 'pathVariants', 'registered', 'executable'] as const) current.counts[key] -= 1;
  const collectionClient = 'view/admin-ts/src/api/productCollection.ts';
  expect(current.counts).toStrictEqual({ callSites: 857, pathVariants: 895, registered: 895, executable: 895,
    controlledUnavailable: 0, unregistered: 0, unresolved: 0 });
  expect(current.frontendSources.filter(row => row.file === collectionClient)).toStrictEqual([
    {file:collectionClient,sha256:sha(readFileSync(resolve(root, collectionClient)))},
  ]);
  expect(current.calls.filter(row => row.source === collectionClient)).toStrictEqual([{ method:'POST', path:'/product/copy',
    line:12, matchedRoute:'/product/copy', matchedHandler:'AdminLegacyProductCopyConfig.collect', source:collectionClient,
    registered:true, availability:'executable' }]);
  current.calls = current.calls.filter(row => row.source !== collectionClient);
  current.frontendSources = current.frontendSources.filter(row => row.file !== collectionClient);
  for (const key of ['callSites', 'pathVariants', 'registered', 'executable'] as const) current.counts[key] -= 1;
  const archiveClient = 'view/admin-ts/src/api/databaseBackups.ts';
  expect(current.counts).toStrictEqual({ callSites: 856, pathVariants: 894, registered: 894, executable: 894,
    controlledUnavailable: 0, unregistered: 0, unresolved: 0 });
  expect(current.frontendSources.filter(row => row.file === archiveClient)).toStrictEqual([
    {file:archiveClient,sha256:sha(readFileSync(resolve(root, archiveClient)))},
  ]);
  expect(current.calls.filter(row => row.source === archiveClient)).toStrictEqual([{ method:'GET', path:'/system/backup/file_list',
    line:8, matchedRoute:'/system/backup/file_list', matchedHandler:'AdminDatabaseCatalog.files', source:archiveClient,
    registered:true, availability:'executable' }]);
  current.calls = current.calls.filter(row => row.source !== archiveClient);
  current.frontendSources = current.frontendSources.filter(row => row.file !== archiveClient);
  for (const key of ['callSites', 'pathVariants', 'registered', 'executable'] as const) current.counts[key] -= 1;
  const smsClient = 'view/admin-ts/src/api/onePassSms.ts';
  expect(current.counts).toStrictEqual({ callSites: 855, pathVariants: 893, registered: 893, executable: 893,
    controlledUnavailable: 0, unregistered: 0, unresolved: 0 });
  const notice = current.calls.filter(row => row.source === smsClient && row.path === '/notify/sms/temp');
  expect(notice).toStrictEqual([{ method:'GET', path:'/notify/sms/temp', line:88, matchedRoute:'/notify/sms/temp',
    matchedHandler:'AdminOnePassSms.notificationTemplates', source:smsClient, registered:true, availability:'executable' }]);
  current.calls = current.calls.filter(row => row !== notice[0]);
  for (const key of ['callSites', 'pathVariants', 'registered', 'executable'] as const) current.counts[key] -= 1;
  expect(current.counts).toStrictEqual({ callSites: 854, pathVariants: 892, registered: 892, executable: 892,
    controlledUnavailable: 0, unregistered: 0, unresolved: 0 });
  expect(current.frontendSources.filter(row => row.file === smsClient)).toStrictEqual([
    { file: smsClient, sha256: sha(readFileSync(resolve(root, smsClient))) },
  ]);
  expect(current.calls.filter(row => row.source === smsClient)).toStrictEqual([
    { method:'GET', path:'/notify/sms/data', line:21, matchedRoute:'/notify/sms/data', matchedHandler:'AdminOnePassSms.account',
      source:smsClient, registered:true, availability:'executable' },
    { method:'GET', path:'/notify/sms/number', line:32, matchedRoute:'/notify/sms/number', matchedHandler:'AdminOnePassSms.quota',
      source:smsClient, registered:true, availability:'executable' },
    { method:'GET', path:'/serve/sms/temps', line:61, matchedRoute:'/serve/sms/temps', matchedHandler:'AdminOnePassSms.templates',
      source:smsClient, registered:true, availability:'executable' },
    { method:'GET', path:'/serve/sms/apply_record', line:73, matchedRoute:'/serve/sms/apply_record', matchedHandler:'AdminOnePassSms.applications',
      source:smsClient, registered:true, availability:'executable' },
  ]);
  current.calls = current.calls.filter(row => row.source !== smsClient);
  current.frontendSources = current.frontendSources.filter(row => row.file !== smsClient);
  for (const key of ['callSites', 'pathVariants', 'registered', 'executable'] as const) current.counts[key] -= 4;
  const directory = 'view/admin-ts/src/api/serveExpress.ts';
  expect(current.counts).toStrictEqual({ callSites: 850, pathVariants: 888, registered: 888, executable: 888,
    controlledUnavailable: 0, unregistered: 0, unresolved: 0 });
  expect(current.frontendSources.filter(row => row.file === directory)).toStrictEqual([
    { file: directory, sha256: sha(readFileSync(resolve(root, directory))) },
  ]);
  expect(current.calls.filter(row => row.source === directory)).toStrictEqual([
    { method:'GET', path:'/serve/export_all', line:24, matchedRoute:'/serve/export_all', matchedHandler:'AdminServeExpress.companies',
      source:directory, registered:true, availability:'executable' },
    { method:'GET', path:'/serve/export_temp', line:39, matchedRoute:'/serve/export_temp', matchedHandler:'AdminServeExpress.templates',
      source:directory, registered:true, availability:'executable' },
  ]);
  current.calls = current.calls.filter(row => row.source !== directory);
  current.frontendSources = current.frontendSources.filter(row => row.file !== directory);
  for (const key of ['callSites', 'pathVariants', 'registered', 'executable'] as const) current.counts[key] -= 2;
  const groupClient = 'view/admin-ts/src/api/groupDefinition.ts';
  expect(current.counts).toStrictEqual({ callSites: 848, pathVariants: 886, registered: 886, executable: 886,
    controlledUnavailable: 0, unregistered: 0, unresolved: 0 });
  expect(current.frontendSources.filter(row => row.file === groupClient)).toStrictEqual([
    { file: groupClient, sha256: sha(readFileSync(resolve(root, groupClient))) },
  ]);
  expect(current.calls.filter(row => row.source === groupClient)).toStrictEqual([
    { method:'GET', path:'/setting/group/create', line:14, matchedRoute:'/setting/group/create', matchedHandler:'AdminLegacyGroupCatalog.createForm',
      source:groupClient, registered:true, availability:'executable' },
    { method:'POST', path:'/setting/group', line:25, matchedRoute:'/setting/group', matchedHandler:'AdminLegacyGroupCatalog.create',
      source:groupClient, registered:true, availability:'executable' },
    { method:'DELETE', path:'/setting/group/:param', line:34, matchedRoute:'/setting/group/:id', matchedHandler:'AdminLegacyGroupCatalog.remove',
      source:groupClient, registered:true, availability:'executable' },
  ]);
  current.calls = current.calls.filter(row => row.source !== groupClient);
  current.frontendSources = current.frontendSources.filter(row => row.file !== groupClient);
  for (const key of ['callSites', 'pathVariants', 'registered', 'executable'] as const) current.counts[key] -= 3;
  const cityRemoval = 'view/admin-ts/src/api/cityRemoval.ts';
  expect(current.counts).toStrictEqual({ callSites: 845, pathVariants: 883, registered: 883, executable: 883,
    controlledUnavailable: 0, unregistered: 0, unresolved: 0 });
  expect(current.frontendSources.filter(row => row.file === cityRemoval)).toStrictEqual([
    { file: cityRemoval, sha256: sha(readFileSync(resolve(root, cityRemoval))) },
  ]);
  expect(current.calls.filter(row => row.source === cityRemoval)).toStrictEqual([{
    method: 'DELETE', path: '/setting/city/del/:param', line: 13, matchedRoute: '/setting/city/del/:city_id', matchedHandler: 'AdminCityDefinition.remove',
    source: cityRemoval, registered: true, availability: 'executable',
  }]);
  current.calls = current.calls.filter(row => row.source !== cityRemoval);
  current.frontendSources = current.frontendSources.filter(row => row.file !== cityRemoval);
  for (const key of ['callSites', 'pathVariants', 'registered', 'executable'] as const) current.counts[key]--;
  const configImage = 'view/admin-ts/src/api/configImage.ts';
  expect(current.counts).toStrictEqual({ callSites: 844, pathVariants: 882, registered: 882, executable: 882,
    controlledUnavailable: 0, unregistered: 0, unresolved: 0 });
  expect(current.frontendSources.filter(row => row.file === configImage)).toStrictEqual([
    { file: configImage, sha256: sha(readFileSync(resolve(root, configImage))) },
  ]);
  expect(current.calls.filter(row => row.source === configImage)).toStrictEqual([{
    method: 'POST', path: '/setting/config/upload', line: 12, matchedRoute: '/setting/config/upload', matchedHandler: 'AdminConfigImage.upload',
    source: configImage, registered: true, availability: 'executable',
  }]);
  current.calls = current.calls.filter(row => row.source !== configImage);
  current.frontendSources = current.frontendSources.filter(row => row.file !== configImage);
  for (const key of ['callSites', 'pathVariants', 'registered', 'executable'] as const) current.counts[key]--;
  const fileClient = 'view/admin-ts/src/api/fileSnapshot.ts';
  expect(current.counts).toStrictEqual({ callSites: 843, pathVariants: 881, registered: 881, executable: 881,
    controlledUnavailable: 0, unregistered: 0, unresolved: 0 });
  expect(current.frontendSources.filter(row => row.file === fileClient)).toStrictEqual([
    { file: fileClient, sha256: sha(readFileSync(resolve(root, fileClient))) },
  ]);
  expect(current.calls.filter(row => row.source === fileClient)).toStrictEqual([{
    method: 'GET', path: '/system/file', line: 19, matchedRoute: '/system/file', matchedHandler: 'AdminFileSnapshot.list',
    source: fileClient, registered: true, availability: 'executable',
  }]);
  current.calls = current.calls.filter(row => row.source !== fileClient);
  current.frontendSources = current.frontendSources.filter(row => row.file !== fileClient);
  for (const key of ['callSites', 'pathVariants', 'registered', 'executable'] as const) current.counts[key]--;
  const storage = 'view/admin-ts/src/api/storageHistory.ts';
  expect(current.counts).toStrictEqual({ callSites: 842, pathVariants: 880, registered: 880, executable: 880,
    controlledUnavailable: 0, unregistered: 0, unresolved: 0 });
  expect(current.frontendSources.filter(row => row.file === storage)).toStrictEqual([
    { file: storage, sha256: sha(readFileSync(resolve(root, storage))) },
  ]);
  expect(current.calls.filter(row => row.source === storage)).toStrictEqual([
    { method: 'GET', path: '/setting/config/storage/domain/:param', line: 13, matchedRoute: '/setting/config/storage/domain/:id', matchedHandler: 'AdminStorageHistory.form' },
    { method: 'POST', path: '/setting/config/storage/domain/:param', line: 35, matchedRoute: '/setting/config/storage/domain/:id', matchedHandler: 'AdminStorageHistory.update' },
    { method: 'DELETE', path: '/setting/config/storage/:param', line: 42, matchedRoute: '/setting/config/storage/:id', matchedHandler: 'AdminStorageHistory.remove' },
  ].map(row => ({ ...row, source: storage, registered: true, availability: 'executable' })));
  current.calls = current.calls.filter(row => row.source !== storage);
  current.frontendSources = current.frontendSources.filter(row => row.file !== storage);
  for (const key of ['callSites', 'pathVariants', 'registered', 'executable'] as const) current.counts[key] -= 3;
  const city = 'view/admin-ts/src/api/cityDefinition.ts';
  expect(current.counts).toStrictEqual({ callSites: 839, pathVariants: 877, registered: 877, executable: 877,
    controlledUnavailable: 0, unregistered: 0, unresolved: 0 });
  expect(current.frontendSources.filter(row => row.file === city)).toStrictEqual([
    { file: city, sha256: sha(readFileSync(resolve(root, city))) },
  ]);
  expect(current.calls.filter(row => row.source === city)).toStrictEqual([
    { method: 'GET', path: '/setting/city/add/:param', line: 27, matchedRoute: '/setting/city/add/:parent_id', matchedHandler: 'AdminCityDefinition.add' },
    { method: 'GET', path: '/setting/city/:param/edit', line: 32, matchedRoute: '/setting/city/:id/edit', matchedHandler: 'AdminCityDefinition.edit' },
    { method: 'POST', path: '/setting/city/save', line: 37, matchedRoute: '/setting/city/save', matchedHandler: 'AdminCityDefinition.save' },
  ].map(row => ({ ...row, source: city, registered: true, availability: 'executable' })));
  current.calls = current.calls.filter(row => row.source !== city);
  current.frontendSources = current.frontendSources.filter(row => row.file !== city);
  for (const key of ['callSites', 'pathVariants', 'registered', 'executable'] as const) current.counts[key] -= 3;
  const catalog = 'view/admin-ts/src/api/databaseCatalog.ts';
  expect(current.counts).toStrictEqual({ callSites: 836, pathVariants: 874, registered: 874, executable: 874,
    controlledUnavailable: 0, unregistered: 0, unresolved: 0 });
  expect(current.frontendSources.filter(row => row.file === catalog)).toStrictEqual([
    { file: catalog, sha256: sha(readFileSync(resolve(root, catalog))) },
  ]);
  expect(current.calls.filter(row => row.source === catalog)).toStrictEqual([
    { path: '/system/backup', line: 13, matchedHandler: 'AdminDatabaseCatalog.list' },
    { path: '/system/backup/read', line: 25, matchedHandler: 'AdminDatabaseCatalog.detail' },
  ].map(row => ({ ...row, method: 'GET', source: catalog, registered: true, matchedRoute: row.path, availability: 'executable' })));
  current.calls = current.calls.filter(row => row.source !== catalog);
  current.frontendSources = current.frontendSources.filter(row => row.file !== catalog);
  for (const key of ['callSites', 'pathVariants', 'registered', 'executable'] as const) current.counts[key] -= 2;
  expect(current.counts).toStrictEqual({ callSites: 834, pathVariants: 872, registered: 872, executable: 872,
    controlledUnavailable: 0, unregistered: 0, unresolved: 0 });
  current.frontendSources.find(row => row.file === video)!.sha256 = sha(Buffer.from(d336Source(video, videoSource)));
  current.calls = current.calls.filter(row => row !== videoCalls[0]);
  for (const key of ['callSites', 'pathVariants', 'registered', 'executable'] as const) current.counts[key]--;
  expect(current.counts).toStrictEqual({ callSites: 833, pathVariants: 871, registered: 871, executable: 871,
    controlledUnavailable: 0, unregistered: 0, unresolved: 0 });
  const changed = physicalLive();
  changed.calls.find(row => row.source === client)!.matchedHandler = 'wrong';
  expect(() => restoreConsumerRouteReport(encode(changed))).toThrow('complete current source differs');
  current.calls = current.calls.filter(row => row.source !== client);
  current.frontendSources = current.frontendSources.filter(row => row.file !== client);
  for (const key of ['callSites', 'pathVariants', 'registered', 'executable'] as const) current.counts[key] -= 2;
  const route = proof.sources[0]!;
  expect(current.backend.rootRouteSources[2]).toEqual({ file: route.file, sha256: 'bb08aacc68c6cfac13906b8ed0cf7d0c5051f9c868493bba2a6468f928316036' });
  current.backend.rootRouteSources[2]!.sha256 = '64a273a5376bbd54a74d8462212ec0975b5a19d983c957b48f0757d0ac1e4afd';
  expect(current.backend.rootRouteSources[2]).toEqual({ file: route.file, sha256: '64a273a5376bbd54a74d8462212ec0975b5a19d983c957b48f0757d0ac1e4afd' });
  current.backend.rootRouteSources[2]!.sha256 = '01f6d7ca7b602fe4799537bb50f52d6654eddc450aa1571187ab9e4c1346f0ad';
  expect(current.backend.rootRouteSources[2]).toEqual({ file: route.file, sha256: '01f6d7ca7b602fe4799537bb50f52d6654eddc450aa1571187ab9e4c1346f0ad' });
  current.backend.rootRouteSources[2]!.sha256 = '7f983606d429f5fea27f9c65fb27d2f8539557417aaea34e764d9abb7c6e0d47';
  expect(current.backend.rootRouteSources[2]).toEqual({ file: route.file, sha256: route.current.sha256 });
  current.backend.rootRouteSources[2]!.sha256 = route.predecessor.sha256;
  expect(encode(current)).toEqual(prior);
  expect(() => restoreConsumerRouteReport(prior)).toThrow('complete current source differs');
});
