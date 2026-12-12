import { Hono } from 'hono';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '@/env';
import { createContainerFromDb, type DbClient } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { systemAdmin, systemRole } from '@/models/schema';
import { apiRoutes } from '@/routes';
import { adminapiRoutes } from '@/routes/adminapi';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken, md5 } from '@/utils/jwt';
import { seedCombinationStatistics, statisticsSnapshot, statisticsTables } from './helpers/combinationStatisticsFixture';
import { financeMemoryPostgres } from './helpers/financePostgres';

// Only redirect the Admin binding. JWT, account and role lookups, route dispatch,
// query validation and the statistics service execute against synthetic rows.
const { openSession } = vi.hoisted(() => ({ openSession: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(),
  createAdminDatabaseSession: openSession,
}));

const base = '/adminapi/marketing/combination';
const group = 'combination_group.view', stats = 'combination_statistics.view';
const routes = [
  ['/statistics', '/combination-groups/head', group, { participant_record_count: 12, success_count: 3 }],
  ['/combine/list', '/combination-groups', group, { count: 6, page: 1, limit: 15 }],
  ['/order_pink/9001', '/combination-groups/9001/members', group, {
    group_id: 9001, combination_id: 501, count: 4, page: 1, limit: 15,
    list: [{ pink_id: 9012, order_db_id: 9109 }, { pink_id: 9002, order_deleted: true, detail_available: false },
      { pink_id: 9003, is_virtual: 1, order_id: '', detail_available: false }, { pink_id: 9001, order_id: 'BUSINESS-9101' }],
  }],
  ['/statistics/head/501', '/combination-statistics/501/head', stats, {
    id: 501, people_count: 5, spread_count: 5, start_count: 4, success_count: 2, pay_price: '110.09', pay_count: 4,
  }],
  ['/statistics/list/501', '/combination-statistics/501/groups', stats, { count: 4, page: 1, limit: 15 }],
  ['/statistics/order/501', '/combination-statistics/501/orders', stats, {
    combination_id: 501, count: 5, page: 1, limit: 15,
    list: [{ id: 9109 }, { id: 9104 }, { id: 9103, status: '已退款', pay_price: '30.30' },
      { id: 9102, deleted: true, detail_available: false }, { id: 9101 }],
  }],
] as const;
const other = 'combination.manage,activity.manage,combination_export.view,bargain_statistics.view';
const both = [group, stats, 'combination.view'].join(',');
const env = { APP_KEY: crypto.randomUUID(), UPSTASH_REDIS_URL: '', UPSTASH_REDIS_TOKEN: '' } as Env;

describe('legacy combination group and statistics reads on mounted Admin routes', () => {
  const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
  const tokens = new Map<string, string>();
  const close = vi.fn(async () => {});
  let fixture: Awaited<ReturnType<typeof financeMemoryPostgres>>;
  let original: Awaited<ReturnType<typeof statisticsSnapshot>>;
  const transaction = vi.fn((run: Parameters<DbClient['transaction']>[0]) => fixture.db.transaction(run));

  beforeAll(async () => {
    fixture = await financeMemoryPostgres([...statisticsTables, systemAdmin, systemRole], { namespace: 'public' });
    expect(fixture.isMemory).toBe(true);
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('External I/O forbidden'));
    await seedCombinationStatistics(fixture.db);
    original = await statisticsSnapshot(fixture.db);
    const pwd = crypto.randomUUID();
    for (const [index, rules] of [group, stats, other, both].entries()) {
      const id = 5301 + index;
      await fixture.db.insert(systemRole).values({ id, rules });
      await fixture.db.insert(systemAdmin).values({ id, account: 'local-' + id, roles: String(id), level: 1, pwd });
      tokens.set(rules, (await createToken(id, 'admin', md5(pwd), env.APP_KEY)).token);
    }
    tokens.set('customer', (await createToken(5301, 'api', md5(pwd), env.APP_KEY)).token);
    const application = createContainerFromDb(fixture.db);
    const admin = createContainerFromDb(new Proxy(fixture.db, {
      get(target, key) { return key === 'transaction' ? transaction : Reflect.get(target, key); },
    }));
    openSession.mockReturnValue({ container: admin, close });
    app.use('*', async (c, next) => { c.set('container', application); await next(); });
    app.route('/api', apiRoutes);
    app.route('/adminapi', adminapiRoutes);
    app.onError(errorHandler);
  }, 30000);
  beforeEach(() => { openSession.mockClear(); close.mockClear(); transaction.mockClear(); });
  afterEach(async () => {
    expect(close).toHaveBeenCalledTimes(openSession.mock.calls.length);
    expect(await statisticsSnapshot(fixture.db)).toEqual(original);
    expect(fetch).not.toHaveBeenCalled();
  });
  afterAll(async () => { vi.restoreAllMocks(); await fixture?.close(); }, 30000);

  function request(path: string, actor: string | null, method = 'GET') {
    const headers = new Headers();
    if (actor !== null) headers.set('Authori-zation', 'Bearer ' + tokens.get(actor));
    return app.request(path, { headers, method }, env);
  }
  async function read(suffix: string, actor: string | null, method = 'GET') {
    const response = await request(base + suffix, actor, method);
    expect(response.status, suffix).toBe(200);
    expect(response.headers.get('Cache-Control'), suffix).toBe('private, no-store');
    if (method === 'HEAD') {
      expect(await response.text()).toBe('');
      return;
    }
    return response.json();
  }

  it.each(routes)('reads %s with its dedicated grant, matching the modern DTO and HEAD behavior',
    async (suffix, current, grant, expected) => {
      const result = await read(suffix, grant);
      expect(result).toMatchObject({ status: 200, msg: 'ok', data: expected });
      const modern = await request('/adminapi/activity' + current, grant);
      expect(await modern.json()).toEqual(result);
      await read(suffix, grant, 'HEAD');
      expect(openSession).toHaveBeenCalledTimes(3);
      expect(transaction).toHaveBeenCalledTimes(3);
      for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, base + suffix)).toBe(grant);
    });

  it('preserves scoped filters, literal keywords, Shanghai calendar boundaries and independent paging', async () => {
    expect(await read('/combine/list?combination_id=501&status=1&keyword=团长%25_', group)).toMatchObject({
      status: 200, data: { count: 1, list: [{ id: 9001, member_count_raw: 99, participant_record_count: 5 }] },
    });
    expect(await read('/order_pink/9001?page=2&limit=2', group)).toMatchObject({
      status: 200, data: { count: 4, page: 2, limit: 2, list: [{ pink_id: 9003 }, { pink_id: 9001 }] },
    });
    expect(await read('/statistics/list/501?start_day=2026-09-26&end_day=2026-09-26&page=2&limit=2', stats))
      .toMatchObject({ status: 200, data: { count: 3, page: 2, limit: 2, list: [{ id: 9001 }] } });
    expect(await read('/statistics/order/501?keyword=商品标题%25_', stats))
      .toMatchObject({ status: 200, data: { count: 1, list: [{ id: 9101 }] } });
    expect(await read('/statistics/order/501?status=0', stats))
      .toMatchObject({ status: 200, data: { count: 0, list: [] } });
  });

  it('never opens an Admin session for missing, non-admin, adjacent or cross-domain grants', async () => {
    for (const [suffix, , grant] of routes) {
      const opposite = grant === group ? stats : group;
      for (const [actor, status] of [[null, ApiErrorCode.ERR_LOGIN], ['customer', ApiErrorCode.ERR_BANNED],
        [other, ApiErrorCode.ERR_AUTH], [opposite, ApiErrorCode.ERR_AUTH]] as const) {
        expect(await read(suffix, actor), suffix).toMatchObject({ status, data: null });
      }
      await read(suffix, opposite, 'HEAD');
      await read(suffix, null, 'HEAD');
    }
    expect(openSession).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it('rejects noncanonical raw IDs, repeated parameters and attempts to override the activity before a read', async () => {
    for (const suffix of [
      '/statistics?page=1', '/statistics/head/501?status=all', '/combine/list?page=1&%70age=2',
      '/combine/list?start_day=2026-02-30', '/combine/list?combination_id=01', '/combine/list?limit=101',
      '/order_pink/9001?limit=2&limit=2', '/order_pink/9001?combination_id=502',
      '/statistics/list/501?combination_id=502', '/statistics/list/501?status=1&status=2',
      '/statistics/order/501?keyword=x&keyword=y', '/statistics/order/501?status=6',
      '/order_pink/09001', '/order_pink/%39%30%30%31', '/statistics/head/0', '/statistics/head/%3501',
      '/statistics/list/2147483648', '/statistics/list/50%31', '/statistics/order/5e2', '/statistics/order/%253501',
    ]) expect(await read(suffix, both), suffix).toMatchObject({ status: 400, data: null });
    expect(transaction).not.toHaveBeenCalled();
  });

  it('does not treat a member as its leader or cross activity and group identities', async () => {
    expect(await read('/order_pink/9005', group)).toMatchObject({
      status: 200, data: { group_id: 9005, count: 2, list: [{ pink_id: 9005, is_leader: true }, { pink_id: 9006 }] },
    });
    for (const suffix of ['/order_pink/9002', '/order_pink/9004', '/order_pink/501', '/statistics/head/9001',
      '/statistics/list/504', '/statistics/order/504']) {
      expect(await read(suffix, both), suffix).toMatchObject({ status: 404, data: null });
    }
    expect(transaction).toHaveBeenCalledTimes(7);
  });

  it('does not expose mutations, adjacent actions or an /api/admin alias', async () => {
    for (const [suffix] of routes) {
      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
        expect(requiredAdminPermission(method, base + suffix)).toBeNull();
        const response = await request(base + suffix, both, method);
        // POST and DELETE /:id reject the reserved word before auth or database access.
        const invalidId = suffix === '/statistics' && ['POST', 'DELETE'].includes(method);
        expect(await response.json()).toMatchObject({ status: invalidId ? 400 : 501, data: null });
      }
      const apiPath = '/api/admin/marketing/combination' + suffix;
      for (const method of ['GET', 'HEAD']) {
        expect(requiredAdminPermission(method, apiPath)).toBeNull();
        expect((await request(apiPath, both, method)).status).toBe(404);
      }
    }
    for (const suffix of ['/set_status/501/1', '/order_pink/9001/extra', '/statistics/head/501/extra']) {
      expect(await (await request(base + suffix, both)).json()).toMatchObject({ status: 501, data: null });
    }
    expect(openSession).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });
});
