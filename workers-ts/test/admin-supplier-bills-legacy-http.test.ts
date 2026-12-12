import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { supplierFlowingWater, systemMenus, systemSupplier, user } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const groups = '/adminapi/supplier/flowing_water/fund_record', details = groups + '_info';
const download = '/adminapi/export/supplierWaterRecord', screen = '/adminapi/supplier/bill-screen/';
const legacy = [groups, details, download];
const view = 'supplier_bill.view';
const others = 'supplier_capital.manage,supplier_extract.manage,supplier_directory.manage,supplier_order_statistics.view,bill.view';
const menus = legacy.map((apiUrl, i) => ({ id: 1_900_040_400 + i, authType: 2, apiUrl, methods: 'GET' }));
const numeric = menus.map(row => row.id).join(',');
const first = Date.parse('2020-12-31T23:58:00+08:00') / 1000, next = first + 120;
const scope = '?supplier_id=1&timeType=day';
const full = scope + '&ids=1%2C2';
const period = '&period=2020-12-31';

describe('legacy admin supplier statements', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external resources'));
    f = await adminLegacyHttp([systemSupplier, supplierFlowingWater, user], [view, others, numeric]);
    session.mockReturnValue(f.session);
    await f.db.insert(systemMenus).values(menus);
    await f.db.insert(systemSupplier).values([
      { id: 1, adminId: 51, supplierName: '甲' },
      { id: 2, adminId: 52, supplierName: '乙', isDel: 1 },
      { id: 3, adminId: 53, supplierName: '丙' },
    ]);
    await f.db.insert(user).values([{ uid: 11, nickname: '+甲' }, { uid: 12, nickname: '已注销', isDel: 1 }]);
    await f.db.insert(supplierFlowingWater).values([
      { id: 1, uid: 11, supplierId: 1, orderId: '=1+2', linkId: '-link', number: '1.50', pm: 1, status: 0, addTime: first },
      { id: 2, uid: 12, supplierId: 1, orderId: 'A%_', number: '2.00', pm: 0, status: 1, addTime: first + 1,
        finishTime: next, payType: 'constructor' },
      { id: 3, supplierId: 2, orderId: 'foreign', number: '4.00', pm: 1, status: 1, addTime: first, finishTime: next + 1 },
      { id: 4, supplierId: 1, orderId: 'deleted', addTime: first, isDel: 1 },
      { id: 5, supplierId: 1, orderId: 'next', number: '7.00', pm: 1, status: 1, addTime: next + 1, finishTime: next + 2 },
    ]);
  }, 30000);
  beforeEach(() => { session.mockClear(); f.session.close.mockClear(); });
  afterEach(() => {
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

  async function read(path: string, role: string | null = view) {
    const response = await f.request(path, role);
    expect(response.status, path).toBe(200);
    expect(response.headers.get('cache-control')).toContain('private, no-store');
    return response.json();
  }

  it('preserves the independent screen permission without deriving grants from literal API menus', async () => {
    for (const path of legacy) {
      for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, path)).toBe(view);
      for (const denied of [null, 'customer', others, numeric]) {
        expect(await read(path, denied)).toMatchObject({ status: denied === null ? ApiErrorCode.ERR_LOGIN
          : denied === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH, data: null });
      }
      expect((await f.request(path.replace('/adminapi/', '/api/admin/'), view)).status).toBe(404);
    }
    expect(session).not.toHaveBeenCalled();
    for (const path of legacy) {
      const response = await f.request(path + (path === groups ? scope : full), view, 'HEAD');
      expect(await response.text()).toBe('');
    }
    expect(session).toHaveBeenCalledTimes(legacy.length);
  });

  it('includes exact group membership only on the legacy list with calendar-year week keys and signed totals', async () => {
    const rows = await read(groups + scope);
    expect(rows).toMatchObject({ status: 200, data: { count: 2, list: [
      { period: '2021-01-01', ids: '5', entry_num: '7.00' },
      { period: '2020-12-31', ids: '2,1', income_num: '1.50', exp_num: '2.00', entry_num: '-0.50' },
    ] } });
    const modern = await read(screen + 'groups' + scope);
    expect(JSON.stringify(modern)).not.toContain('"ids"');
    expect(rows).toMatchObject(modern as object);
    expect(await read(groups + '?supplier_id=0&timeType=week&limit=1&page=2')).toMatchObject({ status: 200,
      data: { count: 2, list: [{ period: '2020-53', ids: '3,2,1', entry_num: '3.50' }] } });
    expect(await read(details + '?timeType=week&ids=5')).toMatchObject({ status: 200, data: { count: 1, list: [{ id: 5 }] } });
    expect(await read(groups + scope + '&page=3&limit=1')).toMatchObject({ status: 200, data: { count: 2, list: [] } });
    expect(await read(groups + full)).toMatchObject({ status: 400, data: null });
  });

  it('selects by add_time but regroups settled rows by finish_time before looking up supplied IDs', async () => {
    const query = '?supplier_id=1&timeType=month&status=1&data=2020/12/31-2020/12/31';
    expect(await read(groups + query)).toMatchObject({ status: 200,
      data: { count: 1, list: [{ period: '2021-01', ids: '2', entry_num: '-2.00' }] } });
    expect(await read(details + query + '&ids=2')).toMatchObject({ status: 200, data: { count: 1,
      list: [{ id: 2, trade_time: '2020-12-31 23:58:01', finish_time: '2021-01-01 00:00:00' }] } });
    expect(await read(details + query + '&ids=2,5')).toMatchObject({ status: 400, data: null });
    expect(await read(details + scope + '&status=1&ids=2')).toMatchObject({ status: 400, data: null });
  });

  it('checks the whole set before paging or searching, then returns the same records and eight columns as the screen', async () => {
    const result = await read(details + full + period);
    expect(result).toMatchObject({ status: 200, data: { count: 2, list: [
      { id: 2, user_nickname: '游客', pay_type_name: '其他方式' }, { id: 1, user_nickname: '+甲' },
    ] } });
    expect(result).toEqual(await read(screen + 'details' + scope + period));
    expect(await read(details + full + '&keyword=%25_')).toMatchObject({ data: { count: 1, list: [{ id: 2 }] } });
    expect(await read(details + full + '&keyword=已注销')).toMatchObject({ data: { count: 0, list: [] } });
    expect(await read(details + full + '&page=2&limit=1')).toMatchObject({ data: { count: 2, list: [{ id: 1 }] } });
    expect(await read(details + scope + '&ids=2&keyword=%25_&limit=1')).toMatchObject({ status: 400, data: null });
    const exported = await read(download + full);
    expect(exported).toMatchObject({ status: 200, data: { count: 2, filename: '供应商账单-2020-12-31',
      filekey: ['order_id', 'link_id', 'trade_time', 'number', 'pm', 'user_nickname', 'type_name', 'pay_type_name'],
      export: [{ order_id: 'A%_', user_nickname: '游客' }, { order_id: "'=1+2", link_id: "'-link", user_nickname: "'+甲" }] } });
    expect(exported).toEqual(await read(screen + 'export' + scope + period));
    expect(JSON.stringify([result, exported])).not.toMatch(/foreign|deleted|已注销/);
  });

  it.each([details, download])('rejects missing, truncated, mixed or foreign groups on %s', async path => {
    for (const ids of ['', '0', '01', '2147483648', '1,', ',2', '1,1', '1%202', '1&ids=2', '1&ids[]=2']) {
      expect(await read(path + scope + '&ids=' + ids)).toMatchObject({ status: 400, data: null });
    }
    expect(await read(path + scope + period)).toMatchObject({ status: 400, data: null });
    for (const candidate of [scope + '&ids=2', scope + '&ids=1,2,3', scope + '&ids=1,2,4', scope + '&ids=1,5',
      scope + '&ids=3', scope + '&ids=999', full + '&period=2021-01-01', full + '&status=0', '?supplier_id=0&ids=1,2']) {
      expect(await read(path + candidate)).toMatchObject({ status: 400, msg: '流水集合与账单分组不一致，请刷新', data: null });
    }
    expect(await read(download + full + '&page=1')).toMatchObject({ status: 400, data: null });
    expect(await read(download + full + '&keyword=AA')).toMatchObject({ status: 400, data: null });
    expect(await read(screen + 'details' + full + period)).toMatchObject({ status: 400, data: null });
  });

  it('round-trips the 500-ID boundary and rejects a stale group after one more row without truncating modern reads', async () => {
    await f.exec('INSERT INTO supplier_flowing_water(id, supplier_id, add_time) SELECT 1000+n,3,' + first + ' FROM generate_series(1,500) n');
    const ids = Array.from({ length: 500 }, (_, i) => 1500 - i).join(',');
    const query = '?supplier_id=3', all = query + '&ids=' + encodeURIComponent(ids);
    expect(await read(groups + query)).toMatchObject({ status: 200, data: { count: 1, list: [{ ids }] } });
    expect(await read(details + all)).toMatchObject({ status: 200, data: { count: 500 } });
    await f.db.insert(supplierFlowingWater).values({ id: 1501, supplierId: 3, addTime: first });
    expect(await read(groups + query)).toMatchObject({ status: 400, data: null });
    expect(await read(details + all)).toMatchObject({ status: 400, msg: '流水集合与账单分组不一致，请刷新', data: null });
    expect(await read(download + all + ',1501')).toMatchObject({ status: 400, data: null });
    expect(await read(screen + 'details' + query + period)).toMatchObject({ status: 200, data: { count: 501 } });
  });
});
