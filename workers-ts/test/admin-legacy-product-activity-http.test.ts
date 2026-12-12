import { resolve } from 'node:path';
import { eq } from 'drizzle-orm';
import { build } from 'esbuild';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { runtimeBusinessPrivilegePlan } from '@/migrations/runtimeBusinessPrivilegePlan';
import { storeBargain, storeCombination, storeDiscountsProducts, storeIntegral, storeNewcomer, storeProduct,
  storeProductAttrValue, storeSeckill, systemAdmin, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken } from '@/utils/jwt';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';
import { legacyAdminReferenceRoot } from './helpers/legacyAdminReference';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const prefix = '/adminapi/product/product/check_activity/';
const manage = 'product.manage', numeric = '1900042661,1900042662';
const adjacent = 'activity.manage,integral_batch.manage,combination.manage,seckill_activity.manage,category.manage,product.view';
const key = crypto.randomUUID();
const types = [1, 2, 3, 4, 5, 7];
const tables = ['store_product', 'store_product_attr_value', 'store_seckill', 'store_bargain', 'store_combination',
  'store_integral', 'store_discounts_products', 'store_newcomer', 'system_admin', 'system_role', 'system_menus'];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const snapshot = () => Promise.all(tables.map(name =>
  f.exec('SELECT to_jsonb(r)::text AS row FROM public.' + name + ' r ORDER BY r.id')));
let initial: Awaited<ReturnType<typeof snapshot>>;

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external requests'));
  f = await adminLegacyHttp([storeProduct, storeProductAttrValue, storeSeckill, storeBargain, storeCombination,
    storeIntegral, storeDiscountsProducts, storeNewcomer], [manage, 'product.view', adjacent, numeric, 'activity.manage', '105', '620'], key);
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values([
    { id: 105, authType: 2, apiUrl: 'product/product/<id>', methods: 'POST', menuPath: '/admin/product/save', uniqueAuth: 'product-save' },
    { id: 620, authType: 2, apiUrl: 'product/product/<id>', methods: 'GET', menuPath: '', uniqueAuth: '' },
    { id: 1900042661, type: 1, access: 1, authType: 2, apiUrl: 'product/product/check_activity/<id>', methods: 'GET' },
    { id: 1900042662, type: 1, access: 1, authType: 2, apiUrl: prefix + '101', methods: 'GET' },
  ]);
  await f.db.insert(storeProduct).values([
    ...types.map(type => ({ id: 100 + type, type: 0, relationId: 0, isDel: 0, storeName: 'PRIVATE-item-' + type })),
    { id: 11, type: 1, relationId: 9 }, { id: 12, type: 2, relationId: 17 }, { id: 13, isDel: 1 },
    { id: 14, type: 0, relationId: 7 }, { id: 15, type: 0, pid: 101 }, { id: 16, isShow: 0 },
    { id: 17 }, { id: 18 }, { id: 19 }, { id: 20 }, { id: 21 },
  ]);
  await f.db.insert(storeSeckill).values([
    { id: 501, productId: 101, status: 0, storeName: 'PRIVATE-disabled' },
    { id: 516, productId: 16 }, { id: 517, productId: 17 }, { id: 519, productId: 19 },
  ]);
  await f.db.insert(storeBargain).values([{ id: 502, productId: 102, isDel: 1 }, { id: 517, productId: 11 }]);
  await f.db.insert(storeCombination).values({ id: 503, productId: 103, status: 0 });
  await f.db.insert(storeIntegral).values([{ id: 504, productId: 104, isShow: 0 }, { id: 518, productId: 12 }]);
  await f.db.insert(storeDiscountsProducts).values([
    { id: 505, discountId: 777, productId: 105 }, { id: 520, discountId: 505, productId: 20 },
  ]);
  await f.db.insert(storeNewcomer).values({ id: 507, productId: 107, isDel: 1 });
  await f.db.insert(storeProductAttrValue).values([
    ...types.flatMap(type => [
      { type: 0, productId: 100 + type, suk: 'PRIVATE-blue', unique: 'base00' + type, isRetired: type === 7 ? 1 : 0 },
      { type, productId: 500 + type, suk: 'PRIVATE-blue', unique: 'act000' + type, isRetired: type === 4 ? 1 : 0 },
    ]),
    ...[17, 18, 19, 20, 21].map(id => ({ type: 0, productId: id, suk: 'PRIVATE-blue', unique: 'base00' + id })),
    { type: 2, productId: 517, suk: 'PRIVATE-blue', unique: 'wrongtyp' },
    { type: 4, productId: 518, suk: 'PRIVATE-blue', unique: 'wrongpid' },
    { type: 1, productId: 519, suk: 'PRIVATE-red', unique: 'wrongsku' },
    { type: 6, productId: 21, suk: 'PRIVATE-blue', unique: 'outsider' },
  ]);
  initial = await snapshot();
}, 30000);
beforeEach(() => { session.mockClear(); f.session.close.mockClear(); });
afterEach(async () => {
  expect(await snapshot()).toEqual(initial);
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); }, 30000);

async function get(id: string | number, role: string | null = manage, headers?: Record<string, string>) {
  const response = await f.request(prefix + id, role, 'GET', undefined, headers);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const body = await response.json<{ status: number; data: unknown }>();
  if ([409, 503].includes(body.status)) expect(response.status).toBe(body.status);
  expect(JSON.stringify(body)).not.toMatch(/PRIVATE-|store_product|store_newcomer|system_admin|SELECT |virtual|cost|unique|can_edit/);
  if (body.status !== 200) expect(body.data).toBeNull();
  return body;
}
async function check(id: number, direct: boolean, matching: boolean) {
  const result = await get(id);
  expect(result.status, String(id)).toBe(200);
  expect(result.data).toEqual({ checked_types: types, direct_activity_reference: direct, matching_activity_sku: matching });
}

it('accepts the actual pinned checkActivityApi request with the original product author grant', async () => {
  const source = resolve(legacyAdminReferenceRoot(), 'api/product.js');
  const bundle = await build({ entryPoints: [source], bundle: true, write: false, format: 'cjs', platform: 'node',
    external: ['@/plugins/request'], logLevel: 'silent' });
  const module = { exports: {} };
  const transport = vi.fn(async (request: { method: string; url: string }) => {
    expect(request).toEqual({ method: 'get', url: 'product/product/check_activity/101' });
    const result = await f.request('/adminapi/' + request.url, '105', request.method.toUpperCase());
    return result.json();
  });
  new Function('require', 'module', 'exports', bundle.outputFiles[0].text)((name: string) => {
    expect(name).toBe('@/plugins/request');
    return transport;
  }, module, module.exports);
  const client = module.exports as { checkActivityApi(id: number): Promise<unknown> };
  expect(await client.checkActivityApi(101)).toMatchObject({ status: 200,
    data: { checked_types: types, direct_activity_reference: true, matching_activity_sku: true } });
  expect(transport).toHaveBeenCalledOnce();
});

it('checks each retained activity namespace independently, including disabled, retired and soft-deleted data', async () => {
  for (const type of types) await check(100 + type, true, true);
});

it('reports direct links even with no SKU, a same-ID foreign activity, a different suk or only a package parent match', async () => {
  for (const id of [16, 17, 19, 20]) await check(id, true, false);
  for (const id of [18, 21]) await check(id, false, false);
});

it('restricts lookup to the current platform product author and rejects adjacent grants and numeric menu copies', async () => {
  for (const verb of ['GET', 'HEAD']) for (const id of [':id', '101']) expect(requiredAdminPermission(verb, prefix + id)).toBe(manage);
  for (const verb of ['POST', 'PUT', 'DELETE', 'PATCH']) expect(requiredAdminPermission(verb, prefix + '101')).toBeNull();
  for (const role of [null, 'customer', 'product.view', adjacent, numeric, '620', 'activity.manage']) {
    expect((await get(101, role)).status, String(role)).toBe(role === null ? ApiErrorCode.ERR_LOGIN
      : role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH);
  }
  const tenant = await createToken(8100, 'supplier', 'synthetic', key);
  expect((await get(101, null, { authorization: 'Bearer ' + tenant.token })).status).toBe(ApiErrorCode.ERR_BANNED);
  for (const id of [11, 12, 13, 14, 15, 999]) expect((await get(id)).status).toBe(404);
  const head = await f.request(prefix + '101', manage, 'HEAD');
  expect(head.headers.get('cache-control')).toBe('private, no-store');
  expect(await head.text()).toBe('');
  expect((await f.request(prefix.replace('/adminapi/', '/api/admin/') + '101', manage)).status).toBe(404);
});

it('rejects malformed IDs, caller-supplied scopes and request bodies', async () => {
  for (const id of ['0', '01', '%31', '-1', '2147483648', '101?id=17', '101?type=4', '101?owner=2', '101?sku=1&sku=2'])
    expect((await get(id)).status, id).toBe(400);
  expect((await get(101, manage, { 'content-length': '1' })).status).toBe(400);
});

it('rechecks the author in the read-only snapshot after an admitted role is revoked', async () => {
  const db = f.session.container.db, run = db.transaction.bind(db);
  const gate = vi.spyOn(db, 'transaction').mockImplementationOnce(async callback => {
    await f.db.update(systemRole).set({ rules: 'product.view' }).where(eq(systemRole.id, 8100));
    return run(callback);
  });
  try {
    expect((await get(101)).status).toBe(ApiErrorCode.ERR_AUTH);
    expect(gate).toHaveBeenCalledOnce();
  } finally {
    gate.mockRestore();
    await f.db.update(systemRole).set({ rules: manage }).where(eq(systemRole.id, 8100));
  }
});

it('denies a division-scoped administrator even with an explicit product management grant', async () => {
  await f.db.update(systemAdmin).set({ divisionId: 7 }).where(eq(systemAdmin.id, 8100));
  try {
    expect((await get(101)).status).toBe(ApiErrorCode.ERR_AUTH);
  } finally {
    await f.db.update(systemAdmin).set({ divisionId: 0 }).where(eq(systemAdmin.id, 8100));
  }
});

it('maps snapshot lock errors and timeouts through the existing Admin error boundary', async () => {
  for (const [code, expected] of [['55P03', 409], ['57014', 503]] as const) {
    const gate = vi.spyOn(f.session.container.db, 'transaction').mockRejectedValueOnce(
      new Error('PRIVATE-snapshot', { cause: Object.assign(new Error('PRIVATE-source'), { code }) }));
    try {
      expect((await get(101)).status).toBe(expected);
      expect(gate).toHaveBeenCalledOnce();
    } finally { gate.mockRestore(); }
  }
});

it('uses only tables in the Admin SELECT plan and never claims no links when an activity table is inaccessible', async () => {
  const plan = runtimeBusinessPrivilegePlan('admin').tables;
  for (const name of tables) expect(plan[name], name).toContain('SELECT');
  await f.exec('CREATE ROLE dependency_reader NOLOGIN; GRANT SELECT ON ' + tables.join(',') + ' TO dependency_reader');
  try {
    await f.exec('SET ROLE dependency_reader');
    await check(107, true, true);
    await check(18, false, false);
    await f.exec('RESET ROLE; REVOKE SELECT ON store_newcomer FROM dependency_reader; SET ROLE dependency_reader');
    expect((await get(18)).status).toBe(500);
  } finally {
    await f.exec('RESET ROLE; DROP OWNED BY dependency_reader; DROP ROLE dependency_reader');
  }
});
