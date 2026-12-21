import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { expressCompany, storeConfig, systemConfig, systemRole, systemSupplier } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));

const grant = 'order.manage,waybill.manage,waybill_templates.view,supplier_waybill_templates.view,supplier_directory.view', query = '?com=SF_01';
const selector = (path: string) => path.includes('/supplier/') ? query + '&supplier_id=7' : query;
const paths = ['/adminapi/order', '/adminapi/supplier/order'].flatMap(prefix =>
  [prefix + '/express/temp', prefix + '/expr/temp']);
const item = { title: '合成模板', temp_id: 'SF-1', pic: '' };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
let change: (() => Promise<unknown>) | undefined;
let invalid = false;

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    if (String(url) === 'https://sms.crmeb.net/api/v2/user/login') {
      return Response.json({ status: 200, data: { access_token: 'synthetic' } });
    }
    expect(String(url)).toBe('https://sms.crmeb.net/api/v2/expr_dump/temp' + query);
    expect(init?.method).toBe('GET');
    expect(JSON.stringify(init)).not.toContain('PRINTER007');
    await change?.();
    return Response.json({ status: 200, data: { secret: 'private', data: invalid ? [item, item] : [{ ...item, secret: 'private' }] } });
  });
  f = await adminLegacyHttp([expressCompany, systemConfig, storeConfig, systemSupplier], [grant, 'order.view', 'waybill.manage', 'order_tracking.view,order.view'],
    crypto.randomUUID(), { syntheticWaybill: true });
  session.mockReturnValue(f.session);
  await f.db.insert(expressCompany).values({ id: 1, code: 'SF_01', name: '测试物流', status: 1, isShow: 1 });
  await f.db.insert(systemConfig).values({ id: 1, menuName: 'config_export_siid', value: '"PRINTER007"' });
  await f.db.insert(systemConfig).values({ id: 2, menuName: 'config_export_open', value: '1' });
  await f.db.insert(systemSupplier).values({ id: 7, supplierName: '测试供应商' });
  await f.db.insert(storeConfig).values({ type: 2, relationId: 7, keyName: 'store_config_export_open', value: '1' });
}, 30000);
beforeEach(async () => {
  vi.mocked(fetch).mockClear(); change = undefined; invalid = false;
  await f.db.update(systemRole).set({ rules: grant }).where(eq(systemRole.id, 8100));
  await f.db.update(systemConfig).set({ value: '"PRINTER007"' }).where(eq(systemConfig.id, 1));
});
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

async function read(path: string, role: string | null = grant, suffix = selector(path)) {
  const response = await f.request(path + suffix, role);
  expect(response.headers.get('cache-control')).toContain('private, no-store');
  return response.json<{ status: number; msg: string; data: unknown }>();
}

it.each(paths)('matches the literal %s before tracking and returns the PHP response depth', async path => {
  expect(requiredAdminPermission('GET', path)).toBe(path.includes('/supplier/') ? 'supplier_waybill_templates.view' : 'waybill_templates.view');
  const result = await read(path);
  expect(result.status, result.msg).toBe(200);
  expect(result.data).toEqual(path.includes('/expr/') ? { data: [item] } : [item]);
  expect((await f.request(path + selector(path), grant, 'HEAD')).status).toBe(405);
});

it('rejects missing grants, invalid selectors and tenant overrides before contacting the provider', async () => {
  for (const path of paths) {
    for (const role of [null, 'customer', 'order.view', 'waybill.manage', 'order_tracking.view,order.view']) {
      expect((await read(path, role)).data).toBeNull();
    }
    expect((await read(path, grant, selector(path).replace('SF_01', 'UNKNOWN'))).status).toBe(404);
    for (const suffix of ['', selector(path) + '&com=SF_01', selector(path) + '&supplier_id=2']) {
      expect((await read(path, grant, suffix)).status).toBe(400);
    }
  }
  expect(fetch).not.toHaveBeenCalled();
});

it('withholds results if access is revoked during the remote call', async () => {
  change = () => f.db.update(systemRole).set({ rules: 'order.view' }).where(eq(systemRole.id, 8100));
  expect(await read(paths[0])).toMatchObject({ status: ApiErrorCode.ERR_AUTH, data: null });
  expect(fetch).toHaveBeenCalled();
});

it('rejects printer drift and duplicate template identifiers', async () => {
  change = () => f.db.update(systemConfig).set({ value: '""' }).where(eq(systemConfig.id, 1));
  expect(await read(paths[1])).toMatchObject({ status: 409, data: null });
  change = undefined; invalid = true;
  expect(await read(paths[2])).toMatchObject({ status: 502, data: null });
});

it.each(paths)('keeps the exact success envelope and never follows a provider preview for %s', async path => {
  const result = await read(path);
  expect(result).toStrictEqual({ status: 200, msg: 'ok', data: path.includes('/expr/') ? { data: [item] } : [item] });
  const response = await f.request(path + selector(path), grant, 'GET', undefined, { 'X-Store-Id': '70' });
  expect(await response.json()).toMatchObject({ status: 400, data: null });
  expect(vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes('/expr_dump/temp'))).toHaveLength(1);
});
