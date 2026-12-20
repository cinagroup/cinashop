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
let login: () => Response, response: () => Response;
const ok = (data: unknown) => Response.json({ status: 200, data });

beforeAll(async () => {
  vi.stubGlobal('fetch', fetcher);
  f = await adminLegacyHttp([systemConfig], roles);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 3 }).where(eq(systemAdmin.id, 8101));
  await f.db.insert(systemMenus).values([info, dump].map((path, i) => ({ id: i ? 1719 : 1699, type: 1, authType: 2,
    access: 1, methods: 'GET', apiUrl: path.slice(10), uniqueAuth: i ? 'serve_dump.view' : 'serve_account.view' })));
}, 30000);
beforeEach(async () => {
  hook = undefined;
  login = () => ok({ access_token: token });
  response = () => ok(service);
  fetcher.mockReset().mockImplementation(async url => {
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
