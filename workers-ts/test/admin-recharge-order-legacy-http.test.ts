import { sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '@/env';
import { createContainerFromDb, type DbClient } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { systemAdmin, systemMenus, systemRole, user, userRecharge } from '@/models/schema';
import { apiRoutes } from '@/routes';
import { adminapiRoutes } from '@/routes/adminapi';
import {
  AdminPermissionService, canRetainOpaqueLegacyMenu, normalizeRoleRules, requiredAdminPermission,
} from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken, md5 } from '@/utils/jwt';
import { financeMemoryPostgres } from './helpers/financePostgres';

// Only replace the Admin connection. Authentication, menu resolution, the
// production router, validation, joins and decimal sums run on synthetic rows.
const { openSession } = vi.hoisted(() => ({ openSession: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(),
  createAdminDatabaseSession: openSession,
}));

const list = '/adminapi/finance/recharge', stats = list + '/user_recharge';
const modern = list + '-orders';
const pairs = [[list, modern], [stats, modern + '/stats']] as const;
const view = 'recharge_order.view';
const refund = 'recharge_order.refund';
const storedRefund = normalizeRoleRules(refund);
const unrelated = 'bill.view,recharge_quota.view,order.manage,refund.manage,user.manage';
const legacyMenus = [list, stats].flatMap(path => [
  path, path.slice('/adminapi/'.length), path.replace('/adminapi/', '/api/admin/'),
]).flatMap(apiUrl => ['GET', 'HEAD', 'GET|HEAD', 'GET,POST'].map(methods => ({ apiUrl, methods })))
  .map((entry, index) => ({ ...entry, id: 1_900_031_001 + index, authType: 2, menuPath: '', uniqueAuth: '' }));
const menuRules = legacyMenus.map(menu => menu.id).join(',');
const currentMenuId = 1_900_031_100;
const minute = Date.parse('2026-09-28T10:05:00+08:00') / 1000;
const windowQuery = new URLSearchParams({ start_time: '2026-09-28 10:05', end_time: '2026-09-28 10:05' });
const emptyStats = { sum_price: '0.00', sum_refund_price: '0.00', sum_routine_price: '0.00', sum_weixin_price: '0.00' };
const env = { APP_KEY: crypto.randomUUID(), UPSTASH_REDIS_URL: '', UPSTASH_REDIS_TOKEN: '' } as Env;

describe('legacy Admin recharge ledger and paid-order totals', () => {
  let f: Awaited<ReturnType<typeof financeMemoryPostgres>>;
  const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
  const tokens = new Map<string, string>();
  const close = vi.fn(async () => {});
  const transaction = vi.fn((run: Parameters<DbClient['transaction']>[0]) => f.db.transaction(async tx => {
    const result = await run(tx);
    const [settings] = await tx.execute(sql`select current_setting('transaction_read_only') as read_only,
      current_setting('transaction_isolation') as isolation,
      (select setting::int from pg_settings where name = 'statement_timeout') as timeout_ms`);
    expect(settings).toMatchObject({ read_only: 'on', isolation: 'repeatable read' });
    expect(settings.timeout_ms).toBeGreaterThan(0);
    expect(settings.timeout_ms).toBeLessThanOrEqual(5000);
    return result;
  }));
  const snapshot = () => f.db.select().from(userRecharge).orderBy(userRecharge.id);
  let initial: Awaited<ReturnType<typeof snapshot>>;

  beforeAll(async () => {
    f = await financeMemoryPostgres([systemAdmin, systemMenus, systemRole, user, userRecharge]);
    expect(f.isMemory).toBe(true);
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('External I/O forbidden'));
    await f.db.insert(systemMenus).values([...legacyMenus,
      { ...legacyMenus[0], id: currentMenuId, apiUrl: modern }]);
    const pwd = crypto.randomUUID();
    for (const [index, rules] of [view, storedRefund, refund, unrelated, menuRules, ''].entries()) {
      const id = 6401 + index;
      await f.db.insert(systemRole).values({ id, rules });
      await f.db.insert(systemAdmin).values({ id, account: 'fixture-' + id, pwd, level: 1, roles: String(id) });
      tokens.set(rules, (await createToken(id, 'admin', md5(pwd), env.APP_KEY)).token);
    }
    tokens.set('customer', (await createToken(6401, 'api', md5(pwd), env.APP_KEY)).token);
    await f.db.insert(user).values([
      { uid: 611, nickname: '合成%_\\', phone: '13800000611', realName: '样本甲', avatar: '/611.jpg' },
      { uid: 612, nickname: '合成对照', phone: '13800000612', realName: '样本乙', avatar: 'javascript:void(0)' },
    ]);
    await f.db.insert(userRecharge).values([
      { id: 71, uid: 611, orderId: 'czR71', addTime: minute, payTime: minute + 120, paid: 1, price: '12.34',
        givePrice: '2.75', refundPrice: '1.01', rechargeType: 'routine', tradeNo: 'secret-trade',
        remarks: 'secret-note', authCode: 'secret-code' },
      { id: 72, uid: 612, orderId: 'czW72', addTime: minute + 59, paid: 0, price: '88.00', rechargeType: 'weixin' },
      { id: 73, uid: 612, orderId: 'czW73', addTime: minute + 60, payTime: minute + 61, paid: 1, price: '5.09',
        refundPrice: '0.10', rechargeType: 'weixin' },
      { id: 74, uid: 999, orderId: 'czA74', addTime: minute - 1, payTime: minute, paid: 1, price: '0.42',
        rechargeType: 'alipay' },
      { id: 75, uid: 612, orderId: 'czX75', addTime: minute + 61, paid: 2, price: '123.45', rechargeType: 'constructor' },
    ]);
    initial = await snapshot();
    const application = createContainerFromDb(f.db);
    const admin = createContainerFromDb(new Proxy(f.db, {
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
    expect(await snapshot()).toEqual(initial);
    expect(fetch).not.toHaveBeenCalled();
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

  function request(path: string, actor: string | null = view, method = 'GET') {
    const headers = new Headers();
    if (actor !== null) headers.set('Authori-zation', 'Bearer ' + tokens.get(actor));
    return app.request(path, { headers, method }, env);
  }
  async function read(path: string, actor: string | null = view, method = 'GET') {
    const response = await request(path, actor, method);
    expect(response.status, path).toBe(200);
    expect(response.headers.get('Cache-Control')).toContain('private, no-store');
    expect(response.headers.get('Pragma')).toBe('no-cache');
    if (method === 'HEAD') {
      expect(await response.text()).toBe('');
      return;
    }
    return response.json();
  }

  it('reads unpaid orders through the list, but totals paid principal and refunds across all pages', async () => {
    const query = '?paid=0&limit=1&page=1';
    const unpaid = await read(list + query);
    expect(unpaid).toEqual({ status: 200, msg: 'ok', data: { count: 1, page: 1, limit: 1, list: [{
      id: 72, uid: 612, order_id: 'czW72', price: '88.00', give_price: '0.00', refund_price: '0.00',
      add_time: minute + 59, pay_time: 0, paid: 0, paid_type: '待付款', recharge_type: 'weixin',
      recharge_type_label: '公众号充值', avatar: '', nickname: '合成对照',
      user_deleted: false, user_missing: false, issues: [],
    }] } });
    const totals = await read(stats + query);
    expect(totals).toEqual({ status: 200, msg: 'ok', data: {
      sum_price: '17.85', sum_refund_price: '1.11', sum_routine_price: '12.34', sum_weixin_price: '5.09',
    } });
    expect(await read(modern + query)).toEqual(unpaid);
    expect(await read(modern + '/stats' + query)).toEqual(totals);
    expect(transaction).toHaveBeenCalledTimes(4);
  });

  it('keeps orphan and damaged rows in ID order without projecting private detail fields', async () => {
    const all = await read(list);
    expect(all).toMatchObject({ status: 200, data: { page: 1, limit: 20, count: 5, list: [
      { id: 75, paid: 2, paid_type: '状态异常', recharge_type_label: '其他充值', issues: ['支付状态异常'] },
      { id: 74, user_missing: true, nickname: '', issues: ['关联用户不存在'] },
      { id: 73 }, { id: 72 }, { id: 71, give_price: '2.75', refund_price: '1.01', avatar: '/611.jpg' },
    ] } });
    expect(JSON.stringify(all)).not.toMatch(/secret-|13800000|样本|trade_no|remarks|auth_code|real_name|phone/);
    expect(await read(list + '?paid=1&page=2&limit=2')).toMatchObject({ data: { count: 3, list: [{ id: 71 }] } });
    expect(await read(list + '?page=101&limit=100')).toMatchObject({ data: { count: 5, list: [] } });
  });

  it('uses inclusive Shanghai creation minutes and literal keyword filters for lists and paid totals', async () => {
    expect(await read(list + '?' + windowQuery)).toMatchObject({ data: { count: 2, list: [{ id: 72 }, { id: 71 }] } });
    const one = { ...emptyStats, sum_price: '12.34', sum_routine_price: '12.34', sum_refund_price: '1.01' };
    expect(await read(stats + '?paid=0&' + windowQuery)).toEqual({ status: 200, msg: 'ok', data: one });
    for (const keyword of ['611', '合成%_\\', '%', '_', '样本甲', '13800000611', '  czR71  ']) {
      const query = '?keyword=' + encodeURIComponent(keyword);
      expect(await read(list + query)).toMatchObject({ data: { count: 1, list: [{ id: 71 }] } });
      expect(await read(stats + query)).toEqual({ status: 200, msg: 'ok', data: one });
    }
    expect(await read(stats + '?paid=0&keyword=czW72')).toEqual({ status: 200, msg: 'ok', data: emptyStats });
  });

  it.each(pairs)('requires existing read authority on %s and matches %s for saved refund roles', async (path, current) => {
    expect(new Set(storedRefund.split(','))).toEqual(new Set([view, refund]));
    for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, path)).toBe(view);
    for (const [actor, status] of [[null, ApiErrorCode.ERR_LOGIN], ['customer', ApiErrorCode.ERR_BANNED],
      ['', ApiErrorCode.ERR_AUTH], [unrelated, ApiErrorCode.ERR_AUTH], [menuRules, ApiErrorCode.ERR_AUTH],
      [refund, ApiErrorCode.ERR_AUTH]] as const) {
      expect(await read(path, actor)).toMatchObject({ status, data: null });
      await read(path, actor, 'HEAD');
    }
    expect(await (await request(current, refund)).json()).toMatchObject({ status: ApiErrorCode.ERR_AUTH, data: null });
    expect(openSession).not.toHaveBeenCalled();
    const allowed = await read(path, storedRefund);
    expect(allowed).toMatchObject({ status: 200 });
    expect(await read(current, storedRefund)).toEqual(allowed);
    await read(path, view, 'HEAD');
    expect(transaction).toHaveBeenCalledTimes(3);
  });

  it('retains opaque numeric legacy menu tuples in single and batch role resolution', async () => {
    const service = new AdminPermissionService(createContainerFromDb(f.db));
    for (const menu of legacyMenus) expect(canRetainOpaqueLegacyMenu(menu), menu.apiUrl).toBe(true);
    expect(await service.resolveRulePermissionKeys(menuRules)).toEqual([]);
    expect(await service.resolveManyRulePermissionKeys([menuRules, String(currentMenuId)])).toEqual([[], [view]]);
  });

  it('rejects ambiguous, unbounded or unsupported queries before starting ledger reads', async () => {
    for (const path of [list, stats]) {
      for (const query of ['page=0', 'page=01', 'limit=101', 'limit=100&page=102', 'paid=2', 'paid=01',
        'paid=1&%70aid=0', 'keyword=x&keyword=y', 'keyword=%00', 'keyword=%0A', 'keyword=x%09',
        'keyword=' + '字'.repeat(81), 'uid=611', 'export=1', 'start_time=2026-09-28+10:05',
        'start_time=2026-02-30+09:00&end_time=2026-03-01+09:00',
        'start_time=2026-09-28+10:05&end_time=2026-09-28+10:04']) {
        expect(await read(path + '?' + query), query).toMatchObject({ status: 400, data: null });
      }
    }
    expect(transaction).not.toHaveBeenCalled();
  });

  it('rejects raw keyword controls before trimming on the shared modern readers too', async () => {
    for (const [, current] of pairs) {
      for (const raw of ['%09buyer', 'buyer%0A', '%0D']) {
        expect(await read(current + '?keyword=' + raw)).toMatchObject({ status: 400, data: null });
      }
    }
    expect(transaction).not.toHaveBeenCalled();
  });

  it('keeps unscoped refunds, deletion, unmounted prefixes and noncanonical permissions closed', async () => {
    for (const path of [list, stats]) {
      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
        expect(requiredAdminPermission(method, path)).toBeNull();
        expect(await (await request(path, storedRefund, method)).json()).toMatchObject({ status: 501, data: null });
      }
      for (const variant of [path + '/', path + '?paid=1', path.toUpperCase(), path.slice('/adminapi/'.length),
        path.replace('/adminapi/', '/api/admin/'), path.replace('/recharge', '/%72echarge')]) {
        for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, variant), variant).toBeNull();
      }
      expect((await request(path.replace('/adminapi/', '/api/admin/'), storedRefund)).status).toBe(404);
    }
    for (const [method,suffix] of [['PUT','/71'],['GET','/71/refund_edit']]) {
      expect(requiredAdminPermission(method,list+suffix)).toBe(refund);
      expect(await (await request(list+suffix,storedRefund,method)).json()).toMatchObject({status:412,data:null});
    }
    expect(requiredAdminPermission('DELETE',list+'/71')).toBe('recharge_order.delete');
    expect(await (await request(list+'/71',storedRefund,'DELETE')).json()).toMatchObject({status:412,data:null});
    for (const [method, suffix] of [['DELETE', '/71/refund_edit'], ['POST','/71'], ['PUT','/71/refund_edit'], ['GET', '/71']]) {
      expect(requiredAdminPermission(method, list + suffix)).toBeNull();
      expect(await (await request(list + suffix, storedRefund, method)).json()).toMatchObject({ status: 501, data: null });
    }
    expect(openSession).not.toHaveBeenCalled();
  });

  it('closes failed reads without exposing transaction details or returning synthetic zeroes', async () => {
    for (const path of [list, stats]) {
      transaction.mockRejectedValueOnce(Error('private-sql-secret'));
      expect(await read(path)).toEqual({ status: 500, msg: '系统繁忙,请稍后再试', data: null });
    }
    expect(close).toHaveBeenCalledTimes(2);
  });
});
