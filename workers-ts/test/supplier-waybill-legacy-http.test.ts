import { and, eq, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { createContainerFromDb } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { expressCompany, storeConfig, systemAdmin, systemMenus, systemRole, systemSupplier } from '@/models/schema';
import { supplierapiRoutes } from '@/routes/supplierapi';
import { StoreScopedConfigService } from '@/services/store/StoreScopedConfigService';
import { requiredSupplierPermissions, SupplierPermissionService } from '@/services/supplier/SupplierPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken, md5 } from '@/utils/jwt';
import { financeMemoryPostgres } from './helpers/financePostgres';

const app = new Hono<AppHonoEnv>();
const env = { APP_KEY: crypto.randomUUID(), UPSTASH_REDIS_URL: '', UPSTASH_REDIS_TOKEN: '',
  CRMEB_ONEPASS_ACCESS_KEY: 'synthetic-' + crypto.randomUUID(), CRMEB_ONEPASS_SECRET_KEY: 'synthetic-' + crypto.randomUUID() } as Env;
const sheet = '/supplierapi/order/sheet_info', catalog = '/supplierapi/order/express/temp', query = catalog + '?com=SF';
const keys = ['supplier.order.view', 'supplier.config.view', 'supplier.waybill.manage'];
const all = keys.join(','), tokens = new Map<number, string>();
let f: Awaited<ReturnType<typeof financeMemoryPostgres>>;
const remote = vi.fn<typeof fetch>();
let onCatalog: (() => Promise<void>) | undefined;
let reads = 0;
const calls: string[] = [];
const snapshot = () => f.db.select().from(storeConfig).orderBy(storeConfig.id);
const settings = (id: number) => ({ open: '1', id: '4', temp_id: 'SF-' + id, to_address: '发件地址-' + id,
  to_name: '发件人-' + id, to_tel: '1380000000' + id, siid: id === 8 ? 'PRIVATEPRINTER' : '' });
const scope = (name: string) => and(eq(storeConfig.type, 2), eq(storeConfig.relationId, 7), eq(storeConfig.keyName, 'store_config_export_' + name));

beforeAll(async () => {
  f = await financeMemoryPostgres([systemSupplier, systemAdmin, systemMenus, systemRole, expressCompany, storeConfig], { namespace: 'public' });
  expect(f.isMemory).toBe(true);
  // No platform config, order history, carrier jobs or payment records.
  const container = createContainerFromDb(new Proxy(f.db, {
    get(target, name, receiver) {
      if (name !== 'transaction') return Reflect.get(target, name, receiver);
      return (read: Parameters<typeof f.db.transaction>[0]) => f.db.transaction(async tx => {
        const result = await read(tx);
        const [row] = await tx.execute(sql`select current_setting('transaction_isolation') as mode,
          current_setting('transaction_read_only') as ro`);
        expect(row).toMatchObject({ mode: 'repeatable read', ro: 'on' });
        reads++;
        return result;
      });
    },
  }));
  app.use('*', async (c, next) => { c.set('container', container); await next(); });
  app.onError(errorHandler); app.route('/supplierapi', supplierapiRoutes);
  await f.db.insert(systemSupplier).values([{ id: 7, adminId: 71 }, { id: 8, adminId: 81 }]);
  await f.db.insert(systemMenus).values([sheet, catalog].map((apiUrl, i) => ({
    id: 102 + i, type: 4, authType: 2, access: 1, apiUrl, methods: 'GET|HEAD',
  })));
  const roles = [all, keys.slice(1).join(','), keys.slice(0, 2).join(','), [keys[0], keys[2]].join(','),
    '102,103', 'supplier.order.manage,supplier.config.manage,supplier.waybill.view', all];
  await f.db.insert(systemRole).values(roles.map((rules, i) => ({ id: 72 + i, rules, type: 4, relationId: i === 6 ? 8 : 7 })));
  const actors = [71, 72, 73, 74, 75, 76, 77, 78, 81];
  await f.db.insert(systemAdmin).values(actors.map(id => ({ id, adminType: 4, relationId: id === 81 ? 8 : 7,
    roles: String(id), level: 1, account: 'synthetic-' + id })));
  for (const id of actors) tokens.set(id, (await createToken(id, 'supplier', md5(''), env.APP_KEY)).token);
  tokens.set(1, (await createToken(72, 'admin', md5(''), env.APP_KEY)).token);
  await f.db.insert(expressCompany).values([{ id: 4, code: 'SF', name: '顺丰', key: 'PRIVATE' },
    { id: 6, code: 'HIDDEN', name: '停用', status: 0 }]);
  remote.mockImplementation(async (input, init) => {
    calls.push(String(input));
    if (String(input) === 'https://sms.crmeb.net/api/v2/user/login' && init?.method === 'POST')
      return Response.json({ status: 200, data: { access_token: 'PRIVATE' } });
    if (String(input) !== 'https://sms.crmeb.net/api/v2/expr_dump/temp?com=SF' || init?.method !== 'GET')
      throw Error('Unexpected request');
    await onCatalog?.();
    return Response.json({ status: 200, data: [{ title: '模板', temp_id: 'SF-1', token: 'PRIVATE' }] });
  });
  vi.stubGlobal('fetch', remote);
}, 30000);

beforeEach(async () => {
  onCatalog = undefined; reads = 0; calls.length = 0; remote.mockClear();
  await f.db.delete(storeConfig);
  for (const relationId of [7, 8]) await f.db.insert(storeConfig).values(Object.entries(settings(relationId))
    .map(([name, value]) => ({ type: 2, relationId, keyName: 'store_config_export_' + name, value: JSON.stringify(value) })));
  await f.db.insert(storeConfig).values({ type: 1, relationId: 7, keyName: 'store_config_export_to_name', value: 'PRIVATE' });
});
afterEach(() => {
  for (const url of calls) expect(url).toMatch(/^https:\/\/sms\.crmeb\.net\/api\/v2\/(?:user\/login|expr_dump\/temp\?com=SF)$/u);
});
afterAll(async () => { vi.unstubAllGlobals(); await f?.close(); });

async function request(url: string, who = 72, extra: Record<string, string> = {}, method = 'GET') {
  const headers = new Headers(extra);
  if (who) headers.set('Authorization', 'Bearer ' + tokens.get(who));
  const res = await app.request(url, { method, headers }, env);
  expect(res.headers.get('cache-control')).toContain('private, no-store');
  expect(res.headers.get('referrer-policy')).toBe('no-referrer');
  return res;
}
async function get(url: string, who = 72, headers?: Record<string, string>) {
  const res = await request(url, who, headers);
  const body = await res.json<{ status: number; data: unknown }>();
  expect(JSON.stringify(body)).not.toMatch(/PRIVATE|synthetic-|siid|supplier_id|relation_id|account|secret_key/u);
  if (body.status !== 200) expect(body.data).toBeNull();
  return body;
}

it('checks the separate expr path, denies tenant overrides and projects only permitted template fields', async () => {
  const path = '/supplierapi/order/expr/temp', url = path + '?com=SF';
  expect(requiredSupplierPermissions('GET', path)).toEqual(keys);
  expect(requiredSupplierPermissions('PUT', path)).toBeNull();
  for (const id of [0, 1, 73, 74, 75, 76, 77, 78]) expect((await get(url, id)).data).toBeNull();
  expect((await get(url, 72, { 'X-Supplier-Id': '8' })).status).toBe(400);
  for (const bad of [path, url + '&com=SF', url + '&store_id=8']) expect((await get(bad)).status).toBe(400);
  expect((await request(url, 72, {}, 'HEAD')).status).toBe(405);
  expect(remote).not.toHaveBeenCalled();
  expect((await get(url)).data).toEqual({ data: [{ title: '模板', temp_id: 'SF-1', pic: '' }] });
  expect(reads).toBe(2);
});

it('keeps previously generic numeric menu reads at order.view and requires all three capabilities', async () => {
  for (const url of [sheet, catalog]) for (const method of ['GET', 'HEAD'])
    expect(requiredSupplierPermissions(method, url)).toEqual(keys);
  expect(requiredSupplierPermissions('GET', '/supplierapi/order/express/4')).toEqual(['supplier.order.view']);
  const granted = await new SupplierPermissionService(f.db).permissionsFor({ id: 76, roles: '76', isPrimary: false }, 7);
  expect([...granted]).toEqual(['supplier.order.view']);
  for (const url of [sheet, query]) {
    expect((await get(url, 0)).status).toBe(ApiErrorCode.ERR_LOGIN);
    expect((await get(url, 1)).status).toBe(ApiErrorCode.ERR_BANNED);
    for (const actor of [73, 74, 75, 76, 77, 78]) expect((await get(url, actor)).status, String(actor)).toBe(ApiErrorCode.ERR_AUTH);
  }
  expect(calls).toHaveLength(0);
});

it('uses the authenticated tenant and the existing scoped fulfillment configuration, never the platform or a store', async () => {
  const before = await snapshot();
  for (const id of [7, 8]) {
    const configured = await new StoreScopedConfigService(createContainerFromDb(f.db)).listSupplierConfig(id, 'store_electronic_sheet');
    const values = Object.fromEntries(configured.groups[0].fields.map(row => [row.key.slice('store_config_export_'.length), row.value]));
    const result = await get(sheet, id === 7 ? 72 : 81);
    expect(result.data).toStrictEqual({ to_name: '发件人-' + id, id: '4', to_tel: values.to_tel, to_add: values.to_address,
      express_temp_id: values.temp_id });
  }
  expect(reads).toBe(2);
  expect((await get(sheet, 71)).status).toBe(200);
  expect(await (await request(sheet, 72, {}, 'HEAD')).text()).toBe('');
  expect(await snapshot()).toEqual(before);
  expect(calls).toHaveLength(0);
});

it('rejects identity overrides, duplicate input, ambiguous configuration and provider lookups on HEAD or prefetch', async () => {
  for (const path of [sheet + '?supplier_id=8', catalog, query + '&com=SF', query + '&other=1', catalog + '?com=%ff'])
    expect((await get(path)).status, path).toBe(400);
  for (const name of ['x-supplier-id', 'x-merchant-id', 'x-store-id', 'content-length'])
    expect((await get(query, 72, { [name]: '8' })).status).toBe(400);
  expect((await get(query, 72, { purpose: 'prefetch' })).status).toBe(400);
  expect((await request(query, 72, {}, 'HEAD')).status).toBe(405);
  expect((await get(catalog + '?com=HIDDEN')).status).toBe(404);
  await f.db.insert(storeConfig).values({ type: 2, relationId: 7, keyName: 'store_config_export_open', value: '1' });
  expect((await get(sheet)).status).toBe(503);
  expect((await get(query)).status).toBe(503);
  expect((await get(sheet, 81)).status).toBe(200);
  expect(calls).toHaveLength(0);
});

it('uses only the tenant printer flag and projects the catalog after two read-only checks', async () => {
  const before = await snapshot();
  for (const id of [72, 81]) {
    expect((await get(query, id)).data).toEqual({ data: [{ title: '模板', temp_id: 'SF-1', pic: '' }] });
    const options = remote.mock.calls.at(-1)?.[1];
    expect(new Headers(options?.headers).get('version')).toBe(id === 72 ? 'v1.1' : null);
    expect(options?.redirect).toBe('manual');
  }
  expect(reads).toBe(4);
  expect(await snapshot()).toEqual(before);
});

it('discards stale provider results after tenant configuration changes or permission revocation', async () => {
  onCatalog = async () => { await f.db.update(storeConfig).set({ value: 'CHANGEDPRINTER' }).where(scope('siid')); };
  expect((await get(query)).status).toBe(409);
  onCatalog = async () => { await f.db.update(systemRole).set({ rules: 'supplier.order.view' }).where(eq(systemRole.id, 72)); };
  try { expect((await get(query)).status).toBe(ApiErrorCode.ERR_AUTH); }
  finally { await f.db.update(systemRole).set({ rules: all }).where(eq(systemRole.id, 72)); }
});
