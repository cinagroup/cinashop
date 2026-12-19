import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemConfig, systemMenus, systemRole, storeOrder, storeOrderOutbox, orderWaybillJob } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const catalog = '/adminapi/order/kuaidi_coms', price = '/adminapi/order/price';
const view = 'shipment_catalog.view', quote = 'shipment_quote.view', base = 'order.manage,waybill.manage';
const full = [base, view, quote].join(','), division = full + ',config.view', store = full + ',product.view';
const catalogOnly = base + ',' + view, quoteOnly = base + ',' + quote;
const denied = [base, base + ',91710,91711', base + ',waybill_templates.view', division, store,
  'order.manage,waybill.view,' + view + ',' + quote, 'order.view,waybill.manage,' + view + ',' + quote];
const origin = 'https://sms.crmeb.net/api/v2/', login = origin + 'user/login';
const directory = origin + 'shipment/get_kuaidi_coms', inquiry = origin + 'shipment/price';
const sample = { kuaidicom: 'SF', send_address: '合成寄件地址一号', address: '合成收件地址二号' };
const remote = vi.fn<typeof fetch>();
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
let reply: (url: string) => Promise<Response>;
let loginHook: (() => Promise<void>) | undefined;
const calls: Array<{ url: string; method?: string; auth: boolean; form: unknown; redirect?: string }> = [];
const enabled = 'config_shippment_open';
const config = () => f.db.select().from(systemConfig).orderBy(systemConfig.id);
const result = async (url: string, role: string | null = full, body?: string, extra: Record<string, string> = {}) => {
  const post = url.startsWith(price);
  const res = await f.request(url, role, post ? 'POST' : 'GET', post ? body ?? JSON.stringify(sample) : undefined, extra);
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  const data = await res.json<{ status: number; data: unknown; msg: string }>();
  expect(JSON.stringify(data)).not.toMatch(/PRIVATE|synthetic-|access_key|secret_key|合成寄件|合成收件|partner_key|store_order/u);
  if (data.status !== 200) expect(data.data).toBeNull();
  return data;
};

beforeAll(async () => {
  vi.stubGlobal('fetch', remote);
  f = await adminLegacyHttp([systemConfig, storeOrder, storeOrderOutbox, orderWaybillJob], [full, division, store,
    catalogOnly, quoteOnly, ...denied], crypto.randomUUID(), { syntheticWaybill: true });
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 3 }).where(eq(systemAdmin.id, 8101));
  await f.db.update(systemAdmin).set({ relationId: 4 }).where(eq(systemAdmin.id, 8102));
  await f.db.insert(systemMenus).values([catalog, price].map((path, i) => ({
    id: 91710 + i, type: 1, access: 1, authType: 2, methods: ['GET', 'POST'][i], uniqueAuth: [view, quote][i],
    apiUrl: path.slice('/adminapi/'.length),
  })));
  await f.db.insert(storeOrder).values({ id: 5, orderId: 'PRIVATE', payPrice: '80.00' });
  remote.mockImplementation(async (input, init) => {
    const url = String(input), headers = new Headers(init?.headers);
    const body = init?.body;
    calls.push({ url, method: init?.method, redirect: init?.redirect, auth: headers.get('Authorization') === 'Bearer-PRIVATE_TOKEN',
      form: url !== login && body instanceof FormData ? Object.fromEntries(body.entries()) : null });
    if (url === login) {
      await loginHook?.();
      return Response.json({ status: 200, data: { access_token: 'PRIVATE_TOKEN' } });
    }
    if ((url === directory && !body) || (url === inquiry && body instanceof FormData)) return reply(url);
    throw Error('unexpected provider request');
  });
}, 30000);
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear(); calls.length = 0; loginHook = undefined;
  await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id, 8100));
  await f.db.delete(systemConfig);
  await f.db.insert(systemConfig).values([{ id: 1, menuName: enabled, value: '1' }, { id: 2, menuName: enabled, value: '0', isStore: 1 },
    { id: 3, menuName: 'config_export_open', value: '0' }]);
  reply = async url => Response.json({ status: 200, msg: 'PRIVATE', data: url === directory ? [
    { value: 'SF', label: '顺丰', partner_key: 'PRIVATE', list: [
      { tempId: 12, pic: 'https://example.invalid/12', title: 'PRIVATE' }, { temp_id: 'SF2', partner_key: 'PRIVATE' }] },
    { value: 'test', label: '测试快递', list: [{ id: 3, service_type: 'EXPRESS', account: 'PRIVATE' }] },
  ] : { price: '8.35', account: 'PRIVATE', ...sample } });
});
afterAll(async () => { await f?.close(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
afterEach(async () => {
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  for (const call of calls) {
    expect([login, directory, inquiry]).toContain(call.url);
    expect(call).toMatchObject({ auth: call.url !== login, redirect: 'manual', method: call.url === directory ? 'GET' : 'POST' });
  }
  expect((await f.db.select().from(storeOrder)).map(row => [row.id, row.payPrice])).toEqual([[5, '80.00']]);
  expect(await f.db.select().from(storeOrderOutbox)).toEqual([]);
  expect(await f.db.select().from(orderWaybillJob)).toEqual([]);
});

it('rechecks rights after authentication and before transmitting addresses', async () => {
  // Give this login its own credential pair even when another test has warmed the token cache.
  const fresh = await adminLegacyHttp([systemConfig], [full], crypto.randomUUID(), { syntheticWaybill: true });
  try {
    await fresh.db.insert(systemConfig).values({ id: 1, menuName: enabled, value: '1' });
    session.mockReturnValue(fresh.session);
    loginHook = async () => { await fresh.db.update(systemRole).set({ rules: base }).where(eq(systemRole.id, 8100)); };
    const res = await fresh.request(price, full, 'POST', JSON.stringify(sample));
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    const body = await res.json();
    expect(body).toMatchObject({ status: ApiErrorCode.ERR_AUTH, data: null });
    expect(JSON.stringify(body)).not.toMatch(/PRIVATE|synthetic-|合成寄件|合成收件/u);
    expect(calls.map(row => row.url)).toEqual([login]);
    expect(fresh.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  } finally {
    session.mockClear().mockReturnValue(f.session);
    await fresh.close();
  }
}, 30000);

it('keeps the provider order and legacy label, value, code and per-carrier title numbering', async () => {
  const before = await config();
  expect(await result(catalog, catalogOnly)).toMatchObject({ status: 200, data: [
    { label: '顺丰', value: '顺丰', code: 'SF', list: [
      { tempId: 12, pic: 'https://example.invalid/12', title: '顺丰模版1' }, { temp_id: 'SF2', title: '顺丰模版2' }] },
    { label: '测试快递', value: '测试快递', code: 'test', list: [{ id: 3, service_type: 'EXPRESS', title: '测试快递模版1' }] },
  ] });
  expect(calls.filter(c => c.url !== login).map(c => c.url)).toEqual([directory]);
  expect(await config()).toEqual(before);
});

it('quotes the exact five fields including optional empty values and does not change an unpaid order', async () => {
  expect((await result(price, quoteOnly)).data).toStrictEqual({ price: '8.35' });
  reply = async () => Response.json({ status: '200', data: 3.5 });
  expect((await result(price, quoteOnly, JSON.stringify({ ...sample, weight: 1.125, service_type: 0 }))).data).toBe(3.5);
  expect(calls.filter(c => c.url !== login).map(c => [c.url, c.form])).toStrictEqual([
    [inquiry, { ...sample, weight: '', service_type: '' }], [inquiry, { ...sample, weight: '1.125', service_type: '0' }],
  ]);
});

it('requires each independent grant plus order and waybill management, never old menus or a store identity', async () => {
  expect(requiredAdminPermission('POST', '/api/admin/order/price')).toBe('order.manage');
  for (const url of [catalog, price]) {
    for (const method of ['GET', 'HEAD', 'PUT', 'POST', 'DELETE']) {
      const allowed = url === price ? method === 'POST' : ['HEAD', 'GET'].includes(method);
      expect(requiredAdminPermission(method, url)).toBe(allowed ? (url === price ? quote : view) : null);
    }
    for (const role of [null, 'customer', ...denied, url === catalog ? quoteOnly : catalogOnly]) {
      const code = role === null ? ApiErrorCode.ERR_LOGIN : role === 'customer' || role === store
        ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
      expect((await result(url, role)).status, String(role)).toBe(code);
    }
  }
  expect(calls).toEqual([]);
});

it('rejects non-interactive requests, selectors, ambiguous inputs and price edits before provider authentication', async () => {
  const head = await f.request(catalog, full, 'HEAD');
  expect(head.status).toBe(405);
  expect(head.headers.get('allow')).toBe('GET');
  expect(await head.text()).toBe('');
  for (const url of [catalog, price]) {
    for (const name of ['x-store-id', 'x-supplier-id', 'x-merchant-id', 'x-tenant-id', 'x-http-method-override',
      'purpose', 'sec-purpose', 'sec-fetch-site', 'sec-fetch-dest'])
      expect((await result(url, full, undefined, { [name]: 'other' })).status, name).toBe(400);
    expect((await result(url + '?order_id=5')).status).toBe(400);
  }
  for (const input of [{ order_id: 5, price: '0.01' }, { uid: 2 }, { kuaidicom: 'SF/ship' }, { kuaidicom: '0' },
    { send_address: '' }, { address: 'A\nB' }, { address: '0' }, { address: '上'.repeat(256) },
    { weight: 0 }, { weight: '-3' }, { weight: '1e4' }, { weight: 1.0001 }, { weight: false }, { service_type: ['EXPRESS'] },
    { service_type: -1 }, { service_type: '-1' }, { service_type: 'a&to=X' }, { address: { key: 'nested' } }, { access_token: 'secret' }])
    expect((await result(price, full, JSON.stringify({ ...sample, ...input }))).status, JSON.stringify(input)).toBe(400);
  for (const text of ['{}', 'null', '[]', '{"kuaidicom":"SF","address":"a","\\u0061ddress":"b","send_address":"c"}', '{'])
    expect((await result(price, full, text)).status).toBe(400);
  expect((await result(price, full, undefined, { 'content-type': 'text/plain' })).status).toBe(400);
  expect((await result(catalog, full, undefined, { 'content-length': '1' })).status).toBe(400);
  expect(calls).toEqual([]);
});

it('does not substitute a store switch, a printing switch, duplicate or missing settings', async () => {
  await f.db.update(systemConfig).set({ value: '1' });
  await f.db.insert(systemConfig).values({ id: 4, menuName: enabled, value: '1' });
  expect((await result(catalog)).status).toBe(503);
  await f.db.delete(systemConfig).where(eq(systemConfig.id, 1));
  await f.db.update(systemConfig).set({ value: '0' }).where(eq(systemConfig.menuName, enabled));
  expect((await result(price)).status).toBe(503);
  await f.db.delete(systemConfig).where(eq(systemConfig.menuName, enabled));
  expect((await result(price)).status).toBe(503);
  expect(calls).toEqual([]);
});

it('never publishes a response after a grant is lost or the shipping setting is replaced', async () => {
  reply = async () => {
    await f.db.update(systemRole).set({ rules: base }).where(eq(systemRole.id, 8100));
    return Response.json({ status: 200, data: '12.34' });
  };
  expect((await result(price)).status).toBe(ApiErrorCode.ERR_AUTH);
  await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id, 8100));
  reply = async () => {
    await f.db.update(systemConfig).set({ value: 'true' }).where(eq(systemConfig.id, 1));
    return Response.json({ status: 200, data: [] });
  };
  expect((await result(catalog)).status).toBe(503);
  expect(calls.filter(row => row.url !== login).map(row => row.url)).toEqual([inquiry, directory]);
});

it('bounds upstream work, suppresses errors and never retries or follows a redirect', async () => {
  const responses = [
    () => Promise.reject(new Error('PRIVATE network error')),
    () => Promise.resolve(new Response('PRIVATE', { status: 500 })),
    () => Promise.resolve(Response.redirect('https://example.invalid/PRIVATE')),
    () => Promise.resolve(Response.json({ status: 401, msg: 'PRIVATE' })),
    () => Promise.resolve(new Response('{"status":200,"status":200,"data":8}')),
    () => Promise.resolve(new Response('PRIVATE')),
    () => Promise.resolve(Response.json({ status: 200, data: '1.00', debug: 'x'.repeat(32768) })),
  ];
  for (const fn of responses) {
    reply = fn;
    expect((await result(price)).status).toBe(502);
  }
  expect(calls.filter(c => c.url !== login).map(c => c.url)).toEqual(responses.map(() => inquiry));
});

it('fails closed on malformed rows, incomplete catalogs, unsafe previews and invalid prices', async () => {
  const carrier = { value: 'SF', label: '顺丰', list: [{ temp_id: '123' }] };
  for (const data of [null, {}, [carrier, carrier], [{ ...carrier, value: 'SF/xx' }], [{ ...carrier, label: '<img>' }],
    [{ ...carrier, list: null }], [{ ...carrier, list: [{ account: 'PRIVATE' }] }],
    [{ ...carrier, list: [{ id: 7, pic: 'https://example.invalid/a?token=PRIVATE' }] }],
    [{ ...carrier, list: [{ id: 7, pic: 'http://example.invalid' }] }], [{ ...carrier, list: Array(201).fill({ id: 7 }) }]]) {
    reply = async () => Response.json({ status: 200, data });
    expect((await result(catalog)).status).toBe(502);
  }
  for (const data of [null, false, -1, '1.234', '1e7', [], { price: '1.00', fee: 'PRIVATE' }, { debug: 'PRIVATE' }]) {
    reply = async () => Response.json({ status: 200, data });
    expect((await result(price)).status).toBe(502);
  }
  reply = async () => Response.json({ status: 200, data: [] });
  expect((await result(catalog)).data).toStrictEqual([]);
});
