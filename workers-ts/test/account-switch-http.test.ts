import { build } from 'esbuild';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import { readFileSync } from 'node:fs';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import type { Env } from '@/env';
import { createContainerFromDb } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { user, wechatUser } from '@/models/schema';
import { v1Routes } from '@/routes/v1';
import type { TokenBucket } from '@/utils/cache';
import { createToken, md5, verifyToken } from '@/utils/jwt';
import { financeMemoryPostgres } from './helpers/financePostgres';

const { buckets, proofs, redis, issue, clear, evaluate } = vi.hoisted(() => {
  const buckets = new Map<string, TokenBucket>(), proofs = new Map<string, unknown>();
  const redis = {
    set: vi.fn(async (key: string, value: unknown, options: unknown) => {
      expect(options).toEqual({ nx: true, ex: 60 });
      if (proofs.has(key)) return null;
      proofs.set(key, structuredClone(value));
      return 'OK';
    }),
    getdel: vi.fn(async (key: string) => { const item = proofs.get(key); proofs.delete(key); return item; }),
  };
  return { buckets, proofs, redis,
    issue: vi.fn(async (key: string, value: TokenBucket) => { buckets.set(key, value); return true; }),
    clear: vi.fn(async (key: string) => buckets.delete(key)), evaluate: vi.fn(async (_container: unknown, _uid: number) => {}) };
});
vi.mock('@/utils/cache', async original => ({
  ...await original<typeof import('@/utils/cache')>(), getRedis: () => redis,
  getTokenBucket: async (key: string) => buckets.get(key) ?? null, setTokenBucket: issue, clearToken: clear,
}));
vi.mock('@/services/agent/AgentLevelRegistrationEffects', () => ({ evaluateAgentLevelsAfterRegistration: evaluate }));

const app = new Hono<AppHonoEnv>();
const env = { APP_KEY: crypto.randomUUID(), UPSTASH_REDIS_URL: 'https://synthetic.invalid', UPSTASH_REDIS_TOKEN: 'fixture' } as Env;
const phone = '13800000007', pwd = md5(crypto.randomUUID()), path = '/api/switch_h5';
let f: Awaited<ReturnType<typeof financeMemoryPostgres>>;
let social: string, h5: string;
async function login(uid: number, type: 'api' | 'admin' = 'api', secondsAgo = 600) {
  const { token, exp } = await createToken(uid, type, md5(pwd), env.APP_KEY, 'cinashop',
    Math.floor(Date.now() / 1000) - secondsAgo, crypto.randomUUID());
  buckets.set(md5(token), { uid, token, exp, type });
  return token;
}
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('unexpected external request'));
  f = await financeMemoryPostgres([user, wechatUser], { namespace: 'public' });
  expect(f.isMemory).toBe(true);
  const container = createContainerFromDb(f.db);
  const ddl = readFileSync('migrations/0099_out_user_write_replay.sql', 'utf8');
  await f.exec(ddl.match(/CREATE UNIQUE INDEX IF NOT EXISTS "user_active_phone_uq"[^;]+;/u)![0]);
  app.use('*', async (c, next) => { c.set('container', container); await next(); });
  app.route('/api', v1Routes);
  app.onError(errorHandler);
}, 30000);
beforeEach(async () => {
  vi.clearAllMocks(); buckets.clear(); proofs.clear();
  await f.exec('TRUNCATE "user", wechat_user');
  await f.db.insert(user).values([
    { uid: 11, account: 'synthetic', phone, userType: 'routine', pwd, nowMoney: '12.00' },
    { uid: 12, account: phone, userType: 'h5', pwd, nowMoney: '19.00' },
    { uid: 13, account: 'unrelated', userType: 'h5', pwd },
  ]);
  await f.db.insert(wechatUser).values({ id: 5, uid: 11, userType: 'routine', openid: 'fixture-open', unionid: 'fixture-union' });
  social = await login(11); h5 = await login(12);
});
afterEach(() => expect(fetch).not.toHaveBeenCalled());
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); }, 30000);

async function post(token: string, data: unknown, headers: Record<string, string> = {}, url = path, bindings = env) {
  const res = await app.request(url, { method: 'POST', headers: { Authorization: 'Bearer ' + token,
    'Content-Type': 'application/json', 'CF-Connecting-IP': '192.0.2.23', ...headers },
    body: typeof data === 'string' ? data : JSON.stringify(data) }, bindings);
  expect(res.headers.get('cache-control')).toContain('no-store');
  const result = await res.json() as {status: number; msg: string; data: { token: string; ticket: string; expires_time: number }};
  expect(JSON.stringify(result)).not.toMatch(/13800000007|fixture-open|fixture-union|pwd|SQL|UPDATE |constraint|synthetic/);
  return result;
}
async function prepare(token = social, from = 'routine') {
  const reply = await post(token, { from, prepare: true });
  expect(reply.status, reply.msg).toBe(200);
  expect(reply.data.ticket).toMatch(/^[0-9a-f-]{36}$/);
  expect(JSON.stringify([...proofs])).not.toContain(token);
  expect(JSON.stringify([...proofs])).not.toContain(phone);
  return { from, ticket: reply.data.ticket, confirmed: true };
}
const accounts = () => f.db.select().from(user).orderBy(user.uid);

it.each(['routine', 'wechat'])('switches %s to H5 and back with two live sessions, never borrowing identity or balance', async from => {
  await f.db.update(wechatUser).set({ userType: from });
  await f.db.update(user).set({ userType: from }).where(eq(user.uid, 11));
  const before = await accounts();
  const command = await prepare(social, from);
  expect(await accounts()).toEqual(before);
  expect(issue).not.toHaveBeenCalled();
  const result = await post(h5, command);
  expect(result).toMatchObject({ status: 200, data: { uid: 12, userInfo: { uid: 11, user_type: from } } });
  const { token, expires_time } = result.data;
  expect([h5, social]).not.toContain(token);
  expect(await verifyToken(token, env.APP_KEY)).toMatchObject({ id: 12, auth: md5(pwd), type: 'api', exp: expires_time });
  expect(expires_time).toBe((await verifyToken(h5, env.APP_KEY)).exp);
  expect(buckets.get(md5(token))).toMatchObject({ uid: 12, token, type: 'api' });
  const after = await accounts();
  expect(after[0]).toEqual(before[0]);
  expect(after[1]).toEqual({ ...before[1], loginType: 'h5', lastTime: expect.any(Number), lastIp: '192.0.2.23' });
  expect(after[1].lastTime).toBeGreaterThan(0);
  expect((await post(h5, command)).status).toBe(403);
  expect(issue).toHaveBeenCalledOnce();
  const back = await post(social, await prepare(token, 'h5'));
  expect(back).toMatchObject({ status: 200, data: { uid: 11, userInfo: { uid: 12, user_type: 'h5' } } });
  expect((await verifyToken(back.data.token, env.APP_KEY)).id).toBe(11);
  expect((await accounts())[0]).toEqual({ ...before[0], loginType: 'wechat', lastTime: expect.any(Number), lastIp: '192.0.2.23' });
  expect(evaluate.mock.calls.map(call => call[1])).toEqual([12, 11]);
});

it('rejects legacy from-only requests, credential smuggling, invalid types and bucketless sessions', async () => {
  for (const data of [{ from: 'routine' }, { from: 'app', prepare: true }, { from: 'routine', prepare: true, uid: 12 },
    '{"from":"routine","prepare":true,"\\u0066rom":"routine"}', { from: 'routine', confirmed: true, ticket: 'bad' }])
    expect((await post(social, data)).status).toBe(400);
  const body = { from: 'routine', prepare: true };
  expect((await post(social, body, { 'Authori-zation': h5 })).status).toBe(400);
  expect((await post(social, body, {}, path + '?uid=11')).status).toBe(400);
  expect((await post(social, body, { 'Content-Type': 'text/plain' })).status).toBe(400);
  expect((await post(social, body, {}, path, { ...env, UPSTASH_REDIS_URL: '' })).status).toBe(503);
  expect((await post(social, { from: 'wechat', prepare: true })).status).toBe(403);
  for (const value of ['', await login(11, 'admin'), await login(11, 'api', 7 * 86400 + 5)]) {
    expect((await post(value, body)).status).not.toBe(200);
  }
  expect(redis.set).not.toHaveBeenCalled();
  expect(issue).not.toHaveBeenCalled();
});

it('requires independent proof of the exact destination, source and provider binding', async () => {
  const command = await prepare();
  expect((await post(await login(13), command)).status).toBe(403);
  expect((await post(h5, command)).status).toBe(403);
  expect((await post(social, await prepare())).status).toBe(403);
  const revoked = await prepare();
  buckets.delete(md5(social));
  expect((await post(h5, revoked)).status).toBe(403);
  social = await login(11);
  const expired = await prepare();
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    vi.setSystemTime(Date.now() + 61000);
    expect((await post(h5, expired)).status).toBe(403);
  } finally { vi.useRealTimers(); }
  for (const change of [
    'UPDATE "user" SET status=0 WHERE uid=11', 'UPDATE "user" SET is_del=1 WHERE uid=12',
    'UPDATE "user" SET delete_time=now() WHERE uid=11', 'UPDATE "user" SET phone=\'13800000008\' WHERE uid=12',
    'UPDATE "user" SET account=\'13800000007\' WHERE uid=13', 'UPDATE wechat_user SET is_del=1',
    "UPDATE wechat_user SET user_type='wechat'", "UPDATE wechat_user SET openid=''",
    "INSERT INTO wechat_user(uid,openid,user_type,unionid) VALUES(13,'else','wechat','fixture-union')",
    "UPDATE \"user\" SET pwd='new' WHERE uid=11",
  ]) {
    const attempt = await prepare();
    const before = await accounts(), bindings = await f.db.select().from(wechatUser);
    await f.exec(change);
    expect((await post(h5, attempt)).status, change).not.toBe(200);
    await f.exec('TRUNCATE "user", wechat_user');
    await f.db.insert(user).values(before);
    await f.db.insert(wechatUser).values(bindings);
  }
  expect(issue).not.toHaveBeenCalled();
});

it('rolls back the login marker and revokes only newly issued bearers on deferred SQL failure', async () => {
  const before = await accounts();
  await f.exec(`CREATE FUNCTION reject_login() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'stop'; END $$;
    CREATE CONSTRAINT TRIGGER reject_switch AFTER UPDATE ON "user" DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION reject_login()`);
  try {
    expect((await post(h5, await prepare())).status).toBe(503);
    expect(await accounts()).toEqual(before);
    expect(clear).toHaveBeenCalledExactlyOnceWith(md5(issue.mock.calls[0][1].token), env);
    expect([...buckets.keys()]).toEqual([md5(social), md5(h5)]);
    expect(evaluate).not.toHaveBeenCalled();
  } finally { await f.exec('DROP TRIGGER reject_switch ON "user"; DROP FUNCTION reject_login()'); }
});

it('refuses Redis faults and late loss of the originating login without publishing a bearer', async () => {
  const before = await accounts();
  redis.getdel.mockRejectedValueOnce(Error('network'));
  expect((await post(h5, await prepare())).status).toBe(503);
  issue.mockImplementationOnce(async (key, value) => { buckets.set(key, value); buckets.delete(md5(social)); return true; });
  expect((await post(h5, await prepare())).status).toBe(403);
  expect(await accounts()).toEqual(before);
  expect([...buckets.keys()]).toEqual([md5(h5)]);
  expect(evaluate).not.toHaveBeenCalled();
});

it('runs the UniApp caller against both handlers and discards stale or mismatched replies', async () => {
  const root = resolve(import.meta.dirname, '../../view/uniapp-ts');
  const local = createRequire(resolve(root, 'package.json'));
  const { setActivePinia, createPinia } = local('pinia');
  setActivePinia(createPinia());
  const bundle = await build({ absWorkingDir: root, stdin: { resolveDir: root, contents:
    "export { switchH5Login } from './src/api/accountSwitch'; export { useAuthStore } from './src/stores/auth';" },
    alias: { '@': resolve(root, 'src') }, external: ['pinia', 'vue'], platform: 'node', format: 'cjs', write: false, bundle: true });
  const mod = { exports: {} };
  const store = new Map<string, unknown>();
  const sent: string[] = [];
  let beforeReturn = () => {};
  const uni = {
    getStorageSync: (key: string) => store.get(key),
    setStorageSync: (key: string, value: unknown) => store.set(key, value),
    removeStorageSync: (key: string) => store.delete(key),
    request: (opts: { url: string; method: string; data: Record<string, unknown>; header: Record<string,string>;
      success(response: unknown): void; fail(): void }) => {
      expect(opts).toMatchObject({ url: path, method: 'POST', withCredentials: false });
      expect(JSON.stringify(opts.data)).not.toContain(social);
      expect(JSON.stringify(opts.data)).not.toContain(h5);
      sent.push(opts.header['Authori-zation']);
      Promise.resolve(app.request(opts.url, { method: opts.method, headers: opts.header, body: JSON.stringify(opts.data) }, env))
        .then(async res => {
          const data = await res.json();
          if (opts.data.confirmed) beforeReturn();
          opts.success({ statusCode: res.status, data });
        }).catch(() => opts.fail());
    },
  };
  new Function('require', 'module', 'uni', bundle.outputFiles[0].text)(local, mod, uni);
  const { switchH5Login, useAuthStore } = mod.exports as {
    switchH5Login(from: string, target: { uid: number; token: string }, confirmed: boolean): Promise<void>;
    useAuthStore(): { uid: number; token: string; setLogin(token: string, uid: number): void };
  };
  const auth = useAuthStore(), target = { uid: 12, token: h5 };
  auth.setLogin(social, 11);
  await expect(switchH5Login('routine', target, false)).rejects.toThrow('未完成');
  expect(sent).toEqual([]);
  await switchH5Login('routine', target, true);
  expect(sent).toEqual(['Bearer ' + social, 'Bearer ' + h5]);
  expect(auth.uid).toBe(12);
  expect((await verifyToken(auth.token, env.APP_KEY)).id).toBe(12);
  expect(store.get('uni_token')).toBe(auth.token);
  auth.setLogin(social, 11);
  await expect(switchH5Login('routine', { ...target, uid: 13 }, true)).rejects.toThrow('未完成');
  expect(auth.token).toBe(social);
  beforeReturn = () => auth.setLogin(social, 11);
  await expect(switchH5Login('routine', target, true)).rejects.toThrow('未完成');
  expect(auth.token).toBe(social);
  expect(store.get('uni_uid')).toBe(11);
});
