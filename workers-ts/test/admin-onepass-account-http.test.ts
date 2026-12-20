import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemConfig, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const info = '/adminapi/serve/info', dump = '/adminapi/serve/dump_open';
const key = 'synthetic-key', secret = 'synthetic-secret', account = '13800000001', token = 'synthetic-token';
const base = 'express.manage,waybill.manage', masked = 'notification.view,sms_account.view';
const infoRole = base + ',' + masked + ',serve_account.view', dumpRole = base + ',serve_dump.view';
const full = infoRole + ',serve_dump.view', division = full + ',order.view';
const meals = '/adminapi/serve/meal_list', mealUrl = 'https://sms.crmeb.net/api/meal/list';
const mealRole = base + ',serve_meals.view', mealDivision = mealRole + ',order.view';
const deniedMeal = ['serve_meals.view', 'express.manage,serve_meals.view', 'waybill.manage,serve_meals.view', base + ',1701'];
const quote = { id: 3, title: '短信基础包', price: '10.50', num: 150, type: 'sms' };
const roles = [full, division, infoRole, dumpRole, base, base + ',' + masked + ',1699,1719',
  'serve_account.view,serve_dump.view', base + ',serve_account.view', 'waybill.manage,serve_dump.view',
  'express.manage,serve_dump.view', base + ',serve_account.view,sms_account.view', base + ',serve_account.view,notification.view'];
const quota = { num: 300, surp: 120, open: 1 };
const service = { account, phone: '13912345678', consume: '5.30', query: quota, copy: { ...quota, open: 0 },
  dump: quota, sms: { ...quota, sign: '测试商城' }, internal: secret };
const root = 'https://sms.crmeb.net/api/v2/';
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const fetcher = vi.fn<typeof fetch>();
let hook: ((step: string) => Promise<unknown>) | undefined;
let login: () => Response, response: () => Response, catalog: () => Response;
const ok = (data: unknown) => Response.json({ status: 200, data });

beforeAll(async () => {
  vi.stubGlobal('fetch', fetcher);
  f = await adminLegacyHttp([systemConfig], [...roles, mealRole, mealDivision, ...deniedMeal]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 3 }).where(eq(systemAdmin.id, 8101));
  await f.db.update(systemAdmin).set({ divisionId: 3 }).where(eq(systemAdmin.id, 8101 + roles.length));
  await f.db.insert(systemMenus).values({ id: 1701, type: 1, authType: 2, access: 1,
    methods: 'GET', apiUrl: 'serve/meal_list', uniqueAuth: 'serve_meals.view' });
  await f.db.insert(systemMenus).values([info, dump].map((path, i) => ({ id: i ? 1719 : 1699, type: 1, authType: 2,
    access: 1, methods: 'GET', apiUrl: path.slice(10), uniqueAuth: i ? 'serve_dump.view' : 'serve_account.view' })));
}, 30000);
beforeEach(async () => {
  hook = undefined;
  login = () => ok({ access_token: token });
  response = () => ok(service);
  catalog = () => ok({ count: 1, data: [quote] });
  fetcher.mockReset().mockImplementation(async url => {
    if (url === mealUrl) {
      await hook?.('meal/list');
      return catalog();
    }
    const path = String(url).slice(root.length);
    await hook?.(path);
    if (path === 'user/login') return login();
    if (path === 'user/info') return response();
    throw Error('Unexpected outbound request');
  });
  Object.assign(f.env, { CRMEB_ONEPASS_ACCESS_KEY: key, CRMEB_ONEPASS_SECRET_KEY: secret, CRMEB_ONEPASS_ACCOUNT: account });
  await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id, 8100));
  await f.db.delete(systemConfig);
  await f.db.insert(systemConfig).values([
    { id: 1, menuName: 'config_export_siid', value: '""' },
    { id: 2, menuName: 'config_export_siid', value: '"STORE0000001"', isStore: 1 },
    { id: 3, menuName: 'config_export_open', value: '1' },
    { id: 4, menuName: 'config_export_temp_id', value: '"PRIVATE"' },
  ]);
});
afterAll(async () => { vi.unstubAllGlobals(); await f?.close(); });

async function read(path: string, role: string | null = full, headers?: Record<string, string>) {
  const reply = await f.request(path, role, 'GET', undefined, headers);
  expect(reply.headers.get('cache-control')).toContain('private, no-store');
  const body = await reply.json<{ status: number; data: unknown }>();
  expect(JSON.stringify(body)).not.toMatch(/synthetic|13800000001|13912345678|STORE0000001|PRIVATE|access_token|config_export|internal/iu);
  return body;
}

it('isolates direct capabilities, roles, menu numbers and platform identity before either remote request', async () => {
  for (const path of [info, dump]) {
    expect(requiredAdminPermission('GET', path)).toBe(path === info ? 'serve_account.view' : 'serve_dump.view');
    expect(requiredAdminPermission('POST', path)).toBeNull();
    for (const role of [null, 'customer', division, path === info ? dumpRole : infoRole, ...roles.slice(4)])
      expect((await read(path, role)).status, String(role)).not.toBe(200);
    for (const name of ['X-Store-Id', 'X-Supplier-Id', 'X-Admin-Id', 'X-Tenant-Id', 'Purpose', 'Sec-Fetch-Site',
      'Content-Length', 'X-HTTP-Method-Override', 'X-Original-Method'])
      expect((await read(path, full, { [name]: '2' })).status, name).not.toBe(200);
    expect((await read(path + '?account=wrong')).status).not.toBe(200);
    expect((await f.request(path, full, 'HEAD')).status).toBe(405);
  }
  expect(fetcher).not.toHaveBeenCalled();
});

it('reads only the platform application through the signed-in account, masking both identifiers and dropping extras', async () => {
  expect(await read(info, infoRole)).toMatchObject({ status: 200 });
  const result = await read(info, infoRole);
  expect(result.data).toEqual({ account: '138****0001', phone: '139****5678', consume: '5.30',
    sms: service.sms, query: quota, dump: quota, copy: service.copy });
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual(['user/login', 'user/info', 'user/login', 'user/info'].map(p => root + p));
  const [[, auth], [, lookup]] = fetcher.mock.calls;
  expect(auth).toMatchObject({ method: 'POST', redirect: 'manual', headers: {} });
  expect(Object.fromEntries(auth?.body as URLSearchParams)).toEqual({ access_key: key, secret_key: secret });
  expect(lookup).toMatchObject({ method: 'POST', redirect: 'manual', headers: { Authorization: 'Bearer-' + token } });
  expect(String(lookup?.body)).toBe('');
});

it('requires remote opening and at least one of five platform settings, never a store value or the local switch', async () => {
  expect((await read(dump, dumpRole)).data).toEqual({ isOpen: false });
  for (const name of ['siid', 'com', 'to_name', 'to_tel', 'to_address']) {
    await f.db.update(systemConfig).set({ menuName: 'config_export_' + name, value: '"PRIVATE"' }).where(eq(systemConfig.id, 1));
    const before = await f.db.select().from(systemConfig).orderBy(systemConfig.id);
    expect((await read(dump, dumpRole)).data).toEqual({ isOpen: true });
    expect(await f.db.select().from(systemConfig).orderBy(systemConfig.id)).toEqual(before);
  }
  response = () => ok({ account, dump: { open: 0 } });
  expect((await read(dump, dumpRole)).data).toEqual({ isOpen: false });
  response = () => ok({ account, dump: { open: 1 } });
  expect((await read(dump, dumpRole)).data).toEqual({ isOpen: true });
});

it('rejects missing bindings, duplicate platform keys and ambiguous structured values', async () => {
  Object.assign(f.env, { CRMEB_ONEPASS_ACCOUNT: '', CRMEB_ONEPASS_SMS_ACCOUNT: account });
  expect((await read(info)).status).not.toBe(200);
  Object.assign(f.env, { CRMEB_ONEPASS_ACCOUNT: account });
  await f.db.insert(systemConfig).values({ id: 5, menuName: 'config_export_siid', value: '1' });
  expect((await read(dump)).status).not.toBe(200);
  await f.db.delete(systemConfig).where(eq(systemConfig.id, 5));
  await f.db.update(systemConfig).set({ value: '{"private":1}' }).where(eq(systemConfig.id, 1));
  expect((await read(dump)).status).not.toBe(200);
  expect(fetcher).not.toHaveBeenCalled();
});

it('rejects provider substitution, ambiguous booleans, oversized or malformed responses without echoing them', async () => {
  for (const bad of [
    () => ok({ ...service, account: '13912345678' }),
    () => ok({ ...service, dump: { ...quota, open: '0' } }),
    () => ok({ ...service, dump: { ...quota, account: 'other' } }),
    () => Response.json({ status: 200, access_key: 'other', data: service }),
    () => new Response('{"status":200,"data":{},"data":' + JSON.stringify(service) + '}'),
    () => Response.redirect('https://example.test/PRIVATE'),
    () => ok({ ...service, unexpected: 'a'.repeat(17000) }),
    () => { throw Error(secret); },
  ]) {
    response = bad;
    for (const path of [info, dump]) expect((await read(path)).status).not.toBe(200);
  }
  for (const bad of [{ consume: '1e3' }, { user: {}, copy: null }, { phone: 'PRIVATE' }, { query: { ...quota, num: -1 } },
    { sms: { ...quota, sign: token } }, { sms: { ...quota, sign: '<img>' } }]) {
    response = () => ok({ ...service, ...bad });
    expect((await read(info)).status).not.toBe(200);
  }
  fetcher.mockClear();
  login = () => ok({ access_token: token, account: 'other' });
  expect((await read(info)).status).not.toBe(200);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it.each(['user/login', 'user/info'])('observes privilege revocation during %s', async step => {
  hook = async current => {
    if (current === step) await f.db.update(systemRole).set({ rules: base }).where(eq(systemRole.id, 8100));
  };
  expect((await read(info)).status).not.toBe(200);
  expect(fetcher).toHaveBeenCalledTimes(step === 'user/login' ? 1 : 2);
});

it.each(['user/login', 'user/info'])('rejects changed sender defaults during %s', async step => {
  hook = async current => {
    if (current === step) await f.db.update(systemConfig).set({ value: '"PRIVATE"' }).where(eq(systemConfig.id, 1));
  };
  expect((await read(dump)).status).not.toBe(200);
  expect(fetcher).toHaveBeenCalledTimes(step === 'user/login' ? 1 : 2);
});

it('requires an independent platform grant and exactly one service selector before authenticating', async () => {
  expect(requiredAdminPermission('GET', meals)).toBe('serve_meals.view');
  expect(requiredAdminPermission('POST', meals)).toBeNull();
  for (const role of [null, 'customer', full, mealDivision, ...deniedMeal])
    expect((await read(meals + '?type=sms', role)).status, String(role)).not.toBe(200);
  for (const name of ['X-Store-Id','X-Merchant-Id','X-Tenant-Id','X-Supplier-Id','X-Admin-Id','X-Original-Method',
    'Sec-Purpose','Sec-Fetch-Site','Content-Length','Content-Encoding'])
    expect((await read(meals + '?type=sms', mealRole, { [name]: 'other' })).status, name).not.toBe(200);
  for (const params of ['', '?type=', '?type=price', '?type=dump&type=dump', '?type=sms&%74ype=copy',
    '?type=copy&price=1', '?type=expr_dump', '?type=sms&page=1', '?account=1', '?type=copy&limit=10', '?type=%FF'])
    expect((await read(meals + params, mealRole)).status, params).toBe(400);
  expect((await f.request(meals + '?type=copy', mealRole, 'HEAD')).status).toBe(405);
  expect((await read(info, mealRole)).status).not.toBe(200);
  expect(fetcher).not.toHaveBeenCalled();
});

it.each(['sms','expr_query','query','dump','copy'])('projects only matching %s plans, preserving exact prices and order', async type => {
  const first = { ...quote, type }, second = { ...first, id: 2, title: '标准套餐', price: '0.00' };
  catalog = () => ok({ account, count: 2, data: [{ ...first, access_key: key, internal: secret, discount: 10 },
    { ...second, account, phone: '13912345678' }] });
  const before = await f.db.select().from(systemConfig);
  expect(await read(meals + '?type=' + type, mealRole)).toStrictEqual({ status: 200, msg: 'ok',
    data: { count: 2, data: [first, second] } });
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([root + 'user/login', root + 'user/info', mealUrl]);
  const [,request] = fetcher.mock.calls[2];
  expect(request).toMatchObject({ method: 'POST', signal: expect.any(AbortSignal), redirect: 'manual' });
  expect(new Headers(request?.headers).get('authorization')).toBe('Bearer-' + token);
  expect(request?.body).toBeInstanceOf(URLSearchParams);
  expect(String(request?.body)).toBe('type=' + type);
  expect(await f.db.select().from(systemConfig)).toEqual(before);
});

it('refuses missing credentials, mixed accounts and incomplete or ambiguous quotes', async () => {
  const path = meals + '?type=sms';
  Object.assign(f.env, { CRMEB_ONEPASS_ACCOUNT: '', CRMEB_ONEPASS_SMS_ACCOUNT: account });
  expect((await read(path, mealRole)).status).toBe(503);
  expect(fetcher).not.toHaveBeenCalled();
  Object.assign(f.env, { CRMEB_ONEPASS_ACCOUNT: account });
  response = () => ok({ account: 'other' });
  expect((await read(path, mealRole)).status).toBe(502);
  expect(fetcher).toHaveBeenCalledTimes(2);
  response = () => ok({ account });
  catalog = () => ok({ count: 0, data: [] });
  expect((await read(path, mealRole)).data).toEqual({ count: 0, data: [] });
  const invalid = [{ price: 10.5 }, { price: '-1' }, { price: '1e6' }, { price: '10.123' }, { id: 0 },
    { type: 'dump' }, { title: key }, { title: token }, { title: '<a>' }, { title: ' ' }, { num: 0 }, { num: 0.5 },
    { account: 'other' }, { access_key: 'other' }];
  for (const reply of [
    ...invalid.map(fields => () => ok({ count: 1, data: [{ ...quote, ...fields }] })),
    () => ok({ count: 2, data: [quote] }), () => ok({ count: 2, data: [quote, quote] }),
    () => ok({ count: 0, account: 'other', data: [] }), () => ok({ count: '0', data: [] }),
    () => Response.json({ status: 200, account: 'other', data: { count: 0, data: [] } }),
    () => Response.json({ status: 400, msg: token }), () => new Response('x'.repeat(262145)),
    () => new Response('{"status":200,"data":{"count":0,"data":[],"count":0}}'),
    () => new Response(null, { status: 307, headers: { Location: 'https://example.invalid/' } }),
    () => { throw Error(secret); },
  ]) {
    catalog = reply;
    fetcher.mockClear();
    expect(await read(path, mealRole)).toMatchObject({ status: 502, data: null });
    expect(fetcher).toHaveBeenCalledTimes(3);
  }
});

it.each(['user/login','user/info','meal/list'])('withholds a quote on revocation during %s', async step => {
  const roleId = 8100 + roles.length;
  hook = async current => {
    if (current === step) await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id, roleId));
  };
  try {
    const result = await read(meals + '?type=sms', mealRole);
    expect(result.status).not.toBe(200);
    expect(result.data).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(['user/login','user/info','meal/list'].indexOf(step) + 1);
  } finally { await f.db.update(systemRole).set({ rules: mealRole }).where(eq(systemRole.id, roleId)); }
});
