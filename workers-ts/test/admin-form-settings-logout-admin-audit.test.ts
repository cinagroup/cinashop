import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildAdminFrontendApiAuditReport } from '../scripts/admin-frontend-api-audit';
import { decodeMembershipAuditBytes } from './helpers/membershipAuditReaderSourceBinding';
import { restoreAdminFormSettingsLogoutAdminInput, restoreAdminFormSettingsLogoutAdminReport, restoreD291AdminFormSettingsLogoutAdminReport } from './helpers/adminFormSettingsLogoutAdminAudit';
import { restoreAdminCmsUserReadAdminReport } from './helpers/adminCmsUserReadAdminAudit';
import { projectD292AdminCmsUserReadHistoricalInput } from './helpers/adminCmsUserReadHistoricalInput';
import { projectD293AdminDecorativeOrderNoticeHistoricalInput } from './helpers/adminDecorativeOrderNoticeHistoricalInput';
import { projectD294AdminShippingWalletBillHistoricalInput } from './helpers/adminShippingWalletBillHistoricalInput';
import { projectD295AdminIntegralDiscountGrowthRecordsHistoricalInput } from './helpers/adminIntegralDiscountGrowthRecordsHistoricalInput';
import { projectD296AdminSeckillWechatMemberClauseHistoricalInput } from './helpers/adminSeckillWechatMemberClauseHistoricalInput';
import { projectD297AdminSpeechcraftWechatCategoryAgentExplanationHistoricalInput } from './helpers/adminSpeechcraftWechatCategoryAgentExplanationHistoricalInput';
import { projectD298AdminCombinationBargainAgreementIndexHistoricalInput } from './helpers/adminCombinationBargainAgreementIndexHistoricalInput';
import { projectAdminIntegralCouponLegalContentHistoricalInput } from './helpers/adminIntegralCouponLegalContentHistoricalInput';
import { verifyWorkHistoryAdminReport } from './helpers/workHistoryAdminAudit';
import { readUniCiHistoricalWorkflow } from './helpers/uniCiWorkflowSourceBinding';
import { projectMigrationMergeInput } from './helpers/providerHistoricalInputs';

const root = resolve(import.meta.dirname, '../..');
const sha = (source: Uint8Array) => createHash('sha256').update(source).digest('hex');
const encode = (source: unknown) => Buffer.from(JSON.stringify(source, null, 2) + '\n');
const sourceFile = 'workers-ts/src/routes/adminapi.ts';
const added = [
  { method: 'GET', path: '/system/form/index', line: 796, handler: 'AdminFormDefinitionCompatibility.list', availability: 'executable' },
  { method: 'GET', path: '/system/form/info/:id', line: 797, handler: 'AdminFormDefinitionCompatibility.info', availability: 'executable' },
  { method: 'GET', path: '/system/form/all_system_form', line: 798, handler: 'AdminFormDefinitionCompatibility.all', availability: 'executable' },
];
let actual: ReturnType<typeof buildAdminFrontendApiAuditReport> | undefined;
const live = () => structuredClone(actual ??= buildAdminFrontendApiAuditReport());

describe('exact current Admin definition compatibility audit predecessor', () => {
  it('binds the complete actual 2061 route AST report before restoring the exact independent 2058 route predecessor', () => {
    const current=live(), currentRaw=encode(current);
    const physical=restoreAdminCmsUserReadAdminReport(currentRaw);
    const report=JSON.parse(decodeMembershipAuditBytes(physical)) as typeof current;
    expect(physical.byteLength).toBe(776935);
    expect(sha(physical)).toBe('18e8776c84e6bcce910fa023f406beadaf9df1f44dafcfe567a5d4a41205d818');
    expect(report.backend.registeredRoutes).toHaveLength(2061);
    expect(report.backend.registeredRoutes.slice(459, 462)).toEqual(added);
    expect(report.counts).toEqual({ callSites: 831, pathVariants: 869, registered: 869, executable: 869, controlledUnavailable: 0, unregistered: 0, unresolved: 0 });
    expect(report.unregistered).toEqual([]);
    expect(report.unresolved).toEqual([]);
    const previous = restoreD291AdminFormSettingsLogoutAdminReport(physical);
    expect(previous.byteLength).toBe(776324);
    expect(sha(previous)).toBe('5bc576f3efcbf167f1347a8d0fe6f1b4f326a7d09770f6489ea3d1ff1369e879');
    const prior = JSON.parse(decodeMembershipAuditBytes(previous)) as typeof report;
    expect(prior.backend.registeredRoutes).toHaveLength(2058);
    expect(prior.calls).toEqual(report.calls);
    expect(prior.frontendSources).toEqual(report.frontendSources);
    expect(prior.backend.rootRouteSources).toEqual(report.backend.rootRouteSources);
    expect(prior.counts).toEqual(report.counts);
    expect(encode(report).byteLength).toBe(physical.byteLength);
    expect(sha(encode(report))).toBe(sha(physical));
    expect(() => verifyWorkHistoryAdminReport(currentRaw)).not.toThrow();
  });

  it('rejects any forged, missing, reordered, shifted or already dated live report without accepting an expected digest substitute', () => {
    const physical = encode(live()), prior = restoreAdminFormSettingsLogoutAdminReport(physical);
    const missing = live(); missing.backend.registeredRoutes.splice(459, 1);
    const extra = live(); extra.backend.registeredRoutes.push(extra.backend.registeredRoutes[459]!);
    const shifted = live(); shifted.backend.registeredRoutes[0]!.line++;
    const reordered = live(); reordered.backend.registeredRoutes.reverse();
    const changed = live(); changed.backend.sha256 = '0'.repeat(64);
    for (const forged of [prior, encode(missing), encode(extra), encode(shifted), encode(reordered), encode(changed), Buffer.concat([physical, Buffer.from('\n')])])
      expect(() => restoreAdminFormSettingsLogoutAdminReport(forged)).toThrow();
  });

  it('preserves the exact already restored October readport images for all three Admin sources and refuses the physical or forged image there', () => {
    for (const [file, bytes, digest] of [
      ['view/admin-ts/src/router/index.ts', 31218, 'ad9f817a57ad1d428570e54ecdf227037e3cebc647f73ce3e78f70a57b7917ef'],
      ['workers-ts/src/routes/adminapi.ts', 128136, '1886cf7111800759be6d2d9934bd91e1adfad3b849c570abff3f7d99ae4d2860'],
      ['workers-ts/src/services/admin/AdminPermissionService.ts', 149678, 'c2704f5b91d651e933873c937e647d34341e178565b1bcf671848d13855f4f0c'],
    ] as const) {
      const physical = readFileSync(resolve(root, file), 'utf8');
      const staged = readUniCiHistoricalWorkflow(resolve(root, file), 'utf8');
      expect(Buffer.byteLength(staged)).toBe(bytes);
      expect(createHash('sha256').update(staged).digest('hex')).toBe(digest);
      expect(projectMigrationMergeInput(file, staged)).toBe(staged);
      for (const forged of [physical, staged + '\n', staged.slice(1), ''])
        expect(() => projectMigrationMergeInput(file, forged)).toThrow('complete current source differs');
    }
  });

  it('admits only the exact physical current Admin route source before the existing Work source proof', () => {
    const current = readFileSync(resolve(root, sourceFile));
    const d298=projectAdminIntegralCouponLegalContentHistoricalInput(sourceFile,decodeMembershipAuditBytes(current));
    expect(sha(Buffer.from(d298,'utf8'))).toBe('0701cdebc4d42723df83ec3524622470fee3322a8f1cadeec3426070f797dcb0');
    const d297=projectD298AdminCombinationBargainAgreementIndexHistoricalInput(sourceFile,d298);
    expect(sha(Buffer.from(d297,'utf8'))).toBe('9dab854e9ae3324477e0604c51e22b26fb6e30ca170510abb642d8d21cd9528d');
    const d296=projectD297AdminSpeechcraftWechatCategoryAgentExplanationHistoricalInput(sourceFile,d297);
    expect(sha(Buffer.from(d296,'utf8'))).toBe('de885d9287eab38e485e9d60177d3828781c9ca75ad4bcb565fae2553234c754');
    const d295=projectD296AdminSeckillWechatMemberClauseHistoricalInput(sourceFile,d296);
    expect(sha(Buffer.from(d295,'utf8'))).toBe('53ff77579e5d6f2f23ecc1a7bf779871b73b0702d9077f59dc0ba7af4f354f24');
    const d294=projectD295AdminIntegralDiscountGrowthRecordsHistoricalInput(sourceFile,d295);
    expect(sha(Buffer.from(d294,'utf8'))).toBe('a0b6c759c7af6b79452b05e4b0878212f1d2b1a47e94a748c5c6290fd7fb70f9');
    const d293=projectD294AdminShippingWalletBillHistoricalInput(sourceFile,d294);
    expect(sha(Buffer.from(d293,'utf8'))).toBe('a2255699423b75eeedf1f9257b98074f03064fab8d4f1f2621e5bc28c818ec4e');
    const d292=projectD293AdminDecorativeOrderNoticeHistoricalInput(sourceFile,d293);
    expect(sha(Buffer.from(d292,'utf8'))).toBe('1c24111dcc330b3acfb2829d616ae427be5ccbbc85690a473c699fbc15fe0cdd');
    const d291=projectD292AdminCmsUserReadHistoricalInput(sourceFile,d292);
    expect(sha(Buffer.from(d291,'utf8'))).toBe('b5b5db51d02569aed9488f7ab48e3c1a6e92effd03131a2be7ae020b6ba1f420');
    const before = restoreAdminFormSettingsLogoutAdminInput(sourceFile, current);
    expect(sha(before)).toBe('23015586bcb532317004f5287bd1b27f3d585460e2f206c6780435a77b193ca1');
    for (const forged of [before, Buffer.concat([current, Buffer.from('\n')]), Buffer.from('')])
      expect(() => restoreAdminFormSettingsLogoutAdminInput(sourceFile, forged)).toThrow();
    expect(sha(restoreAdminFormSettingsLogoutAdminInput('unrelated.ts', current))).toBe(sha(current));
  });
});
