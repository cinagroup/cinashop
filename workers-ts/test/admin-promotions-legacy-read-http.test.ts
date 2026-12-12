import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { storeBrand, storeCouponIssue, storeOrder, storeOrderCartInfo, storeOrderPromotions, storeProduct,
  storeProductAttrValue, storeProductCategory, storeProductLabel, storeProductRelation, storePromotions,
  storePromotionsAuxiliary, systemLog, systemMenus, userLabel } from '@/models/schema';
import { promotionReadAdmission } from '@/services/admin/AdminLegacyPromotionPermission';
import { AdminPermissionService, hasAdminPermission, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const base = '/adminapi/marketing/promotions/';
const domains = [
  { type: 1, key: 'time_discount', modern: 'time-discounts', filter: '' },
  { type: 2, key: 'nth_discount', modern: 'nth-discounts', filter: '&n_piece_n_discount=1' },
  { type: 3, key: 'full_discount', modern: 'full-discounts', filter: '&threshold_type=1' },
  { type: 4, key: 'full_gift', modern: 'full-gifts', filter: '&threshold_type=1' },
];
const numeric = '8901,8902,8903', mixed = 'time_discount.manage,full_gift.view';
const unrelated = 'activity.manage,activity_frame.manage,activity_background.manage';

describe('historic promotion catalog with per-type authorization', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  const snapshot = async () => ({
    roots: await f.db.select().from(storePromotions).orderBy(storePromotions.id),
    links: await f.db.select().from(storePromotionsAuxiliary),
    ledger: await f.db.select().from(storeOrderPromotions).orderBy(storeOrderPromotions.id),
    logs: await f.db.select().from(systemLog),
  });
  let before: Awaited<ReturnType<typeof snapshot>>;
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('Unexpected network request'));
    f = await adminLegacyHttp([storePromotions, storePromotionsAuxiliary, storeCouponIssue, storeProduct,
      storeProductAttrValue, storeProductCategory, storeProductRelation, storeProductLabel, storeBrand, userLabel,
      storeOrder, storeOrderCartInfo, storeOrderPromotions, systemLog],
    [mixed, numeric, unrelated, '1395', promotionReadAdmission, ...domains.flatMap(({ key }) => [key + '.view', key + '.manage'])]);
    session.mockReturnValue(f.session);
    await f.db.insert(systemMenus).values([
      { id: 8901, authType: 2, apiUrl: base + 'list/<type>', methods: 'GET' },
      { id: 8902, authType: 2, apiUrl: 'marketing/promotions/info/<id>', methods: 'GET' },
      { id: 8903, authType: 2, apiUrl: base + 'list/1', methods: 'GET' },
      { id: 1395, type: 1, authType: 1, access: 1, menuPath: '/admin/marketing/discount/give', uniqueAuth: 'marketing-discount-give' },
    ]);
    await f.db.insert(storeProduct).values({ id: 7, storeName: '已审核商品', isShow: 1, isVerify: 1, stock: 10 });
    await f.db.insert(storeProductAttrValue).values({ productId: 7, unique: 'sku00007', stock: 10, type: 0 });
    const now = Math.floor(Date.now() / 1000);
    for (const { type, key } of domains) {
      const id = 100 + type, root = { promotionsType: type, name: '本地-' + key, productPartakeType: 1,
        startTime: now - 3600, stopTime: now + 3600, threshold: '2.00', discount: '50.00', discountType: 2,
        thresholdType: type === 2 ? 2 : 1, giveIntegral: type === 4 ? 5 : 0 };
      await f.db.insert(storePromotions).values([
        { ...root, id }, { ...root, id: id + 10, status: 0 }, { ...root, id: id + 20, isDel: 1 },
        { ...root, id: id + 30, pid: 999 }, { ...root, id: id + 40, type: 2, storeId: 1 },
      ]);
      for (const paid of [0, 1]) {
        const oid = 10 * id + paid, orderId = 'order-' + oid;
        await f.db.insert(storeOrder).values({ id: oid, orderId, unique: orderId, uid: 21, paid, payPrice: '15.00' });
        if (type === 4) await f.db.insert(storeOrderCartInfo).values({ oid, uid: 21, unique: orderId, promotionsId: String(id) });
        else await f.db.insert(storeOrderPromotions).values({ oid, uid: 21, promotionsId: id, promotionsPrice: '1.50' });
      }
    }
    await f.db.insert(storePromotions).values({ id: 105, promotionsType: 5, name: '独立边框' });
    before = await snapshot();
  }, 30_000);
  beforeEach(() => { session.mockClear(); f.session.close.mockClear(); });
  afterEach(async () => {
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
    expect(await snapshot()).toEqual(before);
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });
  async function read(path: string, role: string | null, headers?: Record<string, string>) {
    const response = await f.request(path, role, 'GET', undefined, headers);
    expect(response.status, path).toBe(200);
    expect(response.headers.get('Cache-Control'), path).toContain('private, no-store');
    const result = await response.json<{ status: number; data: unknown }>();
    if (result.status !== 200) expect(result.data).toBeNull();
    return result;
  }

  it('admits only domain readers, ignoring the synthetic admission string and historic API-menu numbers', async () => {
    const service = new AdminPermissionService(f.session.container);
    for (const role of [numeric, promotionReadAdmission]) expect(await service.resolveRulePermissionKeys(role)).toEqual([]);
    expect(hasAdminPermission(new Set([promotionReadAdmission]), promotionReadAdmission)).toBe(false);
    expect(await service.resolveRulePermissionKeys('1395')).toEqual(['full_gift.view']);
    for (const suffix of ['list/1', 'info/101']) {
      for (const actor of [null, 'customer', unrelated, numeric, promotionReadAdmission]) {
        const status = actor === null ? ApiErrorCode.ERR_LOGIN : actor === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
        expect((await read(base + suffix, actor)).status).toBe(status);
      }
      expect((await f.request('/api/admin/marketing/promotions/' + suffix, mixed)).status).toBe(404);
      expect((await (await f.request(base + suffix, mixed, 'POST')).json())).toMatchObject({ status: 501 });
    }
    expect(session).not.toHaveBeenCalled();
    expect((await read(base + 'list/4', '1395')).status).toBe(200);
    expect((await read(base + 'list/1', '1395')).status).toBe(ApiErrorCode.ERR_AUTH);
  });

  it('enforces canonical IDs, known types, valid encoding, unique fields, absent GET bodies and per-domain query filters', async () => {
    for (const path of ['list/0', 'list/01', 'list/%31', 'list/5', 'list/6', 'list/:type', 'list/1?name=%E0%80',
      'list/1?name=%zz', 'list/1?name=a&%6eame=b', 'list/1?name=%00', 'list/1?page=01', 'list/1?limit=51',
      'list/1?threshold_type=1', 'list/4?n_piece_n_discount=1', 'list/1?type=4', 'list/1?uid=7',
      'info/:id', 'info/%31', 'info/0', 'info/2147483648', 'info/101?type=1'])
      expect((await read(base + path, mixed)).status, path).toBe(400);
    for (const suffix of ['list/1', 'info/101']) {
      expect((await read(base + suffix, mixed, { 'content-length': '1' })).status).toBe(400);
      expect((await read(base + suffix, mixed, { 'transfer-encoding': 'chunked' })).status).toBe(400);
    }
  });

  it.each(domains)('routes $key to its own catalog and detail snapshot without revealing unauthorized IDs', async ({ type, key, modern, filter }) => {
    const view = key + '.view', manager = key + '.manage', id = 100 + type;
    const current = '/adminapi/marketing/' + modern, list = base + 'list/' + type, info = base + 'info/' + id;
    const query = '?page=1&limit=5&name=' + encodeURIComponent('本地-') + '&status=1' + filter;
    expect(requiredAdminPermission('GET', list)).toBe(view);
    expect(requiredAdminPermission('HEAD', list)).toBe(view);
    expect(requiredAdminPermission('POST', list)).toBeNull();
    const expected = { id, promotions_type: type, product_count: 1, sum_order: 1, sum_user: 1,
      sum_pay_price: '15.00', revision: expect.stringMatching(/^[a-f0-9]{64}$/u),
      ...(type !== 4 ? { sum_promotions_price: '1.50' } : {}) };
    const result = await read(list + query, view);
    expect(result).toMatchObject({ status: 200, data: { list: [expected], count: 1, page: 1, limit: 5 } });
    expect(result).toEqual(await read(current + query, view));
    const detail = await read(info, manager);
    expect(detail).toMatchObject({ status: 200, data: { info: expected } });
    expect(detail).toEqual(await read(current + '/' + id, manager));
    for (const path of [list, info]) {
      const head = await f.request(path, manager, 'HEAD');
      expect(head.status).toBe(200); expect(head.headers.get('Cache-Control')).toBe('private, no-store');
      expect(await head.text()).toBe('');
    }
    const missing = await read(base + 'info/999', view);
    expect(missing).toMatchObject({ status: 404, data: null });
    for (const excluded of [id + 20, id + 30, id + 40, 105]) expect(await read(base + 'info/' + excluded, view)).toEqual(missing);
    for (const other of domains.filter(value => value.type !== type)) {
      expect((await read(list, other.key + '.manage')).status).toBe(ApiErrorCode.ERR_AUTH);
      expect(await read(info, other.key + '.view')).toEqual(missing);
    }
    expect((await read(info, mixed)).status).toBe(type === 1 || type === 4 ? 200 : 404);
  }, 20_000);
});
