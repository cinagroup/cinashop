import {projectSpendingRecordsEntryRoutes} from './helpers/spendingRecordsEntryRouteBinding';
import {projectLegalContentEntryRoutes} from './helpers/legalContentEntryRouteBinding';
import {projectAgreementIndexEntryRoutes} from './helpers/agreementIndexEntryRouteBinding';
import {projectAgentExplanationEntryRoutes} from './helpers/agentExplanationEntryRouteBinding';
import {projectMemberClauseEntryRoutes} from './helpers/memberClauseEntryRouteBinding';
import {projectGrowthEntryRoutes} from './helpers/growthEntryRouteBinding';
import {projectWalletBillRoutes} from './helpers/walletBillRouteBinding';
import {projectOrderNoticeRoutes} from './helpers/orderNoticeRouteBinding';
import {projectRefundReferenceRoutes} from './helpers/refundReferenceRouteBinding';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Hono } from 'hono';
import { describe, expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '../src/env';
import type { Container } from '../src/lib/di';
import { adminapiRoutes } from '../src/routes/adminapi';
import { v1Routes } from '../src/routes/v1';
import { EnterpriseWechatCatalogService } from '../src/services/work/EnterpriseWechatCatalogService';
import { AdminPermissionService, requiredAdminPermission } from '../src/services/admin/AdminPermissionService';
import { createToken, md5 } from '../src/utils/jwt';
import { REGISTERED_PAGE_ROUTES } from '../../view/uniapp-ts/src/config/navigation';
import { buildAdminFrontendApiAuditReport } from '../scripts/admin-frontend-api-audit';
import { decodeMembershipAuditBytes, membershipLiveAuditProof, projectRoutesToMembership } from './helpers/membershipAuditReaderSourceBinding';
import { restoreAdminLegacyOperationsReport } from './helpers/adminProductShippingTemplateAdminAudit';
import { restoreWorkHistoryAdminInput, verifyWorkHistoryAdminReport } from './helpers/workHistoryAdminAudit';

// Only the isolated database factory is mocked; the registered route still
// runs the real live-account, password-claim and route-permission middleware.
const categoryDb = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('../src/lib/di', async original => ({
  ...await original<typeof import('../src/lib/di')>(), createAdminDatabaseSession: categoryDb.open,
}));

describe('purchased-label Admin route mounts', () => {
  const env = { APP_KEY: 'fixture-admin-alias-token-secret' } as Env;
  const password = 'fixture-hash';
  const account = { id: 5, adminType: 1, status: 1, isDel: 0, pwd: password, level: 1, roles: '2' };
  function fixture(adminType: number) {
    const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
    app.use('*', async (c, next) => {
      c.set('container', { systemAdminDao: { get: async () => ({ ...account, adminType }) } } as unknown as Container);
      await next();
    });
    app.onError((error, c) => c.json({ error: error.name, message: error.message }, 403));
    app.route('/adminapi', adminapiRoutes);
    app.route('/api', v1Routes);
    return app;
  }
  it.each(['/adminapi', '/api/admin'])('protects list and replay at %s with the platform account and original permissions', async prefix => {
    const list = prefix + '/order/product-label-tasks', replay = list + '/abc/replay';
    expect(requiredAdminPermission('GET', list)).toBe('outbox.view');
    expect(requiredAdminPermission('POST', replay)).toBe('outbox.manage');
    const token = (await createToken(5, 'admin', md5(password), env.APP_KEY)).token;
    const headers = { 'Authori-zation': 'Bearer ' + token };
    for (const [path, method] of [[list, 'GET'], [replay, 'POST']]) {
      expect(await (await fixture(1).request(path, { method }, env)).json()).toMatchObject({ error: 'AuthException', message: '请登录' });
      const scoped = await fixture(2).request(path, { method, headers }, env);
      expect(await scoped.json()).toMatchObject({ error: 'AuthException', message: '账号不存在或已禁用' });
    }
    const permissions = vi.spyOn(AdminPermissionService.prototype, 'resolveAdminPermissionKeys').mockResolvedValue(new Set(['outbox.view']));
    try {
      const response = await fixture(1).request(replay, { method: 'POST', headers }, env);
      expect(await response.json()).toMatchObject({ error: 'AuthException', message: '暂时没有权限访问' });
    } finally { permissions.mockRestore(); }
  });

  it('allows the Work category list only to authenticated platform viewers', async () => {
    const path = '/adminapi/work/channel/cate';
    const headers = { 'Authori-zation': 'Bearer ' + (await createToken(5, 'admin', md5(password), env.APP_KEY)).token };
    const read = vi.spyOn(EnterpriseWechatCatalogService.prototype, 'channelCategories')
      .mockResolvedValue([{ id: 12, name: 'fixture', sort: 1 }]);
    const permissions = vi.spyOn(AdminPermissionService.prototype, 'resolveAdminPermissionKeys').mockResolvedValue(new Set());
    const close = vi.fn(async () => {});
    categoryDb.open.mockReturnValue({ container: {} as Container, close });
    try {
      expect(await (await fixture(1).request(path, {}, env)).json()).toMatchObject({ error: 'AuthException', message: '请登录' });
      expect(await (await fixture(2).request(path, { headers }, env)).json()).toMatchObject({ error: 'AuthException', message: '账号不存在或已禁用' });
      expect(await (await fixture(1).request(path, { headers }, env)).json()).toMatchObject({ error: 'AuthException', message: '暂时没有权限访问' });
      expect(read).not.toHaveBeenCalled();
      expect(categoryDb.open).not.toHaveBeenCalled();
      permissions.mockResolvedValue(new Set(['enterprise_wechat.view']));
      expect(await (await fixture(1).request(path, { headers }, env)).json()).toMatchObject({
        status: 200, data: [{ id: 12, name: 'fixture', sort: 1 }],
      });
      expect(read).toHaveBeenCalledTimes(1);
      expect(categoryDb.open).toHaveBeenCalledTimes(1);
      expect(close).toHaveBeenCalledTimes(1);
      expect(await (await fixture(1).request(path, { method: 'POST', headers }, env)).json())
        .toMatchObject({ error: 'AuthException', message: '暂时没有权限访问' });
      expect(categoryDb.open).toHaveBeenCalledTimes(1);
      expect(read).toHaveBeenCalledTimes(1);
    } finally { permissions.mockRestore(); read.mockRestore(); categoryDb.open.mockReset(); }
  });

  it('admits group-template history only through the platform view grant and preserves HTTP date arrays', async () => {
    const path = '/adminapi/work/group_template?type=all&time%5B%5D=10&time%5B%5D=20';
    const headers = { 'Authori-zation': 'Bearer ' + (await createToken(5, 'admin', md5(password), env.APP_KEY)).token };
    const read = vi.spyOn(EnterpriseWechatCatalogService.prototype, 'templates').mockResolvedValue({
      list: [], count: 0, catalog_authority: 'postgresql_imported_history',
      remote_write_authority: 'not_migrated_requires_idempotent_outbox', pii_display: 'masked',
    });
    const permissions = vi.spyOn(AdminPermissionService.prototype, 'resolveAdminPermissionKeys').mockResolvedValue(new Set());
    const close = vi.fn(async () => {});
    categoryDb.open.mockReturnValue({ container: {} as Container, close });
    try {
      expect(await (await fixture(1).request(path, {}, env)).json()).toMatchObject({ error: 'AuthException', message: '请登录' });
      expect(await (await fixture(2).request(path, { headers }, env)).json()).toMatchObject({ error: 'AuthException', message: '账号不存在或已禁用' });
      expect(await (await fixture(1).request(path, { headers }, env)).json()).toMatchObject({ error: 'AuthException', message: '暂时没有权限访问' });
      expect(read).not.toHaveBeenCalled(); expect(categoryDb.open).not.toHaveBeenCalled();
      permissions.mockResolvedValue(new Set(['enterprise_wechat.view']));
      expect(await (await fixture(1).request(path, { headers }, env)).json()).toMatchObject({ status: 200, data: { list: [], count: 0 } });
      expect(read).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({type:'all'}), ['10','20']);
      expect(categoryDb.open).toHaveBeenCalledTimes(1); expect(close).toHaveBeenCalledTimes(1);

      const malformed = '/adminapi/work/group_template?time=today&time%5B%5D=20';
      expect(await (await fixture(1).request(malformed, { headers }, env)).json()).toMatchObject({
        error: 'ValidateException', message: '群发更新时间格式错误',
      });
      expect(read).toHaveBeenCalledTimes(1); expect(close).toHaveBeenCalledTimes(2);
    } finally { permissions.mockRestore(); read.mockRestore(); categoryDb.open.mockReset(); }
  });

  it('authorizes the registered Moment detail only for platform Work viewers and leaves delete closed', async () => {
    const path = '/adminapi/work/moment/7';
    const headers = { 'Authori-zation': 'Bearer ' + (await createToken(5, 'admin', md5(password), env.APP_KEY)).token };
    const read = vi.spyOn(EnterpriseWechatCatalogService.prototype, 'momentDetail').mockResolvedValue({
      id: 7, name: 'fixture', create_time: 100, update_time: 120,
      info: { userCount: 5, sendUserCount: 2, unSendUserCount: 1, externalUserCount: 6 },
      catalog_authority: 'postgresql_imported_history', remote_write_authority: 'not_migrated_requires_idempotent_outbox',
      pii_display: 'masked',
    });
    const permissions = vi.spyOn(AdminPermissionService.prototype, 'resolveAdminPermissionKeys').mockResolvedValue(new Set());
    const close = vi.fn(async () => {});
    categoryDb.open.mockReturnValue({ container: {} as Container, close });
    try {
      expect(requiredAdminPermission('GET', path)).toBe('enterprise_wechat.view');
      expect(requiredAdminPermission('DELETE', path)).toBe('enterprise_wechat.manage');
      expect(await (await fixture(1).request(path, {}, env)).json()).toMatchObject({ error: 'AuthException', message: '请登录' });
      expect(await (await fixture(2).request(path, { headers }, env)).json()).toMatchObject({ error: 'AuthException', message: '账号不存在或已禁用' });
      expect(await (await fixture(1).request(path, { headers }, env)).json()).toMatchObject({ error: 'AuthException', message: '暂时没有权限访问' });
      expect(read).not.toHaveBeenCalled(); expect(categoryDb.open).not.toHaveBeenCalled();
      permissions.mockResolvedValue(new Set(['enterprise_wechat.view']));
      expect(await (await fixture(1).request(path, { headers }, env)).json()).toMatchObject({ status: 200, data: { id: 7, info: { sendUserCount: 2 } } });
      expect(read).toHaveBeenCalledExactlyOnceWith('7'); expect(close).toHaveBeenCalledTimes(1);
      expect(await (await fixture(1).request(path, { method: 'DELETE', headers }, env)).json()).toMatchObject({ error: 'AuthException', message: '暂时没有权限访问' });
      permissions.mockResolvedValue(new Set(['enterprise_wechat.manage']));
      expect(await (await fixture(1).request(path, { method: 'DELETE', headers }, env)).json()).toMatchObject({ status: 501 });
      expect(read).toHaveBeenCalledTimes(1);
    } finally { permissions.mockRestore(); read.mockRestore(); categoryDb.open.mockReset(); }
  });

  it('checks both purchased-label calls and every live Admin AST byte before reporting historical coverage', () => {
    const report = buildAdminFrontendApiAuditReport();
    const validate = () => verifyWorkHistoryAdminReport(Buffer.from(JSON.stringify(report, null, 2) + '\n'));
    validate();
    // The 869 path variants were counted before the legacy operations clients. Bind
    // every current byte first, then verify both sides of that exact delta.
    const ledger = JSON.parse(readFileSync(resolve(import.meta.dirname,'../audit/legacy-api-continuation-20261211.json'),'utf8'));
    expect(report.counts).toStrictEqual(ledger.adminClient);
    expect(report.counts).toMatchObject({controlledUnavailable:0,unregistered:0,unresolved:0});
    expect(report.counts.executable).toBe(report.counts.pathVariants);
    const baseline = JSON.parse(decodeMembershipAuditBytes(restoreAdminLegacyOperationsReport(Buffer.from(JSON.stringify(report,null,2)+'\n'))));
    expect(baseline.counts).toStrictEqual({callSites:831,pathVariants:869,registered:869,executable:869,
      controlledUnavailable:0,unregistered:0,unresolved:0});
    expect(report.calls.filter(row => row.matchedRoute === '/work/channel/cate')).toMatchObject([
      { method: 'GET', matchedHandler: 'AdminEnterpriseWechat.channelCategories', source: 'view/admin-ts/src/api/enterpriseWechat.ts' },
    ]);
    expect(report.calls.filter(row => row.matchedRoute === '/work/moment/:id')).toMatchObject([
      { method: 'GET', matchedHandler: 'AdminEnterpriseWechat.momentDetail', source: 'view/admin-ts/src/api/enterpriseWechat.ts' },
    ]);
    const calls = report.calls.filter(row => row.source === 'view/admin-ts/src/api/purchasedProductLabelTasks.ts');
    expect(calls.map(row => [row.method, row.matchedRoute, row.matchedHandler])).toEqual([
      ['GET', '/order/product-label-tasks', 'AdminOrderOutbox.orderPurchasedLabelList'],
      ['POST', '/order/product-label-tasks/:id/replay', 'AdminOrderOutbox.orderPurchasedLabelReplay'],
    ]);
    report.calls.splice(report.calls.indexOf(calls[0]!), 1);
    expect(validate).toThrow('complete current source differs');
  });

  it.each(['view/admin-ts/src/api/enterpriseWechat.ts', 'view/admin-ts/src/pages/operations/EnterpriseWechat.vue', 'workers-ts/src/routes/adminapi.ts', 'workers-ts/src/routes/v1/index.ts'])(
    'requires the exact current Work input before restoring %s for historical reads', file => {
      const current = readFileSync(resolve(import.meta.dirname, '../..', file));
      const previous = restoreWorkHistoryAdminInput(file, current);
      expect(Array.from(previous)).not.toEqual(Array.from(current));
      for (const invalid of [previous, Buffer.concat([current, Buffer.from('\n')])]) {
        expect(() => restoreWorkHistoryAdminInput(file, invalid)).toThrow('complete current source differs');
      }
    },
  );

  it('validates the entire live navigation set, including review and invoice routes', () => {
    const dated = projectRoutesToMembership(REGISTERED_PAGE_ROUTES);
    expect(REGISTERED_PAGE_ROUTES.size).toBe(181);expect(projectSpendingRecordsEntryRoutes(REGISTERED_PAGE_ROUTES).size).toBe(170);expect(projectLegalContentEntryRoutes(REGISTERED_PAGE_ROUTES).size).toBe(169);expect(projectAgreementIndexEntryRoutes(REGISTERED_PAGE_ROUTES).size).toBe(168);expect(projectAgentExplanationEntryRoutes(REGISTERED_PAGE_ROUTES).size).toBe(167);expect(projectMemberClauseEntryRoutes(REGISTERED_PAGE_ROUTES).size).toBe(166);expect(projectGrowthEntryRoutes(REGISTERED_PAGE_ROUTES).size).toBe(165);expect(projectWalletBillRoutes(REGISTERED_PAGE_ROUTES).size).toBe(164);expect(projectOrderNoticeRoutes(REGISTERED_PAGE_ROUTES).size).toBe(163);expect(projectRefundReferenceRoutes(REGISTERED_PAGE_ROUTES).size).toBe(162);
    expect(REGISTERED_PAGE_ROUTES.has("/pages/user/wallet")).toBe(true);
    expect(REGISTERED_PAGE_ROUTES.has("/pages/user/spendingRecords")).toBe(true);
    expect(REGISTERED_PAGE_ROUTES.has("/pages/user/inviteFriend")).toBe(true);
    for (const added of membershipLiveAuditProof.routes.additions) {
      expect(REGISTERED_PAGE_ROUTES.has(added)).toBe(true);
      const missing = new Set(REGISTERED_PAGE_ROUTES);
      missing.delete(added);
      expect(() => projectRoutesToMembership(missing)).toThrow('complete current registered routes differ');
    }
    expect(() => projectRoutesToMembership(dated)).toThrow('complete current registered routes differ');
  });
});
