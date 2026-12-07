import {projectLegacyNewsListEntryRoutes} from './helpers/legacyNewsListEntryRouteBinding';
import {projectRankingRefundRecordsEntryRoutes} from './helpers/rankingRefundRecordsEntryRouteBinding';
import {projectBoundedDistributionReportEntryRoutes} from './helpers/boundedDistributionReportEntryRouteBinding';
import {projectSignRecordsEntryRoutes} from './helpers/signRecordsEntryRouteBinding';
import {projectPointsLedgerEntryRoutes} from './helpers/pointsLedgerEntryRouteBinding';
import {projectPaidMembershipRightsEntryRoutes} from './helpers/paidMembershipRightsEntryRouteBinding';
import {projectSpendingRecordsEntryRoutes} from './helpers/spendingRecordsEntryRouteBinding';
import {projectLegalContentEntryRoutes} from './helpers/legalContentEntryRouteBinding';
import {projectAgreementIndexEntryRoutes} from './helpers/agreementIndexEntryRouteBinding';
import {projectAgentExplanationEntryRoutes} from './helpers/agentExplanationEntryRouteBinding';
import {projectMemberClauseEntryRoutes} from './helpers/memberClauseEntryRouteBinding';
import {projectGrowthEntryRoutes} from './helpers/growthEntryRouteBinding';
import {projectWalletBillRoutes} from './helpers/walletBillRouteBinding';
import {projectOrderNoticeRoutes,projectOrderNoticeRules} from './helpers/orderNoticeRouteBinding';
import {projectRefundReferenceRoutes,projectRefundReferenceRules} from './helpers/refundReferenceRouteBinding';
import { createHash } from 'node:crypto';
import { readFileSync as readNativeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { projectStandaloneFrontendParityMergedSource, readStandaloneFrontendParityMergedSource } from './helpers/standaloneFrontendParityMergedSource';
import { REGISTERED_PAGE_ROUTES as clientRoutes, LEGACY_ROUTE_RULES as clientRules } from '../../view/uniapp-ts/src/config/navigation';
import { REGISTERED_PAGE_ROUTES as serverRoutes, LEGACY_ROUTE_RULES as serverRules } from '../src/services/content/FabRouteRegistry';
import {
  projectStandaloneFrontendParityDatedRoutes, projectStandaloneFrontendParityDatedRules,
} from './helpers/standaloneFrontendParityHistoricalRoutes';
import {
  peelReviewedRouteTailRegisteredRoutesIfPresent, peelReviewedRouteTailLegacyRulesIfPresent,
} from './helpers/reviewedRouteTailSourceBinding';
import {
  membershipRightsSourceBinding, readMembershipRightsHistoricalFile,
  reverseMembershipRightsRegisteredRoutes, reverseMembershipRightsLegacyRules,
} from './helpers/membershipRightsSourceBinding';

const root = resolve(import.meta.dirname, '../..');
const sha = (value: string) => createHash('sha256').update(value).digest('hex');
const routeHash = (value: ReadonlySet<string>) => sha(JSON.stringify([...value].sort()));
const ruleHash = (value: unknown) => sha(JSON.stringify(value));
const manifestRoutes = (text: string): Set<string> => {
  const pages = (JSON.parse(text) as { pages: Array<{ path: string }> }).pages;
  const routes = new Set(pages.map(row => '/' + row.path));
  expect(routes.size).toBe(pages.length);
  return routes;
};

describe('standalone historical frontend parity route input boundary', () => {
  it('admits both complete physical runtime registries and their actual matching manifest before the strict dated chain', () => {
    const currentManifest = manifestRoutes(readNativeFileSync(resolve(root, 'view/uniapp-ts/src/pages.json'), 'utf8'));
    expect(currentManifest.size).toBe(181);expect(projectLegacyNewsListEntryRoutes(currentManifest).size).toBe(180);expect(projectRankingRefundRecordsEntryRoutes(currentManifest).size).toBe(177);expect(projectBoundedDistributionReportEntryRoutes(currentManifest).size).toBe(174);expect(projectSignRecordsEntryRoutes(currentManifest).size).toBe(173);expect(projectPointsLedgerEntryRoutes(currentManifest).size).toBe(172);expect(projectPaidMembershipRightsEntryRoutes(currentManifest).size).toBe(171);expect(projectSpendingRecordsEntryRoutes(currentManifest).size).toBe(170);expect(projectLegalContentEntryRoutes(currentManifest).size).toBe(169);expect(projectAgreementIndexEntryRoutes(currentManifest).size).toBe(168);expect(projectAgentExplanationEntryRoutes(currentManifest).size).toBe(167);expect(projectMemberClauseEntryRoutes(currentManifest).size).toBe(166);expect(projectGrowthEntryRoutes(currentManifest).size).toBe(165);expect(projectWalletBillRoutes(currentManifest).size).toBe(164);expect(projectOrderNoticeRoutes(currentManifest).size).toBe(163);expect(projectRefundReferenceRoutes(currentManifest).size).toBe(162);
    expect(routeHash(currentManifest)).toBe('0e05d114b20fffd9681afb8c18b34c05db3bcaca6727c770b0508b8eee296572');expect(routeHash(projectLegacyNewsListEntryRoutes(currentManifest))).toBe('50528fef94374f74e36eb88711d80162740faafe7095fdb1e43c30434953dd4b');expect(routeHash(projectRankingRefundRecordsEntryRoutes(currentManifest))).toBe('ef32ce24db0660545daa1742c4231d3eb2dafa4a2018476169a14cac1b96fc5a');expect(routeHash(projectBoundedDistributionReportEntryRoutes(currentManifest))).toBe('45172b18060de4e34de65ee496e0e1d439d2fbc91f0ae1a83b29b5e93e4f99ed');expect(routeHash(projectSignRecordsEntryRoutes(currentManifest))).toBe('f2756d999b69cf0cce79b08f7a65f092ad0b0bf1094ef75213d8e25485e6ef7a');expect(routeHash(projectPointsLedgerEntryRoutes(currentManifest))).toBe('4979d861015538cdfc5b2695b199b6d3e1e52e6306537bfdf14e4e00fb527f71');expect(routeHash(projectPaidMembershipRightsEntryRoutes(currentManifest))).toBe('31454db4a001cbf517432ce2bea071a024d42b402f042d28f85d897f794fb464');expect(routeHash(projectSpendingRecordsEntryRoutes(currentManifest))).toBe('72ffd0c279bf693e54346636efa8c4a266fd93c78e3603bf69a8a176e57077a2');expect(routeHash(projectLegalContentEntryRoutes(currentManifest))).toBe('8f45c51cf3ce030a10cbc3ebe24ba1d956b3d7b90d78e3d3c6fdad37633a8c88');expect(routeHash(projectAgreementIndexEntryRoutes(currentManifest))).toBe('a56539aca8e0487bcbf4c188ea024cbe7e9782f181d8239fb5c247a68e99096d');expect(routeHash(projectAgentExplanationEntryRoutes(currentManifest))).toBe('494f068dc56e125e01501aec1509ed39a3d64a1351bdd0b54a9e3a3cd206ed4e');expect(routeHash(projectMemberClauseEntryRoutes(currentManifest))).toBe('a86d1fda7e5ddf537792e581f04d0972daf488730df1cf85ac342e2e73c40bcd');expect(routeHash(projectGrowthEntryRoutes(currentManifest))).toBe('b3f8061744a5a2e120c539e5c53ee2342c314a43d8a7bf6b87f5cc06a978ace7');expect(routeHash(projectWalletBillRoutes(currentManifest))).toBe('3372178157a8db1c409c34c8542d9de1ec37e6bd1bca789b485baac1e132fe5c');expect(routeHash(projectOrderNoticeRoutes(currentManifest))).toBe('02e1e2fe633aa1a99266695673c946065c71efea9b642dc4ad816e0199520022');expect(routeHash(projectRefundReferenceRoutes(currentManifest))).toBe('11c8e08c0ebf90026b0b164c34447add2c8b07d6a7b721d77e77e86702bc9e20');
    expect([...clientRoutes].sort()).toEqual([...currentManifest].sort());
    expect([...serverRoutes].sort()).toEqual([...currentManifest].sort());
    for (const routes of [clientRoutes, serverRoutes]) {
      const dated = projectStandaloneFrontendParityDatedRoutes(routes);
      expect(dated.size).toBe(153);
      expect(routeHash(dated)).toBe('a8d191b7feac8ebcc09c57812bf6010c580372cf275abc1d7c24f257891ecaad');
      const reviewed = peelReviewedRouteTailRegisteredRoutesIfPresent(dated);
      expect(reviewed.size).toBe(145);
      expect(routeHash(reviewed)).toBe('5659122dfae9206db30bf9538f5007d2b674f3e48f4b6cccd7025d7e6090c3f6');
      const historical = reverseMembershipRightsRegisteredRoutes(dated);
      expect(historical.size).toBe(141);
      expect(routeHash(historical)).toBe(membershipRightsSourceBinding.navigation.before_routes_sha256);
    }
  });

  it('admits both complete actual alias ledgers before exact successor edits and the unchanged older alias reversal', () => {
    expect(Object.keys(clientRules)).toHaveLength(116);
    expect(clientRules).toEqual(serverRules);
    expect(ruleHash(clientRules)).toBe('999eff98f3839e4998368616d86e0093f21de43486a0863e450ce922b0013827');expect(ruleHash(projectOrderNoticeRules(clientRules))).toBe('c7df8c0775e2d918ec622fa4ef13ce69d3ccc2ff94bb3195b8c77179d41df6de');expect(ruleHash(projectRefundReferenceRules(clientRules))).toBe('ddb4becfdda9dc548c9db5b3dae8cddc0dbe61f2aa5fd95a108ee0b3650b82af');
    for (const rules of [clientRules, serverRules]) {
      const dated = projectStandaloneFrontendParityDatedRules(rules);
      expect(Object.keys(dated)).toHaveLength(115);
      expect(ruleHash(dated)).toBe('68e8c1a57f21e5d7f4098dbf26507999300280fc0c608d245acb05c13fadd0f3');
      expect(ruleHash(peelReviewedRouteTailLegacyRulesIfPresent(dated))).toBe('d9a830992a27325e619eacb356c6b148c3b1ea5ecba4d75db67af5223a202bfd');
      const previous = reverseMembershipRightsLegacyRules(dated);
      expect(ruleHash(previous)).toBe(membershipRightsSourceBinding.navigation.before_rules_sha256);
    }
  });

  it('binds the independently read actual historical manifest to both restored registries without changing its reader', () => {
    const text = readMembershipRightsHistoricalFile(resolve(root, 'view/uniapp-ts/src/pages.json'), 'utf8');
    expect(Buffer.byteLength(text)).toBe(20164);
    expect(sha(text)).toBe('ec90962a384cec1f92dd9a011f56874a5ae353a977e13b9f9e459ad22dbad0bc');
    const manifest = manifestRoutes(text);
    expect(manifest.size).toBe(141);
    expect(routeHash(manifest)).toBe(membershipRightsSourceBinding.navigation.before_routes_sha256);
    for (const routes of [clientRoutes, serverRoutes])
      expect([...reverseMembershipRightsRegisteredRoutes(projectStandaloneFrontendParityDatedRoutes(routes))].sort()).toEqual([...manifest].sort());
  });

  it('rejects missing, extra, replaced or dated registry inputs rather than accepting any predecessor as physical current', () => {
    const missing = new Set(clientRoutes); missing.delete('/pages/user/settings');
    const extra = new Set(clientRoutes); extra.add('/pages/user/nonexistent');
    const replaced = new Set(missing); replaced.add('/pages/user/nonexistent');
    const dated = projectStandaloneFrontendParityDatedRoutes(clientRoutes);
    for (const forged of [missing, extra, replaced, dated, reverseMembershipRightsRegisteredRoutes(dated)])
      expect(() => projectStandaloneFrontendParityDatedRoutes(forged)).toThrow();
    expect(routeHash(clientRoutes)).toBe('0e05d114b20fffd9681afb8c18b34c05db3bcaca6727c770b0508b8eee296572');expect(routeHash(projectLegacyNewsListEntryRoutes(clientRoutes))).toBe('50528fef94374f74e36eb88711d80162740faafe7095fdb1e43c30434953dd4b');expect(routeHash(projectRankingRefundRecordsEntryRoutes(clientRoutes))).toBe('ef32ce24db0660545daa1742c4231d3eb2dafa4a2018476169a14cac1b96fc5a');expect(routeHash(projectBoundedDistributionReportEntryRoutes(clientRoutes))).toBe('45172b18060de4e34de65ee496e0e1d439d2fbc91f0ae1a83b29b5e93e4f99ed');expect(routeHash(projectSignRecordsEntryRoutes(clientRoutes))).toBe('f2756d999b69cf0cce79b08f7a65f092ad0b0bf1094ef75213d8e25485e6ef7a');expect(routeHash(projectPointsLedgerEntryRoutes(clientRoutes))).toBe('4979d861015538cdfc5b2695b199b6d3e1e52e6306537bfdf14e4e00fb527f71');expect(routeHash(projectPaidMembershipRightsEntryRoutes(clientRoutes))).toBe('31454db4a001cbf517432ce2bea071a024d42b402f042d28f85d897f794fb464');expect(routeHash(projectSpendingRecordsEntryRoutes(clientRoutes))).toBe('72ffd0c279bf693e54346636efa8c4a266fd93c78e3603bf69a8a176e57077a2');expect(routeHash(projectLegalContentEntryRoutes(clientRoutes))).toBe('8f45c51cf3ce030a10cbc3ebe24ba1d956b3d7b90d78e3d3c6fdad37633a8c88');expect(routeHash(projectAgreementIndexEntryRoutes(clientRoutes))).toBe('a56539aca8e0487bcbf4c188ea024cbe7e9782f181d8239fb5c247a68e99096d');expect(routeHash(projectAgentExplanationEntryRoutes(clientRoutes))).toBe('494f068dc56e125e01501aec1509ed39a3d64a1351bdd0b54a9e3a3cd206ed4e');expect(routeHash(projectMemberClauseEntryRoutes(clientRoutes))).toBe('a86d1fda7e5ddf537792e581f04d0972daf488730df1cf85ac342e2e73c40bcd');expect(routeHash(projectGrowthEntryRoutes(clientRoutes))).toBe('b3f8061744a5a2e120c539e5c53ee2342c314a43d8a7bf6b87f5cc06a978ace7');expect(routeHash(projectWalletBillRoutes(clientRoutes))).toBe('3372178157a8db1c409c34c8542d9de1ec37e6bd1bca789b485baac1e132fe5c');expect(routeHash(projectOrderNoticeRoutes(clientRoutes))).toBe('02e1e2fe633aa1a99266695673c946065c71efea9b642dc4ad816e0199520022');expect(routeHash(projectRefundReferenceRoutes(clientRoutes))).toBe('11c8e08c0ebf90026b0b164c34447add2c8b07d6a7b721d77e77e86702bc9e20');
  });

  it('rejects missing, extra, replaced, reordered or dated aliases without changing the physical alias ledger', () => {
    type Rule = { target: string; coverage: string; queryAliases?: Readonly<Record<string, string>> };
    const missing = structuredClone(clientRules) as Record<string, Rule>; delete missing['/pages/users/user_set/index'];
    const extra = { ...clientRules, '/pages/user/nonexistent': { target: '/pages/user/settings', coverage: 'candidate_covered' } };
    const replaced = { ...clientRules, '/pages/users/user_set/index': { target: '/pages/user/profile', coverage: 'candidate_covered' } };
    const reordered = Object.fromEntries(Object.entries(clientRules).reverse());
    const dated = projectStandaloneFrontendParityDatedRules(clientRules);
    for (const forged of [missing, extra, replaced, reordered, dated, reverseMembershipRightsLegacyRules(dated)])
      expect(() => projectStandaloneFrontendParityDatedRules(forged)).toThrow();
    expect(ruleHash(clientRules)).toBe('999eff98f3839e4998368616d86e0093f21de43486a0863e450ce922b0013827');expect(ruleHash(projectOrderNoticeRules(clientRules))).toBe('c7df8c0775e2d918ec622fa4ef13ce69d3ccc2ff94bb3195b8c77179d41df6de');expect(ruleHash(projectRefundReferenceRules(clientRules))).toBe('ddb4becfdda9dc548c9db5b3dae8cddc0dbe61f2aa5fd95a108ee0b3650b82af');
  });
});

describe('standalone historical frontend parity merged input boundary', () => {
  const rows = [
    ['view/uniapp-ts/src/pages/index/index.vue', 15257, 'd722a4675af8c6843f8b89a4341bbfbe4b85c2e275f9d9e1fce0e489e107e26e'],
    ['view/uniapp-ts/src/pages/goods/search.vue', 5072, '9e402235ef457fc8e60628ed0f3a740eb8619befb5af013193b7700323f7f64c'],
    ['view/uniapp-ts/src/composables/useGoodsSearch.ts', 8985, '1e1fd7d533f2c1caa66489fbda3005bfa9479c617d69a576f6907096ad3be6cf'],
  ] as const;
  it('derives all three exact accepted merge source images independently from actual physical files', () => {
    for (const [file, bytes, digest] of rows) {
      const prior = readStandaloneFrontendParityMergedSource(file);
      expect(Buffer.byteLength(prior)).toBe(bytes);
      expect(sha(prior)).toBe(digest);
      expect(projectStandaloneFrontendParityMergedSource(file, readNativeFileSync(resolve(root, file)))).toBe(prior);
    }
  });
  it('rejects a forged, missing, wrong or already historical image rather than substituting an expected predecessor', () => {
    for (const [file] of rows) {
      const current = readNativeFileSync(resolve(root, file));
      const forged = new Uint8Array(current.byteLength + 1); forged.set(current);
      const historical = new TextEncoder().encode(readStandaloneFrontendParityMergedSource(file));
      for (const input of [forged, new Uint8Array(), historical])
        expect(() => projectStandaloneFrontendParityMergedSource(file, input)).toThrow();
    }
    expect(() => readStandaloneFrontendParityMergedSource('view/uniapp-ts/src/pages.json')).toThrow();
    expect(() => projectStandaloneFrontendParityMergedSource(rows[0][0], readNativeFileSync(resolve(root, rows[1][0])))).toThrow();
  });
});
