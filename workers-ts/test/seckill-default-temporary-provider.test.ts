import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../src/env';
import type { Container } from '../src/lib/di';
import { describeSeckillDefaultQr } from '../src/services/activity/SeckillDefaultQrContract';
import { SeckillTemporaryQrcodeProvider, SeckillQrNotIssuedError, validateSeckillTicketFields } from '../src/services/wechat/SeckillTemporaryQrcodeProvider';
import { officialCredentialCacheKey, readOfficialAccountCredentials } from '../src/services/wechat/OfficialAccountRuntimeConfig';

const cache = vi.hoisted(() => new Map<string, string>());
vi.mock('../src/utils/cache', async original => ({
  ...await original<typeof import('../src/utils/cache')>(),
  cacheGet: async (key: string) => cache.get(key),
  cacheSet: async (key: string, value: string) => cache.set(key, value),
  cacheDelete: async (key: string) => cache.delete(key),
}));

const appId = 'owned-app';
const accepted = { ticket: 'owned+ticket/ *~', url: 'http://weixin.qq.com/q/owned', expire_seconds: 71 };
const displayUrl = 'https://mp.weixin.qq.com/cgi-bin/showqrcode?ticket=owned%2Bticket%2F+%2A%7E';
const describeQr = (uid: number, time = '0') => {
  const descriptor = describeSeckillDefaultQr({ activityId: 20, uid, shareQrcodeTruthy: true,
    request: { timeId: 0, time, status: '1', isSsl: true, isWechat: true } });
  if (descriptor.kind !== 'temporary') throw Error('expected temporary descriptor');
  return descriptor;
};

function fixture() {
  const rows = [
    { id: 1, menuName: 'wechat_appid', value: JSON.stringify(appId), rowVersion: '1' },
    { id: 2, menuName: 'wechat_appsecret', value: '"owned-test-secret"', rowVersion: '2' },
  ];
  const selectRows = vi.fn(async () => rows);
  const query = { from: () => query, where: () => query, orderBy: () => query, limit: selectRows };
  const tx = { execute: async () => [], select: () => query };
  const container = { db: { transaction: (work: (client: typeof tx) => unknown) => work(tx) } } as unknown as Container;
  const env = { APP_KEY: 'fixture-key' } as Env;
  const fetcher = vi.fn<typeof fetch>(async input => new URL(String(input)).pathname === '/cgi-bin/token'
    ? Response.json({ access_token: 'owned-token', expires_in: 7200 }) : Response.json(accepted));
  const service = new SeckillTemporaryQrcodeProvider(container, env, fetcher);
  return { rows, selectRows, fetcher, service, credentials: () => readOfficialAccountCredentials(container, env) };
}

describe('source-specific official account temporary seckill issuance', () => {
  beforeEach(() => cache.clear());

  it.each([
    [987654, 'QR_SCENE', { scene_id: 987654 }],
    [0, 'QR_STR_SCENE', { scene_str: 0 }],
  ] as const)('issues the original provider action for UID %i and returns actual receipt fields', async (uid, action, scene) => {
    const f = fixture(), credentials = await f.credentials();
    expect(await f.service.requestTemporarySeckill(describeQr(uid), appId)).toEqual({
      appId, credentialStamp: credentials.stamp, ticket: accepted.ticket, qrcodeUrl: accepted.url,
      expireSeconds: accepted.expire_seconds, url: displayUrl, issuedAt: expect.any(Number),
    });
    expect(cache.get(officialCredentialCacheKey(credentials, 'access-token'))).toBe('owned-token');
    const [[first, tokenInit], [second, createInit]] = f.fetcher.mock.calls;
    const tokenUrl = new URL(String(first)), createUrl = new URL(String(second));
    expect([tokenUrl.origin, tokenUrl.pathname, tokenUrl.searchParams.get('appid'), tokenUrl.searchParams.get('secret')])
      .toEqual(['https://api.weixin.qq.com', '/cgi-bin/token', appId, credentials.secret]);
    expect(tokenInit).toMatchObject({ method: 'GET', redirect: 'manual', signal: expect.any(AbortSignal) });
    expect(createUrl.href).toBe('https://api.weixin.qq.com/cgi-bin/qrcode/create?access_token=owned-token');
    expect(createInit).toMatchObject({ method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/json' }, signal: expect.any(AbortSignal) });
    expect(JSON.parse(String(createInit?.body))).toEqual({ action_name: action, action_info: { scene }, expire_seconds: 2592000 });
    expect(f.fetcher).toHaveBeenCalledTimes(2);
  });

  it('does not contact the provider for an account mismatch, missing secret, oversized source key, or mismatched scene', async () => {
    const f = fixture(), qr = describeQr(9);
    for (const descriptor of [describeQr(9, '0'.repeat(32)), { ...qr, legacyProviderScene: { action: 'QR_STR_SCENE' as const, sceneValue: 0 as const } }]) {
      await expect(f.service.requestTemporarySeckill(descriptor, appId)).rejects.toBeInstanceOf(SeckillQrNotIssuedError);
    }
    await expect(f.service.requestTemporarySeckill(qr, 'other-app')).rejects.toBeInstanceOf(SeckillQrNotIssuedError);
    await expect(f.service.requestTemporarySeckill(qr, appId, 'previous-stamp')).rejects.toBeInstanceOf(SeckillQrNotIssuedError);
    f.rows[1].value = '';
    await expect(f.service.requestTemporarySeckill(qr, appId)).rejects.toBeInstanceOf(SeckillQrNotIssuedError);
    expect(f.fetcher).not.toHaveBeenCalled();
  });

  it('timestamps the receipt before checking the account again', async () => {
    const f = fixture();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
    f.fetcher.mockImplementation(async input => {
      if (new URL(String(input)).pathname === '/cgi-bin/token') return Response.json({ access_token: 'token' });
      f.selectRows.mockImplementationOnce(async () => { clock.mockReturnValue(1_800_000_030_000); return f.rows; });
      return Response.json(accepted);
    });
    try {
      const issued = await f.service.requestTemporarySeckill(describeQr(9), appId);
      expect(issued.issuedAt).toBe(1_800_000_000);
      expect(Date.now()).toBe(1_800_000_030_000);
    } finally { clock.mockRestore(); }
  });

  it('refreshes only the same credential-scoped access token on a definitive token rejection', async () => {
    const f = fixture(), credentials = await f.credentials(), key = officialCredentialCacheKey(credentials, 'access-token');
    cache.set(key, 'expired'); cache.set('another-account', 'untouched');
    f.fetcher.mockResolvedValueOnce(Response.json({ errcode: 42001, errmsg: 'expired' }));
    await expect(f.service.requestTemporarySeckill(describeQr(9), appId)).resolves.toMatchObject({ url: displayUrl });
    expect(f.fetcher.mock.calls.map(([input]) => new URL(String(input)).pathname)).toEqual(['/cgi-bin/qrcode/create', '/cgi-bin/token', '/cgi-bin/qrcode/create']);
    expect(cache.get(key)).toBe('owned-token');
    expect(cache.get('another-account')).toBe('untouched');
  });

  it('distinguishes a known token rejection from an ambiguous response that also contains ticket fields', async () => {
    const f = fixture(), key = officialCredentialCacheKey(await f.credentials(), 'access-token');
    cache.set(key, 'expired');
    const rejected = Response.json({ errcode: 40014 });
    f.fetcher.mockResolvedValueOnce(rejected).mockResolvedValueOnce(Response.json({ access_token: 'new' })).mockResolvedValueOnce(rejected.clone());
    await expect(f.service.requestTemporarySeckill(describeQr(9), appId)).rejects.toBeInstanceOf(SeckillQrNotIssuedError);
    expect(f.fetcher).toHaveBeenCalledTimes(3);
    f.fetcher.mockClear().mockResolvedValueOnce(Response.json({ ...accepted, errcode: 40014 }));
    await expect(f.service.requestTemporarySeckill(describeQr(9), appId)).rejects.not.toBeInstanceOf(SeckillQrNotIssuedError);
    expect(f.fetcher).toHaveBeenCalledTimes(1);
  });

  it('does not evict a credential cache entry or repeat a rejected POST after same-AppID rotation', async () => {
    const f = fixture(), key = officialCredentialCacheKey(await f.credentials(), 'access-token');
    cache.set(key, 'cached');
    f.fetcher.mockImplementationOnce(async () => {
      f.rows[1].rowVersion = 'rotated';
      return Response.json({ errcode: 40001 });
    });
    await expect(f.service.requestTemporarySeckill(describeQr(9), appId)).rejects.toBeInstanceOf(SeckillQrNotIssuedError);
    expect(f.fetcher).toHaveBeenCalledTimes(1);
    expect(cache.get(key)).toBe('cached');
  });

  it('rechecks the reservation and requester before each POST including token retries', async () => {
    const f = fixture(), credentials = await f.credentials();
    cache.set(officialCredentialCacheKey(credentials, 'access-token'), 'expired');
    f.fetcher.mockResolvedValueOnce(Response.json({ errcode: 40014 }));
    const recheck = vi.fn<() => Promise<void>>().mockResolvedValueOnce(undefined).mockRejectedValueOnce(Error('reservation lost'));
    await expect(f.service.requestTemporarySeckill(describeQr(9), appId, credentials.stamp, recheck)).rejects.toBeInstanceOf(SeckillQrNotIssuedError);
    expect(recheck).toHaveBeenCalledTimes(2);
    expect(f.fetcher.mock.calls.map(([input]) => new URL(String(input)).pathname)).toEqual(['/cgi-bin/qrcode/create', '/cgi-bin/token']);
  });

  it.each(['token', 'create'] as const)('checks changes to the same AppID credentials during %s I/O', async stage => {
    const f = fixture();
    f.fetcher.mockImplementation(async input => {
      const tokenCall = new URL(String(input)).pathname.endsWith('/token');
      if ((stage === 'token') === tokenCall) f.rows[1].rowVersion = '3';
      return Response.json(tokenCall ? { access_token: 'old' } : accepted);
    });
    const result = f.service.requestTemporarySeckill(describeQr(9), appId);
    if (stage === 'token') await expect(result).rejects.toBeInstanceOf(SeckillQrNotIssuedError);
    else await expect(result).rejects.not.toBeInstanceOf(SeckillQrNotIssuedError);
    expect(f.fetcher).toHaveBeenCalledTimes(stage === 'token' ? 1 : 2);
  });

  it.each([
    () => Response.redirect('https://example.test/', 302),
    () => Response.json({ ticket: 'x'.repeat(65536) }),
    () => Response.json({ ticket: 'only-ticket' }),
    () => new Response('unparseable', { headers: { 'Content-Type': 'application/json' } }),
    () => { throw Error('network closed after POST'); },
  ])('preserves uncertain issuance on transport or response failure', async respond => {
    const f = fixture();
    cache.set(officialCredentialCacheKey(await f.credentials(), 'access-token'), 'cached');
    f.fetcher.mockImplementationOnce(async () => respond());
    await expect(f.service.requestTemporarySeckill(describeQr(9), appId)).rejects.not.toBeInstanceOf(SeckillQrNotIssuedError);
    expect(f.fetcher).toHaveBeenCalledTimes(1);
  });

  it('rejects unusable or out-of-bounds ticket, provider URL and TTL fields', () => {
    expect(validateSeckillTicketFields(accepted.ticket, accepted.url, 2592000).url).toBe(displayUrl);
    for (const ticket of ['', ' ', 'x\n', '/'.repeat(100)]) expect(() => validateSeckillTicketFields(ticket, accepted.url, 1)).toThrow();
    for (const url of [undefined, '/relative', 'https://x@y.test/', 'https://bad host/', 'http://x.test/'+'a'.repeat(255)]) {
      expect(() => validateSeckillTicketFields('ticket', url, 1)).toThrow();
    }
    for (const ttl of [undefined, 0, -1, 1.5, '71', 2592001]) expect(() => validateSeckillTicketFields('ticket', accepted.url, ttl)).toThrow();
  });
});
