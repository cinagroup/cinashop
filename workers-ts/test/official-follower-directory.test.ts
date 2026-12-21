import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import { readOfficialFollowers, type FollowerCursor } from '@/services/wechat/OfficialFollowerDirectory';

const credentials = { appId: 'test-account', secret: 'private-fixture-secret', stamp: 'a'.repeat(64) };
const access_token = 'private-token-fixture';
const provider = vi.fn<typeof fetch>();
const permission = vi.fn(async (_ids: readonly string[]) => {});
function read(cursor: FollowerCursor | null = null, exp = Math.floor(Date.now()/1000) + 60) {
  return readOfficialFollowers({} as Env, credentials, exp, cursor, permission);
}
const directory = (ids: string[], next = '', total = ids.length) =>
  Response.json({ total, count: ids.length, data: { openid: ids }, next_openid: next });
const profile = (openid: string) => ({ openid, subscribe: 1, subscribe_time: 10, unionid: 'u-' + openid,
  nickname: 'untrusted profile', headimgurl: 'https://private.invalid' });
const token = () => Response.json({ access_token, expires_in: 7200 });
function normal(ids: string[], next = '', total = ids.length) {
  provider.mockResolvedValueOnce(token()).mockResolvedValueOnce(directory(ids, next, total))
    .mockImplementationOnce(async (_, init) => {
      const body = JSON.parse(String(init?.body));
      return Response.json({ user_info_list: body.user_list.map(({openid}:{openid:string}) => profile(openid)).reverse() });
    });
}
beforeEach(() => {
  provider.mockReset().mockRejectedValue(Error('unexpected fetch'));
  permission.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal('fetch', provider);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('slices one provider page into 100-profile transactions, then uses the original provider continuation', async () => {
  const ids = Array.from({length:101}, (_, i) => 'id_' + i);
  normal(ids, 'provider-cursor', 102);
  normal(ids, 'provider-cursor', 102);
  normal(['last'], '', 102);
  const first = await read();
  expect(first).toMatchObject({ scanned:100, through:100, total:102, continuation:{ start:'', offset:100 } });
  expect(first.followers).toHaveLength(100);
  expect(first.followers[0]).toEqual({ openid:'id_99', unionid:'u-id_99', subscribeTime:10 });
  const second = await read(first.continuation);
  expect(second).toMatchObject({ scanned:1, through:101, continuation:{ start:'provider-cursor', offset:0 } });
  expect(second.followers[0].openid).toBe('id_100');
  expect(await read(second.continuation)).toMatchObject({ through:102, continuation:null, followers:[{openid:'last'}] });
  expect(permission.mock.calls.map(([ids]) => ids.length)).toEqual([0,100,0,1,0,1]);
  expect(provider).toHaveBeenCalledTimes(9);
  for (const [i, [input, init]] of provider.mock.calls.entries()) {
    const url = new URL(String(input));
    expect(url.origin).toBe('https://api.weixin.qq.com');
    expect(url.pathname).toBe(['/cgi-bin/token','/cgi-bin/user/get','/cgi-bin/user/info/batchget'][i%3]);
    expect(init?.redirect).toBe('error');
    expect(init?.method).toBe(i%3 === 2 ? 'POST' : 'GET');
    expect(url.searchParams.get('next_openid')).toBe(i === 7 ? 'provider-cursor' : null);
    if (i%3) {
      expect(url.searchParams.get('access_token')).toBe(access_token);
      expect(url.searchParams.has('secret')).toBe(false);
    }
  }
});

it('does not infer new registrations from an empty list or a withdrawn subscription',async () => {
  provider.mockResolvedValueOnce(token()).mockResolvedValueOnce(Response.json({ count:0, total:0 }));
  expect(await read()).toEqual({ through:0, total:0, scanned:0, followers:[], continuation:null });
  expect(provider).toHaveBeenCalledTimes(2);
  provider.mockResolvedValueOnce(token()).mockResolvedValueOnce(directory(['left']))
    .mockResolvedValueOnce(Response.json({ user_info_list:[{openid:'left',subscribe:0}] }));
  expect(await read()).toMatchObject({ through:1, scanned:1, followers:[], continuation:null });
});

it('refuses a reordered or resized page before applying an old offset',async () => {
  const ids = Array.from({length:101}, (_, i) => 'id_' + i);
  normal(ids);
  const { continuation } = await read();
  for (const next of [[...ids].reverse(), [...ids, 'extra']]) {
    provider.mockResolvedValueOnce(token()).mockResolvedValueOnce(directory(next));
    await expect(read(continuation)).rejects.toMatchObject({ code:409 });
  }
  expect(provider).toHaveBeenCalledTimes(7);
});

it('rejects partial or ambiguous directories and never echoes provider data',async () => {
  for (const bad of [
    directory(['x','x']), directory(['x'],'',2), directory([access_token]), directory(['a&x=y']),
    Response.json({total:0,count:1,data:{openid:['x']},next_openid:''}),
    Response.json({errcode:40001,errmsg:credentials.secret}), new Response('{"total":1,"\\u0074otal":0,"count":0}'),
    new Response(new Uint8Array([255])), new Response('x'.repeat(1200001)), Response.redirect('https://private.invalid'),
  ]) {
    provider.mockResolvedValueOnce(token()).mockResolvedValueOnce(bad);
    await expect(read()).rejects.toMatchObject({ code:502, message:'读取公众号关注者失败，请核对授权后重试' });
  }
  expect(provider.mock.calls.every(([,init]) => init?.method === 'GET')).toBe(true);
});

it('requires a one-to-one match with the requested profiles regardless of order',async () => {
  const a = profile('a'), b = profile('b');
  for (const pair of [[a], [a,a], [a,profile('c')], [a,{...b,unionid:a.unionid}],
    [a,{...b,subscribe_time:0}], [a,{...b,subscribe_time:2147483648}], [a,{...b,subscribe:'1'}],
    [a,{...b,unionid:credentials.secret}]]) {
    provider.mockResolvedValueOnce(token()).mockResolvedValueOnce(directory(['a','b']))
      .mockResolvedValueOnce(Response.json({ user_info_list:pair }));
    await expect(read()).rejects.toMatchObject({ code:502 });
  }
});

it('checks live authority before list and batch access and caps the entire transport by session expiry',async () => {
  const revoked = Error('authority revoked');
  provider.mockResolvedValueOnce(token()).mockResolvedValueOnce(directory(['a']));
  permission.mockResolvedValueOnce(undefined).mockRejectedValueOnce(revoked);
  await expect(read()).rejects.toBe(revoked);
  expect(provider).toHaveBeenCalledTimes(2);
  vi.useFakeTimers();
  await expect(read(null, 1)).rejects.toMatchObject({code:502});
  expect(provider).toHaveBeenCalledTimes(2);
  provider.mockImplementationOnce(() => new Promise<Response>(() => {}));
  const end = Math.floor(Date.now()/1000) + 2;
  const pending = expect(read(null, end)).rejects.toMatchObject({code:502});
  await vi.advanceTimersByTimeAsync(2000);
  await pending;
  expect(provider.mock.calls[2][1]?.signal?.aborted).toBe(true);
});
