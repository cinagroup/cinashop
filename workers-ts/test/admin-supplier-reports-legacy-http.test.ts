import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { storeOrder, storeOrderRefund, supplierFlowingWater, systemLog, systemMenus, systemSupplier, user } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const home = '/adminapi/supplier/home/', reports = '/adminapi/supplier/order-statistics-screen/';
const capital = '/adminapi/supplier/capital-screen/';
const list = '/adminapi/supplier/flowing_water/list', mark = '/adminapi/supplier/flowing_water/mark/';
const download = '/adminapi/export/supplierWaterExport';
const stats = 'supplier_order_statistics.view', read = 'supplier_capital.view', manage = 'supplier_capital.manage';
const others = 'supplier_bill.view,supplier_extract.manage,order.manage,capital_flow.manage,supplier_directory.manage';
const routes = [
  ['header', 'summary', { payPrice: '30.00', payCount: 2, refundPrice: '4.00', refundCount: 1 }],
  ['order', 'trend', { xAxis: expect.arrayContaining(['00', '23']), series: [
    { name: '订单金额', data: expect.arrayContaining([10, 12]) },
    { name: '订单量' }, { name: '退款金额', data: expect.arrayContaining([3]) }, { name: '退款订单量' },
  ] }],
  ['order_channel', 'channel', { totalCount: 2, items: expect.arrayContaining([{ key: 1, name: '小程序', value: 1, percent: 50 }]) }],
  ['order_type', 'type', { totalPrice: '22.00', items: expect.arrayContaining([{ key: 4, name: '积分订单', value: '12.00', percent: 54.54 }]) }],
  ['supplier', 'supplier-table', { count: 1, list: [{ id: 1, supplierName: '甲', orderPrice: '22.00',
    orderCount: 2, refundOrderPrice: '2.00', refundOrderCount: 1 }] }],
] as const;
const paths = [...routes.map(([suffix]) => home + suffix), list, download];
const menuRows = [...paths, mark + '11'].map((apiUrl, i) => ({
  id: 1_900_040_300 + i, authType: 2, apiUrl, methods: apiUrl.startsWith(mark) ? 'PUT' : 'GET',
}));
const numeric = menuRows.map(row => row.id).join(',');
const day = '2026/10/02-2026/10/02', first = Date.parse('2026-10-02T00:00:00+08:00') / 1000;
const dates = '?time=' + day + '&supplier_id=1';
const lineage = JSON.stringify({ version: 'supplier-split-income-v1', sourceFlowId: 71 });

describe('legacy platform supplier panels and capital statements', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external resources'));
    f = await adminLegacyHttp([systemLog, systemSupplier, storeOrder, storeOrderRefund, supplierFlowingWater, user],
      [stats, read, manage, others, numeric]);
    session.mockReturnValue(f.session);
    await f.db.insert(systemMenus).values(menuRows);
    await f.db.insert(systemSupplier).values([{ id: 1, adminId: 51, supplierName: '甲' }, { id: 2, adminId: 52, supplierName: '乙' }]);
    await f.db.insert(storeOrder).values([
      { id: 1, orderId: 'first', supplierId: 1, paid: 1, payPrice: '10.00', type: 0, isChannel: 1, addTime: first },
      { id: 2, orderId: 'parent', supplierId: 1, paid: 1, payPrice: '20.00', pid: -1, addTime: first },
      { id: 3, orderId: 'child', supplierId: 1, paid: 1, payPrice: '12.00', pid: 2, refundStatus: 3,
        refundType: 6, refundPrice: '3.00', type: 4, isChannel: 0, addTime: first + 86399 },
      { id: 4, orderId: 'next', supplierId: 1, paid: 1, payPrice: '100.00', addTime: first + 86400 },
      { id: 5, orderId: 'other', supplierId: 2, paid: 1, payPrice: '8.00', addTime: first },
    ]);
    await f.db.insert(storeOrderRefund).values({ id: 1, orderId: 'return', supplierId: 1,
      refundType: 6, refundPrice: '4.00', refundedPrice: '2.00', addTime: first });
    await f.db.insert(user).values([{ uid: 11, nickname: '+甲' }, { uid: 12, nickname: '已注销', deleteTime: new Date() },
      { uid: 13, nickname: '停用昵称', isDel: 1 }]);
    await f.db.insert(supplierFlowingWater).values([
      { id: 11, uid: 11, supplierId: 1, orderId: '=1+2', number: '3.00', pm: 1, addTime: first, mark: 'supplier-private' },
      { id: 12, uid: 12, supplierId: 1, orderId: 'A%_', number: '2.00', pm: 0, addTime: first + 86400, payType: 'constructor' },
      { id: 13, uid: 11, supplierId: 1, orderId: 'past', addTime: first - 1, remark: lineage },
      { id: 14, uid: 11, supplierId: 1, orderId: 'deleted', addTime: first, isDel: 1 },
      { id: 15, uid: 11, supplierId: 2, orderId: 'other', addTime: first },
      { id: 16, uid: 13, supplierId: 0, orderId: 'none', addTime: first },
    ]);
    await f.exec("ALTER TABLE system_log ADD CONSTRAINT fixture_rollback CHECK (action NOT LIKE '%id=15;%')");
  }, 30000);
  beforeEach(() => { session.mockClear(); f.session.close.mockClear(); });
  afterEach(() => {
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

  async function call(path: string, role: string | null, body?: string, expected = 200) {
    const response = await f.request(path, role, body === undefined ? 'GET' : 'PUT', body);
    expect(response.status, path).toBe(expected);
    expect(response.headers.get('cache-control')).toContain('private, no-store');
    return response.json();
  }

  it.each(routes)('preserves the independent %s calculation and matches the current %s caller',
    async (path, modern, expected) => {
      const response = await call(home + path + dates, stats);
      expect(response).toMatchObject({ status: 200, data: expected });
      expect(await call(reports + modern + dates, stats)).toEqual(response);
      expect(await call(home + path + '?time=2026/02/30-2026/03/01', stats)).toMatchObject({ status: 400 });
      expect(await call(home + path + dates + '&supplier_id=2', stats)).toMatchObject({ status: 400 });
    });

  it('keeps server pagination and filtering on visible suppliers', async () => {
    expect(await call(home + 'supplier?time=' + day + '&limit=1&page=2', stats)).toMatchObject({ status: 200,
      data: { count: 2, limit: 1, page: 2, list: [{ id: 1 }] } });
    expect(await call(home + 'order' + dates + '&page=2', stats)).toMatchObject({ status: 400 });
  });

  it('maps the browser date spelling to the same closed scope, neutralizes formulas and never exports private marks', async () => {
    const query = '?supplier_id=1&data=' + day;
    const scoped = await call(list + query, read);
    expect(scoped).toMatchObject({ status: 200, data: { count: 2, list: [
      { id: 12, user_nickname: '游客', pay_type_name: '其他方式' }, { id: 11, number: '3.00' },
    ] } });
    expect(await call(capital + 'list' + query, read)).toEqual(scoped);
    expect(await call(list + '?supplier_id=0', read)).toMatchObject({ data: { count: 1, list: [{ id: 16, user_nickname: '游客' }] } });
    expect(await call(list + '?keyword=停用昵称', read)).toMatchObject({ data: { count: 0, list: [] } });
    expect(await call(list + '?keyword=%25_', read)).toMatchObject({ data: { count: 1, list: [{ id: 12 }] } });
    const exported = await call(download + query.replace('data=', 'date='), read);
    expect(exported).toMatchObject({ status: 200, data: { count: 2, export: [
      { order_id: 'A%_', pm: '支出' }, { order_id: "'=1+2", user_nickname: "'+甲", pm: '收入' },
    ] } });
    expect(await call(download + query, manage)).toEqual(exported);
    expect(await call(capital + 'export' + query, read)).toEqual(exported);
    expect(JSON.stringify([scoped, exported])).not.toMatch(/supplier-private|已注销/);
    for (const bad of [query + '&date=' + day, '?date=' + day + '&date=', query + '&page=1', '?date=bad']) {
      expect(await call(download + bad, read)).toMatchObject({ status: 400, data: null });
    }
  });

  it('separates statistics, ledger and write permissions without creating numeric-menu grants', async () => {
    for (const path of paths) {
      const permission = path.startsWith(home) ? stats : read;
      for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, path)).toBe(permission);
      for (const denied of [null, 'customer', permission === stats ? manage : stats, others, numeric]) {
        expect(await call(path, denied)).toMatchObject({ status: denied === null ? ApiErrorCode.ERR_LOGIN
          : denied === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH, data: null });
      }
      expect((await f.request(path.replace('/adminapi/', '/api/admin/'), permission)).status).toBe(404);
    }
    expect(requiredAdminPermission('PUT', mark + '11')).toBe(manage);
    for (const denied of [read, stats, others, numeric]) {
      expect(await call(mark + '11', denied, '{}')).toMatchObject({ status: ApiErrorCode.ERR_AUTH });
    }
    expect(session).not.toHaveBeenCalled();
    for (const path of paths) {
      const panel = path.startsWith(home);
      expect(await (await f.request(path + (panel ? dates : ''), panel ? stats : read, 'HEAD')).text()).toBe('');
    }
    expect(session).toHaveBeenCalledTimes(paths.length);
  });

  it('changes only the platform remark, preserves machine lineage and rolls back failed audit writes', async () => {
    const body = JSON.stringify({ expected_remark: '', remark: '核验完成' });
    expect(await call(mark + '11', manage, body)).toEqual({ status: 200, msg: '备注成功', data: { id: 11, remark: '核验完成' } });
    expect(await call(mark + '11', manage, body, 409)).toMatchObject({ status: 409 });
    expect(await call(mark + '13', manage, JSON.stringify({ expected_remark: lineage, remark: '替换' }))).toMatchObject({ status: 400 });
    expect(await call(mark + '14', manage, body)).toMatchObject({ status: 404 });
    for (const raw of ['{}', '{"remark":"x","expected_remark":"","mark":"y"}',
      '{"remark":"x","remark":"y","expected_remark":""}', JSON.stringify({ expected_remark: '', remark: ' ' + lineage })]) {
      expect(await call(mark + '12', manage, raw)).toMatchObject({ status: 400, data: null });
    }
    expect(await call(mark + '15', manage, body)).toMatchObject({ status: 500, data: null });
    const [changed] = await f.db.select().from(supplierFlowingWater).where(eq(supplierFlowingWater.id, 11));
    expect(changed).toMatchObject({ mark: 'supplier-private', remark: '核验完成' });
    const [rollback] = await f.db.select().from(supplierFlowingWater).where(eq(supplierFlowingWater.id, 15));
    expect(rollback.remark).toBe('');
    const logs = await f.db.select().from(systemLog);
    expect(logs).toMatchObject([{ path: mark + ':id', method: 'PUT', type: 'supplier_capital' }]);
    expect(JSON.stringify(logs)).not.toContain('核验完成');
  });
});
