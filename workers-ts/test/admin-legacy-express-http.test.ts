import { sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '@/env';
import { errorHandler } from '@/middleware/error';
import { expressCompany, systemAdmin, systemMenus, systemRole } from '@/models/schema';
import { adminapiRoutes } from '@/routes/adminapi';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken, md5 } from '@/utils/jwt';
import { createAdminExpressFixture } from './helpers/adminExpressFixture';

const { open, close } = vi.hoisted(() => ({ open: vi.fn(), close: vi.fn(async () => {}) }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: open,
}));
const env = { APP_KEY: 'synthetic-express-resource-only', UPSTASH_REDIS_URL: '', UPSTASH_REDIS_TOKEN: '' } as Env;
const pwd = 'synthetic-express-auth', freight = '/adminapi/freight/express';
const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
let f: Awaited<ReturnType<typeof createAdminExpressFixture>>;
app.onError(errorHandler);
app.use('*', async (c, next) => { c.set('container', f.container); await next(); });
app.route('/adminapi', adminapiRoutes);

type Form = { action: string; method: string; rules: { field: string; value: unknown }[] };
async function request<T = unknown>(id: number, path: string, body?: unknown) {
  const token = (await createToken(id, 'admin', md5(pwd), env.APP_KEY)).token;
  return f.asAdmin(async () => {
    const response = await app.request(path, {
      method: body ? 'POST' : 'GET', headers: { 'Authori-zation': 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    }, env);
    if (!body) expect(response.headers.get('cache-control')).toBe('private, no-store');
    return await response.json() as { status: number; data: T; msg: string };
  });
}
async function snapshot() {
  return {
    rows: await f.db.select().from(expressCompany).orderBy(expressCompany.id),
    receipts: Array.from(await f.db.execute(sql`SELECT * FROM public.admin_express_operation ORDER BY operation_id`)),
  };
}

describe('legacy freight resources under the restricted express role', () => {
  beforeAll(async () => {
    f = await createAdminExpressFixture();
    open.mockReturnValue({ container: f.container, close });
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No express provider'));
    await f.db.insert(systemRole).values(['express.view', 'express.manage', 'config.manage', '190006201,190006202']
      .map((rules, i) => ({ id: i + 1, rules })));
    await f.db.insert(systemAdmin).values([1, 2, 3, 4, 5].map(id => ({
      id, account: 'reader' + id, pwd, level: 1, roles: String(id === 5 ? 2 : id), relationId: id === 5 ? 1 : 0,
    })));
    await f.db.insert(systemMenus).values(['/:id', '/create'].map((suffix, i) => ({
      id: 190006201 + i, methods: 'GET', type: 1, authType: 2, access: 1, uniqueAuth: '', apiUrl: freight + suffix,
    })));
    await f.db.insert(expressCompany).values({ id: 15, name: '甲快递', code: 'AA', sort: 7, partnerId: 1, partnerKey: 1,
      account: 'test-private-account', netName: 'test-private-branch', isShow: 0 });
  }, 30_000);
  afterAll(async () => {
    try { expect(fetch).not.toHaveBeenCalled(); expect(open.mock.calls.length).toBe(close.mock.calls.length); }
    finally { vi.restoreAllMocks(); await f?.close(); }
  });

  it('keeps sync, edit, detail, and the form distinct, without granting old numeric API menus', async () => {
    for (const verb of ['GET', 'HEAD']) {
      expect(requiredAdminPermission(verb, freight + '/15')).toBe('express.view');
      expect(requiredAdminPermission(verb, freight + '/:id')).toBe('express.view');
      expect(requiredAdminPermission(verb, freight + '/create')).toBe('express.manage');
      expect(requiredAdminPermission(verb, freight + '/sync_express')).toBe('express.manage');
      expect(requiredAdminPermission(verb, freight + '/15/edit')).toBe('express.view');
    }
    expect(requiredAdminPermission('PUT', freight + '/15')).toBe('express.manage');
    expect(requiredAdminPermission('DELETE', freight + '/15')).toBe('express.manage');
    expect(await new AdminPermissionService(f.container).resolveRulePermissionKeys('190006201,190006202')).toEqual([]);
    const before = await snapshot();
    for (const actor of [3, 4, 5]) {
      for (const path of ['/create', '/15']) expect((await request(actor, freight + path)).status).not.toBe(200);
    }
    expect((await request(1, freight + '/create')).status).toBe(ApiErrorCode.ERR_AUTH);
    expect((await request(1, freight + '/sync_express')).status).toBe(ApiErrorCode.ERR_AUTH);
    expect(await snapshot()).toEqual(before);
  });

  it('projects the same public row as the paginated catalog without account text or revision', async () => {
    const before = await snapshot();
    const detail = await request(1, freight + '/15');
    expect(detail.status).toBe(200);
    expect(detail.data).toMatchObject({ id: 15, name: '甲快递', code: 'AA', sort: 7, isShow: 0, status: 0,
      required: { account: true, key: true }, configured: { account: true, key: false } });
    const catalog = await request<{ list: unknown[] }>(1, freight + '?keyword=AA');
    expect(detail.data).toEqual(catalog.data.list[0]);
    expect(JSON.stringify(detail)).not.toContain('test-private');
    expect(detail.data).not.toHaveProperty('revision');
    for (const suffix of ['/16', '/0', '/015', '/%31%35', '/2147483648', '/15?id=1', '/create?key=1']) {
      const bad = await request(2, freight + suffix);
      expect(bad.status, suffix).not.toBe(200);
      expect(bad.data).toBeNull();
    }
    expect(await snapshot()).toEqual(before);
  });

  it('builds a read-only creation form accepted by the real legacy save, without exposing flags or accounts', async () => {
    const before = await snapshot();
    const form = await request<Form>(2, freight + '/create');
    expect(form.status).toBe(200);
    expect(form.data).toMatchObject({ action: 'freight/express', method: 'POST' });
    const initial = Object.fromEntries(form.data.rules.map(rule => [rule.field, rule.value]));
    expect(initial).toEqual({ name: '', code: '', sort: 0, is_show: 1 });
    expect(await snapshot()).toEqual(before);
    const payload = { ...initial, name: '乙快递', code: 'BB' };
    const submit = '/adminapi/' + form.data.action;
    const saved = await request<{ id: number }>(2, submit, payload);
    expect(saved.status).toBe(200);
    expect((await request(1, freight + '/' + saved.data.id)).data).toMatchObject({ name: '乙快递', code: 'BB' });
    const after = await snapshot();
    expect(after.receipts).toHaveLength(before.receipts.length + 1);
    expect((await request(2, submit, payload)).status).not.toBe(200);
    expect(await snapshot()).toEqual(after);
  });
});
