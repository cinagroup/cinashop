import {restoreD303AdminPickupFeatureGateSignRecordsEntryAdminReport} from './helpers/adminPickupFeatureGateSignRecordsEntryAdminAudit';
import {restoreD309AdminReadLegacyEntryAdminReport} from './helpers/adminReadLegacyEntryAdminAudit';
import {restoreD313LegacyBrowserEntryAdminReport as restoreLegacyBrowserEntryAdminReport} from './helpers/legacyBrowserEntryAdminAudit';
import { restoreAdminProductShippingTemplateReport } from './helpers/adminProductShippingTemplateAdminAudit';
import {restoreD302AdminRefundReasonPointsLedgerEntryAdminReport} from './helpers/adminRefundReasonPointsLedgerEntryAdminAudit';
import {restoreD301AdminGeographicPaidMembershipRightsEntryAdminReport} from './helpers/adminGeographicPaidMembershipRightsEntryAdminAudit';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe,it,expect} from 'vitest';
import {buildAdminFrontendApiAuditReport} from '../scripts/admin-frontend-api-audit';
import {restoreD292AdminCmsUserReadAdminReport} from './helpers/adminCmsUserReadAdminAudit';
import {restoreAdminDecorativeOrderNoticeAdminReport} from './helpers/adminDecorativeOrderNoticeAdminAudit';
import {restoreD294AdminShippingWalletBillAdminReport} from './helpers/adminShippingWalletBillAdminAudit';
import {restoreD295AdminIntegralDiscountGrowthRecordsAdminReport} from './helpers/adminIntegralDiscountGrowthRecordsAdminAudit';
import {restoreD296AdminSeckillWechatMemberClauseAdminReport} from './helpers/adminSeckillWechatMemberClauseAdminAudit';
import {restoreD297AdminSpeechcraftWechatCategoryAgentExplanationAdminReport} from './helpers/adminSpeechcraftWechatCategoryAgentExplanationAdminAudit';
import {restoreD298AdminCombinationBargainAgreementIndexAdminReport} from './helpers/adminCombinationBargainAgreementIndexAdminAudit';
import {restoreD299AdminIntegralCouponLegalContentAdminReport} from './helpers/adminIntegralCouponLegalContentAdminAudit';
import {restoreD300AdminPaidMembershipSpendingEntryAdminReport} from './helpers/adminPaidMembershipSpendingEntryAdminAudit';
import {projectAdminDecorativeOrderNoticeHistoricalInput} from './helpers/adminDecorativeOrderNoticeHistoricalInput';
import {decodeMembershipAuditBytes} from './helpers/membershipAuditReaderSourceBinding';
import {verifyWorkHistoryAdminReport} from './helpers/workHistoryAdminAudit';
const root=resolve(import.meta.dirname,'../..');
const sha=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex');
const encode=(v:unknown)=>Buffer.from(JSON.stringify(v,null,2)+'\n');
let cached:ReturnType<typeof buildAdminFrontendApiAuditReport>|undefined;
const live=()=>structuredClone(cached??=buildAdminFrontendApiAuditReport());
const d292=()=>JSON.parse(decodeMembershipAuditBytes(restoreAdminDecorativeOrderNoticeAdminReport(encode(live())))) as ReturnType<typeof buildAdminFrontendApiAuditReport>;
describe('actual Admin CMS plus signed customer refund source audit successor',()=>{
 it('binds all2064 real backend AST route rows and exactly three added CMS reads, retaining all previous 869 executable call variants',()=>{
  const physicalRaw=encode(live()),currentRaw=restoreAdminProductShippingTemplateReport(physicalRaw);
  const current=JSON.parse(decodeMembershipAuditBytes(currentRaw)) as ReturnType<typeof live>;
  expect([sha(currentRaw),currentRaw.byteLength]).toEqual(['a794ed160972ce9f6549e551bfcf33f32e543693e51f2af223b734a4a7c48588',787227]);
  expect(current.backend.registeredRoutes).toHaveLength(2108);
  const d311Report=restoreLegacyBrowserEntryAdminReport(currentRaw);
  expect([sha(d311Report),d311Report.byteLength]).toEqual(['cccace6aacce89ce52bfb59a9554ea5146960d760efa9a0b2adcdfb346150de1',786753]);
  expect(JSON.parse(decodeMembershipAuditBytes(d311Report)).backend.registeredRoutes).toHaveLength(2106);
  const d308Raw=restoreD309AdminReadLegacyEntryAdminReport(d311Report);
  expect([sha(d308Raw),d308Raw.byteLength]).toEqual(['5e849fa045de96e6d7f613287129ba67da71f45af1de8832821a019fa7a67a4a',786285]);
  expect(JSON.parse(decodeMembershipAuditBytes(d308Raw)).backend.registeredRoutes).toHaveLength(2104);
  const d302Raw=restoreD303AdminPickupFeatureGateSignRecordsEntryAdminReport(d308Raw);
  expect([sha(d302Raw),d302Raw.byteLength]).toEqual(['3c2c49aa42a470e37308d7aebc7179a87b24c1130c77c0c57218326499798f4f',786078]);
  expect(JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(d302Raw)).backend.registeredRoutes).toHaveLength(2103);
  const d301Raw=restoreD302AdminRefundReasonPointsLedgerEntryAdminReport(d302Raw);
  expect([sha(d301Raw),d301Raw.byteLength]).toEqual(['5ed0925a0ab27ffb08a42a80e8f22bb9dcfabafc651ba50df82a0f1e7443fde3',785872]);
  expect(JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(d301Raw)).backend.registeredRoutes).toHaveLength(2102);
  const d300Raw=restoreD301AdminGeographicPaidMembershipRightsEntryAdminReport(d301Raw);
  expect([sha(d300Raw),d300Raw.byteLength]).toEqual(['2e75c4a57f37b99b39c39f48bcafff4901493cf3e3892174d8fdec7fcf343204',785652]);
  expect(JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(d300Raw)).backend.registeredRoutes).toHaveLength(2101);
  const d299Raw=restoreD300AdminPaidMembershipSpendingEntryAdminReport(d300Raw);
  expect([sha(d299Raw),d299Raw.byteLength]).toEqual(['ce2f89bcfe64d015d35c735f24b378312e81003d7c7c1ae174f51648006f1b20',784782]);
  expect((JSON.parse(decodeMembershipAuditBytes(d299Raw)) as typeof current).backend.registeredRoutes).toHaveLength(2097);
  const d298Raw=restoreD299AdminIntegralCouponLegalContentAdminReport(d299Raw);
  expect([sha(d298Raw),d298Raw.byteLength]).toEqual(['03e6500066a20cb309b5ebbe03cd520dca2d5cc0d1209aef404a2381d181e292',783916]);
  expect((JSON.parse(decodeMembershipAuditBytes(d298Raw)) as typeof current).backend.registeredRoutes).toHaveLength(2093);
  const d297Raw=restoreD298AdminCombinationBargainAgreementIndexAdminReport(d298Raw);
  expect([sha(d297Raw),d297Raw.byteLength]).toEqual(['79da7f768cadbab9f6b966947d6174eb38172af5f09414dd799ac09461e8ecd2',783031]);
  expect((JSON.parse(decodeMembershipAuditBytes(d297Raw)) as typeof current).backend.registeredRoutes).toHaveLength(2089);
  const d296Raw=restoreD297AdminSpeechcraftWechatCategoryAgentExplanationAdminReport(d297Raw);
  expect([sha(d296Raw),d296Raw.byteLength]).toEqual(['ba8679cbe4d21bae03bee3e50e38995cae9021402e2e531b9e835ebc0910333a',781432]);
  expect((JSON.parse(decodeMembershipAuditBytes(d296Raw)) as typeof current).backend.registeredRoutes).toHaveLength(2082);
  const d295Raw=restoreD296AdminSeckillWechatMemberClauseAdminReport(d296Raw);
  expect([sha(d295Raw),d295Raw.byteLength]).toEqual(['bb37dd5169b1cb09c4c8ff24ad371a884d7f24d4a88464aa3bc5fa7fa8d0ca93',779938]);
  expect((JSON.parse(decodeMembershipAuditBytes(d295Raw)) as typeof current).backend.registeredRoutes).toHaveLength(2075);
  const d294Raw=restoreD295AdminIntegralDiscountGrowthRecordsAdminReport(d295Raw);
  expect([sha(d294Raw),d294Raw.byteLength]).toEqual(['434a6333541b3a4099e5427861bb8b22856dbe302e664e3e25b88f5c122779a4',779041]);
  expect((JSON.parse(decodeMembershipAuditBytes(d294Raw)) as typeof current).backend.registeredRoutes).toHaveLength(2071);
  const d293Raw=restoreD294AdminShippingWalletBillAdminReport(d294Raw);
  expect([sha(d293Raw),d293Raw.byteLength]).toEqual(['14e831af407dd9f37b9cd6d78d618d7415d746527617b55bd1d80691f8861324',778394]);
  expect((JSON.parse(decodeMembershipAuditBytes(d293Raw)) as typeof current).backend.registeredRoutes).toHaveLength(2068);
  const report=d292(),raw=encode(report);
  expect([sha(raw),raw.byteLength]).toEqual(['4a575229c4d7ffb874ae714a634bd6edf134c625439d101dfc6442fbbdbfbc93',777497]);
  expect(report.backend.registeredRoutes).toHaveLength(2064);
  expect(report.backend.registeredRoutes.slice(936,939).map(r=>[r.method,r.path,r.handler,r.availability])).toEqual([
   ['GET','/cms/cms','AdminCmsReadCompatibility.list','executable'],
   ['GET','/cms/cms/:id','AdminCmsReadCompatibility.detail','executable'],
   ['GET','/cms/category','AdminCmsReadCompatibility.category','executable'],
  ]);
  expect(report.counts).toEqual({callSites:831,pathVariants:869,registered:869,executable:869,controlledUnavailable:0,unregistered:0,unresolved:0});
  for(const row of [{file:report.backend.file,sha256:report.backend.sha256},...report.backend.rootRouteSources,...report.frontendSources]){
   const physical=readFileSync(resolve(root,row.file),'utf8');
   const historical=['workers-ts/src/routes/adminapi.ts','workers-ts/src/routes/v1/index.ts'].includes(row.file)
    ?projectAdminDecorativeOrderNoticeHistoricalInput(row.file,physical):physical;
   expect(sha(Buffer.from(historical.replace(/\r\n?/gu,'\n'))),row.file).toBe(row.sha256);
  }
  const prior=restoreD292AdminCmsUserReadAdminReport(raw);
  expect([sha(prior),prior.byteLength]).toEqual(['18e8776c84e6bcce910fa023f406beadaf9df1f44dafcfe567a5d4a41205d818',776935]);
  const restored=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(prior)) as typeof report;
  expect(restored.backend.registeredRoutes).toHaveLength(2061);
  expect(restored.calls).toEqual(report.calls);expect(restored.frontendSources).toEqual(report.frontendSources);
  expect(restored.backend.rootRouteSources.slice(0,2)).toEqual(report.backend.rootRouteSources.slice(0,2));
  expect(report.backend.rootRouteSources[2]).toEqual({file:'workers-ts/src/routes/v1/index.ts',sha256:'5c6d8d6afab43012b813604db148838414c67232f05792daf2247e2649f77bd5'});
  expect(restored.backend.rootRouteSources[2]).toEqual({file:'workers-ts/src/routes/v1/index.ts',sha256:'32eb1e8edb2e831c02007634cbaee070bf4cc6eb04cd4c7c15f895daacc4e390'});
  expect(sha(encode(report))).toBe(sha(raw));expect(()=>verifyWorkHistoryAdminReport(physicalRaw)).not.toThrow();
 });
 it('requires the exact complete real report before projection, refusing prior, extra, reordered, shifted, root-source or unknown report data',()=>{
  const raw=encode(d292()),prior=restoreD292AdminCmsUserReadAdminReport(raw);
  const missing=d292();missing.backend.registeredRoutes.splice(936,1);
  const extra=d292();extra.backend.registeredRoutes.push(extra.backend.registeredRoutes[936]!);
  const shifted=d292();shifted.backend.registeredRoutes[0]!.line++;
  const reordered=d292();reordered.backend.registeredRoutes.reverse();
  const rootChanged=d292();rootChanged.backend.rootRouteSources[2]!.sha256='0'.repeat(64);
  const currentChanged=d292();currentChanged.backend.sha256='0'.repeat(64);
  for(const invalid of [prior,encode(missing),encode(extra),encode(shifted),encode(reordered),encode(rootChanged),encode(currentChanged),Buffer.concat([raw,Buffer.from('\n')])])
   expect(()=>restoreD292AdminCmsUserReadAdminReport(invalid)).toThrow();
 });
});
