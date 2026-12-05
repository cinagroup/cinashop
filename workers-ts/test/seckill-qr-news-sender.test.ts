import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../src/env';
import type { Container } from '../src/lib/di';
import { officialCredentialCacheKey, readOfficialAccountCredentials } from '../src/services/wechat/OfficialAccountRuntimeConfig';
import { prepareSeckillQrNewsSend } from '../src/services/wechat/SeckillQrNewsSender';
import type { SeckillQrCallbackNews } from '../src/services/wechat/SeckillQrCallbackNews';

const cache = vi.hoisted(() => new Map<string, unknown>());
vi.mock('../src/utils/cache', async original => ({
  ...await original<typeof import('../src/utils/cache')>(),
  cacheGet: async (key: string) => cache.get(key),
  cacheSet: async (key: string, value: string) => cache.set(key, value),
}));
const origin = 'https://shop.example.test';
function fixture() {
  const rows = [
    { id: 1, menuName: 'wechat_appid', value: '"article-app"', rowVersion: '1' },
    { id: 2, menuName: 'wechat_appsecret', value: '"synthetic-secret"', rowVersion: '2' },
  ];
  const selectRows = vi.fn(async () => rows);
  const query = { from: () => query, where: () => query, orderBy: () => query, limit: selectRows };
  const tx = { execute: async () => [], select: () => query };
  const container = { db: { transaction: (work: (db: typeof tx) => unknown) => work(tx) } } as unknown as Container;
  const env = { APP_KEY: 'fixture-key', PUBLIC_H5_ORIGIN: origin } as Env;
  const article = { title: '限时秒杀', description: '产品说明', url: origin + '/pages/activity/goods_details/index?type=1&id=21&spid=8&time=09:00&status=1',
    image: origin + '/static/test.png' };
  const news: SeckillQrCallbackNews & { expiresAt: number } = { expiresAt: Math.floor(Date.now() / 1000) + 60, appId: 'article-app', recipient: 'test-scanner', ticketIssuedAt: 125, eventType: 'scan', eventTime: 135, article };
  const fetcher = vi.fn<typeof fetch>(async (_url, init) => init?.method === 'GET'
    ? Response.json({ access_token: 'fixture-token', expires_in: 7200 }) : Response.json({ errcode: 0, errmsg: 'ok' }));
  const prepare = () => prepareSeckillQrNewsSend(container, env, news, fetcher);
  const key = async () => officialCredentialCacheKey(await readOfficialAccountCredentials(container, env), 'access-token');
  return { rows, selectRows, env, news, article, fetcher, prepare, key };
}

beforeEach(() => cache.clear());
afterEach(() => vi.useRealTimers());

describe('seckill staffSend customer-service news transport', () => {
  it('prepares without POST, snapshots PHP fields, and shares one submission across concurrent and later calls', async () => {
    const f = fixture();
    const expected = { msgtype: 'news', touser: 'test-scanner', news: { articles: [
      { title: f.article.title, description: f.article.description, url: f.article.url, picurl: f.article.image },
    ] } };
    const pending = f.prepare();
    Object.assign(f.news, { recipient: 'changed' });
    Object.assign(f.article, { title: 'changed', url: 'https://changed.example.test' });
    const send = await pending;
    expect(f.fetcher.mock.calls).toHaveLength(1);
    const [tokenUrl, get] = f.fetcher.mock.calls[0];
    expect(String(tokenUrl)).toBe('https://api.weixin.qq.com/cgi-bin/token?grant_type=client_credential&appid=article-app&secret=synthetic-secret');
    expect(get).toMatchObject({ method: 'GET', redirect: 'manual' });
    const attempt = send();
    expect(send()).toBe(attempt);
    expect(await attempt).toEqual({ outcome: 'accepted' });
    expect(await send()).toBe(await attempt);
    expect(Object.isFrozen(await attempt)).toBe(true);
    expect(f.fetcher.mock.calls).toHaveLength(2);
    const [target, post] = f.fetcher.mock.calls[1];
    expect(String(target)).toBe('https://api.weixin.qq.com/cgi-bin/message/custom/send?access_token=fixture-token');
    expect(post).toMatchObject({ method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/json' } });
    expect(JSON.parse(String(post!.body))).toEqual(expected);
  });

  it('keeps the empty source image and the original openid while using only the stamped token cache entry', async () => {
    const f = fixture();
    f.article.image = '';
    const key = await f.key();
    cache.set(key, 'stamp-token'); cache.set('official:access-token', 'foreign-token');
    const send = await f.prepare();
    expect(f.fetcher).not.toHaveBeenCalled();
    expect(await send()).toEqual({ outcome: 'accepted' });
    const [url, init] = f.fetcher.mock.calls[0];
    expect(new URL(String(url)).searchParams.get('access_token')).toBe('stamp-token');
    const payload = JSON.parse(String(init!.body));
    expect(payload.news.articles[0].picurl).toBe(''); expect(payload.touser).toBe('test-scanner');
  });

  it.each([[0, 'accepted'], [1, 'not_submitted']] as const)(
    'checks inclusive expiry immediately after the final credential read (%i seconds past expiry)', async (offset, outcome) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const expiresAt = 1_800_000_000;
      vi.setSystemTime((expiresAt - 1) * 1000);
      const f = fixture();
      f.news.expiresAt = expiresAt;
      cache.set(await f.key(), 'stamp-token');
      const send = await f.prepare();
      f.selectRows.mockImplementationOnce(async () => {
        vi.setSystemTime((expiresAt + offset) * 1000);
        return f.rows;
      });
      expect(await send()).toEqual({ outcome });
      expect(f.fetcher).toHaveBeenCalledTimes(offset === 0 ? 1 : 0);
    },
  );

  it.each(['appid', 'secret', 'stamp', 'origin', 'db'] as const)('does not submit after preflight authority %s changes', async cause => {
    const f = fixture(); cache.set(await f.key(), 'stamp-token');
    const send = await f.prepare();
    if (cause === 'appid') f.rows[0].value = '"rotated"';
    if (cause === 'secret') f.rows[1].value = '"rotated"';
    if (cause === 'stamp') f.rows[0].rowVersion = '45';
    if (cause === 'origin') f.env.PUBLIC_H5_ORIGIN = 'https://rotated.example.test';
    if (cause === 'db') f.selectRows.mockRejectedValueOnce(Error('internal row value'));
    expect(await send()).toEqual({ outcome: 'not_submitted' });
    expect(f.fetcher).not.toHaveBeenCalled();
  });

  it.each(['mismatched account', 'token fetch', 'poisoned cache'] as const)('fails during preparation without sending or leaking credentials for %s', async cause => {
    const f = fixture();
    if (cause === 'mismatched account') f.rows[0].value = '"another-account"';
    if (cause === 'token fetch') f.fetcher.mockRejectedValueOnce(Error('sensitive bearer or secret URL'));
    if (cause === 'poisoned cache') cache.set(await f.key(), { access_token: 'untrusted' });
    await expect(f.prepare()).rejects.toThrow(/^秒杀客服图文投递凭据不可用$/);
    expect(f.fetcher.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(0);
  });

  it.each([
    [200, { errcode: 40003, errmsg: 'invalid openid' }, { outcome: 'rejected', code: 40003 }],
    [401, { errcode: 40014 }, { outcome: 'rejected', code: 40014 }],
    [503, { errcode: 40014 }, { outcome: 'unknown' }],
    [200, { errcode: 40014, msgid: 'possibly-sent' }, { outcome: 'unknown' }],
    [200, { errcode: 0, errmsg: 'access denied' }, { outcome: 'unknown' }],
    [200, { errcode: 40014, errmsg: 'ok' }, { outcome: 'unknown' }],
    [200, { errcode: -1, errmsg: 'system busy' }, { outcome: 'unknown' }],
    [200, { errcode: 2147483648 }, { outcome: 'unknown' }],
    [200, { errcode: '0' }, { outcome: 'unknown' }],
    [403, { errcode: 0 }, { outcome: 'unknown' }],
  ] as const)('classifies HTTP %i, %# response without resending', async (status, data, expected) => {
    const f = fixture(); cache.set(await f.key(), 'stamp-token');
    const send = await f.prepare();
    f.fetcher.mockResolvedValueOnce(Response.json(data, { status }));
    expect(await send()).toEqual(expected);
    expect(await send()).toEqual(expected);
    expect(f.fetcher).toHaveBeenCalledTimes(1);
  });

  it.each(['redirect', 'oversized', 'invalid JSON','invalid UTF8','network'] as const)('keeps ambiguous %s outcome for reconciliation', async type => {
    const f = fixture(); cache.set(await f.key(), 'stamp-token'); const send = await f.prepare();
    if (type === 'redirect') f.fetcher.mockResolvedValueOnce(Response.redirect('https://other.example.test', 302));
    if (type === 'oversized') f.fetcher.mockResolvedValueOnce(new Response('a'.repeat(65 * 1024)));
    if (type === 'invalid JSON') f.fetcher.mockResolvedValueOnce(new Response('oops'));
    if (type === 'invalid UTF8') f.fetcher.mockResolvedValueOnce(new Response(new Uint8Array([123,255,125]), { headers: { 'Content-Type': 'application/json' } }));
    if (type === 'network') f.fetcher.mockRejectedValueOnce(Error('sensitive account token'));
    expect(await send()).toEqual({ outcome: 'unknown' });
    expect(await send()).toEqual({ outcome: 'unknown' });
    expect(f.fetcher).toHaveBeenCalledTimes(1);
  });

  it('does not issue another attempt after a transport ignores its abort signal', async () => {
    const f = fixture(); cache.set(await f.key(), 'stamp-token'); const send = await f.prepare();
    vi.useFakeTimers(); f.fetcher.mockImplementationOnce(() => new Promise(() => {}));
    const pending = send(); await vi.advanceTimersByTimeAsync(8001);
    expect(await pending).toEqual({ outcome: 'unknown' });
    expect(await send()).toEqual({ outcome: 'unknown' });
    expect(f.fetcher).toHaveBeenCalledTimes(1);
  });

  it.each(['otherOrigin', 'otherLanding', 'injectedParameter', 'foreignImage', 'wrongVisitor'] as const)(
    'rejects unadmitted article or recipient %s before credentials or transport', async cause => {
      const f = fixture();
      if (cause === 'otherOrigin') f.article.url = f.article.url.replace(origin,'https://other.example.test');
      if (cause === 'otherLanding') f.article.url = f.article.url.replace('goods_details','other_page');
      if (cause === 'injectedParameter') f.article.url += '&spid=99';
      if (cause === 'foreignImage') f.article.image = 'https://other.example.test/p.png';
      if (cause === 'wrongVisitor') Object.assign(f.news, { recipient: 'x\ny' });
      await expect(f.prepare()).rejects.toThrow('投递信息无效');
      expect(f.selectRows).not.toHaveBeenCalled(); expect(f.fetcher).not.toHaveBeenCalled();
    },
  );
});
