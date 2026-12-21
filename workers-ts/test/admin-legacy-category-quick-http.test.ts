import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { storeProductCategory as category, systemAdmin, systemLog, systemMenus } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { open } = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: open,
}));
const base = '/adminapi/product/category/set_category/';
const grant = 'category_quick.manage', manage = 'category.manage', editor = grant + ',' + manage;
const division = editor + ',config.view', merchant = editor + ',order.view';
const denied = [division, merchant, '175', grant, manage, grant + ',category.view', 'product.manage',
  manage + ',175', manage + ',9175', grant + ',175'];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const rows = () => f.db.select().from(category).orderBy(category.id);
const logs = () => f.db.select().from(systemLog).orderBy(systemLog.id);
const state = async () => ({ rows: await rows(), logs: await logs() });
let seed: Awaited<ReturnType<typeof rows>>;
let expected_revision: string;
async function list(pid = 0) {
  const response = await f.request('/adminapi/product/category?pid=' + pid, editor);
  const result = await response.json<{ status: number; data: { revision: string; list: { id: number; cate_name: string; revision: string }[] } }>();
  expect(result.status).toBe(200);
  return result.data;
}

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No network'));
  f = await adminLegacyHttp([category, systemLog], [editor, ...denied]);
  open.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 7 }).where(eq(systemAdmin.id, 8101));
  await f.db.update(systemAdmin).set({ relationId: 7 }).where(eq(systemAdmin.id, 8102));
  const apiUrl = 'product/category/set_category/<id>';
  await f.db.insert(systemMenus).values([175, 9175].map(id => ({ id, access: 1, authType: 2, type: 1, methods: 'PUT',
    apiUrl, menuPath: '/admin' + apiUrl, uniqueAuth: id === 175 ? '' : grant })));
  await f.db.insert(category).values([
    { id: 1, cateName: '饮品', advLink: 'PRIVATE-link' }, { id: 2, cateName: '食品', sort: 2 },
    { id: 3, cateName: '茶', pid: 1, path: '1', level: 1, isShow: 0 },
    { id: 4, cateName: '红茶', pid: 3, path: '1,3', level: 2 },
    { id: 5, cateName: 'PRIVATE-供应商', type: 2, relationId: 11 },
    { id: 6, cateName: 'PRIVATE-门店', type: 1, relationId: 8 },
    { id: 7, cateName: 'PRIVATE-异常', type: 0, relationId: 8 },
  ]);
  seed = await rows();
  expected_revision = (await list()).revision;
  expect(expected_revision).toMatch(/^[a-f0-9]{64}$/u);
}, 30000);
beforeEach(async () => {
  open.mockClear(); f.session.close.mockClear();
  await f.db.delete(systemLog);
  await f.db.delete(category);
  await f.db.insert(category).values(seed);
});
afterEach(() => {
  expect(f.session.close).toHaveBeenCalledTimes(open.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

async function put(id: string | number, command: unknown = { expected_revision, sort: 3 },
  role: string | null = editor, extra?: Record<string, string>) {
  const r = await f.request(base + id, role, 'PUT', typeof command === 'string' ? command : JSON.stringify(command), extra);
  expect(r.headers.get('cache-control')).toBe('private, no-store');
  const body = await r.json<{ status: number; data: { id: number; revision: string; changed: boolean } }>();
  expect(JSON.stringify(body)).not.toMatch(/PRIVATE|store_product_category|system_log|SELECT |UPDATE /i);
  if (body.status !== 200) expect(body.data).toBeNull();
  if (body.status === 409) expect(r.status).toBe(409);
  return body;
}

it('keeps 175 and lookalikes inert, requiring both live platform grants on the exact physical path', async () => {
  for (const id of ['1', ':id']) {
    expect(requiredAdminPermission('PUT', base + id)).toBe(grant);
    for (const method of ['GET', 'HEAD', 'DELETE', 'POST']) expect(requiredAdminPermission(method, base + id)).toBeNull();
  }
  const permissions = new AdminPermissionService(f.session.container);
  for (const id of ['175', '9175']) expect(await permissions.resolveRulePermissionKeys(id)).toEqual([]);
  for (const role of [null, 'customer', ...denied]) {
    const status = role === null ? ApiErrorCode.ERR_LOGIN :
      role === 'customer' || role === merchant ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
    expect((await put(1, undefined, role)).status, String(role)).toBe(status);
  }
  for (const id of [5, 6, 7, 999]) expect((await put(id)).status).toBe(404);
  expect(await state()).toEqual({ rows: seed, logs: [] });
});

it('rejects ambiguous bodies, attempts to move or publish, malformed versions and noncanonical paths', async () => {
  for (const id of ['-1', '01', '0', '%31', '2147483648', '1?sort=3']) expect((await put(id)).status, id).toBe(400);
  for (const body of ['null', '{}', '[]', '{"sort":1,"s\\u006frt":2,"expected_revision":"' + expected_revision + '"}',
    { sort: 1 }, { expected_revision }, { expected_revision: '1', sort: 0 },
    ...['id', 'pid', 'is_show', 'cate_name', 'type', 'relation_id', 'pic', 'adv_link'].map(key => ({ expected_revision, sort: 1, [key]: 1 })),
    ...[null, ' ', 1, '值\n', '<tag>', '\ud800', '名'.repeat(31), '食品'].map(cate_name => ({ expected_revision, cate_name })),
    ...['1', true, null, -1, 0.5, 1000001].map(sort => ({ expected_revision, sort }))])
    expect((await put(1, body)).status, JSON.stringify(body)).toBe(400);
  for (const [key, value] of Object.entries({ 'content-type': 'text/plain', 'content-length': '1025', 'content-encoding': 'gzip' }))
    expect((await put(1, undefined, editor, { [key]: value })).status).toBe(400);
  expect(await state()).toEqual({ rows: seed, logs: [] });
});

it('edits one field, retains descendants and hidden flags, and invalidates stale versions across the entire platform tree', async () => {
  const input = { expected_revision: (await list()).list.find(x => x.id === 1)!.revision, cate_name: '  新饮品  ' };
  const first = await put(1, input);
  expect(first.status).toBe(200);
  const revision = (await list(1)).revision;
  expect(revision).not.toBe(expected_revision);
  expect(first.data).toEqual({ id: 1, revision, changed: true });
  expect((await put(2)).status).toBe(409);
  expect((await put(1, { ...input, expected_revision: revision })).data).toEqual({ id: 1, revision, changed: false });
  const second = await put(3, { expected_revision: revision, sort: 1000000 });
  expect(second.data).toEqual({ id: 3, revision: (await list()).revision, changed: true });
  expect(await rows()).toEqual(seed.map(row => row.id === 1 ? { ...row, cateName: '新饮品' }
    : row.id === 3 ? { ...row, sort: 1000000 } : row));
  const audit = await logs();
  expect(audit.map(row => JSON.parse(row.action))).toEqual([
    { operation: 'set_category', ids: [1], field: 'cate_name' }, { operation: 'set_category', ids: [3], field: 'sort' },
  ]);
  expect(JSON.stringify(audit)).not.toMatch(/新饮品|PRIVATE/);
});

it('does not lose an update when two editors use the same revision', async () => {
  const results = await Promise.all([put(1), put(2, { expected_revision, sort: 0 })]);
  expect(results.map(r => r.status).sort()).toEqual([200, 409]);
  expect(await logs()).toHaveLength(1);
  expect((await list()).revision).toBe(results.find(r => r.status === 200)!.data.revision);
});

it('rolls back skipped updates, altered projections, missing audit, deferred catalog damage and revoked grants', async () => {
  for (const [event, run, status] of [
    ['BEFORE UPDATE ON store_product_category', 'RETURN NULL;', 500],
    ['BEFORE UPDATE ON store_product_category', 'NEW.is_show=0; RETURN NEW;', 500],
    ['BEFORE INSERT ON system_log', 'RETURN NULL;', 500],
    ['AFTER INSERT ON system_log', 'UPDATE store_product_category SET sort=7 WHERE id=4; RETURN NEW;', 500],
    ['AFTER INSERT ON system_log', "UPDATE system_role SET rules='category.manage' WHERE id=8100; RETURN NEW;", ApiErrorCode.ERR_AUTH],
    ['AFTER INSERT ON system_log', "UPDATE system_role SET rules='category_quick.manage' WHERE id=8100; RETURN NEW;", ApiErrorCode.ERR_AUTH],
  ] as const) {
    const deferred = event.startsWith('AFTER');
    const table = event.endsWith('system_log') ? 'system_log' : 'store_product_category';
    await f.exec('CREATE FUNCTION interfere() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN ' + run + ' END$$; CREATE ' +
      (deferred ? 'CONSTRAINT ' : '') + 'TRIGGER interfere_write ' + event +
      (deferred ? ' DEFERRABLE INITIALLY DEFERRED' : '') + ' FOR EACH ROW EXECUTE FUNCTION interfere()');
    try {
      expect((await put(1)).status, run).toBe(status);
      expect(await state()).toEqual({ rows: seed, logs: [] });
    } finally { await f.exec('DROP TRIGGER interfere_write ON ' + table + '; DROP FUNCTION interfere()'); }
  }
});
