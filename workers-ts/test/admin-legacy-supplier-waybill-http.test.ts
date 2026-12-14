import { and, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { expressCompany, storeConfig, systemAdmin, systemMenus, systemRole, systemSupplier } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const root = '/adminapi/supplier/order/', sheet = root + 'sheet_info', catalog = root + 'express/temp';
const target = sheet + '?supplier_id=7', query = catalog + '?supplier_id=7&com=SF';
const sender = 'supplier_waybill_sender.view', templates = 'supplier_waybill_templates.view';
const base = 'order.manage,waybill.manage,supplier_directory.view', all = [base, sender, templates].join(',');
const senderOnly = base + ',' + sender, catalogOnly = base + ',' + templates, division = all + ',config.view';
const denied = [division, base, base + ',91901,91902', base + ',waybill_sender.view,waybill_templates.view',
  all.replace('order.manage', 'order.view'), all.replace('waybill.manage', 'waybill.view'), all.replace(',supplier_directory.view', '')];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const remote = vi.fn<typeof fetch>();
let drift: (() => Promise<unknown>) | undefined;
const configs = (id: number) => Object.entries({ open: '1', id: '4', temp_id: 'SF-' + id, to_address: '地址-' + id,
  to_tel: '1380000000' + id, to_name: '发件人-' + id, siid: id === 8 ? 'PRIVATEPRINTER' : '' })
  .map(([name, value]) => ({ type: 2, relationId: id, keyName: 'store_config_export_' + name, value: JSON.stringify(value) }));
const selector = (field: string) => and(eq(storeConfig.type, 2), eq(storeConfig.relationId, 7),
  eq(storeConfig.keyName, 'store_config_export_' + field));
async function read(url: string, role: string | null = all, headers: Record<string, string> = {}) {
  const res = await f.request(url, role, 'GET', undefined, headers);
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  const body = await res.json<{ status: number; data: unknown }>();
  expect(JSON.stringify(body)).not.toMatch(/PRIVATE|synthetic-|supplier_id|relation_id|siid|printer|secret_key/u);
  if (body.status !== 200) expect(body.data).toBeNull();
  return body;
}
beforeAll(async () => {
  vi.stubGlobal('fetch', remote);
  f = await adminLegacyHttp([expressCompany, storeConfig, systemSupplier], [all, senderOnly, catalogOnly, ...denied],
    crypto.randomUUID(), { syntheticWaybill: true });
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 9 }).where(eq(systemAdmin.id, 8103));
  await f.db.insert(systemMenus).values([sheet, catalog].map((url, i) => ({
    id: 91901 + i, type: 1, access: 1, authType: 2, methods: 'GET', uniqueAuth: [sender, templates][i], apiUrl: url.slice(10),
  })));
  await f.db.insert(expressCompany).values({ id: 4, code: 'SF', name: '顺丰', key: 'PRIVATE' });
  remote.mockImplementation(async (input, init) => {
    if (String(input) === 'https://sms.crmeb.net/api/v2/user/login' && init?.method === 'POST')
      return Response.json({ status: 200, data: { access_token: 'PRIVATE' } });
    if (String(input) !== 'https://sms.crmeb.net/api/v2/expr_dump/temp?com=SF' || init?.method !== 'GET' || init.body)
      throw Error('Unexpected remote request');
    await drift?.();
    return Response.json({ status: 200, data: [{ title: '标准', temp_id: 'SF-1', secret: 'PRIVATE' }] });
  });
}, 30000);
beforeEach(async () => {
  drift = undefined; remote.mockClear(); session.mockClear(); f.session.close.mockClear();
  await f.db.update(systemRole).set({ rules: all }).where(eq(systemRole.id, 8100));
  await f.db.delete(systemSupplier); await f.db.delete(storeConfig);
  await f.db.insert(systemSupplier).values([7, 8, 9, 10, 11].map(id => ({ id, supplierName: id === 11 ? ' ' : 'PRIVATE' + id,
    isShow: id === 9 ? 0 : 1, isDel: id === 10 ? 1 : 0 })));
  await f.db.insert(storeConfig).values([...configs(7), ...configs(8),
    { type: 1, relationId: 7, keyName: 'store_config_export_to_name', value: 'PRIVATE' }]);
});
afterEach(() => { expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length); });
afterAll(async () => { vi.unstubAllGlobals(); await f?.close(); });

it('keeps the static template route and both explicit permissions separate from tracking and platform defaults', async () => {
  for (const [url, grant] of [[sheet, sender], [catalog, templates]]) {
    for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, url)).toBe(grant);
    expect(requiredAdminPermission('PUT', url)).toBeNull();
  }
  expect(requiredAdminPermission('GET', root + 'express/7')).toBe('supplier_order_tracking.view');
  for (const url of [target, query]) {
    for (const role of denied) expect((await read(url, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
    for (const role of [null, 'customer']) expect((await read(url, role)).status).not.toBe(200);
  }
  expect((await read(target, catalogOnly)).status).toBe(ApiErrorCode.ERR_AUTH);
  expect((await read(query, senderOnly)).status).toBe(ApiErrorCode.ERR_AUTH);
  expect(remote).not.toHaveBeenCalled();
});

it('reads only a visible selected tenant without a platform config or a waybill job table', async () => {
  const before = await f.db.select().from(storeConfig);
  for (const id of [7, 8]) expect((await read(sheet + '?supplier_id=' + id, senderOnly)).data).toStrictEqual({
    id: '4', express_temp_id: 'SF-' + id, to_name: '发件人-' + id, to_add: '地址-' + id, to_tel: '1380000000' + id });
  expect((await f.request(target, senderOnly, 'HEAD')).status).toBe(200);
  expect(await f.db.select().from(storeConfig)).toEqual(before);
  for (const id of [9, 10, 11, 12]) {
    expect((await read(sheet + '?supplier_id=' + id)).status).toBe(404);
    expect((await read(catalog + '?supplier_id=' + id + '&com=SF')).status).toBe(404);
  }
  await f.db.delete(storeConfig).where(selector('open'));
  expect((await read(query)).status).toBe(503);
  expect((await read(target)).status).toBe(503);
  expect(remote).not.toHaveBeenCalled();
});

it('requires a single selector and interactive GET before any provider call', async () => {
  for (const url of [sheet, catalog, target + '&com=SF', catalog + '?com=SF', catalog + '?supplier_id=7',
    target + '&supplier_id=8', query + '&com=SF', query + '&store_id=0', query.replace('=7', '=07'), target.replace('=7', '=2147483648')])
    expect((await read(url)).status, url).toBe(400);
  for (const name of ['Sec-Purpose', 'Sec-Fetch-Site', 'Sec-Fetch-Dest', 'X-Supplier-Id', 'X-Tenant-Id'])
    expect((await read(query, all, { [name]: 'prefetch' })).status).toBe(400);
  expect((await f.request(query, all, 'HEAD')).status).toBe(405);
  expect(remote).not.toHaveBeenCalled();
});

it('passes only the chosen carrier and tenant printer flag, returning projected templates', async () => {
  for (const id of [7, 8]) {
    expect((await read(catalog + '?com=SF&supplier_id=' + id, catalogOnly)).data)
      .toEqual({ data: [{ title: '标准', temp_id: 'SF-1', pic: '' }] });
    const options = remote.mock.calls.at(-1)?.[1];
    expect(new Headers(options?.headers).get('version')).toBe(id === 7 ? 'v1.1' : null);
    expect(options?.redirect).toBe('manual');
  }
});

it('discards provider results after tenant, configuration or authority changes', async () => {
  drift = () => f.db.update(systemSupplier).set({ supplierName: '变动' }).where(eq(systemSupplier.id, 7));
  expect((await read(query)).status).toBe(409);
  drift = () => f.db.update(storeConfig).set({ value: 'CHANGEDPRINTER' }).where(selector('siid'));
  expect((await read(query)).status).toBe(409);
  drift = () => f.db.update(systemRole).set({ rules: base }).where(eq(systemRole.id, 8100));
  expect((await read(query)).status).toBe(ApiErrorCode.ERR_AUTH);
});
