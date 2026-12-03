import { createHmac } from 'node:crypto';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../src/env';
import type { Container } from '../src/lib/di';
import { prepareSeckillFirstFollowNewsSend, type SeckillFirstFollowNews } from '../src/services/wechat/SeckillFirstFollowNewsSender';

vi.mock('../src/utils/cache', async original => ({
  ...await original<typeof import('../src/utils/cache')>(),
  cacheGet: async () => 'fixture-token',
}));

const origin = 'https://shop.example.test';
const tick = 1_800_000_000;
function fixture() {
  vi.spyOn(Date, 'now').mockReturnValue(tick * 1000);
  const env = { PUBLIC_H5_ORIGIN: origin, SECKILL_QR_CALLBACK_SITE_ORIGIN: origin, APP_KEY: 'fixture-key' } as Env;
  const news: SeckillFirstFollowNews = { appId: 'fixture-app', recipient: 'fixture-follower', eventTime: tick - 1,
    siteOrigin: origin, subscriberUid: 72, lotteryId: 103, lotteryName: '邀请朋友抽奖', lotteryImage: '/static/lottery.png' };
  const asset = { attId: 15, type: 1, relationId: 0, moduleType: 1, fileType: 1, imageType: 8,
    attDir: '/api/assets/15', name: 'attachments/admin/1/lottery.png', attType: 'image/png' };
  const credentials = [
    { id: 1, menuName: 'wechat_appid', value: '"fixture-app"', rowVersion: '10' },
    { id: 2, menuName: 'wechat_appsecret', value: '"fixture-secret"', rowVersion: '11' },
  ];
  const dialect = new PgDialect();
  const credentialQuery = { from: () => credentialQuery, where: () => credentialQuery, orderBy: () => credentialQuery,
    limit: () => credentials };
  const attachmentQuery = { from: () => attachmentQuery, where: (condition: SQL) => {
    const { params } = dialect.sqlToQuery(condition);
    return params.every((value, i) => value === [asset.attId, asset.fileType, asset.moduleType, asset.imageType][i]) ? [asset] : [];
  } };
  const storage = { safe: true };
  const tx = {
    execute: async (query: SQL) => {
      const statement = dialect.sqlToQuery(query);
      if (statement.sql.startsWith('SET ')) return [];
      expect(statement.sql).toContain('FROM ONLY public.system_attachment');
      return [{ safe: storage.safe && statement.params[0] === asset.attId && statement.params[1] === asset.attDir }];
    },
    select: (fields?: unknown) => fields ? credentialQuery : attachmentQuery,
  };
  const transaction = vi.fn((run: (t: typeof tx) => unknown) => run(tx));
  const container = { db: { transaction } } as unknown as Container;
  const fetcher = vi.fn<typeof fetch>(async () => Response.json({ errcode: 0, errmsg: 'ok' }));
  const prepare = (changes: Partial<SeckillFirstFollowNews> = {}) =>
    prepareSeckillFirstFollowNewsSend(container, env, { ...news, ...changes }, fetcher);
  const body = () => JSON.parse(String(fetcher.mock.calls[0][1]?.body));
  return { env, news, asset, credentials, storage, transaction, container, fetcher, prepare, body };
}
afterEach(() => vi.restoreAllMocks());

describe('first-follow official customer-service news', () => {
  it('sends the selected lottery to the subscriber with both PHP UID hints and one attempt', async () => {
    const f = fixture();
    const preparing = prepareSeckillFirstFollowNewsSend(f.container, f.env, f.news, f.fetcher);
    Object.assign(f.news, { recipient: 'other-user', subscriberUid: 99, lotteryName: 'edited' });
    const submit = await preparing;
    expect(f.fetcher).not.toHaveBeenCalled();
    const [first, again] = await Promise.all([submit(), submit()]);
    expect(first).toEqual({ outcome: 'accepted' });
    expect(again).toBe(first);
    expect(f.fetcher).toHaveBeenCalledTimes(1);
    const [target, init] = f.fetcher.mock.calls[0];
    expect(String(target)).toBe('https://api.weixin.qq.com/cgi-bin/message/custom/send?access_token=fixture-token');
    expect(init).toMatchObject({ method: 'POST', redirect: 'manual' });
    expect(f.body()).toEqual({ msgtype: 'news', touser: 'fixture-follower', news: { articles: [{
      title: '邀请朋友抽奖', description: '邀请朋友抽奖', picurl: origin + '/static/lottery.png',
      url: origin + '/pages/goods/lottery/grids/index?type=5&spread=72&spid=72',
    }] } });
  });

  it.each([
    [null, '关注成功，立即参与抽奖', '关注成功，获得一次抽奖机会'],
    ['', '', ''],
    ['0', '0', '0'],
  ] as const)('retains PHP null-coalescing title and description for %j', async (lotteryName, title, description) => {
    const f = fixture();
    expect(await (await f.prepare({ lotteryName, lotteryImage: null }))()).toEqual({ outcome: 'accepted' });
    expect(f.body().news.articles[0]).toMatchObject({ title, description, picurl: '' });
  });

  it.each(['', '?expires=1&signature=' + 'X'.repeat(43)])('signs a proven platform raster with a new ticket for suffix %j', async suffix => {
    const f = fixture();
    const submit = await f.prepare({ lotteryImage: origin + f.asset.attDir + suffix });
    expect(await submit()).toEqual({ outcome: 'accepted' });
    const expected = createHmac('sha256', 'fixture-key').update('GET\n/api/assets/15\n' + (tick + 900)).digest('base64url');
    expect(f.body().news.articles[0].picurl).toBe(origin + '/api/assets/15?expires=' + (tick + 900) + '&signature=' + expected);
  });

  it.each(['https://other.example.test/static/a.png', '//other.example.test/a.png', '/static/a.svg',
    '/uploads/../api/a.png', '/api/assets/15?signature=private', origin + '/api/assets/15?expires=0',
    '/api/assets/%31', '/static/image.png?token=secret', '/api/private/avatar.png'])(
    'holds unsupported picture %s before retrieving credentials', async lotteryImage => {
      const f = fixture();
      await expect(f.prepare({ lotteryImage })).rejects.toThrow('图片暂不可用');
      expect(f.transaction).not.toHaveBeenCalled();
      expect(f.fetcher).not.toHaveBeenCalled();
    },
  );

  it.each([
    { type: 4, relationId: 8 }, { type: 3, relationId: 72 }, { moduleType: 2 },
    { fileType: 2 }, { imageType: 7 }, { attType: 'image/svg+xml' },
    { name: 'attachments/admin/2/other.png' }, { attDir: '/api/assets/15?copied' },
  ])('holds a non-platform, ambiguous or unsafe attachment %j', async change => {
    const f = fixture();
    Object.assign(f.asset, change);
    await expect(f.prepare({ lotteryImage: '/api/assets/15' })).rejects.toThrow('图片暂不可用');
    expect(f.fetcher).not.toHaveBeenCalled();
  });

  it('requires the physical attachment relation', async () => {
    const f = fixture();
    f.storage.safe = false;
    await expect(f.prepare({ lotteryImage: f.asset.attDir })).rejects.toThrow('图片暂不可用');
    expect(f.fetcher).not.toHaveBeenCalled();
  });

  it.each(['credentials', 'public origin', 'admitted origin', 'picture expiry'] as const)(
    'rechecks %s after reserving the attempt', async change => {
      const f = fixture();
      const submit = await f.prepare({ lotteryImage: f.asset.attDir });
      if (change === 'credentials') f.credentials[1].rowVersion = '99';
      if (change === 'public origin') f.env.PUBLIC_H5_ORIGIN = 'https://other.example.test';
      if (change === 'admitted origin') f.env.SECKILL_QR_CALLBACK_SITE_ORIGIN = undefined;
      if (change === 'picture expiry') vi.spyOn(Date, 'now').mockReturnValue((tick + 900) * 1000);
      expect(await submit()).toEqual({ outcome: 'not_submitted' });
      expect(f.fetcher).not.toHaveBeenCalled();
    },
  );

  it.each([{ subscriberUid: 0 }, { subscriberUid: 2_147_483_648 }, { lotteryId: -1 }, { eventTime: 0 },
    { lotteryName: '抽'.repeat(256) }, { siteOrigin: 'https://other.example.test' }])(
    'rejects invalid source fields %j before any credential read', async changes => {
      const f = fixture();
      await expect(f.prepare(changes)).rejects.toThrow('来源无效');
      expect(f.transaction).not.toHaveBeenCalled(); expect(f.fetcher).not.toHaveBeenCalled();
    },
  );

  it('rejects a changed official account before submitting', async () => {
    const f = fixture();
    await expect(f.prepare({ appId: 'different-app' })).rejects.toThrow('凭据不可用');
    expect(f.fetcher).not.toHaveBeenCalled();
  });
});
