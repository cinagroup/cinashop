import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { storeBargain, storeOrder, storeSeckill, systemMenus, systemRole } from '@/models/schema';
import { AdminLegacyCatalogExportService } from '@/services/admin/AdminLegacyCatalogExportService';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { integralOrderStatusName } from '@/services/activity/StoreIntegralOrderService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const actions = [
  ['/adminapi/export/storeSeckill', 'seckill_export.view', 'activity'],
  ['/adminapi/export/storeBargain', 'bargain_export.view', 'activity'],
  ['/adminapi/export/storeIntegralOrder', 'integral_order_export.view', 'order'],
] as const;
const [[seckill, flash], [bargain, cut], [orders, points]] = actions;
const adjacent = 'order.manage,activity.manage,seckill_activity.manage,bargain_statistics.view,integral_log.export,combination_export.view';
const numeric = '1920951,1920952,1920953', all = [flash, cut, points].join(',');
const start = Date.parse('2026-08-31T16:03:31Z') / 1000;
const title = '\u200b \t=SUM(1,2)"秒杀"\n续行%_';
type Page = { header: string[]; filekey: string[]; export: Record<string, string>[]; snapshot: string; csv_bytes: number };

function bytes(...pages: Page[]) {
  const { header, filekey } = pages[0];
  const data = [header, ...pages.flatMap(p => p.export.map(row => filekey.map(key => row[key])))];
  const csv = '\ufeff' + data.map(row => row.map(cell => '"' + cell.replaceAll('"', '""') + '"').join(',') + '\r\n').join('');
  return new TextEncoder().encode(csv).length;
}

describe('legacy catalog and points-order export manifests', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('External request forbidden'));
    f = await adminLegacyHttp([storeBargain, storeSeckill, storeOrder], [flash, cut, points, adjacent, numeric, all]);
    session.mockReturnValue(f.session);
    await f.db.insert(systemMenus).values(actions.map(([apiUrl, uniqueAuth], i) =>
      ({ id: 1920951 + i, authType: 2, methods: 'GET', apiUrl, uniqueAuth })));
    await f.db.insert(storeSeckill).values([
      { id: 51, storeName: title, price: '3.04', otPrice: '1234.50', stock: 8, sales: 7, sort: 5, isShow: 0,
        customForm: 'private-form', description: 'private-body', startTime: new Date(start * 1000), stopTime: new Date((start + 3600) * 1000) },
      { id: 52, storeName: 'Plain', status: 0 }, { id: 53, storeName: 'PlainB' },
      { id: 54, storeName: 'private-deleted', isDel: 1, sort: 9 },
    ]);
    await f.db.insert(storeBargain).values([
      { id: 61, storeName: 'Src%_', title: ' +砍价', price: '90.01', minPrice: '6.99', stock: 17, sales: 3, sort: 7 },
      { id: 62, storeName: 'Fallback', title: '', status: 0 },
      { id: 63, storeName: 'SrcAA', title: '@name%_', sort: 7 },
      { id: 64, storeName: 'private-deleted', isDel: 1, sort: 90 },
    ]);
    const order = { type: 4, uid: 31, paid: 1, addTime: start, payIntegral: 71, useIntegral: '0.00', payPrice: '99.01',
      totalNum: 3, realName: 'private-buyer', userPhone: 'private-phone', userAddress: 'private-address', virtualInfo: 'private-key',
      tradeNo: 'private-trade', verifyCode: '900000000007', mark: 'private-note' };
    await f.db.insert(storeOrder).values([
      { ...order, id: 71, orderId: 'a', paid: 0, status: 0 }, { ...order, id: 72, orderId: 'b', uid: 32, status: 4 },
      { ...order, id: 73, orderId: '-x', status: -2, isDel: 1, addTime: start + 60 },
      { ...order, id: 74, orderId: 'private-hidden', isSystemDel: 1 }, { ...order, id: 75, orderId: 'private-ordinary', type: 0 },
    ]);
  }, 30_000);
  beforeEach(() => { session.mockClear(); f.session.close.mockClear(); });
  afterEach(() => {
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

  async function get(url: string, role: string | null) {
    const response = await f.request(url, role);
    expect(response.status, url).toBe(200);
    expect(response.headers.get('cache-control')).toContain('private, no-store');
    const value = await response.json() as { status: number; msg: string; data: Page };
    expect(JSON.stringify(value)).not.toMatch(/private-|900000000007|verify_code|user_phone|virtual_info|user_address|custom_form/);
    return value;
  }

  it.each(actions)('isolates %s from page grants, other exports and numeric API menus', async (path, role, group) => {
    const permissions = new AdminPermissionService(f.session.container);
    expect(permissions.permissionTree().find(node => node.key === group)?.children).toContainEqual(expect.objectContaining({ key: role }));
    expect(await permissions.resolveRulePermissionKeys(numeric)).toEqual([]);
    expect(await permissions.resolveRulePermissionKeys(role)).toEqual([role]);
    for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, path)).toBe(role);
    for (const method of ['POST', 'PUT', 'DELETE']) expect(requiredAdminPermission(method, path)).toBeNull();
    for (const denied of [null, 'customer', adjacent, numeric, ...actions.filter(row => row[1] !== role).map(row => row[1])])
      expect(await get(path, denied)).toMatchObject({ status: denied === null ? ApiErrorCode.ERR_LOGIN
        : denied === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH, data: null });
    expect((await f.request(path.replace('/adminapi/', '/api/admin/'), role)).status).toBe(404);
    expect(session).not.toHaveBeenCalled();
    const response = await f.request(path, role, 'HEAD');
    expect(response.headers.get('cache-control')).toContain('private, no-store');
    expect(await response.text()).toBe('');
    expect(session).toHaveBeenCalledTimes(1);
  });

  it('exports seckill items, not parents, with literal filters, quoted formulas and exact whole-file bytes', async () => {
    const first = await get(seckill + '?limit=2', flash);
    expect(first).toMatchObject({ status: 200, data: {
      filename: '秒杀商品导出', count: 3, page: 1, limit: 2, timezone: 'Asia/Shanghai', has_more: true,
      max_rows: 100000, max_bytes: 16777216, snapshot: expect.stringMatching(/^[a-f0-9]{64}$/),
      filekey: ['id','title','ot_price','price','stock','sales','status','start_time','stop_time'],
      export: [{ id: '51', title: "'" + title, ot_price: '1234.50', price: '3.04', stock: '8', sales: '7', status: '启用',
        start_time: '2026-09-01 00:03:31', stop_time: '2026-09-01 01:03:31' }, { id: '53', start_time: '', stop_time: '' }],
    } });
    const second = await get(seckill + '?page=2&limit=2&snapshot=' + first.data.snapshot, flash);
    expect(second).toMatchObject({ status: 200, data: { count: 3, has_more: false, snapshot: first.data.snapshot,
      csv_bytes: first.data.csv_bytes, export: [{ id: '52', status: '停用' }] } });
    expect(bytes(first.data, second.data)).toBe(first.data.csv_bytes);
    expect(await get(seckill + '?keyword=%25_&status=1', flash)).toMatchObject({ data: { count: 1, export: [{ id: '51' }] } });
    expect(await get(seckill + '?keyword=plain&status=0', flash)).toMatchObject({ data: { count: 1, export: [{ id: '52' }] } });
  });

  it('matches both bargain names, falls back to the catalog name and preserves the two activity prices', async () => {
    const result = await get(bargain + '?keyword=%25_', cut);
    expect(result).toMatchObject({ status: 200, data: { filename: '砍价商品导出', count: 2,
      export: [{ id: '63', title: "'@name%_" }, { id: '61', title: "' +砍价", price: '90.01', min_price: '6.99', stock: '17', sales: '3' }] } });
    expect(bytes(result.data)).toBe(result.data.csv_bytes);
    expect(await get(bargain + '?status=0', cut)).toMatchObject({ data: { count: 1, export: [{ id: '62', title: 'Fallback' }] } });
    const empty = await get(bargain + '?keyword=missing', cut);
    expect(empty).toMatchObject({ status: 200, data: { count: 0, has_more: false, export: [] } });
    expect(bytes(empty.data)).toBe(empty.data.csv_bytes);
  });

  it('exports only live integral type orders and no cart, delivery or buyer data', async () => {
    const result = await get(orders, points);
    expect(result).toMatchObject({ status: 200, data: { count: 3, filename: '积分订单导出', limit: 1000,
      filekey: ['id','order_id','total_num','pay_integral','pay_price','paid','status_name','add_time'],
      export: [{ id: '73', order_id: "'-x", paid: '已支付', status_name: integralOrderStatusName({ paid: 1, status: -2 }) },
        { id: '72', total_num: '3', pay_integral: '71', pay_price: '99.01', status_name: '待收货', add_time: '2026-09-01 00:03:31' },
        { id: '71', paid: '未支付', status_name: '待付款' }],
    } });
    expect(bytes(result.data)).toBe(result.data.csv_bytes);
    for (const [filter, id] of [['uid=31&status=0&paid=0', '71'], ['order_id=b&paid=1', '72'], ['status=-2', '73']])
      expect(await get(orders + '?' + filter, points)).toMatchObject({ data: { count: 1, export: [{ id }] } });
    expect(await get(orders + '?uid=31&order_id=b', points)).toMatchObject({ data: { count: 0 } });
  });

  it('binds snapshots to actor, route, filter, page size and all rows including unrequested pages', async () => {
    const first = await get(seckill + '?limit=1', flash);
    const token = first.data.snapshot, next = '?limit=1&page=2&snapshot=' + token;
    for (const suffix of [next + '&status=1', '?limit=2&page=2&snapshot=' + token, '?limit=1&page=4&snapshot=' + token])
      expect(await get(seckill + suffix, flash)).toMatchObject({ status: 400, data: null });
    expect(await get(seckill + next, all)).toMatchObject({ status: 400, data: null });
    expect(await get(bargain + next, cut)).toMatchObject({ status: 400, data: null });
    try {
      await f.db.update(storeSeckill).set({ stock: 990 }).where(eq(storeSeckill.id, 52));
      expect(await get(seckill + next, flash)).toMatchObject({ status: 400, data: null });
    } finally { await f.db.update(storeSeckill).set({ stock: 0 }).where(eq(storeSeckill.id, 52)); }
  });

  it('denies unknown, duplicate, cross-domain and malformed filters before returning any manifest', async () => {
    for (const [path, role] of actions) {
      const extra = role === points ? ['uid=0', 'uid=2147483648', 'paid=2', 'status=5', 'keyword=a', 'order_id=%20A']
        : ['status=2', 'phase=active', 'uid=1', 'keyword=' + 'a'.repeat(101)];
      for (const bad of [...extra, 'limit=0', 'limit=1001', 'page=01', 'page=2', 'snapshot=abc',
        'page=101&snapshot=' + 'a'.repeat(64), 'status=1&%73tatus=0', 'status=%ff'])
        expect(await get(path + '?' + bad, role)).toMatchObject({ status: 400, data: null });
    }
  });

  it('rechecks export capability after HTTP authentication and does not leak database diagnostics', async () => {
    const action = AdminLegacyCatalogExportService.prototype.manifest;
    const revoked = vi.spyOn(AdminLegacyCatalogExportService.prototype, 'manifest').mockImplementationOnce(async function (
      this: AdminLegacyCatalogExportService, ...args: Parameters<typeof action>
    ) {
      await f.db.update(systemRole).set({ rules: adjacent }).where(eq(systemRole.id, 8100));
      return action.apply(this, args);
    });
    try { expect(await get(seckill, flash)).toMatchObject({ status: ApiErrorCode.ERR_AUTH, data: null }); }
    finally {
      revoked.mockRestore();
      await f.db.update(systemRole).set({ rules: flash }).where(eq(systemRole.id, 8100));
    }
    await f.exec('ALTER TABLE store_bargain RENAME TO unavailable_bargain');
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    try { expect(await get(bargain, cut)).toEqual({ status: 500, msg: '系统繁忙,请稍后再试', data: null }); }
    finally {
      quiet.mockRestore();
      await f.exec('ALTER TABLE unavailable_bargain RENAME TO store_bargain');
    }
  });

  it('rejects an invalid amount on a later page without exporting the first page', async () => {
    await f.exec("UPDATE store_seckill SET price='NaN' WHERE id=52");
    try { expect(await get(seckill + '?limit=1', flash)).toMatchObject({ status: 400, data: null }); }
    finally { await f.exec('UPDATE store_seckill SET price=0 WHERE id=52'); }
  });

  it('rejects over 100000 matching rows and files over 16 MiB even for a one-row page', async () => {
    await f.exec("INSERT INTO store_seckill (id,store_name) SELECT 1000+n, repeat('界',256) FROM generate_series(1,22000) n");
    try {
      expect(await get(seckill + '?limit=1', flash)).toMatchObject({ status: 400, msg: expect.stringContaining('16MiB'), data: null });
      await f.exec("INSERT INTO store_seckill (id,store_name) SELECT 23000+n, 'item' FROM generate_series(1,78001) n");
      expect(await get(seckill + '?limit=1', flash)).toMatchObject({ status: 400, msg: expect.stringContaining('100000行'), data: null });
    } finally { await f.exec('DELETE FROM store_seckill WHERE id>1000'); }
  }, 40_000);
});
