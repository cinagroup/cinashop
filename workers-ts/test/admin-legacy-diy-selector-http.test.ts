import { eq } from 'drizzle-orm';
import { build } from 'esbuild';
import { resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { storeProduct as product, storeProductCategory as category, storeProductRelation as relation,
  storeCouponIssue as issue, storeNewcomer as promotion, systemConfig as config, systemDise as page,
  systemAdmin, systemAttachment as attachment, systemMenus, systemRole } from '@/models/schema';
import { AdminPermissionService, DISE_AUTHOR_SELECTION_PERMISSION as chooser, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { open } = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: open,
}));
const base = '/adminapi/diy/';
const categories = 'get_category', products = 'get_product', scoped = 'get_by_category';
const pages = 'get_list', newcomers = 'newcomer_list';
const paths = [categories, products, scoped];
const manage = 'dise.manage', view = 'dise.view', foreign = manage + ',order.view', linked = manage + ',config.view';
const copied = '7911,7912,7913,7914,7915', author = '7916';
const adjacent = 'product.manage,category.manage,fab_settings.manage,attachment.manage';
const roles = [manage, view, foreign, linked, copied, author, chooser, adjacent];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const snapshot = async () => [await f.db.select().from(product).orderBy(product.id),
  await f.db.select().from(category).orderBy(category.id), await f.db.select().from(relation).orderBy(relation.id),
  await f.db.select().from(attachment).orderBy(attachment.attId), await f.db.select().from(issue).orderBy(issue.id),
  await f.db.select().from(config).orderBy(config.id), await f.db.select().from(promotion).orderBy(promotion.id),
  await f.db.select().from(page).orderBy(page.id)];
let before: Awaited<ReturnType<typeof snapshot>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No remote requests'));
  f = await adminLegacyHttp([product, category, relation, attachment, issue, config, promotion, page], roles);
  open.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 55 }).where(eq(systemAdmin.id, 8102));
  await f.db.update(systemAdmin).set({ relationId: 55 }).where(eq(systemAdmin.id, 8103));
  const menus = [...paths, newcomers, pages].map(path => base + path);
  await f.db.insert(systemMenus).values([...menus, '/adminapi/dise/author-options/list-products']
    .map((apiUrl, i) => ({ id: 7911 + i, apiUrl, methods: 'GET', type: 1, authType: 2, access: 1 })));
  await f.db.insert(category).values([
    { id: 1, cateName: '茶器', sort: 2, pic: '/api/assets/71', advLink: 'PRIVATE-ad' },
    { id: 2, cateName: '杯具', pid: 1, level: 1, pic: '/api/assets/72' },
    { id: 3, cateName: '青瓷', pid: 2, level: 2, pic: '/static/cup.png' },
    { id: 4, cateName: '文具', sort: 1 },
    { id: 5, cateName: 'PRIVATE-hidden', isShow: 0 }, { id: 6, cateName: 'PRIVATE-hidden-leaf', pid: 5, level: 1 },
    { id: 7, cateName: 'PRIVATE-shop', type: 1, relationId: 11 }, { id: 8, cateName: 'PRIVATE-shop-child', pid: 7, level: 1 },
    { id: 9, cateName: 'PRIVATE-owner', relationId: 7 }, { id: 10, cateName: 'PRIVATE-orphan', pid: 88, level: 1 },
    { id: 11, cateName: 'PRIVATE-cycle', pid: 11, level: 1 }, { id: 12, cateName: 'PRIVATE-wrong-level', pid: 1 },
    { id: 13, cateName: 'PRIVATE-deep', pid: 3, level: 3 }, { id: 14, cateName: 'PRIVATE-supplier', type: 2, relationId: 7 },
  ]);
  const item = { isVerify: 1, price: '10.20', cost: '9.22', settlePrice: '10.12', storeInfo: 'PRIVATE-info',
    barCode: 'PRIVATE-bar', keyword: 'PRIVATE-search', customForm: 'PRIVATE-form', labelId: 'PRIVATE-label' };
  await f.db.insert(product).values([
    { ...item, id: 21, isBest: 1, isHot: 1, storeName: '白瓷杯', image: '/api/assets/71', sort: 4 },
    { ...item, id: 22, isBest: 1, isBenefit: 1, isVip: 1, storeName: '茶盘%_', image: '/api/assets/72', sort: 3, price: '1234567890.99' },
    { ...item, id: 23, isNew: 1, storeName: '笔盒', image: 'https://private.invalid/PRIVATE', sort: 3, cateId: '1', isVipProduct: 1 },
    { ...item, id: 24, storeName: '壶', image: '/api/assets/71?token=PRIVATE', price: '-1' },
    ...[{ pid: 21 }, { type: 1, relationId: 8 }, { type: 2, relationId: 7 }, { relationId: 7 }, { merId: 77 },
      { isShow: 0 }, { isVerify: 0 }, { isVerify: -2 }, { isDel: 1 }, { productType: 9 }]
      .map((patch, i) => ({ ...item, id: 31 + i, isBest: 1, isVip: 1, storeName: 'PRIVATE-excluded', sort: 400, ...patch })),
  ]);
  await f.db.insert(relation).values([
    { productId: 21, relationId: 3 }, { productId: 21, relationId: 2 }, { productId: 21, relationId: 3 },
    { productId: 22, relationId: 1 }, { productId: 23, relationId: 1, type: 2 },
    { productId: 23, relationId: 4, relationPid: 1 }, { productId: 24, relationId: 6 },
    ...Array.from({ length: 10 }, (_, i) => ({ productId: 31 + i, relationId: 1 })),
  ].map(row => ({ type: 1, ...row })));
  await f.db.insert(attachment).values([
    { attId: 71, imageType: 8, name: 'attachments/admin/1/PRIVATE.png', attType: 'image/png', attDir: '/api/assets/71' },
    { attId: 72, type: 4, relationId: 7, imageType: 8, name: 'attachments/supplier/7/PRIVATE.png', attDir: '/api/assets/72' },
  ]);
  const content = { name: '首页', title: '欢迎', version: 'v1', content: 'PRIVATE-content', value: 'PRIVATE-value',
    defaultValue: 'PRIVATE-default', bgPic: 'PRIVATE-pic', coverImage: 'PRIVATE-cover', type: 1, isDiy: 1 };
  await f.db.insert(page).values([
    { ...content, id: 1, status: 0 }, { ...content, id: 2, name: '活动', type: 2, status: 0 },
    { ...content, id: 3, name: '默认', type: 2, templateName: ' Default ' },
    { ...content, id: 4, updateTime: 100, version: 'v2' },
    ...[{ isDel: 1 }, { isDiy: 0 }, { type: 3 }, { status: 2 },
      ...['member', ' PRODUCT_DETAIL ', 'suspended_window', 'color_change', 'category', 'unknown'].map(templateName => ({ templateName }))]
      .map((patch, i) => ({ ...content, id: 101 + i, name: 'PRIVATE-special', ...patch })),
  ]);
  await f.db.insert(config).values([
    { menuName: 'newcomer_status', value: '1' }, { menuName: 'register_price_status', value: '1' },
    { menuName: 'register_integral_status', value: '"1"' }, { menuName: 'register_give_integral', value: '"23"' },
    { menuName: 'register_give_integral', value: '10000', isStore: 1, sort: 100 },
    { menuName: 'register_coupon_status', value: '1' }, { menuName: 'register_give_coupon', value: '[1,"2",2,3,4,5,6,7]' },
    { menuName: 'unrelated_setting', value: 'PRIVATE-other' },
  ]);
  const coupon = { couponTitle: '首购', productId: 'PRIVATE-rules', rule: 'PRIVATE-rules', couponPrice: '2.01', useMinPrice: '20.00',
    couponType: 3, type: 1, receiveType: 2 };
  await f.db.insert(issue).values([
    { ...coupon, id: 1 }, { ...coupon, id: 2, couponTitle: '新人' },
    ...[{ isDel: 1 }, { status: 0 }, { appType: 1 }, { couponPrice: 'NaN' }, { receiveType: 3 }, {}].map((patch, i) => ({ ...coupon, id: 3 + i, couponTitle: 'PRIVATE-issue', ...patch })),
  ]);
  await f.db.insert(promotion).values([
    { id: 51, productId: 21, price: '9.15' }, { id: 52, productId: 22, price: '9.20' },
    ...[{ type: 1 }, { relationId: 1 }, { productType: 1 }, { isDel: 1 }, { price: '-0.01' }, { price: 'NaN' }, { productId: 999 },
      { productId: 23 }, ...Array.from({ length: 10 }, (_, i) => ({ productId: 31 + i }))]
      .map((patch, i) => ({ id: 100 + i, productId: 21, price: '8.00', ...patch })),
  ]);
  before = await snapshot();
}, 30000);
beforeEach(() => { open.mockClear(); f.session.close.mockClear(); });
afterEach(async () => {
  expect(await snapshot()).toEqual(before);
  expect(f.session.close).toHaveBeenCalledTimes(open.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

type Target = { id: number; selection: { kind: string; id: number; name: string } | null; image_preview: string };
type Catalog = { list: Target[]; count: number; page: number; limit: number; issues: string[] };
async function get<T = Catalog>(suffix: string, role: string | null = manage, headers?: Record<string, string>) {
  const response = await f.request(base + suffix, role, 'GET', undefined, headers);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const result = await response.json<{ status: number; data: T | null }>();
  if (result.status !== 200) expect(result.data).toBeNull();
  expect(JSON.stringify(result)).not.toMatch(/private|attachments\/|cost|settle_price|bar_code|custom_form|relation_id|supplier_id|label_id|store_info|select |store_product/i);
  return result;
}
async function catalog(path: string) {
  const { status, data } = await get(path);
  expect(status, path).toBe(200);
  return data!;
}

it('retains only the previous author grant for the registered read and rejects adjacent grants and numeric aliases', async () => {
  const permissions = new AdminPermissionService(f.session.container);
  expect(await permissions.resolveRulePermissionKeys(copied)).toEqual([view]);
  expect(await permissions.resolveRulePermissionKeys(author)).toEqual([chooser]);
  for (const path of [...paths, newcomers, 'groom_list/1']) {
    const suffix = path === scoped ? path + '?parent_id=1' : path;
    for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, base + path)).toBe(chooser);
    for (const method of ['POST', 'PUT', 'DELETE']) expect(requiredAdminPermission(method, base + path)).toBeNull();
    for (const role of [null, 'customer', view, adjacent, copied, foreign, linked, chooser])
      expect((await get(suffix, role)).status, String(role)).toBe(role === null ? ApiErrorCode.ERR_LOGIN :
        role === linked || role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH);
    expect((await get(suffix, author)).status).toBe(200);
    const head = await f.request(base + suffix, manage, 'HEAD');
    expect(head.headers.get('cache-control')).toBe('private, no-store');
    expect(await head.text()).toBe('');
    expect((await f.request('/api/admin/diy/' + suffix, manage)).status).toBe(404);
    expect(await (await f.request(base + suffix, manage, 'POST')).json()).toMatchObject({ status: 501, data: null });
  }
});

it('uses real public category ancestors and never falls back to an unscoped selection', async () => {
  const roots = await catalog(categories);
  expect(roots).toMatchObject({ count: 2, page: 1, limit: 15, issues: [], list: [
    { id: 1, has_children: true, parent_id: 0, selection: { kind: 'category', name: '茶器', id: 1 } },
    { id: 4, has_children: false, parent_id: 0 },
  ] });
  expect(roots.list[0].image_preview).toMatch(/^\/api\/assets\/71\?/);
  expect(await catalog(categories + '?kind=product_category&parent_id=1')).toMatchObject({ count: 1, list: [
    { id: 2, name: '杯具', parent_id: 1, has_children: true, image_preview: '' },
  ] });
  expect(await catalog(categories + '?parent_id=2&search=青')).toMatchObject({ count: 1, list: [
    { id: 3, name: '青瓷', parent_id: 2, has_children: false, image_preview: '/static/cup.png' },
  ] });
  for (const bad of ['', '?parent_id=0', '?search=白', '?parent_id=01', '?parent_id=1&parent_id=1'])
    expect((await get(scoped + bad)).status).toBe(400);
  for (const path of paths) for (const id of [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 999])
    expect((await get(path + '?parent_id=' + id)).status, path + id).toBe(400);
});

it('counts visible self-operated products before paging and filters by real category relationships', async () => {
  expect(await catalog(products + '?limit=1&page=2')).toMatchObject({ count: 4, list: [
    { id: 23, image_preview: '', issues: expect.arrayContaining([expect.stringContaining('会员')]) },
  ] });
  const filtered = await catalog(scoped + '?parent_id=1');
  expect(filtered).toMatchObject({ count: 2, list: [
    { id: 21, price: '10.20', selection: { kind: 'product', id: 21, name: '白瓷杯' } },
    { id: 22, price: '1234567890.99', image_preview: '' },
  ] });
  expect(filtered.list[0].image_preview).toMatch(/^\/api\/assets\/71\?/);
  expect(await catalog(products + '?parent_id=3')).toMatchObject({ count: 1, list: [{ id: 21 }] });
  expect(await catalog(scoped + '?parent_id=2')).toMatchObject({ count: 1, list: [{ id: 21 }] });
  expect(await catalog(scoped + '?parent_id=4')).toMatchObject({ count: 1, list: [{ id: 23 }] });
  expect(await catalog(products + '?search=%25_')).toMatchObject({ count: 1, list: [{ id: 22 }] });
  for (const search of ['PRIVATE-bar', 'PRIVATE-info', 'PRIVATE-search', 'PRIVATE-excluded', '%27%20OR%201=1'])
    expect(await catalog(products + '?search=' + search)).toMatchObject({ count: 0, list: [] });
  const invalid = (await catalog(products + '?search=24')).list[0];
  expect(invalid.image_preview).toBe('');
  expect(invalid).not.toHaveProperty('price');
});

it('rejects owner overrides, ambiguous selectors, impossible pages and GET bodies', async () => {
  for (const suffix of ['search=x&search=y', 'search=%00', 'search=%ff', 'owner_id=0', 'kind=news', 'page=0',
    'limit=101', 'page=102&limit=100', 'search=' + '茶'.repeat(101), 'parent_id%5B%5D=1', 'parent_id=2147483648'])
    expect((await get(categories + '?' + suffix)).status, suffix).toBe(400);
  for (const path of paths) {
    expect((await get(path + '?parent_id=1', manage, { 'content-length': '1' })).status).toBe(400);
    expect((await get(path + '?parent_id=1', manage, { 'transfer-encoding': 'chunked' })).status).toBe(400);
  }
  expect((await get(products + '?kind=product_category')).status).toBe(400);
});

it('checks the live role in the read snapshot and keeps catalog SQL errors private', async () => {
  const db = f.session.container.db, run = db.transaction.bind(db);
  const gate = vi.spyOn(db, 'transaction').mockImplementationOnce(async callback => {
    await f.db.update(systemRole).set({ rules: view }).where(eq(systemRole.id, 8100));
    return run(callback);
  });
  try {
    expect((await get(products)).status).toBe(ApiErrorCode.ERR_AUTH);
    expect(gate).toHaveBeenCalledOnce();
  } finally {
    gate.mockRestore();
    await f.db.update(systemRole).set({ rules: manage }).where(eq(systemRole.id, 8100));
  }
  await f.exec('ALTER TABLE store_product_relation RENAME TO missing_relations');
  try { expect((await get(scoped + '?parent_id=1')).status).toBe(500); }
  finally { await f.exec('ALTER TABLE missing_relations RENAME TO store_product_relation'); }
});

it('round-trips real author picker queries and saved identities through the old paths', async () => {
  const src = resolve(import.meta.dirname, '../../view/admin-ts/src');
  const bundle = await build({ stdin: { resolveDir: src, contents: [
    "export { apiDiyListCatalog } from './api/diyListAuthor';",
    "export { checkedDiyStateData } from './utils/diyStateProjection';",
    "export { default as request } from './utils/request';",
    "export { chooseListSelection, listSelections } from './utils/diyListEditor';",
  ].join('\n') }, alias: { '@': src }, define: { 'import.meta.env.DEV': 'false' },
  bundle: true, write: false, format: 'esm', platform: 'browser' });
  vi.stubGlobal('localStorage', { getItem: () => null });
  try {
    const runtime = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));
    const visited: string[] = [];
    runtime.request.defaults.adapter = async (config: { url: string; method: string; params: Record<string, string> }) => {
      expect(config.method).toBe('get');
      expect(['/dise/author-options/tab-targets', '/dise/author-options/list-products']).toContain(config.url);
      const suffix = config.url.endsWith('tab-targets') ? categories : Number(config.params.parent_id) ? scoped : products;
      visited.push(suffix);
      return { config, headers: {}, status: 200, data: await get(suffix + '?' + new URLSearchParams(config.params)) };
    };
    const query = { page: 1, limit: 15 };
    const roots = await runtime.apiDiyListCatalog('category', query);
    const id = roots.list[0].selection.id;
    const child = await runtime.apiDiyListCatalog('category', { ...query, parent_id: id });
    const categoryBlock = { name: 'goodList', typeConfig: { activeValue: 3 } };
    runtime.chooseListSelection(categoryBlock, child.list[0].selection);
    expect(runtime.listSelections(categoryBlock, 'category')).toEqual([2]);
    const block = { name: 'goodList', typeConfig: { activeValue: 1 } };
    const filtered = await runtime.apiDiyListCatalog('product', { ...query, parent_id: child.list[0].selection.id });
    const all = await runtime.apiDiyListCatalog('product', { ...query, search: '白瓷' });
    for (const result of [filtered, all]) runtime.chooseListSelection(block, result.list[0].selection);
    expect(runtime.listSelections(block, 'product')).toEqual([21]);
    expect(block).toMatchObject({ goodsList: { list: [{ id: 21, store_name: '白瓷杯' }] } });
    const preview = runtime.checkedDiyStateData('newVip', (await get(newcomers + '?page=1&limit=10')).data, 0);
    expect(preview.newcomer).toMatchObject({ newcomer_integral: 23, newcomer_coupon: [{ id: 2 }, { id: 1 }],
      newcomer_products: [{ id: 52, product_id: 22 }, { id: 51, product_id: 21 }] });
    expect(visited).toEqual([categories, categories, scoped, products]);
  } catch (error) {
    // Keep test failures readable without printing an entire base64 bundle.
    throw new Error(error instanceof Error ? error.message : String(error));
  } finally { vi.unstubAllGlobals(); }
});

it('lists only ordinary DIY page metadata and preserves the real editor deletion protections', async () => {
  for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, base + pages)).toBe(view);
  expect(requiredAdminPermission('POST', base + pages)).toBeNull();
  for (const role of [manage, view, copied]) {
    const response = await get(pages, role);
    expect(response).toMatchObject({ status: 200, data: [
      { id: 4, title: '欢迎', version: 'v2', update_time: 100, delete_protected: true, delete_protection_reason: '启用中的首页不能删除' },
      { id: 3, delete_protected: true, delete_protection_reason: '默认页面不能删除' },
      { id: 2, type: 2, status: 0, name: '活动', is_diy: 1, delete_protected: false, delete_protection_reason: '' },
      { id: 1, status: 0, delete_protected: true },
    ] });
    expect(JSON.stringify(response)).not.toMatch(/value|content|cover|pic|color/i);
  }
  for (const role of [author, adjacent, foreign]) expect((await get(pages, role)).status).toBe(ApiErrorCode.ERR_AUTH);
  for (const key of ['page', 'type', 'status', 'id', 'template_name', 'value'])
    expect((await get(pages + '?' + key + '=1')).status).toBe(400);
  await f.db.insert(page).values(Array.from({ length: 100 }, (_, i) => ({ id: i + 1000, type: 2, isDiy: 1 })));
  try {
    const rows = await get<{ id: number }[]>(pages);
    expect(rows.data?.map(row => row.id)).toEqual(Array.from({ length: 100 }, (_, i) => 1099 - i));
  } finally { await f.exec('DELETE FROM system_dise WHERE id>=1000'); }
});

it('projects configured active guest coupons and platform newcomer offers without a customer, campaign claim or private rules', async () => {
  const result = await get(newcomers + '?page=2&limit=1');
  expect(result).toEqual({ status: 200, msg: expect.any(String), data: {
    newcomer_integral: 23,
    newcomer_products: [{ id: 51, product_id: 21, store_name: '白瓷杯', image: expect.stringMatching(/^\/api\/assets\/71\?/), price: '9.15' }],
    newcomer_coupon: [{ id: 1, coupon_title: '首购', type: 3, coupon_type: 1, coupon_price: '2.01', use_min_price: '20.00', status: 1 }],
  } });
  expect(await get(newcomers)).toMatchObject({ status: 200, data: { newcomer_products: [
    { id: 52, product_id: 22, image: '', price: '9.20' }, { id: 51, product_id: 21 },
  ] } });
  for (const suffix of ['uid=1', 'limit=11', 'page=0', 'search=x', 'parent_id=1', 'sort=desc', 'is_store=1'])
    expect((await get(newcomers + '?' + suffix)).status).toBe(400);
  async function set(key: string, value: string) { await f.db.update(config).set({ value }).where(eq(config.menuName, key)); }
  try {
    await set('register_give_coupon', '[true,2]');
    await set('register_price_status', '0');
    expect(await get(newcomers)).toMatchObject({ status: 200, data: { newcomer_products: [], newcomer_coupon: [], newcomer_integral: 23 } });
    await set('newcomer_status', '0');
    expect(await get(newcomers)).toMatchObject({ status: 200, data: { newcomer_products: [], newcomer_coupon: [], newcomer_integral: [] } });
  } finally {
    await set('newcomer_status', '1');
    await set('register_price_status', '1');
    await set('register_give_coupon', '[1,"2",2,3,4,5,6,7]');
  }
});

it('filters the platform picker by all five storefront flags before counting and paging', async () => {
  const prefix = 'groom_list/';
  const expected = [[21, 22], [21], [23], [22], [22]];
  for (const [i, ids] of expected.entries()) {
    const path = prefix + (i + 1);
    const result = await catalog(path);
    expect(result.count, path).toBe(ids.length);
    expect(result.list.map(r => r.id), path).toEqual(ids);
    expect(result.list.map(r => r.selection?.id), path).toEqual(ids);
    expect(JSON.stringify(result)).not.toMatch(/vip_price|user_price|banner|uid|member_price/u);
  }
  const second = await catalog(prefix + '1?page=2&limit=1');
  expect(second).toMatchObject({ count: 2, list: [{ id: 22, price: '1234567890.99', image_preview: '' }] });
  expect((await catalog(prefix + '1?parent_id=3')).list.map(r => r.id)).toEqual([21]);
  expect((await catalog(prefix + '1?search=盘')).list.map(r => r.id)).toEqual([22]);
  expect((await catalog(prefix + '1?search=PRIVATE')).count).toBe(0);
  expect((await catalog(prefix + '5?search=笔盒')).count).toBe(0);
  for (const bad of ['0', '01', '6', 'vip', '1?type=2', '1?uid=4', '1?limit=101', '1?parent_id=5', '1?page=1&page=2'])
    expect((await get(prefix + bad)).status, bad).not.toBe(200);
  for (const key of ['x-store-id', 'x-supplier-id', 'x-tenant-id', 'content-length'])
    expect((await get(prefix + '1', manage, { [key]: '1' })).status).toBe(400);
});
