import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { storeDiscounts, storeDiscountsProducts, storeProduct, storeProductAttr, storeProductAttrResult,
  storeProductAttrValue, systemMenus, userLabel } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const base = '/adminapi/marketing/discounts/';
const manager = 'activity.manage', reader = 'activity.view', foreign = 'time_discount.manage,integral_category.manage';
const numeric = '8801,8802';
const payload = {
  title: '组合', image: '/static/package.png', type: 1, is_limit: 1, limit_num: 35, link_ids: [{ id: 20 }],
  is_time: 0, time: [], sort: 50, free_shipping: 1, status: 1, is_support_refund: 0,
  products: [
    { product_id: 10, type: 1, skus: [{ base_unique: 'BASE0010', price: '7.25' }] },
    { product_id: 11, type: 0, attr: [{ unique: 'BASE0011', price: '0' }] },
  ],
};

describe('historic Admin package operations with local product and SKU snapshots', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  const snapshot = async () => ({
    packages: await f.db.select().from(storeDiscounts).orderBy(storeDiscounts.id),
    entries: await f.db.select().from(storeDiscountsProducts).orderBy(storeDiscountsProducts.id),
    skus: await f.db.select().from(storeProductAttrValue).orderBy(storeProductAttrValue.id),
    attrs: await f.db.select().from(storeProductAttr).orderBy(storeProductAttr.id),
    results: await f.db.select().from(storeProductAttrResult).orderBy(storeProductAttrResult.productId),
  });
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('Unexpected network request'));
    f = await adminLegacyHttp([storeDiscounts, storeDiscountsProducts, storeProduct,
      storeProductAttr, storeProductAttrResult, storeProductAttrValue, userLabel], [manager, reader, foreign, numeric]);
    session.mockReturnValue(f.session);
    await f.db.insert(systemMenus).values([
      { id: 8801, apiUrl: base + 'save', methods: 'POST', authType: 2 },
      { id: 8802, apiUrl: 'marketing/discounts/del/<id>', methods: 'DELETE', authType: 2 },
    ]);
    await f.db.insert(userLabel).values({ id: 20, name: '标签' });
    for (const id of [10, 11, 12]) {
      await f.db.insert(storeProduct).values({ id, storeName: '商品' + id, isShow: id === 12 ? 0 : 1, stock: 10, tempId: 0 });
      await f.db.insert(storeProductAttr).values({ productId: id, attrName: '颜色', attrValues: '蓝' });
      await f.db.insert(storeProductAttrValue).values({
        productId: id, unique: 'BASE00' + id, suk: '蓝', stock: 10, sumStock: 10, price: '14.99',
      });
    }
  }, 30_000);
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });
  beforeEach(() => { session.mockClear(); f.session.close.mockClear(); });
  afterEach(() => {
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
  });

  async function call(suffix: string, role: string | null, method: string, data?: unknown, extra?: Record<string, string>) {
    const response = await f.request(base + suffix, role, method, typeof data === 'string' ? data : JSON.stringify(data), extra);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(response.status).toBe(200);
    const result = await response.json<{ status: number; data: { id: number } }>();
    if (result.status !== 200) expect(result.data).toBeNull();
    return result;
  }
  const save = (data: unknown) => call('save', manager, 'POST', data);

  it('rejects numeric old menus, wrong roles and noncanonical paths before opening an Admin session', async () => {
    const before = await snapshot();
    for (const [method, path] of [['POST', 'save'], ['DELETE', 'del/1']]) {
      expect(requiredAdminPermission(method, base + path)).toBe(manager);
      for (const unsupported of ['GET', 'HEAD', 'PUT', 'PATCH']) expect(requiredAdminPermission(unsupported, base + path)).toBeNull();
      for (const actor of [null, 'customer', reader, foreign, numeric]) {
        const status = actor === null ? ApiErrorCode.ERR_LOGIN : actor === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
        expect((await call(path, actor, method, method === 'POST' ? payload : undefined)).status).toBe(status);
      }
      expect((await f.request('/api/admin/marketing/discounts/' + path, manager, method)).status).toBe(404);
      expect((await call(path + '?uid=2', manager, method, payload)).status).toBe(400);
    }
    for (const id of ['0', '01', '%31', '-1', '2147483648']) expect((await call('del/' + id, manager, 'DELETE')).status).toBe(400);
    expect(await (await f.request(base + 'set_status/1/0', manager)).json()).toMatchObject({ status: 501 });
    expect(session).not.toHaveBeenCalled();
    expect(await snapshot()).toEqual(before);
  });

  it('validates package identities, nested aliases, active products, SKU ownership and bounded UTF-8 JSON', async () => {
    const before = await snapshot(), [first, second] = payload.products;
    for (const patch of [{ id: true }, { id: '01' }, { store_id: 1 }, { type: [] }, { image: 'javascript:alert(1)' },
      { link_ids: [true] }, { link_ids: [21] }, { is_time: 1, time: ['2026-02-30', '2026-12-01'] },
      { is_time: 1, time: ['2038-01-18', '2038-01-19'] }, { time: 'bad' },
      { products: [first] }, { products: [first, first] }, { products: [{ ...first, id: 11 }, second] },
      { products: [{ ...first, product_id: [10] }, second] }, { products: [{ ...first, attr: first.skus }, second] },
      { products: [{ ...first, skus: [{ base_unique: 'BASE0010', unique: 'BASE0011', price: '1' }] }, second] },
      { products: [{ ...first, skus: [{ base_unique: 'BASE0011', price: '1' }] }, second] },
      { products: [{ ...first, type: 0 }, second] }, { products: [first, { ...second, product_id: 12 }] }])
      expect((await save({ ...payload, ...patch })).status, JSON.stringify(patch)).toBe(400);
    for (const malformed of ['[]', ' '.repeat(524289), '{"ti\\u0074le":"fake",' + JSON.stringify(payload).slice(1)])
      expect((await save(malformed)).status).toBe(400);
    expect((await call('save', manager, 'POST', payload, { 'content-type': 'text/plain' })).status).toBe(400);
    expect((await call('del/10', manager, 'DELETE', {})).status).toBe(400);
    expect((await save({ ...payload, id: 999 })).status).toBe(404);
    expect(await snapshot()).toEqual(before);
  });

  it('persists fixed and mix-and-match data, preserves SKU identity and rolls back partially rebuilt snapshots', async () => {
    const original = await snapshot();
    const created = await save(payload);
    expect(created).toMatchObject({ status: 200, msg: '保存成功', data: { title: payload.title, type: 1, link_id_values: [20],
      products: [{ product_id: 10, type: 1, skus: [{ base_unique: 'BASE0010', price: '7.25' }] },
        { product_id: 11, type: 0, skus: [{ base_unique: 'BASE0011', price: '0.00' }] }] } });
    const id = created.data.id, before = await snapshot();
    expect(before.skus.filter(sku => sku.type === 0)).toEqual(original.skus);
    const copied = before.skus.filter(sku => sku.type === 5);
    expect(copied.map(sku => sku.productId)).toEqual(before.entries.map(entry => entry.id));
    expect(copied).toHaveLength(2);
    expect(before.results).toHaveLength(2);
    const update = { ...payload, id, title: '固定套餐', type: 0, products: [
      { ...payload.products[0], skus: [{ base_unique: 'BASE0010', price: '3.50' }] }, payload.products[1],
    ] };
    await f.exec("CREATE FUNCTION fail_sku() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'failure-marker'; END; $$");
    await f.exec('CREATE TRIGGER reject_snapshot AFTER INSERT ON store_product_attr_result FOR EACH ROW EXECUTE FUNCTION fail_sku()');
    try {
      expect(await save(update)).toEqual({ status: 500, msg: '系统繁忙,请稍后再试', data: null });
      expect(await snapshot()).toEqual(before);
    } finally { await f.exec('DROP TRIGGER reject_snapshot ON store_product_attr_result'); }
    const updated = await save(update);
    expect(updated).toMatchObject({ status: 200, data: { id, title: update.title, type: 0, products: [
      { product_id: 10, type: 0, skus: [{ activity_unique: copied[0].unique, price: '3.50' }] },
      { product_id: 11, type: 0, skus: [{ activity_unique: copied[1].unique }] },
    ] } });
    expect((await call('info/' + id, reader, 'GET')).data).toEqual(updated.data);
    const saved = await snapshot();
    expect(await call('del/' + id, manager, 'DELETE')).toEqual({ status: 200, msg: '删除成功', data: { id } });
    expect((await call('del/' + id, manager, 'DELETE')).status).toBe(404);
    expect((await save(update)).status).toBe(404);
    expect((await call('info/' + id, reader, 'GET')).status).toBe(404);
    expect(await snapshot()).toEqual({ ...saved, packages: [{ ...saved.packages[0], isDel: 1 }] });
  });
});
