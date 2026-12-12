import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { legacyCategory, storeOrder, storeOrderCartInfo, systemLog, systemMenus } from '@/models/schema';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';
import { integralBatchFixture, integralBatchKey, integralBatchTables } from './helpers/integralBatchFixture';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const base = '/adminapi/marketing/integral', category = '/category';
const categoryWriter = 'integral_category.manage', batch = 'integral_batch.manage', orders = 'order.view';
const generic = 'activity.manage,category.manage,integral_log.view';
const value = { name: '中档', integral_min: 11, integral_max: 20, sort: 2, is_show: 0 };

describe('separate integral order, category and batch authorities', () => {
  let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
  let graph: Awaited<ReturnType<typeof integralBatchFixture>>;
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('No external I/O'));
    f = await adminLegacyHttp([...integralBatchTables, legacyCategory, storeOrder, storeOrderCartInfo],
      [orders, generic, categoryWriter, 'integral_category.view', batch, 'integral_batch.view', '935', '936'], integralBatchKey);
    session.mockReturnValue(f.session);
    graph = await integralBatchFixture(false, async () => f);
    await f.db.insert(systemMenus).values([
      { id: 935, authType: 2, methods: 'POST', apiUrl: 'marketing/integral/batch' },
      { id: 936, authType: 2, methods: 'POST', apiUrl: 'marketing/integral/category' },
    ]);
    await f.db.insert(legacyCategory).values([
      { id: 100, group: 5, integralMin: 0, integralMax: 10, name: '低档' },
      { id: 101, group: 1, integralMin: 0, integralMax: 50, name: '其他域' },
    ]);
    await f.db.insert(storeOrder).values([
      { id: 1, type: 4, uid: 11, orderId: 'legacy-a', paid: 1, status: 4, addTime: 10 },
      { id: 2, type: 4, uid: 12, orderId: 'legacy-b', paid: 0, status: 0, addTime: 20 },
      { id: 3, type: 4, uid: 11, orderId: 'legacy-c', paid: 1, status: 1, isSystemDel: 1 },
      { id: 4, type: 0, uid: 11, orderId: 'legacy-d', paid: 1, status: 0 },
    ]);
    await f.db.insert(storeOrderCartInfo).values({ id: 1, oid: 1, uid: 11, cartInfo: '{"title":"积分商品"}' });
  }, 30000);
  beforeEach(() => { session.mockClear(); f.session.close.mockClear(); });
  afterEach(() => {
    expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
    expect(fetch).not.toHaveBeenCalled();
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); }, 30000);
  async function call(path: string, role: string | null, method = 'GET', body?: unknown) {
    const response = await f.request(base + path, role, method, JSON.stringify(body));
    expect(response.headers.get('cache-control'), path).toContain('no-store');
    return response.json() as Promise<{ status: number; data: { revision: string; id: number } }>;
  }

  it('excludes other order types and system deletions from the list and global chart', async () => {
    const page = await call('/order/list?uid=11&order_id=legacy-a&paid=1&status=4', orders);
    expect(page).toMatchObject({ status: 200, data: { count: 1, list: [
      { id: 1, status_name: '待收货', cartInfo: [{ cartInfo: { title: '积分商品' } }] }] } });
    expect(await call('/order/list?page=1&limit=1', orders)).toMatchObject({ data: { count: 2, list: [{ id: 2 }] } });
    const chart = await call('/order/chart', orders);
    expect(chart).toMatchObject({ status: 200, data: { statusAll: '2', unpaid: '1', partshipped: '1', untake: '0' } });
    expect(await (await f.request('/adminapi/integral/order/chart', orders)).json()).toEqual(chart);
    for (const query of ['uid=0', 'paid=2', 'type=0', 'limit=101', 'status=0&status=1', 'page=1e2'])
      expect(await call('/order/list?' + query, orders)).toMatchObject({ status: 400 });
    expect(await call('/order/chart?paid=1', orders)).toMatchObject({ status: 400 });
  });

  it('denies adjacent grants and opaque numeric menus before the Admin session', async () => {
    for (const role of [generic, '936', 'integral_category.view', 'integral_batch.view']) {
      for (const [path, method] of [[category, 'POST'], [category+'/100','POST'], [category+'/100','DELETE'],
        [category+'/set_show/100/0','PUT'], ['/order/list','GET'], ['/order/chart','GET'], ['/batch','POST']])
        expect(await call(path, role, method)).toMatchObject({ status: ApiErrorCode.ERR_AUTH });
    }
    expect(session).not.toHaveBeenCalled();
  });

  it('requires a revision, prohibits range overlap and path overrides, and replays each journal entry once', async () => {
    const input = { ...value, request_id: crypto.randomUUID() };
    const created = await call(category, categoryWriter, 'POST', input);
    expect(created.status).toBe(200);
    expect(await call(category, categoryWriter, 'POST', input)).toEqual(created);
    expect(await call(category, categoryWriter, 'POST', { ...input, name: '冲突' })).toMatchObject({ status: 400 });
    const path = category + '/' + created.data.id;
    const read = async () => (await call(path, categoryWriter)).data;
    const original = await read();
    const update = { ...value, name: '中等', revision: original.revision, request_id: crypto.randomUUID() };
    expect(await call(path, categoryWriter, 'POST', { ...update, integral_min: 10 })).toMatchObject({ status: 400 });
    expect(await call(path, categoryWriter, 'POST', update)).toMatchObject({ status: 200 });
    const show = category + '/set_show/' + created.data.id + '/1';
    const change = { request_id: crypto.randomUUID(), revision: (await read()).revision };
    for (const bad of [show.replace('/1','/%31'), show + '?is_show=0', show.slice(0,-1) + '2'])
      expect(await call(bad, categoryWriter, 'PUT', change)).toMatchObject({ status: 400 });
    expect(await call(show, categoryWriter, 'PUT', { ...change, is_show: 0 })).toMatchObject({ status: 400 });
    expect(await call(show, categoryWriter, 'PUT', change)).toMatchObject({ status: 200 });
    expect(await read()).toMatchObject({ is_show: 1, name: '中等' });
    const stale = { ...change, request_id: crypto.randomUUID() };
    expect(await call(path, categoryWriter, 'DELETE', stale)).toMatchObject({ status: 400 });
    expect(await call(category + '/101', categoryWriter, 'DELETE', stale)).toMatchObject({ status: 404 });
    const remove = { ...stale, revision: (await read()).revision };
    expect(await call(path, categoryWriter, 'DELETE', remove)).toMatchObject({ status: 200 });
    expect(await call(path, categoryWriter, 'DELETE', remove)).toMatchObject({ status: 200 });
    expect(await call(path, categoryWriter)).toMatchObject({ status: 404 });
    expect((await f.db.select().from(systemLog)).filter(row => row.type === 'integral_category')).toHaveLength(4);
  });

  it('clones real type-4 SKU graphs under exact numeric batch authority and rejects another actor’s replay', async () => {
    const input = await graph.input(), before = await graph.snapshot();
    const invalid = structuredClone(input);
    invalid.products[1].skus[0].quota = 9999;
    expect(await call('/batch', '935', 'POST', invalid)).toMatchObject({ status: 400 });
    expect(await graph.snapshot()).toEqual(before);
    const receipt = await call('/batch', '935', 'POST', input);
    expect(receipt).toMatchObject({ status: 200, data: { count: 2, request_id: input.request_id } });
    expect(await call('/batch', '935', 'POST', input)).toEqual(receipt);
    expect((await call('/batch', batch, 'POST', input)).status).not.toBe(200);
    const after = await graph.snapshot();
    expect(after.products).toEqual(before.products);
    expect(after.integrals).toHaveLength(2);
    expect(after.skus.filter(row => row.type === 4)).toHaveLength(3);
  });
});
