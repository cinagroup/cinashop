import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { capitalFlow, systemLog, systemMenus, user, userBill, userBrokerage, userExtract, userMoney } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const bill = 'bill.view', points = 'integral_log.view', commission = 'commission.view';
const moneyExport = 'bill.export', pointExport = 'integral_log.export';
const flow = 'capital_flow.view', manage = 'capital_flow.manage';
const unrelated = 'order.manage,distribution.view,recharge_order.view,user.manage';
const base = '/adminapi';
const routes = [
  ['/finance/finance/list', '/finance/user-money-ledger', bill, { count: 2, limit: 20, list: [
    { id: 4, number: '1.20', pm: 0 }, { id: 2, number: '7.00', pm: 1 }] }],
  ['/finance/finance/bill_type', '/finance/user-money-ledger/types', bill,
    { list: [{ type: 'order', title: '消费' }, { type: 'sign' }] }],
  ['/finance/finance/commission_list', '/finance/commissions', commission, { count: 2, list: [
    { uid: 11, extract_price: '2.50', sum_number: '12.51' }, { uid: 12, sum_number: '0.00' }] }],
  ['/finance/finance/user_info/11', '/finance/commissions/11', commission,
    { uid: 11, number: '4.25', spread_name: '上级' }],
  ['/finance/finance/extract_list/11', '/finance/commissions/11/records', commission,
    { count: 2, list: [{ id: 56, pm: 0, number: '0.75' }, { id: 55, pm: 1, number: '5.00' }] }],
  ['/marketing/integral', '/marketing/user-point/logs', points,
    { count: 1, limit: 15, list: [{ id: 3, number: '9', balance: '19' }] }],
  ['/finance/flow/get_list', '/flow/get_list', flow, { count: 1, list: [{ id: 6, price: '-3.75', trading_type: '订单退款' }] }],
  ['/export/userFinance', '/finance/user-money-ledger/export', moneyExport, { count: 2, export: [
    { uid: '11', pm: '-1.20', mark: "'=A1" }, { uid: '11', pm: '7.00' }] }],
  ['/export/userPoint', '/marketing/user-point/export', pointExport, { count: 1, export: [
    { id: '3', number: '9', nickname: "'+示例%_" }] }],
  ['/marketing/integral/statistics', '/marketing/user-point/statistics', points,
    { sign_count: '1', sign_integral: '9', used_integral: '0', total_integral: '9' }],
] as const;
const mark = '/finance/flow/set_mark/';
const opaque = [routes[2][0], routes[3][0], routes[4][0], routes[5][0], routes[6][0], mark + '6']
  .map((path, i) => ({ id: 8800 + i, authType: 2, apiUrl: base + path, methods: path.startsWith(mark) ? 'POST' : 'GET' }));
const numeric = opaque.map(row => row.id).join(',');

describe('legacy Admin finance, point and cashflow HTTP contracts', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('No external I/O'));
    f = await adminLegacyHttp([capitalFlow, systemLog, user, userMoney, userBill, userBrokerage, userExtract],
      [...routes.map(row => row[2]), manage, unrelated, numeric, '311,312', '617']);
    session.mockReturnValue(f.session);
    await f.db.insert(systemMenus).values([...opaque,
      { id: 311, authType: 2, apiUrl: 'finance/finance/bill_type', methods: 'GET' },
      { id: 312, authType: 2, apiUrl: 'finance/finance/list', methods: 'GET' },
      { id: 617, authType: 2, apiUrl: 'export/userFinance', methods: 'GET' },
    ]);
    await f.db.insert(user).values([
      { uid: 11, nickname: '+示例%_', brokeragePrice: '10.01', spreadUid: 12 },
      { uid: 12, nickname: '上级' },
    ]);
    await f.db.insert(userMoney).values([
      { id: 2, uid: 11, type: 'order', title: '原始', number: '7.00', pm: 1, addTime: 500 },
      { id: 4, uid: 11, type: 'order', title: '消费', number: '1.20', pm: 0, mark: '=A1', addTime: 510 },
      { id: 5, uid: 11, type: 'sign', title: '排除类型', number: '99.00' },
    ]);
    await f.db.insert(userBill).values([
      { id: 3, uid: 11, category: 'integral', type: 'sign', pm: 1, number: '9.25', balance: '19.99' },
      { id: 4, uid: 11, category: 'now_money', type: 'sign', number: '99.00' },
    ]);
    await f.db.insert(userBrokerage).values([
      { id: 55, uid: 11, number: '5.00', type: 'one_brokerage', pm: 1, addTime: 1700000000 },
      { id: 56, uid: 11, number: '0.75', type: 'refund', pm: 0, addTime: 1700000060 },
    ]);
    await f.db.insert(userExtract).values([
      { id: 71, uid: 11, status: 0, extractPrice: '2.00', extractFee: '0.50' },
      { id: 72, uid: 11, status: -1, extractPrice: '300.00' },
    ]);
    await f.db.insert(capitalFlow).values({ id: 6, orderId: 'SYN%_6', uid: 11, price: '-3.75', tradingType: 2 });
  }, 30000);
  beforeEach(() => { session.mockClear(); f.session.close.mockClear(); });
  afterEach(() => {
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); }, 30000);
  async function call(path: string, role: string | null, body?: string, headers?: Record<string, string>) {
    const r = await f.request(base + path, role, body === undefined ? 'GET' : 'POST', body, headers);
    expect(r.headers.get('cache-control'), path).toContain('no-store');
    return r.json();
  }

  it.each(routes)('preserves %s projections across real SQL and current callers', async (path, modern, role, expected) => {
    const response = await call(path, role);
    expect(response).toMatchObject({ status: 200, data: expected });
    expect(await call(modern, role)).toEqual(response);
    expect(await (await f.request(base + path, role, 'HEAD')).text()).toBe('');
    expect(session).toHaveBeenCalledTimes(3);
    for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, base + path)).toBe(role);
    expect((await f.request('/api/admin' + path, role)).status).toBe(404);
  });

  it('requires independent grants before opening any reporting session', async () => {
    for (const [path, , role] of routes) {
      for (const denied of [null, 'customer', unrelated, numeric, role === bill ? moneyExport : bill, role === points ? pointExport : points]) {
        expect(await call(path, denied)).toMatchObject({ status: denied === null ? ApiErrorCode.ERR_LOGIN
          : denied === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH, data: null });
      }
    }
    expect(await call(mark + '6', flow, '{"mark":"no"}')).toMatchObject({ status: ApiErrorCode.ERR_AUTH });
    expect(await call(mark + '6', numeric, '{"mark":"no"}')).toMatchObject({ status: ApiErrorCode.ERR_AUTH });
    expect(session).not.toHaveBeenCalled();
  });
  it('preserves old numeric money rules, literal matching, filters and subsequent-page snapshots', async () => {
    expect(await call(routes[0][0] + '?keyword=%25_&start=510&stop=510', '311,312')).toMatchObject({ data: { count: 1 } });
    expect(await call(routes[7][0], '311,312')).toMatchObject({ status: ApiErrorCode.ERR_AUTH });
    const page = await call(routes[7][0] + '?limit=1', '617') as { data: { snapshot: string } };
    expect(page.data.snapshot).toMatch(/^[0-9a-f]{64}$/u);
    expect(await call(routes[7][0] + '?page=2&limit=1&snapshot=' + page.data.snapshot, '617'))
      .toMatchObject({ status: 200, data: { has_more: false, export: [{ pm: '7.00' }] } });
    expect(await call(routes[7][0] + '?page=2&limit=1&keyword=other&snapshot=' + page.data.snapshot, '617'))
      .toMatchObject({ status: 400 });
    expect(await call(routes[2][0] + '?price_min=10.01', commission)).toMatchObject({ data: { count: 1 } });
    expect(await call(routes[4][0] + '?limit=1&page=2', commission)).toMatchObject({ data: { list: [{ id: 55 }] } });
    expect(await call(routes[6][0] + '?keywords=%25_&ids=6&trading_type=2', manage)).toMatchObject({ data: { count: 1 } });
    expect(await f.db.select().from(systemLog)).toEqual([]);
  });
  it('rejects ambiguous filters, ill-formed raw selectors and absent owners', async () => {
    for (const [path, , role] of routes) {
      for (const query of ['?unexpected=x', '?page=1&%70age=2', '?keyword=%FF', '?keyword=%', '?keyword=%0A']) {
        expect(await call(path + query, role), path + query).toMatchObject({ status: 400, data: null });
      }
      expect(await call(path, role, undefined, { 'content-length': '1' })).toMatchObject({ status: 400 });
    }
    for (const id of ['0', '01', '%31%31', '2147483648']) {
      expect(await call('/finance/finance/user_info/' + id, commission)).toMatchObject({ status: 400 });
    }
    expect(await call('/finance/finance/extract_list/99', commission)).toMatchObject({ status: 404, data: null });
  });
  it('updates only the requested flow and commits an actor-bound redacted audit, or rolls both back', async () => {
    const path = mark + '6';
    for (const invalid of ['{}', '{"mark":"ok","uid":1}', '{"mark":"one","ma\\u0072k":"two"}',
      '{"mark":2}', '{"mark":"\\u0000"}', JSON.stringify({ mark: 'x'.repeat(201) })])
      expect(await call(path, manage, invalid)).toMatchObject({ status: 400 });
    for (const raw of [mark + '%36', mark + '06', path + '?id=6'])
      expect(await call(raw, manage, '{"mark":"x"}')).toMatchObject({ status: 400 });
    expect(await call(mark + '7', manage, '{"mark":"x"}')).toMatchObject({ status: 404 });
    expect(await call(path, manage, '{"mark":"checked"}')).toMatchObject({ status: 200, data: { id: 6, mark: 'checked' } });
    const logs = await f.db.select().from(systemLog);
    expect(logs).toMatchObject([{ path: base + mark + ':id', method: 'POST', type: 'capital_flow', adminName: expect.stringMatching(/^synthetic-/) }]);
    expect(JSON.stringify(logs)).not.toContain('checked');
    await f.exec('DROP TABLE system_log');
    expect(await call(path, manage, '{"mark":"lost"}')).toMatchObject({ status: 500, data: null });
    expect(await f.db.select().from(capitalFlow)).toMatchObject([{ id: 6, price: '-3.75', mark: 'checked' }]);
  });
});
