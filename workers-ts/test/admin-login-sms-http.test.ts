import { Hono } from 'hono';
import bcrypt from 'bcryptjs';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { createContainerFromDb } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { smsRecord, systemAdmin } from '@/models/schema';
import { adminapiRoutes } from '@/routes/adminapi';
import { apiRoutes } from '@/routes';
import { financeMemoryPostgres } from './helpers/financePostgres';

const values = new Map<string, { tag: string; expires: number }>();
const redis = {
  set: vi.fn(async (key: string, state: { tag: string; expires: number }, opts: { nx: boolean; ex: number }) => {
    if (!opts.nx || opts.ex <= 0 || values.has(key)) return null;
    values.set(key, state);
    return 'OK';
  }),
  getdel: vi.fn(async (key: string) => {
    const state = values.get(key);
    values.delete(key);
    return state ?? null;
  }),
};
const tokens = vi.fn(async () => true);
vi.mock('@/utils/cache', async orig => ({ ...await orig<typeof import('@/utils/cache')>(),
  getRedis: () => redis, setTokenBucket: () => tokens() }));
const budget = vi.fn(async () => ({ allowed: true, resetAt: Date.now() + 60000 }));
const env = {
  ADMIN_LOGIN_SMS: 'required', APP_KEY: 'fixture-admin-login-sms-secret-only', UPSTASH_REDIS_URL: 'https://redis.invalid',
  UPSTASH_REDIS_TOKEN: 'fixture', TOKEN_BUCKET: { getByName: () => ({ consumeRateLimit: budget }) },
  ALIYUN_SMS_ACCESS_KEY_ID: 'fixture-access', ALIYUN_SMS_ACCESS_KEY_SECRET: 'fixture-secret',
  ALIYUN_SMS_SIGN_NAME: 'fixture-sign', ALIYUN_SMS_VERIFICATION_TEMPLATE_CODE: 'SMS_12345',
} as unknown as Env & { ADMIN_LOGIN_SMS: string; ADMIN_LOGIN_CAPTCHA?: string };
const user = { account: 'fixture-operator', pwd: 'fixture-password' };
const phone = '13800138000', ip = '192.0.2.5';
const secure = '/adminapi/login/secure', verify = '/adminapi/verify', login = '/adminapi/login', alias = '/api/admin/login';
const out = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
  if (url !== 'https://dysmsapi.aliyuncs.com/' || init?.method !== 'POST') throw Error('Unexpected network request');
  return Response.json({ Code: 'OK', RequestId: 'synthetic', BizId: 'synthetic' });
});
let f: Awaited<ReturnType<typeof financeMemoryPostgres>>;
const app = new Hono<AppHonoEnv>();
app.onError(errorHandler);
app.use('*', async (c, next) => { c.set('container', createContainerFromDb(f.db)); await next(); });
app.route('/adminapi', adminapiRoutes);
app.route('/api', apiRoutes);
beforeAll(async () => {
  f = await financeMemoryPostgres([systemAdmin, smsRecord]);
  vi.stubGlobal('fetch', out);
}, 30000);
beforeEach(async () => {
  values.clear();
  vi.clearAllMocks();
  env.ADMIN_LOGIN_SMS = 'required';
  delete env.ADMIN_LOGIN_CAPTCHA;
  await f.reset();
  await f.db.insert(systemAdmin).values({ id: 9, account: user.account, pwd: bcrypt.hashSync(user.pwd, 4), level: 0, phone });
});
afterAll(async () => { vi.unstubAllGlobals(); await f?.close(); });
async function post(path: string, body: unknown, headers: Record<string,string> = {}) {
  const response = await app.request('https://test.invalid' + path, {
    method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': 'fixture', 'CF-Connecting-IP': ip, ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  }, env);
  expect(response.headers.get('cache-control')).toContain('no-store');
  return await response.json() as { status: number; data: Record<string, string>; msg: string };
}
async function begin() {
  const result = await post(secure, user);
  expect(result).toMatchObject({ status: 200, data: { phone: '138****8000', secure_key: expect.any(String) } });
  expect(Object.keys(result.data).sort()).toEqual(['phone', 'secure_key']);
  expect(tokens).not.toHaveBeenCalled();
  return { account: user.account, secure_key: result.data.secure_key };
}
function sentCode() {
  const fields = new URLSearchParams(String(out.mock.calls[0][1]?.body));
  expect(fields.get('PhoneNumbers')).toBe(phone);
  expect(fields.get('TemplateCode')).toBe('SMS_12345');
  expect(fields.get('Signature')).toBeTruthy();
  const { code } = JSON.parse(fields.get('TemplateParam')!);
  expect(code).toMatch(/^\d{6}$/);
  return code as string;
}
async function requestCode() {
  const challenge = await begin();
  expect(await post(verify, challenge)).toMatchObject({ status: 200, data: { sent: true } });
  return { ...challenge, code: sentCode() };
}
it('requires both factors through both aliases, masks the phone and issues one session only after SMS', async () => {
  expect((await post('/adminapi/is_captcha', {})).data).toEqual({ is_captcha: false, system_secure_type: 1 });
  for (const path of [login, alias]) expect((await post(path, user)).status).not.toBe(200);
  const challenge = await begin();
  expect((await post(verify, { ...challenge, phone })).status).not.toBe(200);
  const sent = await Promise.all([post(verify, challenge), post(verify, challenge)]);
  expect(sent.filter(r => r.status === 200)).toHaveLength(1);
  expect(out).toHaveBeenCalledTimes(1);
  const code = sentCode();
  expect(await f.db.select().from(smsRecord)).toMatchObject([{ uid: 'admin:9', phone, resultcode: 100,
    content: 'admin_login_sms (redacted)', addIp: ip }]);
  expect(JSON.stringify([...values])).not.toContain(user.account);
  expect([...values.values()]).toEqual([{ tag: expect.stringMatching(/^[a-f0-9]{64}$/), expires: expect.any(Number) }]);
  expect(tokens).not.toHaveBeenCalled();
  const body = { ...challenge, code };
  const results = await Promise.all([post(alias, body), post(login, body)]);
  expect(results.filter(r => r.status === 200)).toMatchObject([{ data: { token: expect.any(String), user_info: { id: 9 } } }]);
  expect(tokens).toHaveBeenCalledTimes(1);
  expect(await f.db.select().from(systemAdmin)).toMatchObject([{ loginCount: 1 }]);
});
it('separates sources, browsers, accounts and captcha policies and burns an incorrect code', async () => {
  const answer = await requestCode();
  const strangers: Record<string,string>[] = [{ 'user-agent': 'other' }, { 'CF-Connecting-IP': '192.0.2.7' }];
  for (const headers of strangers)
    expect((await post(alias, answer, headers)).status).not.toBe(200);
  expect((await post(login, { ...answer, account: 'another' })).status).not.toBe(200);
  env.ADMIN_LOGIN_CAPTCHA = 'imageCode';
  expect((await post(login, answer)).status).not.toBe(200);
  expect((await post(secure, user)).status).not.toBe(200);
  delete env.ADMIN_LOGIN_CAPTCHA;
  expect((await post(login, { ...answer, code: answer.code === '000000' ? '111111' : '000000' })).status).not.toBe(200);
  expect((await post(login, answer)).status).not.toBe(200);
  expect(tokens).not.toHaveBeenCalled();
});
it.each([{ status: 0 }, { isDel: 1 }, { relationId: 4 }, { adminType: 4 }, { pwd: 'changed' }, { phone: '13900139000' }])(
  'rechecks the current administrator on both sides of delivery %j', async change => {
    const answer = await requestCode();
    const pending = await begin();
    await f.db.update(systemAdmin).set(change);
    expect((await post(verify, pending)).status).not.toBe(200);
    expect((await post(login, answer)).status).not.toBe(200);
    expect(out).toHaveBeenCalledTimes(1);
    expect(tokens).not.toHaveBeenCalled();
  });
it('rejects invalid password, unbound phone, malformed requests, unknown policy and expired proof', async () => {
  const pending = await begin();
  for (const entry of values.values()) entry.expires = 1;
  expect((await post(verify, pending)).status).not.toBe(200);
  for (const body of [{ ...user, pwd: 'wrong' }, { ...user, uid: 9 }, '{"account":"a","account":"b","pwd":"p"}', 'x'.repeat(4097)])
    expect((await post(secure, body)).status).not.toBe(200);
  expect((await post(secure, user, { 'sec-fetch-site': 'cross-site' })).status).not.toBe(200);
  await f.db.update(systemAdmin).set({ phone: '' });
  expect((await post(secure, user)).status).not.toBe(200);
  env.ADMIN_LOGIN_SMS = 'invalid';
  expect((await post(login, user)).status).not.toBe(200);
  expect(values.size).toBe(0);
  expect(out).not.toHaveBeenCalled();
  expect(tokens).not.toHaveBeenCalled();
});
it('limits before password verification, fails closed on Redis and records delivery failures without retrying', async () => {
  budget.mockResolvedValueOnce({ allowed: false, resetAt: Date.now() + 60000 });
  expect((await post(secure, user)).status).not.toBe(200);
  redis.set.mockRejectedValueOnce(Error('offline'));
  expect((await post(secure, user)).status).not.toBe(200);
  const pending = await begin();
  out.mockRejectedValueOnce(Error('offline'));
  expect((await post(verify, pending)).status).not.toBe(200);
  expect((await post(verify, pending)).status).not.toBe(200);
  expect((await post(verify, await begin())).status).not.toBe(200);
  expect(out).toHaveBeenCalledTimes(1);
  expect(await f.db.select().from(smsRecord)).toMatchObject([{ resultcode: 130 }]);
  expect(values.size).toBe(0);
  expect(tokens).not.toHaveBeenCalled();
});

it('refuses expired SMS codes and a missing SMS template without a session or an extra provider call', async () => {
  const answer = await requestCode();
  for (const entry of values.values()) entry.expires = 1;
  expect((await post(alias, answer)).status).not.toBe(200);
  const pending = await begin();
  const template = env.ALIYUN_SMS_VERIFICATION_TEMPLATE_CODE;
  try {
    delete env.ALIYUN_SMS_VERIFICATION_TEMPLATE_CODE;
    expect((await post(verify, pending)).status).not.toBe(200);
  } finally { env.ALIYUN_SMS_VERIFICATION_TEMPLATE_CODE = template; }
  expect(out).toHaveBeenCalledTimes(1);
  expect(tokens).not.toHaveBeenCalled();
});
