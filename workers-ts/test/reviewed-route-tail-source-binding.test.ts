import {restoreD303AdminPickupFeatureGateSignRecordsEntryAdminReport} from './helpers/adminPickupFeatureGateSignRecordsEntryAdminAudit';
import {restoreD309AdminReadLegacyEntryAdminReport} from './helpers/adminReadLegacyEntryAdminAudit';
import {restoreD313LegacyBrowserEntryAdminReport as restoreLegacyBrowserEntryAdminReport} from './helpers/legacyBrowserEntryAdminAudit';
import { projectAdminProductShippingTemplateReport, projectAdminLegacyOperationsPredecessor } from './helpers/adminProductShippingTemplateAdminAudit';
import {restoreD302AdminRefundReasonPointsLedgerEntryAdminReport} from './helpers/adminRefundReasonPointsLedgerEntryAdminAudit';
import {restoreD301AdminGeographicPaidMembershipRightsEntryAdminReport} from './helpers/adminGeographicPaidMembershipRightsEntryAdminAudit';
import {projectSpendingRecordsEntryRoutes} from './helpers/spendingRecordsEntryRouteBinding';
import {projectLegalContentEntryRoutes} from './helpers/legalContentEntryRouteBinding';
import {projectAgreementIndexEntryRoutes} from './helpers/agreementIndexEntryRouteBinding';
import {projectAgentExplanationEntryRoutes} from './helpers/agentExplanationEntryRouteBinding';
import {projectMemberClauseEntryRoutes} from './helpers/memberClauseEntryRouteBinding';
import {projectGrowthEntryRoutes} from './helpers/growthEntryRouteBinding';
import {projectWalletBillRoutes} from './helpers/walletBillRouteBinding';
import {projectOrderNoticeRoutes} from './helpers/orderNoticeRouteBinding';
import {projectRefundReferenceRoutes} from './helpers/refundReferenceRouteBinding';
import { peelMessageCenterReportIfPresent,peelMessageCenterSourceIfPresent } from './helpers/messageCenterSourceBinding';
import { createHash } from 'node:crypto';
import {existsSync,readFileSync as readNativeFileSync} from 'node:fs';
import {readMainMergePredecessor as readFileSync,projectMigrationMergeReport} from './helpers/migrationMergeSourceBinding';
import { resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { buildMembershipAuditHistory } from './helpers/membershipLiveAuditHistory';
import { membershipLiveAuditProof, projectRoutesToMembership, decodeMembershipAuditBytes } from './helpers/membershipAuditReaderSourceBinding';
import { membershipContractSourceContinuity, projectMembershipHistoricalRoutes } from './helpers/membershipContractSourceContinuity';
import { verifyWorkHistoryAdminReport } from './helpers/workHistoryAdminAudit';
import {restoreSearchDiscoveryAdminReport} from './helpers/searchDiscoveryAdminAudit';
import { restoreD291AdminFormSettingsLogoutAdminReport } from './helpers/adminFormSettingsLogoutAdminAudit';
import { restoreD292AdminCmsUserReadAdminReport } from './helpers/adminCmsUserReadAdminAudit';
import { restoreD293AdminDecorativeOrderNoticeAdminReport } from './helpers/adminDecorativeOrderNoticeAdminAudit';
import { restoreD294AdminShippingWalletBillAdminReport } from './helpers/adminShippingWalletBillAdminAudit';
import { restoreD295AdminIntegralDiscountGrowthRecordsAdminReport } from './helpers/adminIntegralDiscountGrowthRecordsAdminAudit';
import { restoreD296AdminSeckillWechatMemberClauseAdminReport } from './helpers/adminSeckillWechatMemberClauseAdminAudit';
import { restoreD297AdminSpeechcraftWechatCategoryAgentExplanationAdminReport } from './helpers/adminSpeechcraftWechatCategoryAgentExplanationAdminAudit';
import { restoreD298AdminCombinationBargainAgreementIndexAdminReport } from './helpers/adminCombinationBargainAgreementIndexAdminAudit';
import { restoreD299AdminIntegralCouponLegalContentAdminReport } from './helpers/adminIntegralCouponLegalContentAdminAudit';
import { restoreD300AdminPaidMembershipSpendingEntryAdminReport } from './helpers/adminPaidMembershipSpendingEntryAdminAudit';
import {projectInviteDashboardHistoricalInput} from './helpers/inviteDashboardHistoricalInput';
import {projectInviteDashboardRoutes,projectInviteDashboardRules} from './helpers/inviteDashboardRouteBinding';
import {projectAccountSettingsRoutes} from './helpers/accountSettingsRouteBinding';
import { isReviewedRouteTailReportSource, projectReviewedRouteTailReportSource } from './helpers/reviewedRouteTailReportSources';
import { requiredAdminPermission } from '../src/services/admin/AdminPermissionService';
import { REGISTERED_PAGE_ROUTES as clientRoutes, LEGACY_ROUTE_RULES as clientRules, resolveRegisteredPageRoute as clientResolve } from '../../view/uniapp-ts/src/config/navigation';
import { REGISTERED_PAGE_ROUTES as serverRoutes, LEGACY_ROUTE_RULES as serverRules, resolveRegisteredPageRoute as serverResolve } from '../src/services/content/FabRouteRegistry';
import { reviewedRouteTailSourceBinding as p, reverseReviewedRouteTailSource, peelReviewedRouteTailSourceIfPresent,
  peelReviewedRouteTailRegisteredRoutesIfPresent, peelReviewedRouteTailLegacyRulesIfPresent, readReviewedRouteTailHistoricalFile,
  reverseReviewedRouteTailReport, peelReviewedRouteTailReportForHistoricalAudit, applyReviewedRouteTailReport } from './helpers/reviewedRouteTailSourceBinding';
import { reverseMemberLevelActivationSource, reverseMemberLevelActivationRegisteredRoutes, reverseMemberLevelActivationLegacyRules } from './helpers/memberLevelActivationSourceBinding';

const root = resolve(import.meta.dirname, '../..'), read = (file: string) => readFileSync(resolve(root, file), 'utf8');
const readNative = (file: string) => readNativeFileSync(resolve(root, file), 'utf8');
const sha = (source: string) => createHash('sha256').update(source).digest('hex');
const blob = (source: string) => createHash('sha1').update(`blob ${Buffer.byteLength(source)}\0`).update(source).digest('hex');
const pretty = (value: unknown) => JSON.stringify(value, null, 2) + '\n';
const navFiles = ['view/uniapp-ts/src/pages.json', 'view/uniapp-ts/src/config/navigation.ts', 'workers-ts/src/services/content/FabRouteRegistry.ts'];
// Native D275/D276 source bytes (7c4f5eca); existing historical readers
// verify the complete later sources before restoring the October view.
const liveNavImages = [
  ['e539ef17741c7c06d7d2d85149dba365252dcb5e6eb2c7b0cbfb688dc32309af', 22894, '0ee143e5dcff9c93f5005ea504d4ea7578e5201f'],
  ['370417986056d33fc09a3cd874057ba4c6fa02505d399fb6c5da619eee8fe1ca', 24900, '94158999ede8d094d6d77bc1321370e6b5f1d1fa'],
  ['b08d510d142548cc717b12a7852503bb8ef293b9efb1326aadb67585915cf903', 24956, 'e8c53d83595daa963bda6365b6834427948041d1'],
] as const;
const successorPages = [
  { path: 'pages/goods/goods_comment_list/index', style: { navigationBarTitleText: '商品评价' } },
  { path: 'pages/goods/goods_comment_con/comment_con', style: { navigationBarTitleText: '评价详情' } },
  { path: 'pages/goods/goods_comment_con/index', style: { navigationBarTitleText: '订单评价' } },
  { path: 'pages/merchant/assignedOrders', style: { navigationBarTitleText: '后台分配订单' } },
  { path: 'pages/user/invoiceOrder', style: { navigationBarTitleText: '订单发票' } },
];
type Rule = { target: string; coverage: string; queryAliases?: Readonly<Record<string, string>> };
const successorAliasEdits = [
  { key: '/pages/users/user_invoice_order/index', current: { target: '/pages/user/invoiceOrder', coverage: 'partial_replacement', queryAliases: { order_id: 'orderId' } }, dated: { target: '/pages/user/invoice', coverage: 'partial_replacement' } },
  { key: '/pages/goods/goods_comment_con/index', current: { target: '/pages/order/reply', coverage: 'partial_replacement' }, dated: { target: '/pages/order/reply', coverage: 'candidate_covered' } },
];
function projectDatedRoutes(current: ReadonlySet<string>): Set<string> {
  return projectMembershipHistoricalRoutes(projectRoutesToMembership(current));
}
function projectDatedRules(current: Readonly<Record<string, Rule>>): Record<string, Rule> {
  current=projectInviteDashboardRules(current);
  if (Object.keys(current).length !== 115 || sha(JSON.stringify(current)) !== 'b62ea5fe89558400689158345b2bf4b6c2ff7b3dd2e96f98d43c5d3465d74f0b')
    throw Error('Current route alias inventory differs');
  const dated = structuredClone(current) as Record<string, Rule>;
  for (const edit of successorAliasEdits) {
    if (JSON.stringify(dated[edit.key]) !== JSON.stringify(edit.current)) throw Error('Exact successor route alias differs');
    dated[edit.key] = structuredClone(edit.dated);
  }
  if (sha(JSON.stringify(dated)) !== p.route_stages.at(-1)!.after_rules_sha256) throw Error('Dated route alias inventory differs');
  return dated;
}
const pages = {
  '/pages/user/promoterRank': { navigationBarTitleText: '推广人排行', navigationBarBackgroundColor: '#FCCEA4', navigationBarTextStyle: 'black' },
  '/pages/user/commissionRank': { navigationBarTitleText: '佣金排行', navigationBarBackgroundColor: '#1B1311', navigationBarTextStyle: 'white' },
  '/pages/user/promoterOrders': { navigationBarTitleText: '分销订单' }, '/pages/user/promoterPeople': { navigationBarTitleText: '我的推广' },
  '/pages/user/distributionLedgers': { navigationBarTitleText: '佣金记录' },
  '/pages/user/withdrawalApplication': { navigationBarTitleText: '提现', navigationStyle: 'custom' },
  '/pages/user/withdrawalReceipt': { navigationBarTitleText: '提现审核' }, '/pages/user/agentExplanation': { navigationBarTitleText: '分销说明' },
};
const aliases = {
  '/pages/users/promoter_rank/index': '/pages/user/promoterRank', '/pages/users/commission_rank/index': '/pages/user/commissionRank',
  '/pages/users/promoter-order/index': '/pages/user/promoterOrders', '/pages/users/promoter-list/index': '/pages/user/promoterPeople',
  '/pages/users/user_spread_money/index': '/pages/user/distributionLedgers', '/pages/users/user_cash/index': '/pages/user/withdrawalApplication',
  '/pages/users/user_cash/status': '/pages/user/withdrawalReceipt', '/pages/users/user_distribution_info/index': '/pages/user/agentExplanation',
};
type Report = ReturnType<typeof buildMembershipAuditHistory>['live'];
let report: Report | undefined;
// Verify the live builder and all 344 physical inputs first; the history
// replay reconstructs all 329 verified dated inputs and merged report.
const datedReport = () => structuredClone(report ??= peelMessageCenterReportIfPresent(
  projectMigrationMergeReport(buildMembershipAuditHistory().historical, 'main')));

describe('reviewed current route tail retains dated proofs and proves real current coverage', () => {
  it('pins all later source stages, five explicit harness rewires and every prior dated fixture', () => {
    expect(sha(read('workers-ts/test/fixtures/reviewed-route-tail-source-binding-20261028.json'))).toBe('1fd855b397eb496e1d2accca18eeeb96b905d5e7f499657dc785310c2b246d6c');
    expect(p.route_stages.map(stage => [stage.before_count, stage.after_count, stage.added_routes.length, stage.rule_edits.length]))
      .toEqual([[145, 150, 5, 5], [150, 152, 2, 2], [152, 153, 1, 1]]);
    expect(p.harness_sources.map(row => row.file).sort()).toEqual([
      'workers-ts/test/helpers/memberLevelActivationSourceBinding.ts', 'workers-ts/test/helpers/membershipRightsSourceBinding.ts',
      'workers-ts/test/member-level-activation-source-binding.test.ts', 'workers-ts/test/membership-card-activation-source-binding.test.ts',
      'workers-ts/test/membership-rights-source-binding.test.ts',
    ].sort());
    for (const row of p.harness_sources) {
      const actual = read(row.file), before = reverseReviewedRouteTailSource(row.file, actual);
      expect([sha(actual), Buffer.byteLength(actual), blob(actual)]).toEqual([row.after_sha256, row.after_bytes, row.after_git_blob_sha1]);
      expect([sha(before), Buffer.byteLength(before), blob(before)]).toEqual([row.before_sha256, row.before_bytes, row.before_git_blob_sha1]);
      let rebuilt = before; for (const edit of row.edits) rebuilt = rebuilt.replace(edit.before_source, edit.after_source);
      expect(rebuilt).toBe(actual); expect(readReviewedRouteTailHistoricalFile(resolve(root, row.file), 'utf8')).toBe(before);
    }
    expect(p.preserved_dated_fixtures).toHaveLength(15);
    for (const row of p.preserved_dated_fixtures) expect([sha(read(row.file)), Buffer.byteLength(read(row.file))]).toEqual([row.sha256, row.bytes]);
  });

  it('directly verifies the actual161 pages, both real registries/resolvers and the dated153-page exact8 additive styles/aliases', () => {
    const actual = JSON.parse(read(navFiles[0]!)), before = JSON.parse(reverseReviewedRouteTailSource(navFiles[0]!, read(navFiles[0]!)));
    for (const [index, file] of navFiles.entries()) {
      const live = readNative(file), dated = read(file), image = p.route_stages.at(-1)!.sources.find(row => row.file === file)!;
      const prior=projectInviteDashboardHistoricalInput(file,live);
      expect([sha(prior), Buffer.byteLength(prior), blob(prior)], file).toEqual(liveNavImages[index]);
      expect([sha(dated), Buffer.byteLength(dated), blob(dated)], file).toEqual([image.after_sha256, image.after_bytes, image.after_git_blob_sha1]);
    }
    const live = JSON.parse(readNative(navFiles[0]!));
    const priorLive=JSON.parse(projectInviteDashboardHistoricalInput(navFiles[0]!,readNative(navFiles[0]!)));
    expect(live.pages).toHaveLength(181);expect(projectSpendingRecordsEntryRoutes(clientRoutes).size).toBe(170);expect(projectLegalContentEntryRoutes(clientRoutes).size).toBe(169);expect(projectAgreementIndexEntryRoutes(clientRoutes).size).toBe(168);expect(projectAgentExplanationEntryRoutes(clientRoutes).size).toBe(167);expect(projectMemberClauseEntryRoutes(clientRoutes).size).toBe(166);expect(projectGrowthEntryRoutes(clientRoutes).size).toBe(165);expect(projectWalletBillRoutes(clientRoutes).size).toBe(164);expect(projectOrderNoticeRoutes(clientRoutes).size).toBe(163);expect(projectRefundReferenceRoutes(clientRoutes).size).toBe(162); expect(priorLive.pages).toHaveLength(158); expect(actual.pages).toHaveLength(153); expect(before.pages).toHaveLength(145);
    expect(live.pages.filter((row:{path:string})=>row.path==="pages/user/inviteFriend")).toEqual([{path:"pages/user/inviteFriend",style:{navigationBarTitleText:"邀请好友"}}]);
    expect(live.pages.filter((row:{path:string})=>row.path==="pages/user/spendingRecords")).toEqual([{path:"pages/user/spendingRecords",style:{navigationBarTitleText:"消费记录"}}]);
    expect(live.pages.filter((row:{path:string})=>row.path==="pages/user/wallet")).toEqual([{path:"pages/user/wallet",style:{navigationBarTitleText:"我的账户"}}]);
    expect({...live,pages:live.pages.filter((row:{path:string})=>!["pages/user/inviteFriend","pages/user/spendingRecords","pages/user/wallet","pages/user/settings","pages/goods/order_after_details/index","pages/goods/order_details/index","pages/users/user_bill/index","pages/users/user_vip_areer/index","pages/annex/vip_clause/index","pages/users/user_distribution_info/index","pages/users/user_agreement_list/index","pages/users/privacy/index","pages/annex/record_list/index","pages/annex/vip_paid_rights/index","pages/users/user_integral_detail/index","pages/users/user_sgin_list/index","pages/users/user_spread_money/index","pages/users/promoter-list/index","pages/users/promoter-order/index","pages/users/promoter_rank/index","pages/users/commission_rank/index","pages/users/user_return_list/index","pages/extension/news_list/index"].includes(row.path))}).toEqual(priorLive);
    expect([...clientRoutes]).toEqual([...serverRoutes]); expect(clientRules).toEqual(serverRules);
    expect([...clientRoutes].sort()).toEqual(live.pages.map((row: { path: string }) => '/' + row.path).sort());
    expect(clientRoutes.size).toBe(181); expect(projectAccountSettingsRoutes(clientRoutes).size).toBe(161); expect(projectInviteDashboardRoutes(clientRoutes).size).toBe(158);
    const successorPaths = new Set(successorPages.map(row => row.path));
    expect(live.pages.filter((row: { path: string }) => successorPaths.has(row.path))).toEqual(successorPages);
    expect({ ...priorLive, pages: priorLive.pages.filter((row: { path: string }) => !successorPaths.has(row.path)) }).toEqual(actual);
    for (const row of live.pages) expect(existsSync(resolve(root, 'view/uniapp-ts/src/' + row.path + '.vue')), row.path).toBe(true);
    for (const resolver of [clientResolve, serverResolve]) {
      expect(resolver('/pages/users/user_money/index')).toBe('/pages/user/wallet');
      expect(resolver('/pages/users/user_bill/index','type=2')).toBe('/pages/user/balanceLogs?type=2');
      expect(resolver('/pages/user/spendingRecords')).toBe('/pages/user/spendingRecords');
      expect(resolver('/pages/annex/record_list/index')).toBe('/pages/user/spendingRecords');
      expect(resolver('/pages/user/inviteFriend')).toBe('/pages/user/inviteFriend');
      expect(resolver('/pages/extension/invite_friend/index')).toBe('/pages/user/inviteFriend');
      expect(resolver('/pages/users/user_spread_code/index')).toBe('/pages/user/spread');
      expect(resolver('/pages/merchant/assignedOrders')).toBe('/pages/merchant/assignedOrders');
      expect(resolver('/pages/user/invoiceOrder')).toBe('/pages/user/invoiceOrder');
      expect(resolver('/pages/users/user_invoice_order/index', 'order_id=42')).toBe('/pages/user/invoiceOrder?orderId=42');
      expect(resolver('/pages/goods/goods_comment_list/index', 'product_id=42')).toBe('/pages/goods/commentList?productId=42');
      expect(resolver('/pages/goods/goods_comment_con/comment_con', 'id=42')).toBe('/pages/goods/commentDetail?id=42');
      expect(resolver('/pages/goods/goods_comment_con/index', 'uni=order_42')).toBe('/pages/order/reply?orderId=order_42');
    }
    const datedRoutes = projectDatedRoutes(clientRoutes), datedRules = projectDatedRules(clientRules);
    expect([...projectDatedRoutes(serverRoutes)]).toEqual([...datedRoutes]);
    expect(projectDatedRules(serverRules)).toEqual(datedRules);
    expect(() => projectDatedRoutes(datedRoutes)).toThrow();
    expect(() => projectDatedRules(datedRules)).toThrow();
    expect([...datedRoutes].sort()).toEqual(actual.pages.map((row: { path: string }) => '/' + row.path).sort());
    expect(sha(JSON.stringify([...datedRoutes].sort()))).toBe(p.route_stages.at(-1)!.after_routes_sha256);
    expect(actual.pages.filter((row: { path: string }) => !Object.hasOwn(pages, '/' + row.path))).toEqual(before.pages);
    for (const [route, style] of Object.entries(pages)) {
      expect(actual.pages.filter((row: { path: string }) => '/' + row.path === route)).toEqual([{ path: route.slice(1), style }]);
      expect(existsSync(resolve(root, 'view/uniapp-ts/src' + route + '.vue')), route).toBe(true);
      for (const resolver of [clientResolve, serverResolve]) expect(resolver(route)).toBe(route);
    }
    for (const [alias, route] of Object.entries(aliases)) {
      expect(clientRules[alias]).toEqual({ target: route, coverage: 'candidate_covered' });
      expect(datedRules[alias]).toEqual({ target: route, coverage: 'candidate_covered' });
      for (const resolver of [clientResolve, serverResolve]) {
        expect(resolver(alias)).toBe(route); expect(resolver(alias, 'from=menu')).toBe(route + '?from=menu');
      }
    }
    expect(peelReviewedRouteTailRegisteredRoutesIfPresent(datedRoutes).size).toBe(145);
    const oldRules = peelReviewedRouteTailLegacyRulesIfPresent(datedRules);
    for (const file of navFiles) {
      const actual = read(file), historical = reverseReviewedRouteTailSource(file, actual);
      const proof = p.route_stages[0]!.sources.find(row => row.file === file)!;
      expect([sha(historical), Buffer.byteLength(historical), blob(historical)]).toEqual([proof.before_sha256, proof.before_bytes, proof.before_git_blob_sha1]);
      expect(readReviewedRouteTailHistoricalFile(resolve(root, file), 'utf8')).toBe(historical);
      expect(readReviewedRouteTailHistoricalFile(resolve(root, file))).toEqual(Buffer.from(historical));
      expect(() => readReviewedRouteTailHistoricalFile(resolve(root, file), 'ascii')).toThrow();
    }
    expect(sha(JSON.stringify(oldRules))).toBe(p.route_stages[0]!.before_rules_sha256);
  });

  it('recomputes the complete real report, verifies all 344 physical inputs and bridges via the 329 dated inputs to the711-call dated report', () => {
    const history = buildMembershipAuditHistory(), live = projectAdminProductShippingTemplateReport(history.live);
    const inputFiles = membershipContractSourceContinuity.report.inputFiles;
    expect(inputFiles).toHaveLength(329);
    expect(new Set([...inputFiles, ...membershipLiveAuditProof.sourceChanges].map(row => row.file)).size).toBe(344);
    expect([sha(pretty(live)),Buffer.byteLength(pretty(live))]).toEqual(['a794ed160972ce9f6549e551bfcf33f32e543693e51f2af223b734a4a7c48588',787227]);
    const d311Report=restoreLegacyBrowserEntryAdminReport(Buffer.from(pretty(live)));
    expect([createHash('sha256').update(d311Report).digest('hex'),d311Report.byteLength]).toEqual(['cccace6aacce89ce52bfb59a9554ea5146960d760efa9a0b2adcdfb346150de1',786753]);
    expect(JSON.parse(decodeMembershipAuditBytes(d311Report)).backend.registeredRoutes).toHaveLength(2106);
    const d308Report=restoreD309AdminReadLegacyEntryAdminReport(d311Report);
    expect([createHash('sha256').update(d308Report).digest('hex'),d308Report.byteLength]).toEqual(['5e849fa045de96e6d7f613287129ba67da71f45af1de8832821a019fa7a67a4a',786285]);
    expect(JSON.parse(decodeMembershipAuditBytes(d308Report)).backend.registeredRoutes).toHaveLength(2104);
    const d302Report=restoreD303AdminPickupFeatureGateSignRecordsEntryAdminReport(d308Report);
  expect([createHash('sha256').update(d302Report).digest('hex'),d302Report.byteLength]).toEqual(['3c2c49aa42a470e37308d7aebc7179a87b24c1130c77c0c57218326499798f4f',786078]);
  expect(JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(d302Report)).backend.registeredRoutes).toHaveLength(2103);
  const d301Report=restoreD302AdminRefundReasonPointsLedgerEntryAdminReport(d302Report);
  expect([createHash('sha256').update(d301Report).digest('hex'),d301Report.byteLength]).toEqual(['5ed0925a0ab27ffb08a42a80e8f22bb9dcfabafc651ba50df82a0f1e7443fde3',785872]);
  expect(JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(d301Report)).backend.registeredRoutes).toHaveLength(2102);
  const d300Report=restoreD301AdminGeographicPaidMembershipRightsEntryAdminReport(d301Report);
  expect([createHash('sha256').update(d300Report).digest('hex'),d300Report.byteLength]).toEqual(['2e75c4a57f37b99b39c39f48bcafff4901493cf3e3892174d8fdec7fcf343204',785652]);
  expect(JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(d300Report)).backend.registeredRoutes).toHaveLength(2101);
  const d299Report=restoreD300AdminPaidMembershipSpendingEntryAdminReport(d300Report);
    expect([createHash('sha256').update(d299Report).digest('hex'),d299Report.byteLength]).toEqual(['ce2f89bcfe64d015d35c735f24b378312e81003d7c7c1ae174f51648006f1b20',784782]);
    expect(JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(d299Report)).backend.registeredRoutes).toHaveLength(2097);
    const d298Report=restoreD299AdminIntegralCouponLegalContentAdminReport(d299Report);
    expect([createHash('sha256').update(d298Report).digest('hex'),d298Report.byteLength]).toEqual(['03e6500066a20cb309b5ebbe03cd520dca2d5cc0d1209aef404a2381d181e292',783916]);
    expect(JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(d298Report)).backend.registeredRoutes).toHaveLength(2093);
    const d297Report=restoreD298AdminCombinationBargainAgreementIndexAdminReport(d298Report);
    expect([createHash('sha256').update(d297Report).digest('hex'),d297Report.byteLength]).toEqual(['79da7f768cadbab9f6b966947d6174eb38172af5f09414dd799ac09461e8ecd2',783031]);
    expect(JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(d297Report)).backend.registeredRoutes).toHaveLength(2089);
    const d296Report=restoreD297AdminSpeechcraftWechatCategoryAgentExplanationAdminReport(d297Report);
    expect([createHash('sha256').update(d296Report).digest('hex'),d296Report.byteLength]).toEqual(['ba8679cbe4d21bae03bee3e50e38995cae9021402e2e531b9e835ebc0910333a',781432]);
    expect(JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(d296Report)).backend.registeredRoutes).toHaveLength(2082);
    const d295Report=restoreD296AdminSeckillWechatMemberClauseAdminReport(d296Report);
    expect([createHash('sha256').update(d295Report).digest('hex'),d295Report.byteLength]).toEqual(['bb37dd5169b1cb09c4c8ff24ad371a884d7f24d4a88464aa3bc5fa7fa8d0ca93',779938]);
    expect(JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(d295Report)).backend.registeredRoutes).toHaveLength(2075);
    const d294Report=restoreD295AdminIntegralDiscountGrowthRecordsAdminReport(d295Report);
    expect([createHash('sha256').update(d294Report).digest('hex'),d294Report.byteLength]).toEqual(['434a6333541b3a4099e5427861bb8b22856dbe302e664e3e25b88f5c122779a4',779041]);
    expect(JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(d294Report)).backend.registeredRoutes).toHaveLength(2071);
    const d293Report=restoreD294AdminShippingWalletBillAdminReport(d294Report);
    expect([createHash('sha256').update(d293Report).digest('hex'),d293Report.byteLength]).toEqual(['14e831af407dd9f37b9cd6d78d618d7415d746527617b55bd1d80691f8861324',778394]);
    expect(JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(d293Report)).backend.registeredRoutes).toHaveLength(2068);
    const d292Report=restoreD293AdminDecorativeOrderNoticeAdminReport(d293Report);
    expect([createHash('sha256').update(d292Report).digest('hex'), d292Report.byteLength]).toEqual(['4a575229c4d7ffb874ae714a634bd6edf134c625439d101dfc6442fbbdbfbc93',777497]);
    expect(JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(d292Report)).backend.registeredRoutes).toHaveLength(2064);
    const d291Report=restoreD292AdminCmsUserReadAdminReport(d292Report);
  expect([createHash('sha256').update(d291Report).digest('hex'),d291Report.byteLength]).toEqual(['18e8776c84e6bcce910fa023f406beadaf9df1f44dafcfe567a5d4a41205d818',776935]);
  expect(JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(d291Report)).backend.registeredRoutes).toHaveLength(2061);
  const d290Report=restoreD291AdminFormSettingsLogoutAdminReport(d291Report);
    expect([createHash('sha256').update(d290Report).digest('hex'),d290Report.byteLength]).toEqual(['5bc576f3efcbf167f1347a8d0fe6f1b4f326a7d09770f6489ea3d1ff1369e879',776324]);
    const d290Live=JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(d290Report)) as typeof live;
    expect(d290Live.backend.registeredRoutes).toHaveLength(2058);
    const predecessorReport=restoreSearchDiscoveryAdminReport(d290Report);
    expect([createHash('sha256').update(predecessorReport).digest('hex'),predecessorReport.byteLength]).toEqual(['d2eddc222c619478d4ee45cc0d6db907410c00e43eb2bc21b9b475529f75aefa',776324]);
    expect(live.counts).toEqual({ callSites: 831, pathVariants: 869, registered: 869, executable: 869, controlledUnavailable: 0, unregistered: 0, unresolved: 0 });
    expect(live.frontendSources).toHaveLength(130); expect(live.backend.registeredRoutes).toHaveLength(2108);
    for (const source of [{ file: history.live.backend.file, sha256: history.live.backend.sha256 }, ...history.live.backend.rootRouteSources, ...history.live.frontendSources])
      expect(sha(readNative(source.file).replace(/\r\n?/gu, '\n')), source.file).toBe(source.sha256);
    expect(sha(pretty(history.dated))).toBe(membershipContractSourceContinuity.report.current.sha256);
    expect(sha(pretty(history.historical))).toBe(membershipContractSourceContinuity.report.historical.sha256);
    const actual = datedReport(), previous = reverseReviewedRouteTailReport(actual), final = p.report_stages.at(-1)!;
    expect([sha(pretty(actual)), Buffer.byteLength(pretty(actual))]).toEqual([final.after_sha256, final.after_bytes]);
    expect(actual.counts).toEqual({ callSites: 711, pathVariants: 749, registered: 749, executable: 749, controlledUnavailable: 0, unregistered: 0, unresolved: 0 });
    expect(actual.frontendSources).toHaveLength(108); expect(actual.backend.registeredRoutes).toHaveLength(1681);
    expect(sha(pretty(previous))).toBe('1ac108158879d83daae4f0d5a70e137db210e23a33040f10a577dada2419bff0');
    expect(applyReviewedRouteTailReport(previous)).toEqual(actual); expect(peelReviewedRouteTailReportForHistoricalAudit(previous)).toEqual(previous);
    const restored = new Set<string>();
    for (const source of [{ file: actual.backend.file, sha256: actual.backend.sha256 }, ...actual.backend.rootRouteSources, ...actual.frontendSources]) {
      let contents: string;
      if (isReviewedRouteTailReportSource(source.file)) {
        const physical = readNativeFileSync(resolve(root, source.file));
        const dated = projectReviewedRouteTailReportSource(source.file, physical);
        contents = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(dated); restored.add(source.file);
        for (const changed of [dated, Buffer.concat([physical, Buffer.from('\n')]), physical.subarray(1)])
          expect(() => projectReviewedRouteTailReportSource(source.file, changed)).toThrow();
      } else if (source.file === 'view/admin-ts/src/pages/agent/AgentList.vue') {
        contents = projectAdminLegacyOperationsPredecessor(source.file, readNative(source.file));
      } else contents = read(source.file);
      expect(sha(peelMessageCenterSourceIfPresent(source.file,contents).replace(/\r\n?/gu, '\n')), source.file).toBe(source.sha256);
    }
    expect([...restored].sort()).toEqual(['view/admin-ts/src/api/enterpriseWechat.ts', 'view/admin-ts/src/api/order.ts', 'workers-ts/src/app.ts']);
    for (const source of p.current_extra_sources) {
      const input = read(source.file);
      // The later withdrawal decision endpoints extended the read-only controller in 6790e1ba.
      const dated = source.file === 'workers-ts/src/controllers/api/v1/AdminWithdrawalDirectoryController.ts'
        ? projectAdminLegacyOperationsPredecessor(source.file, input) : input;
      expect([sha(dated), Buffer.byteLength(dated)], source.file).toEqual([source.sha256, source.bytes]);
    }
    expect(actual.backend.registeredRoutes.filter(row => row.path.includes('/extract/directory')).map(row => [row.method, row.path, row.handler, row.availability]))
      .toEqual([['GET', '/extract/directory', 'AdminWithdrawalDirectory.directory', 'executable'], ['GET', '/extract/directory/:id/media', 'AdminWithdrawalDirectory.media', 'executable'],
        ['GET', '/api/admin/extract/directory', 'AdminWithdrawalDirectory.directory', 'executable'], ['GET', '/api/admin/extract/directory/:id/media', 'AdminWithdrawalDirectory.media', 'executable']]);
  }, 90_000);

  it('independently proves the2 native-fetch GET entries, all4 literal Admin route guards and closed extract.view permission namespace', () => {
    const source = read('view/admin-ts/src/api/extractDirectory.ts'), tree = ts.createSourceFile('extractDirectory.ts', source, ts.ScriptTarget.Latest, true);
    const functions = new Map<string, ts.FunctionDeclaration>();
    for (const node of tree.statements) if (ts.isFunctionDeclaration(node) && node.name) functions.set(node.name.text, node);
    const calls = (node: ts.Node, name: string) => { const result: ts.CallExpression[] = [];
      function visit(n: ts.Node) { if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === name) result.push(n); ts.forEachChild(n, visit); }
      visit(node); return result; };
    const fetches = calls(tree, 'fetch'); expect(fetches).toHaveLength(1); expect(fetches[0]!.arguments[0]!.getText(tree)).toBe('path');
    const options = fetches[0]!.arguments[1]!; if (!ts.isObjectLiteralExpression(options)) throw Error('Expected actual literal GET options');
    const method = options.properties.find(node => ts.isPropertyAssignment(node) && node.name.getText(tree) === 'method');
    expect(method && ts.isPropertyAssignment(method) && ts.isStringLiteral(method.initializer) && method.initializer.text).toBe('GET');
    for (const [name, fragments] of [['apiAdminExtractDirectory', ['/adminapi/extract/directory?']], ['apiAdminExtractDirectoryMedia', ['/adminapi/extract/directory/', '/media?revision=']]] as const) {
      const found = calls(functions.get(name)!, 'readOwnedExtractJson'); expect(found).toHaveLength(1);
      const strings: string[] = []; function visit(n: ts.Node) { if (ts.isStringLiteral(n)) strings.push(n.text); ts.forEachChild(n, visit); }
      visit(found[0]!.arguments[0]!); expect(strings).toEqual(fragments);
    }
    // This producer intentionally excludes native fetch from its declared
    // request.get/post/... scope. The explicit proof above covers that boundary.
    expect(datedReport().frontendSources.some(row => row.file === 'view/admin-ts/src/api/extractDirectory.ts')).toBe(false);
    expect(buildMembershipAuditHistory().live.frontendSources.some(row => row.file === 'view/admin-ts/src/api/extractDirectory.ts')).toBe(false);
    for (const sourceRead of [read, readNative]) for (const file of ['workers-ts/src/routes/adminapi.ts', 'workers-ts/src/routes/v1/index.ts']) {
      const text = sourceRead(file), ast = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true), routes: string[][] = [];
      function visit(n: ts.Node) { if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'get'
        && n.arguments[0] && ts.isStringLiteral(n.arguments[0]) && n.arguments[0].text.includes('/extract/directory'))
        routes.push(n.arguments.map(value => value.getText(ast))); ts.forEachChild(n, visit); }
      visit(ast); expect(routes).toHaveLength(2);
      for (const row of routes) expect(row.slice(1)).toEqual(['adminAuth', row[0]!.includes('/media') ? 'AdminWithdrawalDirectory.media' : 'AdminWithdrawalDirectory.directory']);
      const guards: string[] = [];
      function guard(n: ts.Node) { if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === 'adminAuth' && n.initializer)
        guards.push(n.initializer.getText(ast)); ts.forEachChild(n, guard); }
      guard(ast); expect(guards).toEqual(['adminRuntimeAuthMiddleware()']);
    }
    const runtime = ts.createSourceFile('admin-runtime-auth.ts', read('workers-ts/src/middleware/admin-runtime-auth.ts'), ts.ScriptTarget.Latest, true);
    expect(calls(runtime, 'adminAuthMiddleware')).toHaveLength(1); expect(calls(runtime, 'authenticate')).toHaveLength(1);
    const authenticate = calls(runtime, 'authenticate')[0]!;
    expect(authenticate.arguments[0]!.getText(runtime)).toBe('c');
    expect(calls(authenticate.arguments[1]!, 'createAdminDatabaseSession')).toHaveLength(1);
    const auth = ts.createSourceFile('admin-auth.ts', read('workers-ts/src/middleware/admin-auth.ts'), ts.ScriptTarget.Latest, true), checks: ts.CallExpression[] = [];
    function permission(n: ts.Node) { if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)
      && n.expression.name.text === 'assertAuthorized') checks.push(n); ts.forEachChild(n, permission); }
    permission(auth); expect(checks).toHaveLength(1);
    expect(checks[0]!.expression.getText(auth)).toBe('new AdminPermissionService(container).assertAuthorized');
    expect(checks[0]!.arguments.map(value => value.getText(auth))).toEqual(['adminInfo', 'c.req.method', 'c.req.routePath']);
    const service = ts.createSourceFile('AdminWithdrawalDirectoryService.ts', read('workers-ts/src/services/admin/AdminWithdrawalDirectoryService.ts'), ts.ScriptTarget.Latest, true);
    const paths: string[] = []; function shared(n: ts.Node) { if (ts.isMethodDeclaration(n) && ['list', 'media'].includes(n.name.getText(service))) {
      const name = n.name.getText(service);
      function visit(node: ts.Node) { if (ts.isCallExpression(node) && node.expression.getText(service) === 'this.read') paths.push(name); ts.forEachChild(node, visit); }
      visit(n);
    } ts.forEachChild(n, shared); } shared(service); expect(paths.sort()).toEqual(['list', 'media']);
    expect(calls(service, 'authorize')).toHaveLength(1);
    for (const prefix of ['/adminapi', '/api/admin']) for (const verb of ['GET', 'HEAD']) {
      for (const suffix of ['', '/1/media', '/2147483647/media']) expect(requiredAdminPermission(verb, prefix + '/extract/directory' + suffix)).toBe('extract.view');
      for (const suffix of ['/0/media', '/2147483648/media', '/1/unknown', '/unknown']) expect(requiredAdminPermission(verb, prefix + '/extract/directory' + suffix)).toBeNull();
    }
    for (const verb of ['POST', 'PUT', 'PATCH', 'DELETE']) expect(requiredAdminPermission(verb, '/adminapi/extract/directory/1/media')).toBeNull();
  });

  it.each(navFiles.flatMap(file => ['append', 'crlf', 'neighbor'].map(kind => ({ file, kind }))))('still rejects unknown complete source $file $kind', ({ file, kind }) => {
    const source = read(file), bad = kind === 'append' ? source + '// unknown\n' : kind === 'crlf' ? source.replaceAll('\n', '\r\n') : ' ' + source;
    expect(() => reverseReviewedRouteTailSource(file, bad)).toThrow(); expect(peelReviewedRouteTailSourceIfPresent(file, bad)).toBe(bad);
    expect(() => reverseMemberLevelActivationSource(file, bad)).toThrow();
  });
  it.each(['extra', 'missing', 'neighbor', 'target', 'coverage'])('still rejects unknown actual registry %s', kind => {
    const routes = projectDatedRoutes(clientRoutes), rules = projectDatedRules(clientRules);
    const liveRoutes = new Set(clientRoutes), liveRules = structuredClone(clientRules) as Record<string, Rule>;
    const mutate = (routes: Set<string>, rules: Record<string, Rule>) => {
      if (kind === 'extra') { routes.add('/pages/unknown/index'); rules['/pages/unknown/index'] = { target: '/pages/user/agentExplanation', coverage: 'candidate_covered' }; }
      if (kind === 'missing') { routes.delete('/pages/user/promoterPeople'); delete rules['/pages/users/promoter-list/index']; }
      if (kind === 'neighbor') rules['/pages/annex/vip_paid/index']!.target = '/pages/user/agentExplanation';
      if (kind === 'target') rules['/pages/users/user_cash/index']!.target = '/pages/user/finance';
      if (kind === 'coverage') rules['/pages/users/user_distribution_info/index']!.coverage = 'partial_replacement';
    };
    mutate(liveRoutes, liveRules); mutate(routes, rules);
    expect(() => projectDatedRules(liveRules)).toThrow();
    if (['extra', 'missing'].includes(kind)) expect(() => projectDatedRoutes(liveRoutes)).toThrow();
    expect(() => reverseMemberLevelActivationLegacyRules(rules)).toThrow();
    if (['extra', 'missing'].includes(kind)) expect(() => reverseMemberLevelActivationRegisteredRoutes(routes)).toThrow();
  });
  it.each(['count', 'route', 'source', 'line', 'methodology', 'extra'])('still rejects unknown complete report %s', kind => {
    const mutate = (actual: Report) => {
      if (kind === 'count') actual.counts.registered++;
      if (kind === 'route') actual.backend.registeredRoutes[0]!.handler = 'unreviewed';
      if (kind === 'source') actual.backend.rootRouteSources[0]!.sha256 = '0'.repeat(64);
      if (kind === 'line') actual.backend.registeredRoutes[0]!.line++;
      if (kind === 'methodology') actual.methodology.scope = 'unreviewed';
      if (kind === 'extra') Object.assign(actual, { unreviewed: true });
    };
    const live = buildMembershipAuditHistory().live; mutate(live);
    expect(() => verifyWorkHistoryAdminReport(Buffer.from(pretty(live)))).toThrow();
    const actual = datedReport(); mutate(actual);
    expect(() => reverseReviewedRouteTailReport(actual)).toThrow(); expect(peelReviewedRouteTailReportForHistoricalAudit(actual)).toEqual(actual);
  });
});
