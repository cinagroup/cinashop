import { sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '@/env';
import { createContainerFromDb, type DbClient } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { storeServiceFeedback, systemAdmin, systemMenus, systemRole } from '@/models/schema';
import { adminapiRoutes } from '@/routes/adminapi';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken, md5 } from '@/utils/jwt';
import { financeMemoryPostgres } from './helpers/financePostgres';

const { openSession } = vi.hoisted(() => ({ openSession: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: openSession }));

const base = '/adminapi/app/feedback', modern = '/adminapi/feedback';
const env = { APP_KEY: crypto.randomUUID() } as Env;
const start = Date.UTC(2026, 8, 28) / 1000 - 8 * 3600, end = start + 86400;
const actions = [['GET', ''], ['GET', '/71/edit'], ['PUT', '/71'], ['DELETE', '/71']];

describe('old Admin feedback dialogs and commands', () => {
  const close = vi.fn(async () => {});
  const actors = { reader: 'feedback.view', manager: 'feedback.manage', service: 'service.manage', unrelated: 'speechcraft.manage',
    page: '8703', wrongPage: '8704', apiMenus: '8705,8706,8707,8708' };
  type Actor = keyof typeof actors;
  const tokens = new Map<Actor, string>();
  let f: Awaited<ReturnType<typeof financeMemoryPostgres>>;
  let app: Hono<{ Bindings: Env; Variables: AppVariables }>;
  const snapshot = () => f.db.select().from(storeServiceFeedback).orderBy(storeServiceFeedback.id);
  const states: unknown[] = [];
  const transaction = vi.fn((run: Parameters<DbClient['transaction']>[0]) => f.db.transaction(async tx => {
    const result = await run(tx);
    states.push((await tx.execute(sql`SELECT current_setting('transaction_isolation') AS isolation,
      current_setting('transaction_read_only') AS readonly`))[0]);
    return result;
  }));

  beforeEach(async () => {
    f = await financeMemoryPostgres([systemAdmin, systemRole, systemMenus, storeServiceFeedback]);
    await f.db.insert(storeServiceFeedback).values([
      { id: 71, uid: 0, relaName: '匿名', phone: '13800000001', content: '&lt;留言&gt;', addTime: start },
      { id: 72, uid: 888888, relaName: '历史账号', phone: '13800000002', content: '反馈%_', addTime: end },
      { id: 73, uid: 23, relaName: '次日', phone: '13800000003', content: '反馈xy', addTime: end + 1, status: 1, make: '已处理' },
    ]);
    await f.db.insert(systemMenus).values([
      { id: 8703, type: 1, authType: 1, access: 1, menuPath: '/admin/setting/store_service/feedback', uniqueAuth: 'admin-setting-store_service-feedback' },
      { id: 8704, type: 1, authType: 1, access: 1, menuPath: '/admin/setting/store_service/feedback', uniqueAuth: 'feedback-wrong' },
      ...actions.map(([methods, suffix], i) => ({ id: 8705 + i, type: 1, authType: 2, access: 1, methods, apiUrl: base + suffix.replace('71','<id>') })),
    ]);
    for (const [index, actor] of (Object.keys(actors) as Actor[]).entries()) {
      const id = index + 1, pwd = crypto.randomUUID();
      await f.db.insert(systemRole).values({ id, rules: actors[actor] });
      await f.db.insert(systemAdmin).values({ id, account: 'feedback-' + id, roles: String(id), level: 1, pwd });
      tokens.set(actor, (await createToken(id, 'admin', md5(pwd), env.APP_KEY)).token);
    }
    const ordinary = createContainerFromDb(f.db);
    const admin = createContainerFromDb(new Proxy(f.db, { get(target, key) {
      return key === 'transaction' ? transaction : Reflect.get(target, key);
    } }));
    states.length = 0; transaction.mockClear(); close.mockClear(); openSession.mockClear().mockReturnValue({ container: admin, close });
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No provider I/O'));
    app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
    app.use('*', async (c, next) => { c.set('container', ordinary); await next(); });
    app.onError(errorHandler); app.route('/adminapi', adminapiRoutes);
  }, 30_000);
  afterEach(async () => {
    try {
      expect(fetch).not.toHaveBeenCalled();
      expect(close).toHaveBeenCalledTimes(openSession.mock.calls.length);
      for (const state of states) expect(state).toEqual({ isolation: 'repeatable read', readonly: 'on' });
    } finally { vi.restoreAllMocks(); await f?.close(); }
  });

  const request = async (path: string, method = 'GET', actor: Actor | null = 'manager', input?: unknown, mime = 'application/json') => {
    const response = await app.request(path, { method,
      headers: { ...(actor ? { Authorization: 'Bearer ' + tokens.get(actor) } : {}), 'Content-Type': mime },
      body: typeof input === 'string' ? input : JSON.stringify(input),
    }, env);
    expect(response.status).toBe(200);
    if (path.startsWith(base)) expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    return response.json<{ status: number; msg: string; data: unknown }>();
  };

  it('separates readers and processors from generic service roles and legacy API menus', async () => {
    const before = await snapshot(), permissions = new AdminPermissionService(createContainerFromDb(f.db));
    expect(await permissions.resolveRulePermissionKeys(actors.page)).toEqual(['feedback.view']);
    expect(await permissions.resolveRulePermissionKeys(actors.apiMenus)).toEqual([]);
    for (const [method, suffix] of actions) {
      for (const path of [base + suffix, base + suffix.replace('71', ':id')])
        expect(requiredAdminPermission(method, path)).toBe(method === 'GET' ? 'feedback.view' : 'feedback.manage');
      for (const actor of [null, 'service', 'unrelated', 'wrongPage', 'apiMenus'] as const) {
        expect(await request(base + suffix, method, actor)).toMatchObject({ status: actor ? ApiErrorCode.ERR_AUTH : ApiErrorCode.ERR_LOGIN, data: null });
      }
      if (method !== 'GET') for (const reader of ['reader', 'page'] as const)
        expect(await request(base + suffix, method, reader)).toMatchObject({ status: ApiErrorCode.ERR_AUTH, data: null });
    }
    expect(openSession).not.toHaveBeenCalled(); expect(await snapshot()).toEqual(before);
  });

  it('preserves literal search, orphan and anonymous rows, the inclusive Shanghai boundary and private edit snapshots', async () => {
    const before = await snapshot();
    for (const actor of ['page','reader','manager'] as const) {
      expect(await request(base, 'GET', actor)).toEqual(await request(modern + '?limit=15', 'GET', actor));
      const custom = await request(base + '?time=2026/09/28-2026/09/28', 'GET', actor);
      expect(custom).toMatchObject({ status: 200, data: { count: 2, limit: 15, page: 1, data: [{ id: 72, uid: 888888 }, { id: 71, uid: 0 }] } });
      const detail = await request(base + '/71/edit', 'GET', actor);
      expect(detail).toEqual(await request(modern + '/71', 'GET', actor));
      expect(detail.data).toEqual({ id: 71, uid: 0, rela_name: '匿名', phone: '13800000001', content: '&lt;留言&gt;', status: 0, make: '', add_time: start });
    }
    for (const [query, id] of [['title=%25_',72],['title=13800000003',73],['title=888888',72],['status=0&page=2&limit=1',71]] as const)
      expect((await request(base + '?' + query)).data).toMatchObject({ data: [{ id }] });
    expect(states).toHaveLength(13);
    expect(await request(base + '/999/edit')).toMatchObject({ status: 404, data: null });
    for (const suffix of ['', '/71/edit']) {
      const head = await app.request(base + suffix, { method: 'HEAD', headers: { Authorization: 'Bearer ' + tokens.get('reader') } }, env);
      expect(head.status).toBe(200); expect(await head.text()).toBe(''); expect(head.headers.get('Cache-Control')).toBe('private, no-store');
    }
    expect(await snapshot()).toEqual(before);
  });

  it('updates only the selected note, moves status forward once and deletes only the selected row', async () => {
    const before = await snapshot(), path = base + '/71';
    expect(await request(path, 'PUT', 'manager', { make: ' 已联系 ', status: 1 })).toEqual({ status: 200, data: null, msg: '修改成功' });
    expect((await request(path + '/edit')).data).toMatchObject({ id: 71, status: 1, make: '已联系' });
    expect((await request(path, 'PUT', 'manager', { status: 0 })).status).toBe(400);
    expect((await request(path, 'PUT', 'manager', { make: '跟进' })).status).toBe(200);
    expect((await request(base + '?status=1')).data).toMatchObject({ count: 2, data: [{ id: 73 },{ id: 71, make: '跟进', status: 1 }] });
    expect(await request(path, 'DELETE')).toEqual({ status: 200, data: null, msg: '删除成功' });
    expect((await request(path, 'DELETE')).status).toBe(404);
    expect((await request(path, 'PUT', 'manager', { status: 1 })).status).toBe(404);
    expect(await snapshot()).toEqual(before.slice(1));
  });

  it('rejects malformed selectors, IDs, duplicate JSON and identity overrides before changing data', async () => {
    const before = await snapshot();
    for (const query of ['page=0', 'page=01', 'limit=101', 'page=668&limit=15', 'limit=1&limit=2', 'uid=1', 'status=01',
      'time=2026/02/30-2026/03/01', 'time=tomorrow', 'title=%FF', 'title=' + 'a'.repeat(101)])
      expect((await request(base + '?' + query)).status, query).toBe(400);
    expect(transaction).not.toHaveBeenCalled();
    for (const id of ['0','01','%37%31','2147483648','1e0']) for (const method of ['GET','PUT','DELETE'])
      expect((await request(base + '/' + id + (method === 'GET' ? '/edit' : ''), method)).status).toBe(400);
    for (const [method,suffix] of [['GET','/71/edit?uid=1'], ['PUT','/71?id=72'], ['DELETE','/71?uid=1']])
      expect((await request(base + suffix, method)).status).toBe(400);
    for (const input of [undefined, [], {}, { id: 72, status: 1 }, { phone: 'other', make: 'x' }, { status: true }, { status: '1' },
      { status: 2 }, { make: null }, { make: 'x'.repeat(256) }, { make: 'x\n' }, '{"make":"first","make":"second"}', ' '.repeat(4096) + '{"status":1}'])
      expect((await request(base + '/71','PUT','manager',input)).status).toBe(400);
    expect((await request(base + '/71', 'PUT', 'manager', { status: 1 }, 'text/plain')).status).toBe(400);
    expect((await request(base + '/71', 'DELETE', 'manager', {})).status).toBe(400);
    expect(await snapshot()).toEqual(before);
  });

  it('keeps note and status atomic on SQL failure, without exposing database diagnostics', async () => {
    const before = await snapshot();
    await f.exec("ALTER TABLE store_service_feedback ADD CONSTRAINT reject_note CHECK (make <> 'forbidden')");
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const failed = await request(base + '/71', 'PUT', 'manager', { make: 'forbidden', status: 1 });
      expect(failed).toMatchObject({ status: 500, data: null }); expect(failed.msg).not.toContain('reject_note');
      expect(await snapshot()).toEqual(before);
    } finally { quiet.mockRestore(); }
  });
});
