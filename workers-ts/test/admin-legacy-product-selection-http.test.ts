import { asc } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { legacyCategory, storeCart, storeProduct, storeProductAttrValue, storeProductRelation, systemLog, systemMenus, userLabel } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const base = '/adminapi/product/', write = 'product.manage', read = 'product.view', other = 'label.manage,category.manage';
const labels = 'user_label', single = 'product/set_show/', show = 'product/product_show';
const hide = 'product/product_unshow', delivery = 'product/setDeliveryType';
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('No network'));
  f = await adminLegacyHttp([legacyCategory, userLabel, storeCart, storeProduct, storeProductRelation, storeProductAttrValue, systemLog],
    [write, read, other]);
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values([
    { id: 8890, apiUrl: base + labels, authType: 2, methods: 'GET' },
    { id: 8891, apiUrl: base + show, authType: 2, methods: 'PUT' },
  ]);
  await f.db.insert(legacyCategory).values([{ id: 8, name: '偏好' }, { id: 9, name: '他方', ownerId: 123 }]);
  await f.db.insert(userLabel).values([
    { id: 10, labelCate: 8, name: '服饰', tagId: 'never-expose' },
    { id: 11, labelCate: 8, name: '已关闭', status: 0 },
    { id: 12, labelCate: 8, name: '他方', type: 2, relationId: 123 },
    { id: 13, labelCate: 9, name: '不可见分类' }, { id: 14, labelCate: 0, name: '未分组' },
  ]);
  const product = { isVerify: 1, isShow: 0, storeName: '服饰', autoOffTime: 88 };
  await f.db.insert(storeProduct).values([{ ...product, id: 10 }, { ...product, id: 11 }, { ...product, id: 12 },
    { ...product, id: 13, isDel: 1 }, { ...product, id: 14, isVerify: 0 },
    { ...product, id: 15, type: 2, relationId: 99 }, { ...product, id: 16, pid: 12 }]);
  await f.db.insert(storeProductRelation).values([
    { id: 1, type: 1, productId: 10, relationId: 9 }, { id: 2, type: 1, productId: 11, relationId: 9 },
    { id: 3, type: 2, productId: 10, relationId: 9 },
  ]);
  await f.db.insert(storeCart).values([{ id: 1, productId: 10, status: 0 }, { id: 2, productId: 10, isPay: 1, status: 0 }]);
}, 30000);
beforeEach(() => { session.mockClear(); f.session.close.mockClear(); });
afterEach(() => {
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); }, 30000);

async function request(path: string, role: string | null, body?: unknown, method = path.startsWith(labels) ? 'GET' : 'PUT') {
  const response = await f.request(base + path, role, method, typeof body === 'string' ? body : JSON.stringify(body));
  expect(response.headers.get('cache-control')).toContain('no-store');
  return await response.json() as { status: number; msg: string; data: unknown };
}
const state = async () => ({
  products: await f.db.select().from(storeProduct).orderBy(asc(storeProduct.id)),
  carts: await f.db.select().from(storeCart).orderBy(asc(storeCart.id)),
  relations: await f.db.select().from(storeProductRelation).orderBy(asc(storeProductRelation.id)),
  logs: await f.db.select().from(systemLog).orderBy(asc(systemLog.id)),
});

it('reads only enabled platform labels, with no customer, tag or integration metadata', async () => {
  const before = await state();
  const response = await request(labels, read);
  expect(response).toMatchObject({ status: 200, data: [
    { id: 8, children: [{ id: 10, label_name: '服饰' }] }, { id: 0, children: [{ id: 14 }] },
  ] });
  expect(JSON.stringify(response)).not.toContain('never-expose');
  expect((await request(labels + '?uid=1', read)).status).toBe(400);
  expect((await request(labels, other)).status).toBe(400011);
  expect(await state()).toEqual(before);
});

it('requires a management grant and canonical product identities on all four writes', async () => {
  const permissions = new AdminPermissionService(f.session.container);
  expect(await permissions.resolveRulePermissionKeys('8890')).toEqual([read]);
  expect((await permissions.resolveRulePermissionKeys('8891')).sort()).toEqual([write, read]);
  for (const path of [single + '10/1', show, hide, delivery]) {
    expect(requiredAdminPermission('PUT', base + path)).toBe(write);
    expect(requiredAdminPermission('GET', base + path)).toBeNull();
    for (const denied of [read, other]) expect((await request(path, denied)).status).toBe(400011);
    for (const denied of [null, 'customer']) expect((await request(path, denied)).status).not.toBe(200);
    expect((await f.request('/api/admin/product/' + path, write, 'PUT')).status).toBe(404);
  }
  for (const path of ['010/1', '%31/1', '10/2', '10/1?admin=1', '2147483648/0'])
    expect((await request(single + path, write)).status).toBe(400);
  expect((await request(single + '10/1', write, { id: 11 })).status).toBe(400);
});

it('writes product, unpaid cart, category and audit atomically, and honors unchecked exclusions', async () => {
  const on = await request(single + '10/1', write);
  expect(on, on.msg).toMatchObject({ status: 200, data: { verified: true, changed: 1 } });
  const enabled = await state();
  expect(enabled.products[0]).toMatchObject({ isShow: 1, autoOffTime: 0 });
  expect(enabled.carts.map(x => x.status)).toEqual([1, 0]);
  expect(enabled.relations.map(x => x.status)).toEqual([1, 0, 0]);
  expect(enabled.logs.at(-1)).toMatchObject({ adminId: 8100, method: 'PUT', path: base + single + '10/1' });
  expect(await request(hide, write, { all: '0', ids: [10] })).toMatchObject({ status: 200, data: { changed: 1 } });
  const where = { supplier_id: '', store_id: '', brand_id: [], store_label_id: [], type: '2', cate_id: [9], store_name: '服饰', excel: 0 };
  expect(await request(show, write, { all: 1, ids: [11], where })).toMatchObject({ status: 200, data: { changed: 1 } });
  expect((await state()).products.map(row => row.isShow)).toEqual([1, 0, 0, 0, 0, 0, 0]);
  const result = await request(delivery, write, { all: 0, ids: [11, 10], delivery_type: ['1', '2'] });
  expect(result, result.msg).toMatchObject({ status: 200, data: { changed: 2, verified: true } });
  expect((await state()).products.slice(0, 2).map(row => row.deliveryType)).toEqual(['1,2', '1,2']);
});

it('rejects unbounded, duplicated, mixed-owner, unreviewed or recycled selections without partial writes', async () => {
  const before = await state();
  for (const ids of [[], [10, 10], [10, 13], [10, 14], [10, 15], [10, 16], [10, 99], [true], ['01']])
    expect((await request(show, write, { all: 0, ids })).status, JSON.stringify(ids)).toBe(400);
  for (const data of [{ all: 1, ids: [] }, { all: 1, where: {}, ids: [10] }, { all: 0, ids: [10], admin_id: 1 },
    '{"all":0,"all":1,"ids":[10]}', { all: 0, ids: Array.from({ length: 101 }, (_, i) => i + 1) }])
    expect((await request(hide, write, data)).status).toBe(400);
  for (const delivery_type of [[], ['1', '1'], [3], [true]]) expect((await request(delivery, write,
    { all: 0, ids: [10], delivery_type })).status).toBe(400);
  expect(await state()).toEqual(before);
});

it('rolls back the entire batch when a real audit insert fails', async () => {
  const before = await state();
  await f.exec("ALTER TABLE system_log ADD CONSTRAINT reject_batch CHECK (type <> 'product') NOT VALID");
  try {
    expect((await request(hide, write, { all: 0, ids: [10, 11] })).status).toBe(500);
    expect(await state()).toEqual(before);
  } finally { await f.exec('ALTER TABLE system_log DROP CONSTRAINT reject_batch'); }
});

it('caps the complete displayed result, rejects broader implicit selection and filters delivery batches', async () => {
  const where = { supplier_id: '', store_id: '', brand_id: [], store_label_id: [], type: '3', cate_id: '', store_name: '服饰', excel: 0 };
  const before = await state();
  for (const filter of [{ type: '3', cate_id: '', store_name: '服饰', excel: 0 },
    { ...where, supplier_id: 1 }, { ...where, store_id: 9 }, { ...where, brand_id: [7] }, { ...where, store_name: '\uD800' }])
    expect((await request(hide, write, { all: 1, ids: [], where: filter })).status).toBe(400);
  expect((await request(hide, write, { all: 1, ids: [10, 11, 12], where })).status).toBe(400);
  expect((await request(delivery, write, { all: 1, ids: [], delivery_type: ['2'] })).status).toBe(400);
  expect(await state()).toEqual(before);
  const response = await request(delivery, write, { all: 1, ids: [10, 11], delivery_type: ['2'], where });
  expect(response).toMatchObject({ status: 200, data: { changed: 1, verified: true } });
  const updated = await state();
  expect(updated.products[2].deliveryType).toBe('2');
  expect(updated.products.slice(3)).toEqual(before.products.slice(3));
  await f.db.insert(storeProduct).values(Array.from({ length: 101 }, (_, i) => ({
    id: 1000 + i, storeName: '批量' + i, isVerify: 1, isShow: 1,
  })));
  const large = await state();
  for (const store_name of ['批量', '0', '%', '_']) expect((await request(hide, write,
    { all: 1, ids: [], where: { ...where, store_name } })).status).toBe(400);
  expect(await state()).toEqual(large);
});
