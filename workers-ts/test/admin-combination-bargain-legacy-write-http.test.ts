import { Hono } from 'hono';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '@/env';
import { createContainerFromDb, type DbClient } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { storePink, storeProductAttrValue, storeProductDescription, systemAdmin, systemMenus, systemRole } from '@/models/schema';
import { adminapiRoutes } from '@/routes/adminapi';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken, md5 } from '@/utils/jwt';
import { createBargainSelectionFixture } from './helpers/bargainSelectionFixture';
import { combinationAdminFixture, combinationEdit, combinationInput } from './helpers/combinationAdminFixture';
import { financeMemoryPostgres } from './helpers/financePostgres';

const { openSession } = vi.hoisted(() => ({ openSession: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: openSession }));

const combination = '/adminapi/marketing/combination', bargain = '/adminapi/marketing/bargain';
const env = { APP_KEY: crypto.randomUUID() } as Env;
const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
const close = vi.fn(async () => {});
let auth: Awaited<ReturnType<typeof financeMemoryPostgres>>;
let comboManager: string, bargainManager: string, readers: string, reports: string, opaque: string;
const confirmation = (revision: string) => ({ request_id: crypto.randomUUID(), revision });

beforeAll(async () => {
  auth = await financeMemoryPostgres([systemRole, systemAdmin, systemMenus]);
  const ordinary = createContainerFromDb(auth.db);
  app.use('*', async (c, next) => { c.set('container', ordinary); await next(); });
  app.route('/adminapi', adminapiRoutes); app.onError(errorHandler);
  const actor = async (id: number, rules: string) => {
    const pwd = crypto.randomUUID();
    await auth.db.insert(systemRole).values({ id, rules });
    await auth.db.insert(systemAdmin).values({ id, account: 'manager-' + id, roles: String(id), level: 1, pwd });
    return (await createToken(id, 'admin', md5(pwd), env.APP_KEY)).token;
  };
  const menus = [combination, bargain].flatMap((base, index) =>
    [['POST','/<id>'],['DELETE','/7'],['PUT','/set_status/<id>/<status>'],['PUT','/set_status/7/1']]
      .map(([methods, suffix], i) => ({ id: 1900000001 + 10 * index + i, type: 1, authType: 2, methods, apiUrl: base + suffix })));
  await auth.db.insert(systemMenus).values(menus);
  comboManager = await actor(1, 'combination.manage');
  bargainManager = await actor(2, 'activity.manage');
  readers = await actor(3, 'combination.view,activity.view');
  reports = await actor(4, 'combination_group.view,combination_statistics.view,bargain_statistics.view,bargain_record.view');
  opaque = await actor(5, menus.map(menu => menu.id).join(','));
}, 30_000);
afterAll(async () => { await auth?.close(); });
beforeEach(() => { openSession.mockReset(); close.mockClear(); });
afterEach(() => {
  try {
    if (vi.isMockFunction(fetch)) expect(fetch).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledTimes(openSession.mock.calls.length);
  } finally { vi.restoreAllMocks(); }
});

function connect(db: DbClient) {
  openSession.mockReturnValue({ container: createContainerFromDb(db), close });
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('External I/O forbidden'));
}
async function request(path: string, method: string, token: string | null, body?: unknown, mime = 'application/json') {
  const response = await app.request(path, {
    method, headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), 'Content-Type': mime },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  }, env);
  expect(response.status).toBe(200);
  expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  return response.json<{ status: number; msg: string; data: { id: number } | null }>();
}

it('routes only canonical writes and rejects other managers, reports and opaque menus before Admin I/O', async () => {
  for (const [base, permission, other] of [[combination, 'combination.manage', bargainManager], [bargain, 'activity.manage', comboManager]]) {
    for (const [method, suffix] of [['POST','/0'],['POST','/7'],['DELETE','/7'],['PUT','/set_status/7/1']]) {
      const path = base + suffix;
      expect(requiredAdminPermission(method, path)).toBe(permission);
      for (const bad of [path + '/', path + '?id=1', path.replace('/adminapi/', '/api/admin/'), path.replace('/adminapi/', '')])
        expect(requiredAdminPermission(method, bad)).toBeNull();
      for (const token of [null, readers, reports, opaque, other])
        expect(await request(path, method, token)).toMatchObject({ status: token ? ApiErrorCode.ERR_AUTH : ApiErrorCode.ERR_LOGIN, data: null });
    }
    for (const [method, suffix] of [['POST','/%30'],['POST','/01'],['POST','/2147483648'],['POST','/0?id=1'],
      ['PUT','/set_status/0/1'],['PUT','/set_status/7/01'],['PUT','/set_status/7/%31'],['PUT','/set_status/7/2'],
      ['PUT','/set_status/7/1?owner=0'],['PUT','/set_status/2147483648/1'],['DELETE','/0'],['DELETE','/%31']]) {
      expect(requiredAdminPermission(method, base + suffix)).toBeNull();
      expect(await request(base + suffix, method, null)).toMatchObject({ status: 400, data: null });
    }
  }
  expect(openSession).not.toHaveBeenCalled();
});

describe('combination commands', () => {
  let f: Awaited<ReturnType<typeof combinationAdminFixture>>;
  beforeEach(async () => { f = await combinationAdminFixture(); connect(f.db); }, 30_000);
  afterEach(async () => { await f?.close(); });
  const send = (path: string, method: string, body?: unknown) => request(combination + path, method, comboManager, body);

  it('shares the request journal, fences stale revisions and cuts off active pinks only on disable', async () => {
    const input = combinationInput();
    const created = await send('/0', 'POST', input);
    expect(created).toEqual({ status: 200, msg: '操作成功', data: { id: 1 } });
    expect(await send('/0', 'POST', input)).toEqual(created);
    expect(await f.service.mutate('create', undefined, input, { id: 1 })).toEqual(created.data);
    expect((await send('/0', 'POST', { ...input, title: '冲突' })).status).toBe(400);
    const initial = await f.service.detail(1);
    expect(await send('/1', 'POST', combinationEdit(initial, { title: '拼团更新' }))).toEqual(created);
    expect((await send('/1', 'POST', combinationEdit(initial))).status).toBe(400);
    expect((await f.service.detail(1)).title).toBe('拼团更新');
    const tomorrow = new Date(Date.now() + 86_400_000);
    await f.db.insert(storePink).values([1, 2].map(status =>
      ({ id: status, combinationId: 1, productId: 101, people: 3, status, stopTime: tomorrow })));
    const before = await f.snapshot(), off = confirmation((await f.service.detail(1)).revision);
    expect(await send('/set_status/1/0', 'PUT', off)).toEqual(created);
    expect(await send('/set_status/1/0', 'PUT', off)).toEqual(created);
    expect((await send('/set_status/1/1', 'PUT', off)).status).toBe(400);
    const hidden = await f.snapshot();
    expect(hidden.combinations[0]).toMatchObject({ status: 0, isShow: 0, isDel: 0 });
    expect(hidden.pinks[0].stopTime!.getTime()).toBeLessThan(tomorrow.getTime());
    expect(hidden.pinks[1]).toEqual(before.pinks[1]);
    expect(await send('/set_status/1/1', 'PUT', confirmation((await f.service.detail(1)).revision))).toEqual(created);
    const remove = confirmation((await f.service.detail(1)).revision);
    expect(await send('/1', 'DELETE', remove)).toEqual(created);
    expect(await send('/1', 'DELETE', remove)).toEqual(created);
    expect((await send('/1', 'DELETE', confirmation(remove.revision))).status).toBe(404);
    const after = await f.snapshot();
    expect(after.combinations[0]).toMatchObject({ status: 1, isShow: 1, isDel: 1 });
    expect(after.pinks).toEqual(hidden.pinks); expect(after.skus).toEqual(before.skus);
    expect(after.logs.map(log => [log.type, log.adminId, log.action.split(';')[0]])).toEqual(
      ['create', 'update', 'status', 'status', 'delete'].map(action => ['combination', 1, action]));
  });

  it('rejects action overrides and rolls back the whole product graph when logging fails, allowing retry', async () => {
    const input = combinationInput(), before = await f.snapshot();
    for (const body of [undefined, { ...input, id: 1 }, { ...input, revision: 'a'.repeat(64) }, { ...input, supplier_id: 1 },
      JSON.stringify(input).replace('"enabled":', '"enabled":false,"enabled":')])
      expect((await send('/0', 'POST', body)).status).toBe(400);
    expect((await send('/1', 'POST', input)).status).toBe(400);
    expect((await send('/1', 'DELETE', { request_id: input.request_id })).status).toBe(400);
    expect((await send('/set_status/1/0', 'PUT', { ...confirmation('b'.repeat(64)), status: 1 })).status).toBe(400);
    await f.exec('ALTER TABLE system_log ADD CONSTRAINT reject_fixture_logs CHECK (false)');
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(await send('/0', 'POST', input)).toMatchObject({ status: 500, data: null });
      expect(await f.snapshot()).toEqual(before);
    } finally { quiet.mockRestore(); }
    await f.exec('ALTER TABLE system_log DROP CONSTRAINT reject_fixture_logs');
    expect((await send('/0', 'POST', input)).status).toBe(200);
    expect((await f.snapshot()).logs).toHaveLength(1);
  });
});

describe('bargain commands', () => {
  let f: Awaited<ReturnType<typeof createBargainSelectionFixture>>;
  beforeEach(async () => { f = await createBargainSelectionFixture(); connect(f.db); }, 30_000);
  afterEach(async () => { await f?.close(); });
  const send = (path: string, method: string, body?: unknown) => request(bargain + path, method, bargainManager, body);
  const input = () => ({ productId: 70, storeName: '新活动', price: '10', minPrice: '2.50', stock: 6, quota: 5, people: 3, num: 2,
    status: 0, sku: { baseUnique: 'qared001' }, startTime: f.startTime.toISOString(), stopTime: f.stopTime.toISOString() });
  const snapshot = async () => ({
    ...await f.snapshot(), sequences: undefined, skus: await f.db.select().from(storeProductAttrValue).orderBy(storeProductAttrValue.id),
    descriptions: await f.db.select().from(storeProductDescription).orderBy(storeProductDescription.productId, storeProductDescription.type),
  });

  it('creates a type-2 SKU and rolls back both the parent and SKU on stale or missing source identity', async () => {
    const before = await snapshot();
    expect((await send('/0', 'POST', { ...input(), sku: { baseUnique: 'BADSKU99' } })).status).toBe(400);
    expect(await snapshot()).toEqual(before);
    const created = await send('/0', 'POST', input());
    expect(created).toEqual({ status: 200, data: { id: expect.any(Number) }, msg: '创建成功' });
    const id = created.data!.id, after = await snapshot();
    expect(after.bargains.find(row => row.id === id)).toMatchObject({ productId: 70, storeName: '新活动', sales: 0, quota: 5, stock: 6, status: 0 });
    const sku = after.skus.find(row => row.productId === id && row.type === 2)!;
    expect(sku).toMatchObject({ stock: 6, quota: 5, sales: 0, suk: '红色,大号' });
    expect(sku.unique).not.toBe('qared001');
    const expected = { id: sku.id, unique: sku.unique, stock: sku.stock, quota: sku.quota };
    for (const stale of [null, { ...expected, quota: 4 }]) {
      expect((await send('/' + id, 'POST', { storeName: '回滚', sku: { baseUnique: 'qared001', expected: stale } })).status).toBe(400);
      expect(await snapshot()).toEqual(after);
    }
    const edit = { storeName: '已编辑', stock: 5, expected: { stock: 6, quota: 5 }, sku: { baseUnique: 'qared001', expected } };
    expect((await send('/' + id, 'POST', { ...edit, expected: { stock: 7, quota: 5 } })).status).toBe(400);
    expect(await snapshot()).toEqual(after);
    expect((await send('/' + id, 'POST', edit)).status).toBe(200);
    const edited = await snapshot();
    expect(edited.bargains.find(row => row.id === id)).toMatchObject({ storeName: '已编辑', stock: 5, quota: 5 });
    expect(edited.skus.find(row => row.id === sku.id)).toMatchObject({ unique: sku.unique, stock: 5, quota: 5 });
    expect((await send('/' + id, 'POST', { ...edit, stock: 6 })).status).toBe(400);
    expect(await snapshot()).toEqual(edited);
  });

  it('preserves original counters and participations on edits, status changes and retirement', async () => {
    const before = await snapshot();
    const edit = { storeName: '新名称' };
    expect(await send('/40', 'POST', edit)).toEqual({ status: 200, data: { id: 40 }, msg: '更新成功' });
    expect((await send('/40', 'POST', { ...edit, stock: 10, expected: { stock: 8, quota: 8 } })).status).toBe(400);
    expect((await send('/40', 'POST', { storeName: '不能缩减多规格', sku: { baseUnique: 'qared001', expected: null } })).status).toBe(400);
    const updated = { ...before.bargains[0], storeName: '新名称' };
    for (const status of [0, 1]) {
      expect(await send('/set_status/40/' + status, 'PUT')).toEqual({ status: 200, data: null, msg: '操作成功' });
      expect(await snapshot()).toEqual({ ...before, bargains: [{ ...updated, status }] });
    }
    for (let attempt = 0; attempt < 2; attempt++)
      expect(await send('/40', 'DELETE')).toEqual({ status: 200, data: null, msg: '删除成功' });
    expect((await send('/40', 'POST', { storeName: '不可恢复' })).status).toBe(400);
    expect((await send('/set_status/40/1', 'PUT')).status).toBe(400);
    expect((await send('/41', 'DELETE')).status).toBe(400);
    expect(await snapshot()).toEqual({ ...before, bargains: [{ ...updated, status: 1, isDel: 1 }] });
  });

  it('compares shipping originals and saves gallery and description only for the chosen bargain', async () => {
    const shipping = { deliveryType: '1', freight: 1, postage: '0.00', tempId: 0 };
    const created = await send('/0', 'POST', { ...input(), shipping });
    expect(created.status).toBe(200);
    const id = created.data!.id, before = await snapshot();
    const body = { images: ['/images/first.png', '/images/second.png'], description: '<p>活动说明</p>',
      shipping: { ...shipping, postage: '2.50', freight: 2, expected: shipping } };
    expect((await send('/' + id, 'POST', { ...body, shipping: { ...body.shipping, expected: undefined } })).status).toBe(400);
    expect(await snapshot()).toEqual(before);
    expect((await send('/' + id, 'POST', body)).status).toBe(200);
    const after = await snapshot();
    expect(after.bargains.find(row => row.id === id)).toMatchObject({ freight: 2, postage: '2.50', image: body.images[0] });
    expect(after.descriptions).toContainEqual(expect.objectContaining({ productId: id, type: 2, description: body.description }));
    expect(after.bargains.find(row => row.id === 40)).toEqual(before.bargains.find(row => row.id === 40));
    expect((await send('/' + id, 'POST', { ...body, description: '过期' })).status).toBe(400);
    expect(await snapshot()).toEqual(after);
  });

  it('rejects unexpected fields, duplicate or oversized JSON, stock without original values and body overrides', async () => {
    const before = await snapshot();
    for (const body of [undefined, [], {}, { id: 40 }, { type: 'combination', storeName: '别名' }, { isDel: 1 }, { productId: 71 },
      { stock: 9 }, { quota: 4 }, { expected: { stock: 8, quota: 8 } }, { stock: 9, expected: { stock: 8, quota: 8, sales: 1 } },
      { sku: { baseUnique: 'qared001', expected: { arbitrary: 0 } } }, { shipping: { expected: { type: 2 } } },
      '{"storeName":"a","storeName":"b"}', '{"stock":9,"expected":{"stock":8,"quota":7,"quota":8}}',
      ' '.repeat(65536) + '{"storeName":"a"}'])
      expect((await send('/40', 'POST', body)).status).toBe(400);
    expect((await request(bargain + '/0', 'POST', bargainManager, input(), 'text/plain')).status).toBe(400);
    expect((await send('/0', 'POST', { ...input(), id: 40 })).status).toBe(400);
    expect((await send('/0', 'POST', { ...input(), expected: { stock: 8, quota: 8 } })).status).toBe(400);
    expect((await send('/40', 'DELETE', {})).status).toBe(400);
    expect((await send('/set_status/40/0', 'PUT', { status: 1 })).status).toBe(400);
    expect(await snapshot()).toEqual(before);
  });
});
