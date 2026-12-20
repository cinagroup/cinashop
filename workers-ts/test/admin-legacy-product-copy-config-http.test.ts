import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemConfig as config, systemConfigTab as tab, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { open } = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: open,
}));
const path = '/adminapi/product/copy_config', grant = 'product_copy_config.view', base = 'product.manage,config.view';
const all = base + ',' + grant, division = all + ',order.view', store = all + ',user.view';
const manager = 'product.manage,config.manage,' + grant;
const denied = [grant, base, base + ',91844', 'product.manage,' + grant, 'product.view,config.view,' + grant];
const selector = { id: 292, menuName: 'system_product_copy_type', configTabId: 41, type: 'radio', value: '1', status: 1 };
const api = { id: 187, menuName: 'copy_product_apikey', configTabId: 41, type: 'text', value: '"private-key"', status: 1 };
const metadata = { id: 41, engTitle: 'copy_product', title: '采集商品配置', status: 1 };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('No provider calls'));
  f = await adminLegacyHttp([config, tab], [all, division, store, manager, ...denied]);
  open.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 2 }).where(eq(systemAdmin.id, 8101));
  await f.db.update(systemAdmin).set({ relationId: 5 }).where(eq(systemAdmin.id, 8102));
  await f.db.insert(systemMenus).values({ id: 91844, type: 1, access: 1, authType: 2,
    apiUrl: 'product/copy_config', methods: 'GET', uniqueAuth: grant });
}, 30000);
beforeEach(async () => {
  await f.db.delete(config);
  await f.db.delete(tab);
  await f.db.insert(tab).values([metadata, { ...metadata, id: 5, isStore: 1 }]);
  await f.db.insert(config).values([selector, api, { ...selector, id: 1, isStore: 1, value: '2' },
    { ...api, id: 2, isStore: 1, value: 'private-store' }, { id: 3, menuName: 'unrelated', value: 'private-data' }]);
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(open.mock.calls.length);
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });

async function read(role: string | null = all, query = '', headers?: Record<string, string>) {
  const res = await f.request(path + query, role, 'GET', undefined, headers);
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  const result = await res.json<{ status: number; data: unknown }>();
  expect(JSON.stringify(result)).not.toMatch(/private-|copy_product_apikey|system_config|SQL|credential/);
  if (result.status !== 200) expect(result.data).toBeNull();
  return result;
}

it('binds the zero-argument desktop call, both selector values and the conditional key to archived sources', () => {
  function source(archive: string, file: string, hash: string) {
    const proof = JSON.parse(readFileSync(resolve(import.meta.dirname, '../audit', archive + '.json'), 'utf8')) as {
      PHP_sources: { file: string; bytes: number; sha256: string; raw_utf8: string }[];
    };
    const rows = proof.PHP_sources.filter(row => row.file === file);
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row.sha256).toBe(hash);
    expect(Buffer.byteLength(row.raw_utf8)).toBe(row.bytes);
    expect(createHash('sha256').update(row.raw_utf8).digest('hex')).toBe(hash);
    return row.raw_utf8.split('\n').map(line => line.trim());
  }
  const archive = 'product-ensure-author-source-binding-20261026';
  const client = source(archive, 'view/admin/src/api/product.js', '54d74b9804719d3e35d3eb9942c76af886a1cf9dc12f8204adb9e9e0ddc72e42');
  expect(client.slice(236, 240)).toEqual(['export function copyConfigApi() {', 'return request({',
    'url: `product/copy_config`,', "method: 'get'"]);
  expect(client.slice(247,252)).toEqual(['export function crawlFromApi(data) {','return request({',
    'url: `product/copy`,',"method: 'POST',",'data']);
  expect(client.slice(259,264)).toEqual(['export function crawlSaveApi(data) {','return request({',
    'url: `product/crawl/save`,',"method: 'POST',",'data']);
  const sql = source(archive, 'public/install/crmeb.sql', '0096d86464b81935106311e4bb4092b647ab3acaf2bab0febe5695f8f66c593a');
  expect(sql[8765]).toContain("'product/copy', 'POST', '[]', 0, 0, 0, 1, '/adminproduct/crawl', '', 2, '', 0, 'product-crawl-save'");
  expect(sql[8766]).toContain("'product/crawl/save', 'POST', '[]', 0, 0, 0, 1, '/adminproduct/crawl/save'");
  const list = readFileSync(resolve(import.meta.dirname, 'fixtures/php-admin-source/src/pages/product/productList/index.vue'),'utf8');
  expect(createHash('sha256').update(list).digest('hex')).toBe('5b109cc0e8ce9d810dfc2f07d251d29f3de55a943647e1c8cb25343cb6d76cb1');
  const page = list.split('\n');
  expect(page[122]).toContain('product-crawl-save');
  expect(page[125]).toContain('@click="onCopy"');
  expect(page.slice(1444,1449).map(line=>line.trim())).toEqual(['onCopy() {','this.$router.push({',
    'path: "/admin/product/add_product",','query: {type: -1},','});']);
  expect(sql[8387]).toContain("(41, 0, 65, '采集商品配置', 'copy_product'");
  expect(sql[8116]).toContain("(292, 0, 'system_product_copy_type', 'radio', '', 41, '1=>一号通\\n2=>99Api'");
  expect(sql[8097]).toContain("(187, 0, 'copy_product_apikey', 'text', 'input', 41");
  const service = source('wechat-base-author-source-binding-20261027', 'app/services/system/config/SystemConfigServices.php',
    'f4aeb9e68365b18a36ba6bcefacc29955ee487db822c2e8b4a1239dac7281efc');
  expect(service[1849]).toContain("Build::radio('system_product_copy_type'");
  expect(service[1849]).toContain('->control(2, [');
  expect(service[1850]).toContain("Build::input('copy_product_apikey'");
});

it('reports only the platform selection and the applicable key presence without changing configuration', async () => {
  const snapshot = () => f.db.select().from(config).orderBy(config.id);
  const before = await snapshot();
  expect((await read()).data).toStrictEqual({ system_product_copy_type: 1, provider: '一号通', api_key_configured: null });
  expect(await snapshot()).toEqual(before);
  await f.db.update(config).set({ value: '"2"' }).where(eq(config.id, selector.id));
  for (const value of ['"private-key"', 'private-key', '""', '', '   ', '"   "', 'null', 'false', '0', '[]', '{"private-x":1}', '"bad']) {
    await f.db.update(config).set({ value }).where(eq(config.id, api.id));
    const current = await snapshot();
    expect((await read(manager)).data).toStrictEqual({ system_product_copy_type: 2, provider: '99Api',
      api_key_configured: value.includes('private-key') });
    expect(await snapshot()).toEqual(current);
  }
  await f.db.delete(config).where(eq(config.id, api.id));
  expect((await read()).data).toStrictEqual({ system_product_copy_type: 2, provider: '99Api', api_key_configured: false });
});

it('rejects duplicate platform definitions, wrong tabs and missing or unknown selectors without guessing defaults', async () => {
  for (const duplicate of [selector, api]) {
    await f.db.insert(config).values({ ...duplicate, id: 4, configTabId: 55 });
    expect((await read()).status).toBe(503);
    await f.db.delete(config).where(eq(config.id, 4));
  }
  for (const value of ['0', '3', '02', 'private-x', '["1"]']) {
    await f.db.update(config).set({ value }).where(eq(config.id, selector.id));
    expect((await read()).status).toBe(503);
  }
  await f.db.delete(config).where(eq(config.id, selector.id));
  expect((await read()).status).toBe(503);
  await f.db.insert(config).values({ ...selector, configTabId: 5 });
  expect((await read()).status).toBe(503);
  await f.db.update(config).set({ configTabId: 41 }).where(eq(config.id, selector.id));
  await f.db.update(tab).set({ isStore: 0 }).where(eq(tab.id, 5));
  expect((await read()).status).toBe(503);
  await f.db.delete(tab);
  expect((await read()).status).toBe(503);
});

it('checks all grants and platform scope, rejects method and tenant overrides, and honors revocation', async () => {
  for (const method of ['GET', 'HEAD', 'POST', 'PUT', 'DELETE'])
    expect(requiredAdminPermission(method, path)).toBe(['GET', 'HEAD'].includes(method) ? grant : null);
  for (const role of [null, 'customer', division, store, ...denied]) {
    const status = role === null ? ApiErrorCode.ERR_LOGIN : role === 'customer' || role === store
      ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
    expect((await read(role)).status, String(role)).toBe(status);
  }
  const head = await f.request(path, all, 'HEAD');
  expect(head.headers.get('cache-control')).toContain('no-store');
  expect(head.status).toBe(200);
  expect(await head.text()).toBe('');
  for (const name of ['content-length', 'x-store-id', 'x-admin-id', 'x-supplier-id', 'x-tenant-id', 'x-http-method-override'])
    expect((await read(all, '', { [name]: '1' })).status).toBe(400);
  for (const query of ['?id=1', '?type=2', '?menu_name=copy_product_apikey', '?url=https://example.invalid'])
    expect((await read(all, query)).status).toBe(400);
  await f.db.update(systemRole).set({ rules: base }).where(eq(systemRole.id, 8100));
  try { expect((await read()).status).toBe(ApiErrorCode.ERR_AUTH); }
  finally { await f.db.update(systemRole).set({ rules: all }).where(eq(systemRole.id, 8100)); }
});
