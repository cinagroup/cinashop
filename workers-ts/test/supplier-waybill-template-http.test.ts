import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { createContainerFromDb } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { expressCompany, storeConfig, systemAdmin, systemMenus, systemRole, systemSupplier } from '@/models/schema';
import { supplierapiRoutes } from '@/routes/supplierapi';
import { requiredSupplierPermissions, SupplierPermissionService } from '@/services/supplier/SupplierPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken, md5 } from '@/utils/jwt';
import { financeMemoryPostgres } from './helpers/financePostgres';

const path = '/supplierapi/order/express/temp', query = '?com=SF_01';
const login = 'https://sms.crmeb.net/api/v2/user/login';
const catalog = 'https://sms.crmeb.net/api/v2/expr_dump/temp' + query;
const env = { APP_KEY: crypto.randomUUID(), UPSTASH_REDIS_URL: '', UPSTASH_REDIS_TOKEN: '',
  CRMEB_ONEPASS_SECRET_KEY: 'privateFixtureSecret' } as Env;
const app = new Hono<AppHonoEnv>();
const tokens = new Map<number, string>();
const grants = 'supplier.order.view,supplier.waybill.manage,supplier.config.view';
const carrier = { id: 45, code: 'SF_01', name: '测试快递', status: 1, isShow: 1, account: 'privateFixtureAccount' };
const printer = { type: 2, relationId: 7, keyName: 'store_config_export_siid', value: JSON.stringify('PRINTER007') };
const first = { title: '合成模板', temp_id: 'SF-1', pic: 'https://img.example/sf.png' };
const second = { title: '备用模板', temp_id: '0002', pic: '' };
const expected = { status: 200, msg: 'ok', data: { data: [first, second] } };
const templates = () => Response.json({ status: 200, data: { account: 'privateFixtureAccount', data: [
  { ...first, secret: 'privateFixtureSecret' }, { title: second.title, tempId: second.temp_id, pic: '' },
] } });

it('binds the carrier selector to the archived order client and keeps the two legacy Supplier actions distinct', () => {
  const audit = (name: string) => JSON.parse(readFileSync(resolve(import.meta.dirname, '../audit', name), 'utf8'));
  const source = audit('delivery-author-source-binding-20261026.json').PHP_sources
    .find((row: { file: string }) => row.file === 'view/admin/src/api/order.js').raw_utf8 as string;
  expect(createHash('sha256').update(source).digest('hex')).toBe('840da69ab157925b165b2f184eee632bf5376a254c3e0745ba538121037b38b3');
  expect(source).toMatch(/@param \{com\}[^\n]*\n \*\/\nexport function orderExpressTemp\(data\) \{[^}]*url: '\/order\/express\/temp',\s*method: 'get',\s*params: data/);
  const routes = audit('legacy-route-authority.json').surfaces.supplier as { path: string; method: string; target: string }[];
  const action = (url: string) => routes.filter(route => route.path === url && route.method === 'GET').map(row => row.target);
  expect(action(path)).toEqual(['Order/express_temp']);
  expect(action('/supplierapi/order/expr/temp')).toEqual(['v1.order.StoreOrder/expr_temp']);
  const mounted = supplierapiRoutes.routes.filter(row => row.method === 'GET').map(row => row.path);
  expect(mounted.filter(row => row === '/order/express/temp')).toHaveLength(1);
  expect(mounted.filter(row => row === '/order/expr/temp')).toHaveLength(1);
  expect(mounted.indexOf('/order/express/temp')).toBeLessThan(mounted.indexOf('/order/express/:id'));
});

describe('Supplier waybill template lookup through the registered order route', () => {
  let f: Awaited<ReturnType<typeof financeMemoryPostgres>>;
  let duringQuery: (() => Promise<unknown>) | undefined;
  let reply = templates;
  const queries = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url) === catalog);

  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
      if (String(input) === login) return Response.json({ status: 200, data: { access_token: 'privateFixtureToken' } });
      if (String(input) !== catalog) throw Error('Unexpected provider request');
      await duringQuery?.();
      return reply();
    });
    // No order, job, shipment, recipient or platform config tables.
    f = await financeMemoryPostgres([systemAdmin, systemSupplier, systemRole, systemMenus, expressCompany, storeConfig],
      { namespace: 'public' });
    expect(f.isMemory).toBe(true);
    await f.db.insert(systemSupplier).values([{ id: 7, adminId: 71 }, { id: 8, adminId: 81 }]);
    await f.db.insert(systemMenus).values({ id: 31, type: 4, authType: 2, access: 1, methods: 'GET|HEAD', apiUrl: path });
    await f.db.insert(systemMenus).values({ id: 32, type: 4, authType: 2, access: 1, methods: 'POST', apiUrl: '/supplierapi/config' });
    const roles = [grants, 'supplier.order.manage,supplier.waybill.manage', 'supplier.order.view,supplier.config.view',
      'supplier.waybill.manage,supplier.config.view', '31', grants, '31,supplier.waybill.manage,supplier.config.manage', '32'];
    await f.db.insert(systemRole).values(roles.map((rules, i) => ({ id: i + 72, relationId: i === 5 ? 8 : 7, type: 4, rules })));
    const ids = [71, 72, 73, 74, 75, 76, 77, 78, 79, 81];
    await f.db.insert(systemAdmin).values(ids.map(id => ({
      id, account: 'fixture-' + id, adminType: 4, roles: String(id), level: 1, relationId: id === 81 ? 8 : 7,
    })));
    for (const id of ids) tokens.set(id, (await createToken(id, 'supplier', md5(''), env.APP_KEY)).token);
    tokens.set(1, (await createToken(71, 'admin', md5(''), env.APP_KEY)).token);
    tokens.set(2, (await createToken(71, 'supplier', md5('stale'), env.APP_KEY)).token);
    const issuedAt = Math.floor(Date.now() / 1000) - 7 * 86400 - 10;
    tokens.set(3, (await createToken(72, 'supplier', md5(''), env.APP_KEY, 'fixture', issuedAt)).token);
    const container = createContainerFromDb(f.db);
    app.onError(errorHandler);
    app.use('*', async (c, next) => { c.set('container', container); await next(); });
    app.route('/supplierapi', supplierapiRoutes);
  }, 30000);
  beforeEach(async () => {
    vi.mocked(fetch).mockClear();
    env.CRMEB_ONEPASS_ACCESS_KEY = 'privateFixture' + crypto.randomUUID();
    duringQuery = undefined;
    reply = templates;
    await f.db.delete(expressCompany);
    await f.db.insert(expressCompany).values(carrier);
    await f.db.delete(storeConfig);
    await f.db.insert(storeConfig).values([{ ...printer, id: 51 },
      ...[7, 8].map(relationId => ({ type: 2, relationId, keyName: 'store_config_export_open', value: '1' })), ...[0, 1].map(type =>
      ({ ...printer, type, relationId: 8, value: 'OTHERSTORE8' }))]);
  });
  afterEach(() => {
    for (const [url, init] of vi.mocked(fetch).mock.calls) {
      expect([login, catalog]).toContain(String(url));
      expect(init?.redirect).toBe('manual');
      if (String(url) === login) {
        expect(init?.method).toBe('POST');
        const form = init?.body as FormData;
        expect(form.get('access_key')).toBe(env.CRMEB_ONEPASS_ACCESS_KEY);
        expect(form.get('secret_key')).toBe(env.CRMEB_ONEPASS_SECRET_KEY);
      } else {
        expect(init?.method).toBe('GET');
        expect(init?.body).toBeUndefined();
        expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer-privateFixtureToken');
        expect(JSON.stringify(init?.headers)).not.toMatch(/printer|siid|privateFixtureSecret|privateFixtureAccount|OTHERSTORE8/i);
      }
    }
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

  async function request(id = 72, suffix = query, method = 'GET', extra = {}, endpoint = path) {
    const headers = new Headers(extra);
    if (id) headers.set('Authorization', 'Bearer ' + tokens.get(id));
    const response = await app.request(endpoint + suffix, { method, headers }, env);
    expect(response.headers.get('cache-control')).toContain('private, no-store');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    return response;
  }
  async function read(id = 72, suffix = query, extra = {}) {
    const result = await (await request(id, suffix, 'GET', extra)).json<{ status: number; data: unknown }>();
    expect(JSON.stringify(result)).not.toMatch(/privateFixture|printer|siid|account|store_config|supplier_id/i);
    if (result.status !== 200) {
      expect(result.data).toBeNull();
      expect(JSON.stringify(result)).not.toMatch(/合成模板|备用模板|SF-1|img\.example|temp_id/);
    }
    return result;
  }
  const setPrinter = (value: string) => f.db.update(storeConfig).set({ value }).where(eq(storeConfig.id, 51));

  const expr = (id = 72, suffix = query, extra = {}) =>
    request(id, suffix, 'GET', extra, '/supplierapi/order/expr/temp').then(r => r.json<{ status: number; data: unknown }>());

  it('limits expr/temp to the safe catalog and uses only the authenticated tenant printer', async () => {
    const before = await f.db.select().from(storeConfig).orderBy(storeConfig.id);
    expect(await expr()).toEqual(expected);
    expect(await expr(81)).toEqual(expected);
    expect(queries().map(([, init]) => new Headers(init?.headers).get('version'))).toEqual([null, 'v1.1']);
    expect(await f.db.select().from(storeConfig).orderBy(storeConfig.id)).toEqual(before);
  });

  it('blocks unauthorized or ambiguous expr/temp requests before provider access', async () => {
    for (const id of [0, 1, 2, 73, 74, 75, 76, 77]) expect((await expr(id)).data).toBeNull();
    expect((await expr(72, '?com=UNKNOWN')).status).toBe(404);
    for (const suffix of ['', query + '&com=SF_01', query + '&supplier_id=8', query + '&siid=PRINTER007'])
      expect((await expr(72, suffix)).status).toBe(400);
    expect((await expr(72, query, { 'Content-Length': '1' })).status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('does not disclose expr/temp results after a printer change during lookup', async () => {
    duringQuery = async () => setPrinter('"CHANGED007"');
    expect(await expr()).toMatchObject({ status: 409, data: null });
    expect(queries()).toHaveLength(1);
  });

  it('matches temp ahead of :id and selects the protocol by the current supplier printer only', async () => {
    const before = await f.db.select().from(storeConfig).orderBy(storeConfig.id);
    for (const id of [71, 72, 78, 81]) expect(await read(id)).toEqual(expected);
    const head = await request(72, query, 'HEAD');
    expect(head.status).toBe(405);
    expect(await head.text()).toBe('');
    expect(await f.db.select().from(storeConfig).orderBy(storeConfig.id)).toEqual(before);
    await setPrinter('""');
    expect(await read()).toEqual(expected);
    await setPrinter('A'.repeat(50));
    expect(await read()).toEqual(expected);
    expect(vi.mocked(fetch).mock.calls.map(([url]) => String(url))).toEqual([login, ...Array(6).fill(catalog)]);
    expect(queries().map(([, init]) => new Headers(init?.headers).get('version')))
      .toEqual([null, null, null, 'v1.1', 'v1.1', null]);
  });

  it('requires all three live grants and never promotes a numeric order menu to configuration or issuance', async () => {
    expect(await new SupplierPermissionService(f.db).resolveManyRulePermissionKeys(['31'])).toEqual([['supplier.order.view']]);
    for (const [id, status] of [[0, ApiErrorCode.ERR_LOGIN], [1, ApiErrorCode.ERR_BANNED], [2, ApiErrorCode.ERR_EXPIRED],
      [3, ApiErrorCode.ERR_EXPIRED], ...[73, 74, 75, 76, 77].map(actor => [actor, ApiErrorCode.ERR_AUTH])]) {
      expect((await read(id)).status, String(id)).toBe(status);
    }
    expect(await (await request(76, query, 'HEAD')).text()).toBe('');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('protects the actual template save on both aliases without expanding numeric grants or changing the shell read', async () => {
    expect(await new SupplierPermissionService(f.db).resolveManyRulePermissionKeys(['32'])).toEqual([[]]);
    for (const method of ['GET', 'HEAD']) expect(requiredSupplierPermissions(method, '/supplierapi/config')).toEqual([]);
    for (const method of ['PUT', 'DELETE', 'PATCH']) expect(requiredSupplierPermissions(method, '/supplierapi/config')).toBeNull();
    const templateKey = 'store_config_export_temp_id';
    const rows = () => f.db.select().from(storeConfig).orderBy(storeConfig.id);
    const post = async (url: string, id: number, value: string) => (await app.request(url, {
      method: 'POST', headers: { Authorization: 'Bearer ' + tokens.get(id), 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'store_electronic_sheet', values: { [templateKey]: value } }),
    }, env)).json<{ status: number; data: unknown }>();
    for (const url of ['/supplierapi/config', '/supplierapi/system/config']) {
      const before = await rows();
      expect(requiredSupplierPermissions('POST', url)).toEqual(['supplier.config.manage']);
      for (const id of [72, 73, 74, 76, 77, 79]) {
        expect(await post(url, id, 'denied')).toMatchObject({ status: ApiErrorCode.ERR_AUTH, data: null });
      }
      expect(await rows()).toEqual(before);
      for (const id of [71, 78]) {
        const value = 'T-' + id;
        expect(await post(url, id, value)).toMatchObject({ status: 200, data: { updated: 1 } });
        expect((await rows()).filter(row => row.keyName === templateKey))
          .toMatchObject([{ relationId: 7, type: 2, value: JSON.stringify(value) }]);
      }
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('accepts only one canonical carrier code and no body, printer, tenant or order override', async () => {
    const write = await (await request(71, query, 'POST')).json<{ status: number; data: unknown }>();
    expect(write.status).toBe(501);
    expect(write.data).toBeNull();
    for (const suffix of ['', '?com=', '?com=SF_01%20', '?com=SF%2F01', '?com=顺丰', '?com=' + 'A'.repeat(51),
      query + '&com=SF_01', query + '&%63om=SF_01', query + '&supplier_id=8', query + '&order_id=7', query + '&siid=PRINTER007'])
      expect((await read(72, suffix)).status, suffix).toBe(400);
    for (const extra of [{ 'Content-Length': '8' }, { 'Transfer-Encoding': 'chunked' }])
      expect((await read(72, query, extra)).status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('requires a unique visible, active carrier and a valid, unambiguous printer setting before login', async () => {
    expect((await read(72, '?com=UNKNOWN')).status).toBe(404);
    for (const patch of [{ isShow: 0 }, { isShow: 1, status: 0 }]) {
      await f.db.update(expressCompany).set(patch).where(eq(expressCompany.id, 45));
      expect((await read()).status).toBe(404);
    }
    await f.db.update(expressCompany).set({ status: 1 }).where(eq(expressCompany.id, 45));
    await f.db.insert(expressCompany).values({ ...carrier, id: 46 });
    expect((await read()).status).toBe(503);
    await f.db.delete(expressCompany).where(eq(expressCompany.id, 46));
    for (const value of ['123456789', 'A'.repeat(51), 'BAD-PRINTER', '{"privateFixture":1}']) {
      await setPrinter(value);
      expect((await read()).status).toBe(503);
    }
    await setPrinter(printer.value);
    await f.db.insert(storeConfig).values(printer);
    expect((await read()).status).toBe(503);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('accepts an empty result or a flat catalog and normalizes the provider identifier only once', async () => {
    reply = () => Response.json({ status: 200, data: [] });
    expect((await read()).data).toEqual({ data: [] });
    reply = () => Response.json({ status: 200, data: [{ title: '一联模板', temp_id: 17, other: 'privateFixture' }] });
    expect((await read()).data).toEqual({ data: [{ title: '一联模板', temp_id: '17', pic: '' }] });
    reply = () => Response.json({ status: 200, data: Array.from({ length: 101 }, (_, i) => ({ ...first, temp_id: String(i) })) });
    expect((await read()).status).toBe(502);
    expect(queries()).toHaveLength(3);
  });

  it('rejects a malformed catalog in full and never echoes provider errors or untrusted preview URLs', async () => {
    const invalid = [null, { ...second, tempId: 'mismatch' }, { ...second, title: '' }, { ...second, temp_id: '' }, { title: '重复', tempId: first.temp_id, pic: '' },
      { ...second, pic: 'https://' }, { ...second, pic: 'http://img.example/sf.png' },
      { ...second, pic: 'https://user:privateFixture@img.example/sf.png' }];
    for (const row of invalid) {
      reply = () => Response.json({ status: 200, data: { data: [first, row] } });
      expect((await read()).status).toBe(502);
    }
    reply = () => Response.json({ status: 403, msg: 'privateFixtureRejected' });
    expect((await read()).status).toBe(502);
    expect(queries()).toHaveLength(invalid.length + 1);
  });

  it('withholds the response after a grant, tenant, credential, printer or carrier change during transport', async () => {
    duringQuery = () => f.db.update(systemRole).set({ rules: '31' }).where(eq(systemRole.id, 72));
    try { expect((await read()).status).toBe(ApiErrorCode.ERR_AUTH); }
    finally { await f.db.update(systemRole).set({ rules: grants }).where(eq(systemRole.id, 72)); }
    duringQuery = () => f.db.update(systemAdmin).set({ relationId: 8 }).where(eq(systemAdmin.id, 72));
    try { expect((await read()).status).toBe(ApiErrorCode.ERR_BANNED); }
    finally { await f.db.update(systemAdmin).set({ relationId: 7 }).where(eq(systemAdmin.id, 72)); }
    duringQuery = () => f.db.update(systemAdmin).set({ pwd: 'rotated' }).where(eq(systemAdmin.id, 72));
    try { expect((await read()).status).toBe(ApiErrorCode.ERR_EXPIRED); }
    finally { await f.db.update(systemAdmin).set({ pwd: '' }).where(eq(systemAdmin.id, 72)); }
    duringQuery = () => setPrinter(JSON.stringify('PRINTER099'));
    expect((await read()).status).toBe(409);
    duringQuery = () => f.db.update(expressCompany).set({ status: 0 }).where(eq(expressCompany.id, 45));
    expect((await read()).status).toBe(404);
    expect(queries()).toHaveLength(5);
  });
});
