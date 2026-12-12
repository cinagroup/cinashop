import { eq, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '@/env';
import type { Container, DbClient } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { storeProductAttr, storeProductAttrResult, storeProductDescription, storeSeckillTime, systemAdmin, systemRole } from '@/models/schema';
import { adminapiRoutes } from '@/routes/adminapi';
import { AdminPermissionService, canRetainOpaqueLegacyMenu, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken, md5 } from '@/utils/jwt';
import { activityEdit, seckillActivityFixture, seckillActivityInput } from './helpers/seckillActivityFixture';
import { seckillTimeInput } from './helpers/seckillTimeFixture';

const { openSession } = vi.hoisted(() => ({ openSession: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: openSession }));
// Memory tests exercise the same table locks directly. The SECURITY DEFINER
// installer and ACL checks require the existing native PG16 fixture.
vi.mock('@/migrations/seckillTimeReferenceLock', async original => {
  const actual = await original<typeof import('@/migrations/seckillTimeReferenceLock')>();
  return process.env.TEST_FINANCE_POSTGRES_URL ? actual : { ...actual,
    acquireSeckillTimeReferenceLock: (tx: DbClient) => tx.execute(sql`LOCK TABLE store_activity, store_seckill IN EXCLUSIVE MODE`) };
});

const base = '/adminapi/marketing/seckill';
const targets = [['/time', 'seckill_time.manage'], ['', 'seckill_activity.manage']] as const;
const key = (revision: string) => ({ request_id: crypto.randomUUID(), revision });
const slot = () => ({ ...seckillTimeInput, request_id: crypto.randomUUID() });

it('admits only exact Admin save, delete and status paths without granting numeric menus', async () => {
  const menus = [];
  for (const [suffix, permission] of targets) {
    const prefix = base + suffix;
    for (const [method, target] of [['POST','/:id'],['POST','/0'],['POST','/1'],['DELETE','/:id'],['DELETE','/2147483647'],
      ['PUT','/set_status/:id/:status'],['PUT','/set_status/1/0'],['PUT','/set_status/2147483647/1']]) {
      const path = prefix + target;
      expect(requiredAdminPermission(method, path), path).toBe(permission);
      for (const wrong of [path.replace('/adminapi/', '/api/admin/'), path.replace('/adminapi/', ''), path + '/', path + '?id=1', path + '/extra'])
        expect(requiredAdminPermission(method, wrong), wrong).toBeNull();
      for (const apiUrl of [path, path.replace(':id', '<id>').replace(':status', '<status>')])
        menus.push({ id: 1_900_000_001 + menus.length, pid: 0, type: 1, module: '', controller: '', action: '', authType: 2,
          apiUrl, methods: method, menuPath: '', uniqueAuth: '' });
    }
    for (const [method, target] of [['DELETE','/0'],['PUT','/0'],['PUT','/1'],['PUT','/set_status/0/1'],
      ['PUT','/set_status/1/2'],['PUT','/set_status/1/01'],['PUT','/set_status/1/:status'],['POST','/set_status/1/1'],
      ['PUT','/set_status/01/1'],['PUT','/set_status/2147483648/0'],['PATCH','/1'],['POST','/00'],['POST','/%30'],
      ['POST','/01'],['DELETE','/2147483648'],['POST','/2147483648'],['POST','/1e0']])
      expect(requiredAdminPermission(method, prefix + target), target).toBeNull();
  }
  const selected = Promise.resolve(menus);
  const authority = new AdminPermissionService({ db: { select: () => ({ from: () => ({ where: () => selected }) }) } } as unknown as Container);
  for (const menu of menus) expect(canRetainOpaqueLegacyMenu(menu)).toBe(true);
  expect(await authority.resolveRulePermissionKeys(menus.map(menu => String(menu.id)))).toEqual([]);
});

describe('legacy seckill time and parent mutations through the registered Admin routes', () => {
  const close = vi.fn(async () => {});
  let f: Awaited<ReturnType<typeof seckillActivityFixture>>;
  let app: Hono<{ Bindings: Env; Variables: AppVariables }>;
  let timeManager: string, timeReader: string, statistics: string;
  const snapshot = async () => ({
    ...await f.snapshot(), slots: await f.db.select().from(storeSeckillTime).orderBy(storeSeckillTime.id),
    attrs: await f.db.select().from(storeProductAttr), attrResults: await f.db.select().from(storeProductAttrResult),
    descriptions: await f.db.select().from(storeProductDescription),
  });
  beforeEach(async () => {
    f = await seckillActivityFixture();
    await f.db.update(storeSeckillTime).set({ startTime: '08:00', endTime: '10:00', pic: '/api/assets/42',
      describe: '上午场' }).where(eq(storeSeckillTime.id, 1));
    await f.exec("SELECT setval(pg_get_serial_sequence('store_seckill_time','id'),2,true)");
    const actor = async (id: number, rules: string) => {
      const pwd = crypto.randomUUID();
      await f.db.insert(systemRole).values({ id, rules });
      await f.db.insert(systemAdmin).values({ id, account: 'writer-' + id, roles: String(id), level: 1, pwd });
      return (await createToken(id, 'admin', md5(pwd), f.env.APP_KEY)).token;
    };
    timeManager = await actor(4, 'seckill_time.manage');
    timeReader = await actor(5, 'seckill_time.view');
    statistics = await actor(6, 'seckill_statistics.view');
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('External I/O forbidden'));
    close.mockClear(); openSession.mockClear().mockReturnValue({ container: f.container, close });
    app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
    app.use('*', async (c, next) => { c.set('container', f.container); await next(); });
    app.route('/adminapi', adminapiRoutes); app.onError(errorHandler);
  }, 30_000);
  afterEach(async () => {
    try {
      expect(fetch).not.toHaveBeenCalled();
      expect(close).toHaveBeenCalledTimes(openSession.mock.calls.length);
    } finally { vi.restoreAllMocks(); await f?.close(); }
  }, 30_000);

  async function request(path: string, method: string, token: string | null, body?: unknown, contentType = 'application/json') {
    const response = await app.request(base + path, {
      method, headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), 'Content-Type': contentType },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }, f.env);
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    return response.json<{ status: number; msg: string; data: any }>();
  }
  const timeDetail = async (id: number) => (await request('/time/create/' + id, 'GET', timeReader)).data;
  const parentDetail = async (id: number) => (await request('/' + id, 'GET', f.tokens.reader)).data;

  it('saves, edits, hides and removes a slot, fencing stale confirmations and replaying the same operation once', async () => {
    const input = slot(), before = await snapshot();
    const created = await request('/time/0', 'POST', timeManager, input);
    expect(created).toEqual({ status: 200, data: { id: 3 }, msg: '操作成功' });
    expect(await request('/time/0', 'POST', timeManager, input)).toEqual(created);
    expect((await request('/time/0', 'POST', timeManager, { ...input, title: '冲突' })).status).toBe(400);
    const initial = await timeDetail(3);
    const edit = { ...slot(), title: '新时段', revision: initial.revision };
    expect(await request('/time/3', 'POST', timeManager, edit)).toEqual(created);
    expect((await request('/time/set_status/3/0', 'PUT', timeManager, key(initial.revision))).status).toBe(400);
    const current = await timeDetail(3);
    expect(current).toMatchObject({ id: 3, status: 1, title: '新时段' });
    const hide = key(current.revision);
    expect(await request('/time/set_status/3/0', 'PUT', timeManager, hide)).toEqual(created);
    expect((await request('/time/set_status/3/1', 'PUT', timeManager, hide)).status).toBe(400);
    const hidden = await timeDetail(3);
    expect(hidden.status).toBe(0);
    const remove = key(hidden.revision);
    expect(await request('/time/3', 'DELETE', timeManager, remove)).toEqual(created);
    expect(await request('/time/3', 'DELETE', timeManager, remove)).toEqual(created);
    expect((await request('/time/3', 'DELETE', timeManager, key(hidden.revision))).status).toBe(404);
    const after = await snapshot();
    expect(after.logs.map(log => [log.type, log.adminId, log.action.split(';')[0]])).toEqual(
      ['create', 'update', 'status', 'delete'].map(action => ['seckill_time', 4, action]));
    expect({ ...after, logs: [] }).toEqual(before);
  });

  it('preserves child and SKU identity, shares modern replay, cascades status and protects referenced slots until archival', async () => {
    const actor = f.tokens.manager, input = seckillActivityInput();
    const created = await request('/0', 'POST', actor, input);
    expect(created).toEqual({ status: 200, data: { id: 1 }, msg: '操作成功' });
    const first = await snapshot();
    expect((await f.request('', { method: 'POST', body: input })).body).toEqual(created);
    expect(await snapshot()).toEqual(first);
    const original = await parentDetail(1);
    const edit = activityEdit(original, { name: '修订秒杀' });
    expect(await request('/1', 'POST', actor, edit)).toEqual(created);
    const edited = await parentDetail(1);
    expect(edited.name).toBe('修订秒杀');
    expect(edited.products).toEqual(original.products);
    expect((await request('/1', 'POST', actor, activityEdit(original))).status).toBe(400);
    const off = key(edited.revision);
    expect(await request('/set_status/1/0', 'PUT', actor, off)).toEqual(created);
    expect(await request('/set_status/1/0', 'PUT', actor, off)).toEqual(created);
    expect((await snapshot()).children).toMatchObject([{ activityId: 1, status: 0, isDel: 0 }]);
    const slotKey = key((await timeDetail(1)).revision);
    expect(await request('/time/1', 'DELETE', timeManager, slotKey)).toMatchObject({ status: 400, data: null });
    const on = key((await parentDetail(1)).revision);
    expect(await request('/set_status/1/1', 'PUT', actor, on)).toEqual(created);
    expect((await snapshot()).children).toMatchObject([{ activityId: 1, status: 1, isDel: 0 }]);
    const remove = key((await parentDetail(1)).revision);
    expect(await request('/1', 'DELETE', actor, remove)).toEqual(created);
    expect(await request('/1', 'DELETE', actor, remove)).toEqual(created);
    expect(await request('/1', 'GET', actor)).toMatchObject({ status: 404, data: null });
    const after = await snapshot();
    expect(after.parents).toMatchObject([{ id: 1, isDel: 1, status: 0 }]);
    expect(after.children).toMatchObject([{ id: first.children[0].id, activityId: 1, isDel: 1, status: 0 }]);
    expect(after.skus).toEqual(first.skus);
    expect(after.logs.map(log => [log.type, log.adminId, log.action.split(';')[0]])).toEqual(
      ['create', 'update', 'status', 'status', 'delete'].map(action => ['seckill_activity', 2, action]));
    expect(await request('/time/1', 'DELETE', timeManager, slotKey)).toEqual(created);
  });

  it('denies read-only, statistics, general activity and other-domain writers before opening the Admin session', async () => {
    const before = await snapshot();
    for (const [suffix] of targets) {
      for (const [method, path] of [['POST', '/0'], ['POST', '/1'], ['DELETE', '/1'], ['PUT', '/set_status/1/0']]) {
        for (const token of [null, f.tokens.reader, f.tokens.other, timeReader, statistics, suffix ? f.tokens.manager : timeManager]) {
          const result = await request(suffix + path, method, token, {});
          expect(result, method + suffix + path).toMatchObject({ status: token ? ApiErrorCode.ERR_AUTH : ApiErrorCode.ERR_LOGIN, data: null });
        }
      }
    }
    expect(openSession).not.toHaveBeenCalled();
    expect(await snapshot()).toEqual(before);
  });

  it('rejects aliases, missing confirmations, query/body overrides, duplicated keys and oversized JSON', async () => {
    const before = await snapshot(), parent = seckillActivityInput();
    for (const [prefix] of targets) {
      const token = prefix ? timeManager : f.tokens.manager, input = prefix ? slot() : parent;
      for (const [method, suffix] of [['POST','/%30'],['POST','/01'],['POST','/2147483648'],['POST','/0?id=1'],
        ['PUT','/set_status/0/1'],['PUT','/set_status/1/01'],['PUT','/set_status/1/%31'],['DELETE','/0'],['DELETE','/%31']])
        expect((await request(prefix + suffix, method, token, input)).status, suffix).toBe(400);
      for (const body of [undefined, [], {}, { ...input, id: 1 }, { ...input, revision: 'a'.repeat(64) },
        { ...input, request_id: 'bad' }, { ...input, admin_id: 1 }, JSON.stringify(input).replace('{', '{"request_id":"bad",')])
        expect((await request(prefix + '/0', 'POST', token, body)).status).toBe(400);
      expect((await request(prefix + '/0', 'POST', token, input, 'text/plain')).status).toBe(400);
      expect((await request(prefix + '/1', 'POST', token, input)).status).toBe(400);
      expect((await request(prefix + '/1', 'DELETE', token, { request_id: crypto.randomUUID() })).status).toBe(400);
      expect((await request(prefix + '/set_status/1/0', 'PUT', token, { ...key('a'.repeat(64)), status: 1 })).status).toBe(400);
    }
    const nested = JSON.stringify(parent).replace('"price":', '"pri\\u0063e":"99.00","price":');
    expect((await request('/0', 'POST', f.tokens.manager, nested)).status).toBe(400);
    expect((await request('/time/0', 'POST', timeManager, ' '.repeat(8192) + JSON.stringify(slot()))).status).toBe(400);
    expect(await snapshot()).toEqual(before);
  });

  it('rolls back slot, parent, linked products and SKUs on audit failure, leaving the same keys eligible for retry', async () => {
    const before = await snapshot(), parent = seckillActivityInput(), time = slot();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await f.exec('ALTER TABLE system_log ADD CONSTRAINT reject_fixture_logs CHECK (false)');
    try {
      expect(await request('/0', 'POST', f.tokens.manager, parent)).toMatchObject({ status: 500, data: null });
      expect(await request('/time/0', 'POST', timeManager, time)).toMatchObject({ status: 500, data: null });
      expect(log).toHaveBeenCalledTimes(2);
      expect(await snapshot()).toEqual(before);
    } finally {
      log.mockRestore();
      await f.exec('ALTER TABLE system_log DROP CONSTRAINT reject_fixture_logs');
    }
    expect((await request('/0', 'POST', f.tokens.manager, parent)).status).toBe(200);
    expect((await request('/time/0', 'POST', timeManager, time)).status).toBe(200);
    expect((await snapshot()).logs).toHaveLength(2);
  });
});
