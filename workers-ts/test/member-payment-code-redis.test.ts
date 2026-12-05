import { Hono } from 'hono';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '../src/env';
import { randCode } from '../src/controllers/api/v1/UserProfileController';

const clock = 1_800_000_000_000;
const env = { UPSTASH_REDIS_URL: 'https://payment-fixture.invalid', UPSTASH_REDIS_TOKEN: 'fixture' } as Env;
const key = 'user_rand_code7';
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function fixture(initial?: { code: string; expires: number | null }) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(clock);
  let entry = initial;
  let active = true;
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    expect(request.url).toBe(env.UPSTASH_REDIS_URL + '/multi-exec');
    expect(request.headers.get('upstash-encoding')).toBe('base64');
    const commands = await request.json() as [[string, string, string, ...(string | number)[]], string[], string[]];
    const [set, get, ttl] = commands;
    expect(set.slice(0, 2)).toEqual(['set', key]);
    expect(set[2]).toMatch(/^\d{6}$/);
    expect(set.slice(3)).toEqual(expect.arrayContaining(['nx', 'ex', 600]));
    expect(get).toEqual(['get', key]);
    expect(ttl).toEqual(['pttl', key]);
    if (entry?.expires != null && entry.expires <= Date.now()) entry = undefined;
    const inserted = !entry;
    entry ??= { code: set[2], expires: Date.now() + 600_000 };
    return Response.json([
      { result: inserted ? 'OK' : null },
      { result: btoa(entry.code) },
      { result: entry.expires === null ? -1 : entry.expires - Date.now() },
    ]);
  });
  vi.stubGlobal('fetch', fetch);
  const db = { select: () => ({ from: () => ({ where: () => ({ limit: async () => active ? [{ uid: 7 }] : [] }) }) }) };
  const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
  app.use('*', async (c, next) => {
    c.set('container', { db } as never);
    c.set('uid', 7);
    await next();
  });
  app.get('/api/user/rand_code', randCode);
  async function read() {
    const reply = await app.request('/api/user/rand_code', undefined, env);
    expect(reply.headers.get('cache-control')).toContain('no-store');
    return reply.json() as Promise<{ status: number; data: { actor_uid: number; code: string; expires_at: number } | null; msg: string }>;
  }
  return { read, fetch, revoke: () => { active = false; } };
}

describe('member payment code through the Worker route and configured Upstash client', () => {
  it('returns one six-character string under concurrent requests and retains the original deadline', async () => {
    const f = fixture();
    const [first, second] = await Promise.all([f.read(), f.read()]);
    expect(first).toMatchObject({ status: 200, data: { actor_uid: 7, code: expect.stringMatching(/^\d{6}$/), expires_at: clock / 1000 + 600 } });
    expect(second).toEqual(first);
    vi.setSystemTime(clock + 120_200);
    expect(await f.read()).toEqual(first);
    vi.setSystemTime(clock + 600_001);
    expect(await f.read()).toMatchObject({ status: 200, data: { expires_at: clock / 1000 + 1200 } });
    expect(f.fetch).toHaveBeenCalledTimes(4);
  });

  it.each(['123456', '012345'])('returns a previously cached %s as text with its actual deadline', async code => {
    const f = fixture({ code, expires: clock + 17_500 });
    expect(await f.read()).toMatchObject({ status: 200, data: { code, expires_at: clock / 1000 + 17 } });
  });

  it.each([
    { code: 'broken', expires: clock + 40_000 },
    { code: '123456', expires: null },
    { code: '123456', expires: clock + 601_000 },
    { code: '123456', expires: clock + 500 },
  ])('rejects an invalid cached value or expiry', async entry => {
    const f = fixture(entry);
    expect(await f.read()).toMatchObject({ status: 400, data: null });
  });

  it('rechecks the actor after Redis returns', async () => {
    const f = fixture();
    const send = f.fetch.getMockImplementation()!;
    f.fetch.mockImplementationOnce(async (...args) => {
      const result = await send(...args);
      f.revoke();
      return result;
    });
    expect(await f.read()).toMatchObject({ status: 400, data: null, msg: '请重新登录' });
  });
});
