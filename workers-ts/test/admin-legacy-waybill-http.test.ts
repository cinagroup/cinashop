import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { expressCompany, systemAdmin, systemConfig, systemMenus, systemRole } from '@/models/schema';
import { AdminMobileOrderReadService } from '@/services/admin/AdminMobileOrderReadService';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const sheet = '/adminapi/order/sheet_info', catalog = '/adminapi/order/express/temp';
const query = catalog + '?com=SF';
const sender = 'waybill_sender.view', templates = 'waybill_templates.view', base = 'order.manage,waybill.manage';
const all = [base, sender, templates].join(','), division = all + ',config.view', senderOnly = base + ',' + sender;
const templatesOnly = base + ',' + templates;
const denied = [base, division, base + ',91710,91711', 'order.manage,waybill.view,' + sender + ',' + templates,
  'order.view,waybill.manage,' + sender + ',' + templates, 'order_tracking.view,order.view'];
const values = { open: '1', id: '7', temp_id: '"SF-T1"', to_address: '"发件地址门牌一号"',
  to_tel: '"13800000000"', to_name: '发件人', siid: 'PRIVATEPRINTER' };
const good = { title: '标准版', tempId: 'SF-T1', pic: 'https://example.invalid/preview.png', key: 'PRIVATE' };
const login = 'https://sms.crmeb.net/api/v2/user/login';
const onlyCatalog = 'https://sms.crmeb.net/api/v2/expr_dump/temp?com=SF';
const remote = vi.fn<typeof fetch>();
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
let reply: () => Promise<Response>;
const calls: Array<{ url: string; method: string; version: string | null; redirect?: string; auth: boolean }> = [];
const status = async (url: string, role: string | null = all, extra: Record<string, string> = {}) => {
  const res = await f.request(url, role, 'GET', undefined, extra);
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  const body = await res.json<{ status: number; data: unknown }>();
  expect(JSON.stringify(body)).not.toMatch(/PRIVATE|synthetic-|access_key|secret_key|printer_id|carrier_account/u);
  if (body.status !== 200) expect(body.data).toBeNull();
  return body;
};
const change = (name: string, value: string) => f.db.update(systemConfig).set({ value })
  .where(eq(systemConfig.menuName, 'config_export_' + name));
const snapshot = async () => [await f.db.select().from(systemConfig).orderBy(systemConfig.id),
  await f.db.select().from(expressCompany).orderBy(expressCompany.id)];

beforeAll(async () => {
  vi.stubGlobal('fetch', remote);
  f = await adminLegacyHttp([systemConfig, expressCompany], [all, senderOnly, templatesOnly, ...denied],
    crypto.randomUUID(), { syntheticWaybill: true });
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 9 }).where(eq(systemAdmin.id, 8104));
  await f.db.insert(systemMenus).values([sheet, catalog].map((path, i) => ({
    id: 91710 + i, type: 1, access: 1, authType: 2, methods: 'GET', uniqueAuth: [sender, templates][i],
    apiUrl: path.slice('/adminapi/'.length),
  })));
  remote.mockImplementation(async (input, init) => {
    const url = String(input), headers = new Headers(init?.headers);
    calls.push({ url, method: init?.method ?? 'GET', version: headers.get('version'),
      redirect: init?.redirect, auth: headers.get('authorization') === 'Bearer-PRIVATE_TOKEN' });
    if (url === login && init?.method === 'POST')
      return Response.json({ status: 200, data: { access_token: 'PRIVATE_TOKEN' } });
    if (url === onlyCatalog && init?.method === 'GET' && !init.body) return reply();
    throw Error('Unexpected provider request');
  });
}, 30000);
beforeEach(async () => {
  calls.length = 0; session.mockClear(); f.session.close.mockClear();
  reply = async () => Response.json({ status: 200, data: { data: [good], debug: 'PRIVATE' } });
  await f.db.delete(systemConfig);
  await f.db.delete(expressCompany);
  await f.db.insert(systemConfig).values(Object.entries(values).map(([name, value], i) =>
    ({ id: i + 1, menuName: 'config_export_' + name, value })));
  await f.db.insert(systemConfig).values([{ id: 81, menuName: 'config_export_to_name', value: 'PRIVATE', isStore: 1 },
    { id: 82, menuName: 'secret_key', value: 'PRIVATE' }]);
  await f.db.insert(expressCompany).values([{ id: 7, name: '顺丰', code: 'SF', account: 'PRIVATE', key: 'PRIVATE' },
    { id: 8, name: '停用', code: 'OFF', status: 0 }, { id: 9, name: '隐藏', code: 'HIDDEN', isShow: 0 }]);
});
afterEach(() => {
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  for (const call of calls) {
    expect(call.redirect).toBe('manual');
    if (call.url === login) expect(call.method).toBe('POST');
    else expect(call).toMatchObject({ url: onlyCatalog, method: 'GET', auth: true });
  }
});
afterAll(async () => { await f?.close(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('separates sender and provider grants from one another, menu copies, tracking and management', async () => {
  const before = await snapshot();
  for (const [url, grant] of [[sheet, sender], [catalog, templates]]) {
    for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, url)).toBe(grant);
    expect(requiredAdminPermission('POST', url)).not.toBe(grant);
  }
  expect(requiredAdminPermission('GET', '/adminapi/order/express/7')).toBe('order_tracking.view');
  for (const url of [sheet, query]) {
    expect((await status(url, null)).status).toBe(ApiErrorCode.ERR_LOGIN);
    expect((await status(url, 'customer')).status).toBe(ApiErrorCode.ERR_BANNED);
    for (const role of [...denied, url === sheet ? templatesOnly : senderOnly])
      expect((await status(url, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
    for (const key of ['x-merchant-id', 'x-supplier-id', 'x-store-id', 'content-length'])
      expect((await status(url, all, { [key]: '8' })).status).toBe(400);
  }
  expect(calls).toHaveLength(0);
  expect(await snapshot()).toEqual(before);
}, 20000);

it('matches the five real mobile defaults using only active platform records and never calls the provider', async () => {
  const before = await snapshot();
  const read = await status(sheet, senderOnly);
  expect(read.data).toStrictEqual({ express_temp_id: 'SF-T1', to_name: '发件人', id: '7', to_tel: '13800000000', to_add: '发件地址门牌一号' });
  expect(read.data).toStrictEqual(await new AdminMobileOrderReadService(f.session.container).deliveryConfig());
  const head = await f.request(sheet, all, 'HEAD');
  expect(await head.text()).toBe('');
  expect(head.headers.get('cache-control')).toBe('private, no-store');
  expect(await snapshot()).toEqual(before);
  expect((await status(sheet + '?id=7')).status).toBe(400);
  await change('id', '8');
  expect((await status(sheet)).status).toBe(404);
  await change('id', '7');
  await change('to_tel', '"PRIVATE"');
  expect((await status(sheet)).status).toBe(503);
  await change('to_tel', values.to_tel);
  await f.db.insert(systemConfig).values({ id: 83, menuName: 'config_export_id', value: '7' });
  expect((await status(sheet)).status).toBe(503);
  expect(calls).toHaveLength(0);
});

it('checks literal carrier codes, rejects ambiguous or missing configuration and never prefetches', async () => {
  for (const suffix of ['', '?com=SF&com=SF', '?com=SF&id=7', '?com=SF%2F', '?com=%FF', '?com=SF+',
    '?com=SF&supplier_id=7', '?carrier_id=7', '?com=']) expect((await status(catalog + suffix)).status, suffix).toBe(400);
  for (const name of ['OFF', 'HIDDEN', 'MISSING']) expect((await status(catalog + '?com=' + name)).status).toBe(404);
  expect((await f.request(query, all, 'HEAD')).status).toBe(405);
  for (const name of ['sec-purpose', 'purpose', 'sec-fetch-dest', 'sec-fetch-site'])
    expect((await status(query, all, { [name]: 'prefetch' })).status).toBe(400);
  await f.db.insert(expressCompany).values({ id: 44, code: 'SF', name: '重复' });
  expect((await status(query)).status).toBe(503);
  await change('open', '0');
  for (const url of [query, sheet]) expect((await status(url)).status).toBe(503);
  expect(calls).toHaveLength(0);
});

it('uses the real fixed catalog protocol, omits account data and applies the configured printer version', async () => {
  const before = await snapshot();
  expect(await status(query, templatesOnly)).toStrictEqual({ status: 200, msg: 'ok',
    data: { data: [{ title: good.title, temp_id: good.tempId, pic: good.pic }] } });
  expect(calls.at(-1)).toMatchObject({ url: onlyCatalog, version: null });
  expect(await snapshot()).toEqual(before);
  await change('siid', '');
  reply = async () => Response.json({ status: 200, data: [{ title: '简版', temp_id: 8 }] });
  expect((await status(query)).data).toStrictEqual({ data: [{ title: '简版', temp_id: '8', pic: '' }] });
  expect(calls.at(-1)).toMatchObject({ url: onlyCatalog, version: 'v1.1' });
});

it('never exposes malformed, duplicate, redirected or rejected provider responses', async () => {
  const before = await snapshot();
  for (const item of [[good, good], [null], [{ ...good, pic: 'https://example.invalid/?key=PRIVATE' }],
    [{ ...good, pic: 'javascript:PRIVATE' }], [{ ...good, title: '<PRIVATE>' }], { msg: 'PRIVATE' }, Array(101).fill(good)]) {
    reply = async () => Response.json({ status: 200, data: item });
    expect((await status(query)).status).toBe(502);
  }
  for (const response of [Response.json({ status: 400, msg: 'PRIVATE' }), new Response('abc'),
    new Response('x'.repeat(33000)), new Response('PRIVATE', { status: 302 })]) {
    reply = async () => response;
    expect((await status(query)).status).toBe(502);
  }
  expect(await snapshot()).toEqual(before);
});

it('checks the permission, carrier and settings again after external I/O outside the database snapshot', async () => {
  for (const update of [async () => { await change('siid', 'DIFFERENTPRINTER'); },
    async () => { await f.db.update(expressCompany).set({ name: '变化' }).where(eq(expressCompany.id, 7)); }]) {
    reply = async () => { await update(); return Response.json({ status: 200, data: [good] }); };
    expect((await status(query)).status).toBe(409);
  }
  reply = async () => {
    await f.db.update(systemRole).set({ rules: base }).where(eq(systemRole.id, 8100));
    return Response.json({ status: 200, data: [good] });
  };
  try { expect((await status(query)).status).toBe(ApiErrorCode.ERR_AUTH); }
  finally { await f.db.update(systemRole).set({ rules: all }).where(eq(systemRole.id, 8100)); }
});
