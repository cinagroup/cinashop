import { asc, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { storeProduct, storeProductAttrValue, storeProductRelation, systemMenus, systemRole } from '@/models/schema';
import { AdminLegacyProductExportService } from '@/services/admin/AdminLegacyProductExportService';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const base = '/adminapi/export/storeProduct', view = 'product.view', manage = 'product.manage', grant = 'product.export';
const viewer = view + ',' + grant, editor = manage + ',' + grant, menus = '193901,193902', numeric = view + ',' + menus;
const adjacent = view + ',seckill_export.view', title = '\u200b =SUM(A1:A2)';
const all = 'ids=&all=1&cate_id=&type=1&store_name=&supplier_id=&excel=0';
const manifest = { header: ['商品ID', '商品名称', '商品来源', '商品类型', '商品售价', '销量', '库存', '排序', '状态'],
  filekey: ['id', 'store_name', 'plate_name', 'product_type', 'price', 'sales', 'stock', 'sort', 'state'], filename: '平台商品' };
type Page = typeof manifest & { export: Record<string, string>[] };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const snapshot = async () => ({
  products: await f.db.select().from(storeProduct).orderBy(asc(storeProduct.id)),
  skus: await f.db.select().from(storeProductAttrValue).orderBy(asc(storeProductAttrValue.id)),
  relations: await f.db.select().from(storeProductRelation).orderBy(asc(storeProductRelation.id)),
});
let before: Awaited<ReturnType<typeof snapshot>>;

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('No network'));
  f = await adminLegacyHttp([storeProduct, storeProductAttrValue, storeProductRelation],
    [viewer, editor, view, manage, grant, adjacent, numeric, menus]);
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values([
    { id: 193901, authType: 2, apiUrl: base, methods: 'GET' },
    { id: 193902, authType: 2, apiUrl: 'export/storeProduct', methods: 'GET', uniqueAuth: 'export-storeProduct' },
  ]);
  const item = { isVerify: 1, isShow: 1, stock: 18, sales: 5, price: '9999999999.80', sort: 7, storeName: '平台样品',
    image: '/private-image', cost: '9192.35', storeInfo: 'private-info', brandId: 7 };
  await f.db.insert(storeProduct).values([
    { ...item, id: 10, storeName: title, productType: 3, isPolices: 1 },
    { ...item, id: 11, isShow: 0, productType: 1 }, { ...item, id: 12, brandId: 8, isSold: 1 },
    { ...item, id: 13, isDel: 1 }, { ...item, id: 14, isVerify: 0 },
    { ...item, id: 15, type: 2, relationId: 55 }, { ...item, id: 16, pid: 10 },
    { ...item, id: 17, type: 1 }, { ...item, id: 18, relationId: 55 }, { ...item, id: 19, merId: 55 },
    { ...item, id: 20, isVerify: -2 }, { ...item, id: 21, isVerify: -1 },
    { ...item, id: 22, sort: 1, storeName: '\tplain' },
  ]);
  await f.db.insert(storeProductAttrValue).values([
    { id: 91, productId: 10, stock: 4, barCode: 'SKU10', diskInfo: 'private-disk' },
    { id: 92, productId: 10, stock: 11, code: 'private-code' },
    { id: 93, productId: 10, type: 1, stock: 90 }, { id: 94, productId: 11, type: 0, stock: 0 },
  ]);
  // 12 has a conflicting brand column, 22 lacks the brand relation.
  await f.db.insert(storeProductRelation).values([10, 11, 12, 15, 22].flatMap(productId => [
    { productId, type: 1, relationId: 6 }, { productId, type: 3, relationId: 9 },
    ...(productId === 22 ? [] : [{ productId, type: 2, relationId: 7 }]),
  ]));
  before = await snapshot();
}, 30000);
beforeEach(() => { session.mockClear(); f.session.close.mockClear(); });
afterEach(async () => {
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
  expect(await snapshot()).toEqual(before);
});
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

async function get(query: string, role: string | null = viewer, extra?: Record<string, string>) {
  const response = await f.request(base + '?' + query, role, 'GET', undefined, extra);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const result = await response.json() as { status: number; msg: string; data: Page };
  expect(JSON.stringify(result)).not.toMatch(/private-|9192\.35|relation_id|mer_id|store_info|SKU10|cost/);
  return result;
}
async function exportedIds(query: string) {
  const result = await get(query);
  expect(result.status, result.msg).toBe(200);
  return result.data.export.map(row => row.id);
}

it('requires the explicit export action plus catalogue read access, independent of numeric menus', async () => {
  const permissions = new AdminPermissionService(f.session.container);
  expect(permissions.permissionTree().find(node => node.key === 'product')?.children).toContainEqual(expect.objectContaining({ key: grant }));
  expect(await permissions.resolveRulePermissionKeys(menus)).toEqual([]);
  expect(await permissions.resolveRulePermissionKeys(grant)).toEqual([grant]);
  for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, base)).toBe(grant);
  for (const method of ['POST', 'PUT', 'DELETE']) expect(requiredAdminPermission(method, base)).toBeNull();
  for (const denied of [null, 'customer', view, manage, menus, numeric, adjacent]) {
    expect(await get('ids=10', denied)).toMatchObject({ data: null, status: denied === null ? ApiErrorCode.ERR_LOGIN
      : denied === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH });
  }
  expect(session).not.toHaveBeenCalled();
  expect(await get('ids=10', grant)).toMatchObject({ data: null, status: ApiErrorCode.ERR_AUTH });
  expect((await f.request('/api/admin/export/storeProduct?ids=10', editor)).status).toBe(404);
  const head = await f.request(base + '?ids=10', editor, 'HEAD');
  expect(head.headers.get('cache-control')).toBe('private, no-store');
  expect(await head.text()).toBe('');
});

it('rechecks either revoked grant in the read-only transaction after middleware admission', async () => {
  const target = AdminLegacyProductExportService.prototype, { manifest: original } = target;
  const setRules = async (rules: string) => f.db.update(systemRole).set({ rules }).where(eq(systemRole.id, 8100));
  for (const remaining of [grant, view]) {
    const check = vi.spyOn(target, 'manifest').mockImplementationOnce(async function (this: AdminLegacyProductExportService, query) {
      await setRules(remaining);
      return original.call(this, query);
    });
    try {
      expect(await get('ids=10')).toMatchObject({ data: null, status: ApiErrorCode.ERR_AUTH });
      expect(check).toHaveBeenCalledOnce();
    } finally { check.mockRestore(); await setRules(viewer); }
  }
});

it('returns exactly the client manifest, preserves decimals and sums only ordinary SKU stock', async () => {
  for (const role of [viewer, editor]) {
    const result = await get('ids=10,11,22&page=1', role);
    expect(result.status, result.msg).toBe(200);
    const shared = { price: '9999999999.80', sales: '5', sort: '7', plate_name: '平台' };
    expect(result.data).toEqual({ ...manifest, export: [
      { ...shared, id: '11', store_name: '平台样品', product_type: '卡密商品', stock: '0', state: '下架' },
      { ...shared, id: '10', store_name: "'" + title, product_type: '虚拟商品', stock: '15', state: '上架' },
      { ...shared, id: '22', store_name: "'\tplain", product_type: '普通商品', sort: '1', stock: '', state: '上架' },
    ] });
    expect((await get('ids=10,11,22&page=2', role)).data).toEqual({ ...manifest, export: [] });
  }
});

it('applies all list predicates together and excludes only matching unchecked platform IDs', async () => {
  expect(await exportedIds(all)).toEqual(['12', '10', '22']);
  expect(await exportedIds(all.replace('ids=', 'ids=10,22'))).toEqual(['12']);
  expect(await exportedIds(all.replace('ids=', 'ids=10,12,22'))).toEqual([]);
  for (const [type, ids] of [['-2', ['20']], ['-1', ['21']], ['0', ['14']], ['2', ['11']],
    ['3', ['12', '11', '10', '22']], ['4', ['12']], ['5', ['10']]] as const)
    expect(await exportedIds(all.replace('type=1', 'type=' + type))).toEqual(ids);
  const filtered = all.replace('cate_id=', 'cate_id[]=6&cate_id[]=20') + '&brand_id[]=7&brand_id[]=11&store_label_id[]=9&store_label_id[]=11';
  expect(await exportedIds(filtered)).toEqual(['10']);
  expect(await exportedIds(all.replace('cate_id=', 'cate_id[1]=8&cate_id[0]=6') + '&brand_id[0]=7&store_label_id[0]=9')).toEqual(['10']);
  expect(await exportedIds(all.replace('cate_id=', 'cate_id=6') + '&brand_id=7&store_label_id=9')).toEqual(['10']);
  expect(await exportedIds(filtered.replace('store_name=', 'store_name=SKU10'))).toEqual(['10']);
  expect(await exportedIds(filtered.replace('store_name=', 'store_name=样品'))).toEqual([]);
  expect(await exportedIds(filtered.replace('store_label_id[]=9', 'store_label_id[]=8'))).toEqual([]);
  expect(await exportedIds(filtered.replace('cate_id[]=6', 'cate_id[]=8'))).toEqual([]);
  expect(await exportedIds(all.replace('store_name=', 'store_name=样品'))).toEqual(['12']);
  expect(await exportedIds(all + '&store_id=0')).toEqual(['12', '10', '22']);
});

it('rejects out-of-scope selections and stale exclusions atomically, including on a later empty page', async () => {
  for (const id of [13, 15, 16, 17, 18, 19, 404]) {
    for (const query of ['ids=10,' + id + '&page=2', all.replace('ids=', 'ids=10,' + id)])
      expect(await get(query), query).toMatchObject({ status: 400, data: null });
  }
  for (const query of [all.replace('ids=', 'ids=11'), all.replace('ids=', 'ids=12') + '&brand_id=7'])
    expect(await get(query)).toMatchObject({ status: 400, data: null });
});

it('fails closed on partial or ambiguous filters, repeated fields, wrong owners, capacity and framing', async () => {
  const tooMany = Array.from({ length: 101 }, (_, i) => i + 1);
  const bad = ['', 'ids=', 'ids=1,', 'ids=0', 'ids=01', 'ids=10,10', 'ids=10&ids=11', 'ids=2147483648', 'ids=10&all=2',
    'ids=10&all=1', 'ids=10&store_name=', 'ids=10&limit=10', 'ids=10&page=0', 'ids=10&page=01', 'ids=10&page=102',
    'ids=' + tooMany.join(','), 'ids=10&page=1&page=2', 'ids=10%FF', 'ids=10%00', 'ids=10%xx', 'ids=10&%69ds=10',
    ...all.split('&').map((_, index) => all.split('&').filter((_, i) => index !== i).join('&')),
    ...['supplier_id=1', 'supplier_id=-1', 'type=6', 'type=7', 'type=', 'type=01', 'excel=1', 'store_name=0',
      'store_name=%25', 'store_name=_', 'store_name=%5C', 'store_name=++', 'store_name=' + 'a'.repeat(257), 'cate_id=0',
      'cate_id=6,7', 'cate_id[]=6&cate_id=7', 'cate_id[]=6&cate_id[]=6', 'cate_id[1]=6', 'cate_id[01]=6']
      .map(value => all.replace(new RegExp(value.split('=')[0].split('[')[0] + '=[^&]*'), value)),
    ...['unknown=1', 'sales=asc', 'store_id=1', 'supplier_id=0', 'type=1', 'store_name=foo', 'brand_id=7&brand_id[]=8',
      'store_label_id[0]=9&store_label_id[]=7', 'brand_id[]=7&brand_id[]=7', 'store_label_id[]=',
      'store_label_id[0]=9&store_label_id[0]=8', 'brand_id[0]=7&brand_id[2]=3', 'brand_id=2147483648',
      'brand_id[]=7&brand_id%5B%5D=7', tooMany.map(id => 'brand_id[]=' + id).join('&')]
      .map(value => all + '&' + value)];
  for (const query of bad) expect(await get(query), query).toMatchObject({ status: 400, data: null });
  const frames: Record<string, string>[] = [{ 'content-length': '1' }, { 'transfer-encoding': 'chunked' }];
  for (const headers of frames)
    expect(await get('ids=10', viewer, headers)).toMatchObject({ status: 400, data: null });
});

it('keeps the three array exceptions local to the export path and validates encoded duplicate keys', async () => {
  for (const name of ['cate_id', 'brand_id', 'store_label_id']) {
    const repeated = name + '%5B%5D=6&' + name + '[]=7';
    const other = await f.request('/adminapi/product/user_label?' + repeated, null);
    expect(await other.json()).toMatchObject({ status: 400, data: null });
    const query = name === 'cate_id' ? all.replace('cate_id=', repeated) : all + '&' + repeated;
    expect((await get(query, null)).status).toBe(ApiErrorCode.ERR_LOGIN);
    expect((await get(query)).status).toBe(200);
  }
});

it('returns no partial rows when the stored amount, kind, status, sales or aggregate stock are invalid', async () => {
  try {
    await f.db.insert(storeProduct).values([
      { id: 31, price: '-0.01' }, { id: 32, productType: 9 }, { id: 33, isShow: 2 },
      { id: 34, sales: -1 }, { id: 35 },
    ]);
    await f.db.insert(storeProductAttrValue).values({ id: 501, productId: 35, stock: -1 });
    for (let id = 31; id <= 35; id++)
      expect(await get('ids=10,' + id)).toMatchObject({ status: 400, data: null });
  } finally {
    await f.exec('DELETE FROM store_product_attr_value WHERE id=501');
    await f.exec('DELETE FROM store_product WHERE id BETWEEN 31 AND 35');
  }
});

it('pages through sorted rows to an empty manifest, and refuses overflow before returning the first row', async () => {
  try {
    await f.exec("INSERT INTO store_product(id,store_name,is_verify) SELECT i,'分页',1 FROM generate_series(1001,1101) i");
    const query = all.replace('store_name=', 'store_name=分页');
    expect(await exportedIds(query + '&page=1')).toEqual(Array.from({ length: 100 }, (_, i) => String(1101 - i)));
    expect(await exportedIds(query + '&page=2')).toEqual(['1001']);
    expect((await get(query + '&page=3')).data).toEqual({ ...manifest, export: [] });
    await f.exec("INSERT INTO store_product(id,store_name,is_verify) SELECT i,'分页',1 FROM generate_series(1102,11001) i");
    expect(await get(query)).toMatchObject({ status: 400, data: null });
    const limited = query.replace('ids=', 'ids=1001');
    expect(await exportedIds(limited + '&page=100')).toHaveLength(100);
    expect((await get(limited + '&page=101')).data).toEqual({ ...manifest, export: [] });
  } finally { await f.exec('DELETE FROM store_product WHERE id>=1001'); }
}, 30000);
