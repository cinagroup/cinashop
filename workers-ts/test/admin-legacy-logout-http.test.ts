import { Hono } from 'hono';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '@/env';
import { createContainerFromDb } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { systemAdmin } from '@/models/schema';
import { adminapiRoutes } from '@/routes/adminapi';
import type { TokenBucket } from '@/utils/cache';
import { createToken, md5 } from '@/utils/jwt';
import { financeMemoryPostgres } from './helpers/financePostgres';

const { open, close, buckets, del } = vi.hoisted(() => {
  const buckets = new Map<string, TokenBucket>();
  return { open: vi.fn(), close: vi.fn(async () => {}), buckets,
    del: vi.fn(async (key: string) => Number(buckets.delete(key))) };
});
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: open,
}));
vi.mock('@upstash/redis/cloudflare', () => ({
  Redis: class {
    get(key: string) { return Promise.resolve(buckets.get(key) ?? null); }
    del = del;
  },
}));

const env = { APP_KEY: 'synthetic-revocation-test', UPSTASH_REDIS_URL: 'https://test.invalid',
  UPSTASH_REDIS_TOKEN: 'in-memory-test' } as Env;
const pwd = 'synthetic-logout-version', path = '/adminapi/setting/admin/logout';
const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
app.onError(errorHandler);
async function grant(uid = 1, type: 'admin' | 'api' = 'admin') {
  const { token, exp } = await createToken(uid, type, md5(pwd), env.APP_KEY, 'cinashop', undefined, crypto.randomUUID());
  const key = 'tb_' + md5(token);
  buckets.set(key, { uid, token, exp, type });
  return { token, key };
}

async function request(token: string, extra: Record<string, string> = {}, suffix = '', method = 'GET', bindings = env) {
  const res = await app.request(path + suffix, { method, headers: {
    Authorization: 'Bearer ' + token, 'X-Admin-Confirmed': 'logout-current-admin', ...extra,
  } }, bindings);
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  const body = await res.json() as { status: number; data: null; msg: string };
  expect(JSON.stringify(body)).not.toContain(token);
  return body;
}

describe('explicit revocation of the current Admin session only', () => {
  let f: Awaited<ReturnType<typeof financeMemoryPostgres>>;
  beforeAll(async () => {
    f = await financeMemoryPostgres([systemAdmin], { namespace: 'public' });
    const container = createContainerFromDb(f.db);
    open.mockReturnValue({ container, close });
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No real token backend'));
    await f.db.insert(systemAdmin).values([
      { id: 1, account: 'reader', pwd, level: 1, roles: '' },
      { id: 2, account: 'admin', pwd, level: 0 },
      { id: 3, account: 'foreign', pwd, level: 0, relationId: 10 },
    ]);
    app.use('*', async (c, next) => { c.set('container', container); await next(); });
    app.route('/adminapi', adminapiRoutes);
  }, 30_000);
  beforeEach(() => { del.mockClear(); buckets.clear(); });
  afterAll(async () => {
    try { expect(fetch).not.toHaveBeenCalled(); expect(open.mock.calls.length).toBe(close.mock.calls.length); }
    finally { vi.restoreAllMocks(); await f?.close(); }
  });

  it('revokes only the verified bearer and rejects its replay without modifying any admin', async () => {
    const before = await f.db.select().from(systemAdmin).orderBy(systemAdmin.id);
    const current = await grant(), other = await grant(), root = await grant(2);
    expect(await request(current.token)).toEqual({ status: 200, msg: '退出成功', data: null });
    expect((await request(current.token)).status).not.toBe(200);
    expect([...buckets.keys()]).toEqual([other.key, root.key]);
    expect(del).toHaveBeenCalledTimes(1);
    expect(del).toHaveBeenCalledWith(current.key);
    expect(await f.db.select().from(systemAdmin).orderBy(systemAdmin.id)).toEqual(before);
  });
  it('rejects navigations, ambiguous credentials, HEAD and explicit targets before deletion', async () => {
    const { token, key } = await grant();
    const invalidHeaders: Record<string, string>[] = [{ 'X-Admin-Confirmed': '1' }, { 'Sec-Fetch-Site': 'cross-site' },
      { 'Sec-Purpose': 'prefetch' }, { Origin: 'https://other.invalid' }, { 'Authori-zation': 'Bearer ' + token }];
    for (const extra of invalidHeaders) {
      expect((await request(token, extra)).status).not.toBe(200);
    }
    expect((await request(token, {}, '?id=2')).status).not.toBe(200);
    await app.request(path, { method: 'HEAD', headers: { Authorization: 'Bearer ' + token, 'X-Admin-Confirmed': 'logout-current-admin' } }, env);
    expect(del).not.toHaveBeenCalled();
    expect(buckets.has(key)).toBe(true);
  });
  it('denies wrong token domains, foreign admins and mismatched owners', async () => {
    const customer = await grant(1, 'api'), scoped = await grant(3), wrong = await grant();
    buckets.get(wrong.key)!.uid = 2;
    for (const { token } of [customer, scoped, wrong]) expect((await request(token)).status).not.toBe(200);
    expect(del).not.toHaveBeenCalled();
  });
  it('never claims revocation when the bucket is absent, disabled or cannot be deleted', async () => {
    const { token, key } = await grant();
    expect((await request(token, {}, '', 'GET', { ...env, UPSTASH_REDIS_TOKEN: '' })).status).not.toBe(200);
    expect(del).not.toHaveBeenCalled();
    del.mockResolvedValueOnce(0);
    expect((await request(token)).status).not.toBe(200);
    del.mockRejectedValueOnce(Error('private-backend-marker'));
    const failure = await request(token);
    expect(failure.status).not.toBe(200);
    expect(failure.msg).not.toContain('private-backend-marker');
    expect(buckets.has(key)).toBe(true);
  });
});
