import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { withTx } from '@/lib/di';
import { runtimeBusinessPrivilegePlan } from '@/migrations/runtimeBusinessPrivilegePlan';
import { storeBargain, storeCombination, storeIntegral, storeProduct, storeProductAttr as attr,
  storeProductAttrResult as cache, storeProductAttrValue as sku, storeSeckill, systemAdmin, systemMenus, systemRole } from '@/models/schema';
import { saveBargainSku } from '@/services/activity/BargainAdminSkuService';
import { readProductAttributes } from '@/services/admin/AdminLegacyProductAttributesService';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { loadProductSkuEditor } from '@/services/product/ProductSkuEditorService';
import { ApiErrorCode } from '@/utils/errors';
import { md5 } from '@/utils/jwt';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const path = '/adminapi/product/product/attrs/';
const author = 'product.manage', activity = author + ',activity.view', combination = author + ',combination.view';
const adjacent = 'product.view,activity.manage,combination.manage,seckill_activity.manage,integral_batch.manage';
const oldMenus = '630,631,632,942';
const readTables = ['store_product', 'store_product_attr', 'store_product_attr_value', 'store_seckill',
  'store_bargain', 'store_combination', 'store_integral', 'system_admin', 'system_role', 'system_menus'];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const snapshot = () => Promise.all([...readTables, 'store_product_attr_result'].map(table =>
  f.exec('SELECT to_jsonb(r)::text FROM public.' + table + ' r ORDER BY r.id')));
let baseline: Awaited<ReturnType<typeof snapshot>>;
const hidden = { diskInfo: 'PRIVATE-card', image: 'PRIVATE-url', barCode: 'PRIVATE-barcode', cost: '83.62' };

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external requests'));
  f = await adminLegacyHttp([storeProduct, attr, sku, cache, storeSeckill, storeBargain, storeCombination, storeIntegral],
    [activity, author, combination, adjacent, 'product.view', oldMenus, '105', 'product.manage,seckill_activity.view']);
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values([
    ...[630, 631, 632, 942].map(id => ({ id, type: 1, access: 1, authType: 2, apiUrl: 'product/product/attrs/<id>/<type>', methods: 'GET' })),
    { id: 105, authType: 2, apiUrl: 'product/product/<id>', methods: 'POST', menuPath: '/admin/product/save', uniqueAuth: 'product-save' },
  ]);
  await f.db.insert(storeProduct).values([
    { id: 10, productType: 1 }, { id: 20, specType: 1 }, { id: 21, type: 1, relationId: 9 }, { id: 22, type: 2, relationId: 7 },
    { id: 23, relationId: 1 }, { id: 24, pid: 10 }, { id: 25, isDel: 1 }, { id: 26 }, { id: 27, specType: 1 },
    { id: 28, specType: 1 }, { id: 29, specType: 1 }, { id: 30, specType: 1 }, { id: 31, specType: 1 },
  ]);
  await f.db.insert(storeSeckill).values([
    { id: 10, activityId: 1000, productId: 20, status: 0 }, { id: 11, productId: 21 }, { id: 12, productId: 999 },
    { id: 13, productId: 20, type: 2, relationId: 7 }, { id: 14, productId: 20, isDel: 1 }, { id: 15, productId: 20, productType: 1 },
    { id: 16, productId: 20 }, { id: 17, productId: 25 },
  ]);
  await f.db.insert(storeCombination).values([{ id: 10, productId: 20 }, { id: 11, productId: 20, merId: 5 }]);
  await f.db.insert(storeIntegral).values({ id: 10, productId: 20, isShow: 0 });
  await f.db.insert(storeBargain).values({ id: 10, productId: 20 });
  await f.db.insert(attr).values([
    ...[0, 1, 3, 4].flatMap(type => [
      { productId: type ? 10 : 20, type, attrName: '颜色', attrValues: '红,蓝' },
      { productId: type ? 10 : 20, type, attrName: '尺码', attrValues: 'M' },
    ]),
    { productId: 16, type: 1, attrName: '颜色', attrValues: '紫' },
    { productId: 27, attrName: '颜色', attrValues: '红,红' },
    { productId: 28, attrName: '颜色', attrValues: '绿' },
    { productId: 29, attrName: '颜色', attrValues: '红,蓝' },
    { productId: 30, attrName: '颜色', attrValues: '红,蓝' },
    { productId: 31, attrName: '颜色', attrValues: 'a'.repeat(20001) },
  ]);
  await f.db.insert(sku).values([
    { id: 101, productId: 10, productType: 1, suk: '默认', unique: 'card0010', stock: 6, price: '8.50', ...hidden },
    { id: 102, productId: 20, suk: '蓝,M', unique: 'base0020', stock: 8, price: '21.35', ...hidden },
    { id: 103, productId: 20, suk: '红,M', unique: 'base0021', stock: 7, price: '20.00' },
    { id: 104, productId: 20, suk: 'PRIVATE-old', unique: 'retired1', isRetired: 1 },
    ...[1, 3, 4].map(type => ({ id: 110 + type, productId: 10, type, suk: '蓝,M', unique: 'child00' + type,
      price: '14.50', stock: 5, integral: 73, quota: type, ...hidden })),
    { id: 116, productId: 10, type: 1, suk: 'PRIVATE-retired', unique: 'retired2', isRetired: 1 },
    { id: 117, productId: 16, type: 1, suk: '紫', unique: 'orphan01' },
    ...[27, 28, 29, 30, 31].map(id => ({ id: 120 + id, productId: id, suk: '红', unique: 'broken' + id })),
    { id: 160, productId: 29, suk: '蓝', unique: 'broken29' },
    { id: 161, productId: 26, suk: '默认', unique: 'retired3', isRetired: 1 },
  ]);
  await f.db.insert(cache).values({ productId: 10, type: 1, result: '{"value":[{"unique":"PRIVATE-stale","stock":999}]}' });
  await withTx(f.session.container, tx => saveBargainSku(tx, 10, 20, { baseUnique: 'base0020' }, { price: '11.25', stock: 4, quota: 3 }, true));
  baseline = await snapshot();
}, 30000);
beforeEach(() => { session.mockClear(); f.session.close.mockClear(); });
afterEach(async () => {
  expect(await snapshot()).toEqual(baseline);
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); }, 30000);

async function get(suffix: string, role: string | null = activity, headers?: Record<string, string>) {
  const res = await f.request(path + suffix, role, 'GET', undefined, headers);
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  expect(res.headers.get('pragma')).toBe('no-cache');
  const body = await res.json<{ status: number; data: unknown }>();
  expect(JSON.stringify(body)).not.toMatch(/PRIVATE-|83\.62|card_no|card_pwd|disk_info|diskInfo|barCode|cost|store_product|system_admin|SELECT /);
  if (body.status !== 200) expect(body.data).toBeNull();
  if ([409, 503].includes(body.status)) expect(res.status).toBe(body.status);
  return body;
}

it('rechecks direct service calls against an expired or replaced session and the current activity role', async () => {
  const [live] = await f.db.select({ pwd: systemAdmin.pwd }).from(systemAdmin).where(eq(systemAdmin.id, 8100));
  const actor = { id: 8100, authVersion: md5(live.pwd), expiresAt: Math.floor(Date.now() / 1000) + 90 };
  const container = f.session.container;
  await expect(readProductAttributes(container, { ...actor, expiresAt: 1 }, 10, 2)).rejects.toMatchObject({ code: ApiErrorCode.ERR_EXPIRED });
  await expect(readProductAttributes(container, { ...actor, authVersion: md5('old') }, 10, 2)).rejects.toMatchObject({ code: ApiErrorCode.ERR_EXPIRED });
  await expect(readProductAttributes(container, actor, 10, 3)).rejects.toMatchObject({ code: ApiErrorCode.ERR_AUTH });
  for (const type of [0, 1, 2, 4]) expect((await readProductAttributes(container, actor, 10, type)).value).toHaveLength(1);
  for (const type of [-1, 0.5, 5, 7, NaN]) expect(() => readProductAttributes(container, actor, 10, type)).toThrow('类型无效');
});

it('matches the live ordinary editor, excludes retired rows and uses the single-SKU default only for a real SKU', async () => {
  const editor = await loadProductSkuEditor(f.db, 20, 1);
  expect(editor.retired_attrs).toHaveLength(1);
  const result = await get('20/0', author);
  expect(result.status).toBe(200);
  expect(result.data).toEqual({ info: { attr: editor.items, value: editor.attrs.map(({ id, suk, unique, detail, price, stock }) =>
    ({ id, suk, unique, detail, price, stock })) } });
  expect((await get('10/0', '105')).data).toEqual({ info: { attr: [{ value: '规格', detail: ['默认'] }],
    value: [{ id: 101, suk: '默认', unique: 'card0010', detail: { 规格: '默认' }, price: '8.50', stock: 6 }] } });
});

it('selects by activity child ID and type, keeps the chosen subset, and ignores stale display snapshots', async () => {
  for (const type of [1, 3, 4]) {
    const result = await get('10/' + type, type === 3 ? combination : activity);
    expect(result.status).toBe(200);
    expect(result.data).toEqual({ info: { attr: [{ value: '颜色', detail: ['红', '蓝'] }, { value: '尺码', detail: ['M'] }],
      value: [{ id: 110 + type, suk: '蓝,M', unique: 'child00' + type, detail: { 颜色: '蓝', 尺码: 'M' },
        price: '14.50', stock: 5, quota: type, ...(type === 4 ? { integral: 73 } : {}) }] } });
  }
  for (const suffix of ['1000/1', '20/1', '20/2', '20/3', '20/4']) expect((await get(suffix, suffix.endsWith('/3') ? combination : activity)).status).toBe(404);
});

it('reads the real bargain SKU writer’s selected dimensions and activity identity without returning base data', async () => {
  const [saved] = await f.db.select().from(sku).where(eq(sku.type, 2));
  expect(saved.unique).not.toBe('base0020');
  expect((await get('10/2')).data).toEqual({ info: { attr: [{ value: '颜色', detail: ['蓝'] }, { value: '尺码', detail: ['M'] }],
    value: [{ id: saved.id, suk: '蓝,M', unique: saved.unique, detail: { 颜色: '蓝', 尺码: 'M' }, price: '11.25', stock: 4, quota: 3 }] } });
});

it('requires the product author and the correct activity read capability, with no numerical-menu elevation', async () => {
  for (const verb of ['GET', 'HEAD']) for (const suffix of [':id/:type', '10/0', '10/1', '10/4'])
    expect(requiredAdminPermission(verb, path + suffix)).toBe(author);
  for (const verb of ['POST', 'PUT', 'DELETE', 'PATCH']) expect(requiredAdminPermission(verb, path + '10/0')).toBeNull();
  for (const role of [null, 'customer', 'product.view', oldMenus, adjacent])
    expect((await get('10/0', role)).status, String(role)).toBe(role === null ? ApiErrorCode.ERR_LOGIN
      : role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH);
  for (const [suffix, role] of [['10/1', author], ['10/1', 'product.manage,seckill_activity.view'], ['10/2', combination],
    ['10/3', activity], ['10/4', '105'], ['999/3', author]])
    expect((await get(suffix, role)).status, role + suffix).toBe(ApiErrorCode.ERR_AUTH);
  const head = await f.request(path + '10/0', author, 'HEAD');
  expect(head.headers.get('cache-control')).toBe('private, no-store');
  expect(await head.text()).toBe('');
  expect((await f.request('/api/admin/product/product/attrs/10/0', author)).status).toBe(404);
});

it('rejects nonliteral paths, unsupported types and supplied body, scope or fallback parameters before opening a session', async () => {
  for (const suffix of ['0/0', '01/0', '2147483648/0', '10/-1', '10/01', '10/5', '10/6', '10/7', '10/2147483648',
    '10/%30', '%31%30/0', '10/0?type=1', '10/3?owner=2', '10/0?id=20&id=30']) expect((await get(suffix)).status, suffix).toBe(400);
  expect((await get('10/0', author, { 'content-length': '1' })).status).toBe(400);
  expect(session).not.toHaveBeenCalled();
});

it('conceals foreign, deleted, missing and retired-only subjects and refuses inconsistent or oversized graphs', async () => {
  for (const suffix of ['21/0', '22/0', '23/0', '24/0', '25/0', '26/0', '11/1', '12/1', '13/1', '14/1', '15/1', '17/1'])
    expect((await get(suffix)).status, suffix).toBe(404);
  expect((await get('11/3', combination)).status).toBe(404);
  for (const suffix of ['16/1', '27/0', '28/0', '29/0', '30/0']) expect((await get(suffix)).status, suffix).toBe(409);
  expect((await get('31/0')).status).toBe(503);
});

it('rechecks both capabilities in the actual read-only snapshot and blocks division-scoped actors', async () => {
  const db = f.session.container.db, run = db.transaction.bind(db);
  for (const rules of [author, 'activity.view']) {
    const gate = vi.spyOn(db, 'transaction').mockImplementationOnce(async callback => {
      await f.db.update(systemRole).set({ rules }).where(eq(systemRole.id, 8100));
      return run(callback);
    });
    try {
      expect((await get('10/1')).status).toBe(ApiErrorCode.ERR_AUTH);
      expect(gate).toHaveBeenCalledOnce();
    } finally {
      gate.mockRestore();
      await f.db.update(systemRole).set({ rules: activity }).where(eq(systemRole.id, 8100));
    }
  }
  await f.db.update(systemAdmin).set({ divisionId: 5 }).where(eq(systemAdmin.id, 8100));
  try { expect((await get('10/0')).status).toBe(ApiErrorCode.ERR_AUTH); }
  finally { await f.db.update(systemAdmin).set({ divisionId: 0 }).where(eq(systemAdmin.id, 8100)); }
});

it('works with only the Admin SELECT subset and fails closed if live SKU access is lost', async () => {
  const plan = runtimeBusinessPrivilegePlan('admin').tables;
  for (const name of readTables) expect(plan[name], name).toContain('SELECT');
  await f.exec('CREATE ROLE typed_read NOLOGIN; GRANT SELECT ON ' + readTables.join(',') + ' TO typed_read');
  try {
    await f.exec('SET ROLE typed_read');
    for (const type of [0, 1, 2, 3, 4])
      expect((await get('10/' + type, type === 3 ? combination : activity)).status).toBe(200);
    await f.exec('RESET ROLE; REVOKE SELECT ON store_product_attr_value FROM typed_read; SET ROLE typed_read');
    expect((await get('10/1')).status).toBe(500);
  } finally {
    await f.exec('RESET ROLE; DROP OWNED BY typed_read; DROP ROLE typed_read');
  }
});

it('maps lock and timeout failures without returning database internals or partial rules', async () => {
  for (const [code, expected] of [['55P03', 409], ['57014', 503]] as const) {
    const gate = vi.spyOn(f.session.container.db, 'transaction').mockRejectedValueOnce(
      new Error('PRIVATE-read', { cause: Object.assign(new Error('PRIVATE-snapshot'), { code }) }));
    try {
      expect((await get('10/2')).status).toBe(expected);
      expect(gate).toHaveBeenCalledOnce();
    } finally { gate.mockRestore(); }
  }
});
