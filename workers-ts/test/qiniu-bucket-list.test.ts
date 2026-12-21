import { afterEach, expect, it, vi } from 'vitest';
import { listQiniuBuckets } from '@/services/system/QiniuBucketList';

const access = 'test-only-access-key', secret = 'test-only-signing-key';
const invalid = 'qiniu_bucket_list_unavailable';
const first = { name: 'bucket-001', info: { region: 'z0', private: 1, mac_key: 'not-for-display' } };
const second = { name: 'bucket-002', info: { region: 'cn-east-2', zone: 'zone-alias' } };
const read = (fetcher: typeof fetch, signal = new AbortController().signal) =>
  listQiniuBuckets(access, secret, signal, fetcher);
afterEach(() => { vi.useRealTimers(); });

it('sends a signed, unfiltered read with the exact SDK path and only returns names and regions', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-20T00:11:11.567Z'));
  const signal = new AbortController().signal;
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json([first, second]));
  expect(await read(fetcher, signal)).toEqual([
    { name: first.name, region: 'z0' }, { name: second.name, region: 'cn-east-2' },
  ]);
  // Independent HMAC-SHA1 fixture for these synthetic keys, including URL-safe padding.
  expect(fetcher).toHaveBeenCalledExactlyOnceWith('https://uc.qiniuapi.com/v2/bucketInfos', {
    method: 'POST', redirect: 'error', signal, headers: {
      Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded',
      'X-Qiniu-Date': '20261220T001111Z', Authorization: 'Qiniu test-only-access-key:Fk6PaS_0mFIgzxRmgtqF9yLAjMI=',
    },
  });
});

it('rejects empty or ambiguous lists and never returns the valid prefix', async () => {
  for (const body of [
    [], null, {}, { error: secret }, { items: [first], marker: 'next' }, [first.name],
    [first, null], [first, { ...second, name: first.name }], [first, { ...second, marker: 'next' }],
    [first, { ...second, info: { zone: 'z0' } }], [{ ...first, info: { region: 'z0', error: secret } }],
    ...['ab', '-abc', 'abc-', 'ab/c', 'ABC', 'aa.bb', 'a'.repeat(64), access, secret, ['aaa']].map(name => [{ ...first, name }]),
    ...['', ' z0', 'a/b', 'z0?', 'a'.repeat(64), secret, 1, null, ['z0']].map(region => [{ ...first, info: { region } }]),
  ]) {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(body));
    await expect(read(fetcher)).rejects.toEqual(Error(invalid));
    expect(fetcher).toHaveBeenCalledTimes(1);
  }
});

it('never follows a redirect, retries errors or consumes a truncated response as a full page', async () => {
  const redirected = Response.json([first]);
  Object.defineProperty(redirected, 'redirected', { value: true });
  for (const response of [
    redirected, new Response(null, { status: 302 }), new Response(null, { status: 204 }),
    Response.json([first], { status: 206 }), Response.json({ error: secret }, { status: 401 }),
    Response.json([first], { headers: { 'content-range': 'items 0-0/2' } }),
    Response.json([first], { headers: { link: '<https://invalid.example>; rel="next"' } }),
    Response.json([first], { headers: { 'x-next-marker': 'second-page' } }),
    Response.json([first], { headers: { 'content-length': '524289' } }),
    Response.json([first], { headers: { 'content-length': '1e3' } }),
    new Response(''), new Response('[{"name":"one","info":{"region":"z0","reg\\u0069on":"z1"}}]'),
    new Response('[{"name":"one","name":"two","info":{"region":"z0"}}]'),
    new Response(new Uint8Array([0xff, 0xfe])),
  ]) {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(response);
    await expect(read(fetcher)).rejects.toEqual(Error(invalid));
    expect(fetcher).toHaveBeenCalledTimes(1);
  }
  const failure = vi.fn<typeof fetch>().mockRejectedValueOnce(Error(access + secret));
  await expect(read(failure)).rejects.toEqual(Error(invalid));
  expect(failure).toHaveBeenCalledTimes(1);
});

it('enforces the raw stream byte limit and account size independently', async () => {
  const rows = Array.from({ length: 1000 }, (_, i) => ({ name: 'test-' + i, info: { region: 'z1' } }));
  const bytes = new TextEncoder().encode(JSON.stringify(rows).padEnd(512 * 1024));
  await expect(read(async () => new Response(bytes))).resolves.toHaveLength(1000);
  await expect(read(async () => Response.json([...rows, first]))).rejects.toEqual(Error(invalid));
  const cancel = vi.fn();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(bytes); controller.enqueue(new Uint8Array([32])); },
    cancel,
  });
  await expect(read(async () => new Response(stream))).rejects.toEqual(Error(invalid));
  expect(cancel).toHaveBeenCalledOnce();
});

it('refuses malformed credentials or pre-cancelled work before contacting a provider', async () => {
  const controller = new AbortController(), fetcher = vi.fn<typeof fetch>();
  for (const [ak, sk] of [['', secret], [access, ''], [access + '\n', secret], [access, ' key '], ['a'.repeat(129), secret]])
    await expect(listQiniuBuckets(ak, sk, controller.signal, fetcher)).rejects.toEqual(Error(invalid));
  controller.abort(Error(secret));
  await expect(read(fetcher, controller.signal)).rejects.toEqual(Error(invalid));
  expect(fetcher).not.toHaveBeenCalled();
});

it('cancels a pending stream and hides the abort reason', async () => {
  const abort = new AbortController(), cancel = vi.fn();
  let started!: () => void;
  const ready = new Promise<void>(resolve => { started = resolve; });
  const result = read(async () => new Response(new ReadableStream<Uint8Array>({
    pull() { started(); }, cancel,
  }, { highWaterMark: 0 })), abort.signal);
  await ready;
  abort.abort(Error(secret));
  await expect(result).rejects.toEqual(Error(invalid));
  expect(cancel).toHaveBeenCalledOnce();
});
