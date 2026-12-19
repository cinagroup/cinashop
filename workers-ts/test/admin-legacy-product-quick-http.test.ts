import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { storeProduct as product, storeProductAttrValue, storeVisit, systemAdmin, systemAttachment,
  systemLog, systemMenus, userRelation } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { open } = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: open,
}));
const base = '/adminapi/product/product/set_product/';
const grant = 'product_sort.manage', manage = 'product.manage', editor = grant + ',' + manage;
const division = editor + ',user.view', merchant = editor + ',order.view';
const denied = [division, merchant, grant, manage, grant + ',product.view', manage + ',8896', '8897'];
const update = { expected_sort: 2, expected_add_time: 1234, sort: 11, request_id: crypto.randomUUID() };
const item = { storeName: 'PRIVATE-', addTime: 1234, isVerify: 1, isShow: 1, stock: 5, price: '77.00', sort: 2 };
const foreign = [{ pid: 1 }, { type: 1, relationId: 9 }, { type: 2, relationId: 4 }, { relationId: 8 },
  { isVerify: 0 }, { isVerify: -2 }, { isDel: 1 }];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const rows = () => f.db.select().from(product).orderBy(product.id);
const logs = () => f.db.select().from(systemLog);
const snapshot = async () => ({ rows: await rows(), logs: await logs() });
let seed: Awaited<ReturnType<typeof rows>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No network'));
  f = await adminLegacyHttp([product, storeProductAttrValue, systemLog, userRelation, storeVisit, systemAttachment], [editor, ...denied]);
  open.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 7 }).where(eq(systemAdmin.id, 8101));
  await f.db.update(systemAdmin).set({ relationId: 7 }).where(eq(systemAdmin.id, 8102));
  const api = { access: 1, authType: 2, type: 1, methods: 'PUT', apiUrl: base + ':id' };
  await f.db.insert(systemMenus).values([{ id: 8896, ...api, uniqueAuth: grant }, { id: 8897, ...api }]);
  await f.db.insert(product).values([{ ...item, id: 1 }, { ...item, id: 2, sort: 9 }, { ...item, id: 3, isShow: 0 }]);
  seed = await rows();
}, 30000);
beforeEach(async () => {
  open.mockClear(); f.session.close.mockClear();
  await f.db.delete(systemLog);
  await f.db.delete(product);
  await f.db.insert(product).values(seed);
});
afterEach(() => {
  expect(f.session.close).toHaveBeenCalledTimes(open.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

async function put(id: number | string = 1, data: unknown = update, role: string | null = editor, extra?: Record<string, string>) {
  const response = await f.request(base + id, role, 'PUT', typeof data === 'string' ? data : JSON.stringify(data), extra);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const result = await response.json<{ status: number; data: { id: number; sort: number; request_id: string; replayed: boolean } }>();
  if (result.status !== 200) expect(result.data).toBeNull();
  if (result.status === 409) expect(response.status).toBe(409);
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|store_product|system_log|SELECT |UPDATE /i);
  return result;
}

it('requires platform management and an explicit action, excluding numeric menu claims and foreign products', async () => {
  const permissions = new AdminPermissionService(f.session.container);
  for (const rule of ['8896', '8897']) expect(await permissions.resolveRulePermissionKeys(rule)).not.toContain(grant);
  for (const key of [':id', '1']) {
    expect(requiredAdminPermission('PUT', base + key)).toBe(grant);
    for (const method of ['GET', 'POST', 'HEAD', 'DELETE']) expect(requiredAdminPermission(method, base + key)).toBeNull();
  }
  for (const role of [null, 'customer', ...denied]) {
    const status = role === null ? ApiErrorCode.ERR_LOGIN :
      role === 'customer' || role === merchant ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
    expect((await put(1, update, role)).status, String(role)).toBe(status);
  }
  await f.db.insert(product).values(foreign.map((fields, i) => ({ ...item, ...fields, id: i + 10 })));
  const initial = await snapshot();
  for (const id of [999, ...foreign.map((_, i) => i + 10)]) expect((await put(id)).status, String(id)).toBe(404);
  expect(await snapshot()).toEqual(initial);
});

it('rejects extra fields, aliases, duplicate keys, invalid integers and stale catalog values', async () => {
  for (const id of ['0', '-1', '01', '%31', '2147483648', '1?sort=3']) expect((await put(id)).status, id).toBe(400);
  for (const body of ['', 'null', '[]', '{}', '{"s\\u006frt":99,' + JSON.stringify(update).slice(1), { sort: 1 },
    { ...update, request_id: '' }, { ...update, expected_sort: '2' }, { ...update, expected_add_time: -1 },
    ...['id', 'store_name', 'price', 'is_show', 'type', 'stock', 'relation_id', 'ficti'].map(key => ({ ...update, [key]: 1 })),
    ...['4', true, null, -1, 0.5, 2, 2147483648].map(sort => ({ ...update, sort }))])
    expect((await put(1, body)).status, JSON.stringify(body)).toBe(400);
  for (const [key, value] of Object.entries({ 'content-type': 'text/plain', 'content-encoding': 'gzip', 'content-length': '1025' }))
    expect((await put(1, update, editor, { [key]: value })).status).toBe(400);
  for (const input of [{ ...update, expected_add_time: 42 }, { ...update, expected_sort: 0 }])
    expect((await put(1, input)).status).toBe(409);
  expect(await snapshot()).toEqual({ rows: seed, logs: [] });
});

async function catalog() {
  const r = await f.request('/adminapi/product/product', editor);
  const body = await r.json<{ status: number; data: { list: { id: number; sort: number; add_time: number }[] } }>();
  expect(body.status).toBe(200);
  return body.data.list;
}

it('takes the catalog fields and changes default ordering without rewriting any other column', async () => {
  const list = await catalog();
  expect(list.map(row => row.id)).toEqual([2, 1]);
  const chosen = list[1];
  const input = { ...update, expected_sort: chosen.sort, expected_add_time: chosen.add_time };
  const result = await put(chosen.id, input);
  expect(result.status).toBe(200);
  expect(result.data).toEqual({ id: 1, sort: 11, request_id: update.request_id, replayed: false });
  expect((await catalog()).map(row => row.id)).toEqual([1, 2]);
  expect(await rows()).toEqual(seed.map(row => row.id === 1 ? { ...row, sort: 11 } : row));
  expect((await put()).data).toEqual({ ...result.data, replayed: true });
  expect((await put(1, { ...update, sort: 12 })).status).toBe(409);
  expect((await put(3)).status).toBe(409);
  await f.db.update(product).set({ stock: 4 }).where(eq(product.id, 1));
  expect((await put()).status).toBe(409);
  expect(await logs()).toHaveLength(1);
  expect(JSON.stringify(await logs())).not.toContain('PRIVATE');
});

it('allows a single winner and preserves warehouse status when reordering a hidden item', async () => {
  const outcomes = await Promise.all([put(3), put(3, { ...update, sort: 0, request_id: crypto.randomUUID() })]);
  expect(outcomes.map(r => r.status).sort()).toEqual([200, 409]);
  expect((await rows())[2]).toEqual({ ...seed[2], sort: outcomes.find(r => r.status === 200)!.data.sort });
  expect(await logs()).toHaveLength(1);
});

it('rechecks the full product, authority and audit before commit', async () => {
  for (const [event, run, status] of [
    ['BEFORE UPDATE ON store_product', 'RETURN NULL;', 409],
    ['BEFORE UPDATE ON store_product', 'NEW.price=0; RETURN NEW;', 409],
    ['BEFORE INSERT ON system_log', 'RETURN NULL;', 500],
    ['AFTER INSERT ON system_log', 'UPDATE store_product SET stock=0 WHERE id=1; RETURN NEW;', 409],
    ['AFTER INSERT ON system_log', "UPDATE system_role SET rules='product.manage' WHERE id=8100; RETURN NEW;", ApiErrorCode.ERR_AUTH],
    ['AFTER INSERT ON system_log', "UPDATE system_role SET rules='product_sort.manage' WHERE id=8100; RETURN NEW;", ApiErrorCode.ERR_AUTH],
  ] as const) {
    const deferred = event.startsWith('AFTER');
    const table = event.endsWith('system_log') ? 'system_log' : 'store_product';
    await f.exec('CREATE FUNCTION interfere() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN ' + run + ' END$$; CREATE ' +
      (deferred ? 'CONSTRAINT ' : '') + 'TRIGGER interfere_write ' + event +
      (deferred ? ' DEFERRABLE INITIALLY DEFERRED' : '') + ' FOR EACH ROW EXECUTE FUNCTION interfere()');
    try {
      expect((await put()).status, run).toBe(status);
      expect(await snapshot()).toEqual({ rows: seed, logs: [] });
    } finally { await f.exec('DROP TRIGGER interfere_write ON ' + table + '; DROP FUNCTION interfere()'); }
  }
});
