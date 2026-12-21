import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { build, transformSync } from 'esbuild';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemLog, systemMenus, systemRole, storeProductVirtual, storeProduct, storeProductAttrValue, storeProductStockRecord } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { parseVirtualCardSheet } from '@/services/admin/AdminVirtualCardSheet';
import { normalizeVirtualCardImport } from '@/services/product/VirtualProductInventoryService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken, md5 } from '@/utils/jwt';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session, redis, buckets } = vi.hoisted(() => ({
  session: vi.fn(), redis: { get: vi.fn(), set: vi.fn() }, buckets: new Map<string, { type: string; uid: number; token: string }>(),
}));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
vi.mock('@/utils/cache', async original => ({ ...await original<typeof import('@/utils/cache')>(),
  getRedis: () => redis, getTokenBucket: async (key: string) => buckets.get(key) ?? null,
}));
const path = '/adminapi/product/product/import_card', upload = path + '/file';
const grant = 'product_card_import.manage', full = 'product.manage,' + grant + ',product_card_template.view';
const input = '卡号\t卡密\r\n00018640321111111111\t0004\r\n\tprivate-card-2\r\n00018640321111111111\t0004\r\n';
const expected = [{ key: '00018640321111111111', value: '0004' }, { key: '', value: 'private-card-2' },
  { key: '00018640321111111111', value: '0004' }];
const media = 'text/tab-separated-values; charset=utf-8';
const cache = new Map<string, string>(), tokens: string[] = [];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external services'));
  f = await adminLegacyHttp([systemLog, storeProductVirtual, storeProduct, storeProductAttrValue, storeProductStockRecord],
    [full, 'product.manage', grant, 'product.manage,9181', full + ',product.view', full + ',product.export']);
  session.mockReturnValue(f.session);
  f.env.UPSTASH_REDIS_URL = 'https://synthetic.invalid';
  f.env.UPSTASH_REDIS_TOKEN = crypto.randomUUID();
  await f.db.insert(systemMenus).values({ id: 9181, type: 1, access: 1, authType: 2,
    methods: 'GET', apiUrl: 'product/product/import_card', uniqueAuth: grant });
  await f.db.update(systemAdmin).set({ divisionId: 4 }).where(eq(systemAdmin.id, 8104));
  const admins = await f.db.select().from(systemAdmin).orderBy(systemAdmin.id);
  for (const [i, { id, pwd }] of [...admins, admins[0]].entries()) {
    tokens[i] = (await createToken(id, 'admin', md5(pwd), f.env.APP_KEY, 'cinashop', undefined, crypto.randomUUID())).token;
  }
}, 30000);
beforeEach(async () => {
  buckets.clear(); cache.clear();
  tokens.forEach((token, i) => buckets.set(md5(token), { token, uid: 8100 + (i === 6 ? 0 : i), type: 'admin' }));
  await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id, 8100));
  redis.get.mockReset().mockImplementation(async key => cache.get(key) ?? null);
  redis.set.mockReset().mockImplementation(async (key, value) => { cache.set(key, value); return 'OK'; });
});
afterAll(async () => { expect(fetch).not.toHaveBeenCalled(); vi.restoreAllMocks(); await f?.close(); });

async function call(url: string, id = 0, method = 'GET', data?: string | Uint8Array<ArrayBuffer>, extra: Record<string,string> = {}) {
  const response = await f.request(url, null, method, data, { Authorization: 'Bearer ' + tokens[id], 'Content-Type': media, ...extra });
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const raw = await response.text();
  if (method === 'HEAD') { expect(raw).toBe(''); return { status: response.status }; }
  const result = JSON.parse(raw);
  if (method !== 'GET' || result.status !== 200) {
    for (const value of ['private-card', '00018640321111111111', '"0004"']) expect(raw).not.toContain(value);
  }
  return result;
}
async function stage(text = input, contentType = media) {
  const result = await call(upload, 0, 'POST', text, { 'Content-Type': contentType });
  expect(result).toMatchObject({ status: 200, data: { file: expect.any(String), count: expect.any(Number) } });
  return path + '?file=' + result.data.file;
}

it('binds the original file parameter to a private session and preserves leading zeros, password-only rows and duplicates', async () => {
  const php = readFileSync('test/fixtures/php-admin-source/src/api/product.js', 'utf8');
  expect(php).toMatch(/function importCard\(data\)[^}]+url: 'product\/product\/import_card',\s*method: 'get',\s*params: data/u);
  const url = await stage();
  expect(cache.size).toBe(1);
  expect(redis.set).toHaveBeenCalledWith(expect.stringMatching(/^admin:virtual-card:file:[\da-f]{64}$/u),
    expect.stringMatching(/^v1\.[\w-]+$/u), { ex: 90 });
  const stored = JSON.stringify([...cache]);
  for (const value of [tokens[0], 'private-card-2', '00018640321111111111', url.split('=')[1]]) expect(stored).not.toContain(value);
  expect((await call(url)).data).toStrictEqual(expected);
  expect((await call(url, 0, 'HEAD')).status).toBe(200);
  expect(normalizeVirtualCardImport((await call(url)).data)).toEqual({
    cards: [{ cardNo: expected[0].key, cardPwd: '0004' }, { cardNo: '', cardPwd: 'private-card-2' }], requestDuplicates: 1,
  });
  expect(await f.db.select().from(storeProductVirtual)).toEqual([]);
  expect(await f.db.select().from(systemLog)).toEqual([]);
  expect(redis.set).toHaveBeenCalledOnce();
});

it('parses the actual two-column Excel template, skipping the instructions and rejecting active or ambiguous cells', async () => {
  const template = await f.request('/adminapi/export/storeProductCardTemplate', null, 'GET', undefined,
    { Authorization: 'Bearer ' + tokens[0], Accept: 'application/vnd.ms-excel' });
  const xml = await template.text();
  const number = '<Cell><Data ss:Type="String">00000000000000000023</Data></Cell>';
  const secret = '<Cell><Data ss:Type="String">private-card&amp;&lt;&#x30;</Data></Cell>';
  const row = '<Row>' + number + secret + '</Row>';
  const fill = (data: string) => xml.replace('</Table>', data + '</Table>');
  const result = await call(await stage(fill(row + '<Row>' + secret.replace('<Cell>', '<Cell ss:Index="2">') + '</Row>'), 'application/xml'));
  expect(result.data).toEqual([{ key: '00000000000000000023', value: 'private-card&<0' }, { key: '', value: 'private-card&<0' }]);
  for (const bad of [xml, '<!DOCTYPE doc>' + fill(row), fill(row.replace('String', 'Number')), fill(row.replace('<Cell>', '<Cell ss:Formula="=1">')),
    fill(row.replace('</Row>', number + '</Row>')), fill(row.replace('&amp;', '&external;')), fill(row.replace('</Row>', '</Cell>')),
    fill(row.replace('<Row>', '<Row ss:Index="9">')), fill(row).replace('商品卡密', 'Other'), fill(row + row).replace('<Table>', '<Table ss:Hidden="1">')])
    expect(() => parseVirtualCardSheet(bad)).toThrow();
});

it('refuses invalid transport, oversize or malformed input without any file write', async () => {
  for (const data of ['卡号\t卡密', '卡号\t卡密\n123', '卡号\t卡密\n12\t', '卡号\t卡密\n\tabc\tc',
    '卡号\t卡密\n\t' + 'a'.repeat(256), '卡号\t卡密\n' + '1\tabc\n'.repeat(1001), input + 'a\tb\0',
    new Uint8Array([255]), 'a'.repeat(2 * 1024 * 1024 + 1)])
    expect((await call(upload, 0, 'POST', data)).status).toBe(400);
  const invalidHeaders: Record<string, string>[] = [{ 'Content-Type': 'application/json' }, { 'Content-Encoding': 'gzip' }, { 'X-Store-Id': '1' }];
  for (const extra of invalidHeaders)
    expect((await call(upload, 0, 'POST', input, extra)).status).toBe(400);
  expect(parseVirtualCardSheet('卡号\t卡密\n' + '\t9999\n'.repeat(1000))).toHaveLength(1000);
  expect(redis.set).not.toHaveBeenCalled();
});

it('enforces both live grants, rejects numeric grants, divisions, path injection and tenant overrides', async () => {
  const url = await stage();
  expect(requiredAdminPermission('POST', upload)).toBe(grant);
  for (const verb of ['GET', 'HEAD']) expect(requiredAdminPermission(verb, path)).toBe(grant);
  for (const id of [1, 2, 3, 4]) {
    expect((await call(url, id)).status).toBe(ApiErrorCode.ERR_AUTH);
    expect((await call(upload, id, 'POST', input)).status).toBe(ApiErrorCode.ERR_AUTH);
  }
  for (const suffix of ['', '?file=../secret', '?file=https://example.invalid', '?file=%2Fmedia%2Fasset',
    '?file=x&file=y', '?file=x&uid=1', '?file=%ff']) expect((await call(path + suffix)).status).toBe(400);
  expect((await call(url, 0, 'GET', undefined, { 'X-Supplier-Id': '1' })).status).toBe(400);
  expect(redis.get).not.toHaveBeenCalled();
  expect(redis.set).toHaveBeenCalledOnce();
  for (const id of [5, 6]) expect((await call(url, id)).status).toBe(400);
  const envelope = [...cache.values()][0];
  redis.get.mockResolvedValueOnce(envelope);
  expect((await call(url, 6)).status).toBe(400);
});

it('rejects expired, replaced or corrupted uploads and fails closed if storage fails', async () => {
  const first = await stage(), second = await stage();
  expect(first).not.toBe(second);
  expect(cache.size).toBe(1);
  expect((await call(first)).status).toBe(400);
  const value = [...cache.values()][0];
  redis.get.mockResolvedValueOnce('v1.' + (value[3] === 'a' ? 'b' : 'a') + value.slice(4));
  expect((await call(second)).status).toBe(400);
  redis.get.mockRejectedValueOnce(Error('private-card'));
  expect((await call(second)).status).toBe(503);
  redis.set.mockRejectedValueOnce(Error('private-card'));
  expect((await call(upload, 0, 'POST', input)).status).toBe(503);
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 91000);
  try { expect((await call(second)).status).toBe(400); }
  finally { clock.mockRestore(); }
});

it('withholds results when the administrator logs out or loses permission during the external read', async () => {
  const url = await stage();
  redis.get.mockImplementationOnce(async key => {
    await f.db.update(systemRole).set({ rules: grant }).where(eq(systemRole.id, 8100));
    return cache.get(key);
  });
  expect(await call(url)).toMatchObject({ status: ApiErrorCode.ERR_AUTH, data: null });
  await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id, 8100));
  redis.get.mockImplementationOnce(async key => { buckets.clear(); return cache.get(key); });
  expect(await call(url)).toMatchObject({ status: ApiErrorCode.ERR_LOGIN, data: null });
});

it('runs the actual Admin client through Axios with confirmation, cancellation and replacement-session checks', async () => {
  const admin = resolve(import.meta.dirname, '../../view/admin-ts');
  const compiled = await build({ bundle: true, write: false, platform: 'node', format: 'cjs', external: ['axios'],
    alias: { '@': resolve(admin, 'src') }, define: { 'import.meta.env.DEV': 'false' }, stdin: { resolveDir: admin, contents:
      "export { apiAdminVirtualInventory, apiAdminVirtualInventoryImport } from './src/api/product'; export * from './src/api/virtualCardFile'; export { default as request } from './src/utils/request';" } });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', compiled.outputFiles[0].text)(createRequire(resolve(admin, 'package.json')), module, module.exports);
  type Wire = { method: string; data?: File | string; headers: { toJSON(): Record<string,string> } };
  const client = module.exports as {
    apiAdminVirtualInventoryImport: InventoryWrite;
    apiAdminVirtualInventory: InventoryRead;
    request: { defaults: { adapter?: (wire: Wire) => Promise<unknown> }; getUri(wire: Wire): string };
    readVirtualCardFile(file: File, current: () => boolean, confirm: (n: number) => Promise<boolean>): Promise<unknown>;
  };
  let token = tokens[0];
  vi.stubGlobal('localStorage', { getItem: () => token });
  const paths: string[] = [];
  client.request.defaults.adapter = async wire => {
    const url = client.request.getUri(wire);
    paths.push(url);
    const response = await f.request(url, null, wire.method.toUpperCase(), typeof wire.data === 'string' ? wire.data : await wire.data?.text(), wire.headers.toJSON());
    return { data: await response.json(), status: response.status, headers: {}, config: wire };
  };
  const file = new File([input], 'private-card.tsv', { type: 'text/tab-separated-values' });
  try {
    const confirm = vi.fn(async () => true);
    expect(await client.readVirtualCardFile(file, () => true, confirm)).toEqual(expected.map(row => ({ card_no: row.key, card_pwd: row.value })));
    expect(confirm).toHaveBeenCalledWith(3);
    expect(paths).toEqual([upload, expect.stringMatching(/^\/adminapi\/product\/product\/import_card\?file=[0-9a-f-]+$/u)]);
    expect(await client.readVirtualCardFile(file, () => true, async () => false)).toBeNull();
    let current = true;
    await expect(client.readVirtualCardFile(file, () => current, async () => { current = false; return true; })).rejects.toThrow('已变化');
    await expect(client.readVirtualCardFile(file, () => true, async () => { token = tokens[6]; return true; })).rejects.toThrow('已变化');
    expect(paths.slice(2)).toEqual([upload, upload, upload]);
    expect(redis.get).toHaveBeenCalledOnce();
    token = tokens[0];
    await exercisePage(client, file);
  } finally { vi.unstubAllGlobals(); }
}, 15000);

// Execute the page's actual setup and file change handler with the client
// above, including the actual POST and inventory transaction.
type InventoryRead = (id: number, params: { attr_unique?: string }) => Promise<unknown>;
type InventoryWrite = (id: number, body: { attr_unique: string; cards: { card_no: string; card_pwd: string }[] }) => Promise<unknown>;
async function exercisePage(client: { apiAdminVirtualInventoryImport: InventoryWrite; apiAdminVirtualInventory: InventoryRead }, file: File) {
  const admin = resolve(import.meta.dirname, '../../view/admin-ts'), req = createRequire(resolve(admin, 'package.json'));
  const { parse, compileScript, compileTemplate } = req('@vue/compiler-sfc');
  const filename = resolve(admin, 'src/pages/product/VirtualInventory.vue');
  const { descriptor } = parse(readFileSync(filename, 'utf8'), { filename });
  const script = compileScript(descriptor, { id: 'card-file' });
  const template = compileTemplate({ source: descriptor.template.content, filename, id: 'card-file',
    compilerOptions: { bindingMetadata: script.bindings } });
  expect(template.errors).toEqual([]);
  expect(template.code).toContain('importFile');
  await f.db.insert(storeProduct).values({ id: 42, productType: 1, stock: 5, isDel: 0 });
  await f.db.insert(storeProductAttrValue).values([
    { id: 21, productId: 42, unique: 'sku-A', suk: '红款', stock: 2, sumStock: 5 },
    { id: 22, productId: 42, unique: 'sku-B', suk: '蓝款', stock: 3, sumStock: 3 },
  ]);
  const confirm = vi.fn().mockResolvedValue(true), write = vi.fn(client.apiAdminVirtualInventoryImport);
  const inventory = vi.fn(client.apiAdminVirtualInventory);
  const error = vi.fn(), success = vi.fn();
  let unmount = () => {};
  const modules: Record<string, unknown> = {
    vue: { ...req('vue'), onMounted: () => {}, onBeforeUnmount: (fn: () => void) => { unmount = fn; } },
    'vue-router': { useRouter: () => ({}), useRoute: () => ({ params: { id: '42' } }) },
    'element-plus': { ElMessageBox: { confirm }, ElMessage: { error, success } },
    '@element-plus/icons-vue': {}, '@/api/virtualCardFile': client,
    '@/api/product': { apiAdminVirtualInventory: inventory, apiAdminVirtualInventoryImport: write },
  };
  const compiled = transformSync(script.content, { loader: 'ts', format: 'cjs', target: 'es2022' });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', compiled.code)((name: string) => modules[name], module, module.exports);
  type Page = { load(): Promise<void>; importFile(event: unknown): Promise<void>; importing: { value: boolean } };
  const vm = (module.exports as { default: { setup(p: object, ctx: object): Page } }).default.setup({}, { expose() {} });
  await vm.load();
  const select = async (source: File) => {
    const target = { files: [source], value: 'local' };
    await vm.importFile({ target });
    expect(target.value).toBe('');
    expect(vm.importing.value).toBe(false);
  };
  await select(file);
  expect(await inventory.mock.results[0].value).toMatchObject({ selected_attr_unique: 'sku-A',
    skus: [{ unique: 'sku-A', total_cards: 0 }, { unique: 'sku-B', total_cards: 0 }] });
  expect(confirm.mock.calls[0][0]).toContain('红款');
  expect(confirm.mock.calls[0][0]).not.toContain('private-card');
  expect(write).toHaveBeenCalledWith(42, { attr_unique: 'sku-A', cards: expected.map(row => ({ card_no: row.key, card_pwd: row.value })) });
  expect(success).toHaveBeenCalledWith('新增 2 条，已有 0 条，文件内重复 1 条');
  const refreshed = await inventory.mock.results[1].value;
  expect(refreshed).toMatchObject({ selected_attr_unique: 'sku-A',
    skus: [{ unique: 'sku-A', total_cards: 2, stock: 4 }, { unique: 'sku-B', total_cards: 0, stock: 3 }] });
  expect(JSON.stringify(refreshed)).not.toContain('private-card');
  confirm.mockRejectedValueOnce('cancel');
  await select(file);
  expect(error).not.toHaveBeenCalled();
  const large = '卡号\t卡密\n' + ('\t' + '文'.repeat(255) + '\n').repeat(800);
  await select(new File([large], 'large.tsv'));
  expect(error).toHaveBeenCalledWith(expect.stringContaining('512 KiB'));
  confirm.mockImplementationOnce(async () => { unmount(); });
  await select(file);
  expect(write).toHaveBeenCalledOnce();
  const [id, payload] = write.mock.calls[0];
  const submit = client.apiAdminVirtualInventoryImport;
  expect(await submit(id, payload)).toMatchObject({ inserted: 0, skipped_existing: 2, skipped_request_duplicates: 1,
    total_cards: 2, sku_stock: 4, product_stock: 7 });
  const rows = () => f.db.select().from(storeProductVirtual).orderBy(storeProductVirtual.id);
  const cards = await rows();
  expect(cards).toMatchObject(expected.slice(0, 2).map(({ key, value }) => ({
    productId: id, attrUnique: 'sku-A', cardNo: key, cardPwd: value,
  })));
  // Product capacity is checked after inserting candidates, inside the transaction.
  await f.db.update(storeProduct).set({ stock: 2147483647 }).where(eq(storeProduct.id, id));
  await expect(submit(id, { ...payload, attr_unique: 'sku-B' })).rejects.toThrow('商品库存超过安全范围');
  expect(await rows()).toEqual(cards);
  expect(await f.db.select().from(storeProductAttrValue).orderBy(storeProductAttrValue.id)).toMatchObject([
    { unique: 'sku-A   ', stock: 4, sumStock: 7 }, { unique: 'sku-B   ', stock: 3, sumStock: 3 },
  ]);
  expect(await f.db.select().from(storeProductStockRecord)).toMatchObject([{ productId: id, unique: 'sku-A', number: 2 }]);
}
