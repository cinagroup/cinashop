import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '@/app';
import type { Env } from '@/env';
import { createContainerFromDb, type Container } from '@/lib/di';
import { legacyCache, storeProduct, systemConfig, systemStore, systemSupplier } from '@/models/schema';
import { eq } from 'drizzle-orm';
import { financeMemoryPostgres } from './helpers/financePostgres';
import { signAttachmentReferences, signAttachmentVariantReferences } from '@/services/system/AttachmentService';
import { LegacyShareCodeService } from '@/services/other/LegacyShareCodeService';
import { LEGACY_SHARE_IMAGE_LIMIT, legacyShareHmac, legacyShareToken, legacyShareWebsiteQr } from '@/services/other/LegacyShareCodeProtocol';
import { FOLLOW_BACKGROUND_BASE64 } from '@/services/wechat/WechatFollowBackground';
import { NotFoundException } from '@/utils/errors';

const wiring = vi.hoisted(() => ({ container: undefined as Container | undefined }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createContainer: () => wiring.container,
}));

const origin = 'https://shop.example.test';
const app = createApp();
const qr = legacyShareWebsiteQr(origin);
const bytes = Uint8Array.from(atob(qr.base64), c => c.charCodeAt(0));
const data = 'data:image/gif;base64,' + qr.base64;
const key = crypto.randomUUID();
const select = vi.fn();
const get = vi.fn();
const consume = vi.fn();
const env = {
  APP_KEY: key, PUBLIC_H5_ORIGIN: origin, ASSETS_BUCKET: { get },
  TOKEN_BUCKET: { getByName: () => ({ consumeRateLimit: consume }) },
} as unknown as Env;
function object(payload = bytes, mime = qr.mime as string, size = payload.length) {
  return {
    body: new Response(payload).body, size, httpEtag: '"fixture"',
    writeHttpMetadata: (headers: Headers) => headers.set('Content-Type', mime),
  };
}
function rows(name: string) {
  return { from: () => ({ where: () => ({ limit: async () => [{ key: name }] }) }) };
}
function share(channel = 'wechat', ttl = 90) {
  const token = legacyShareToken();
  const expires = Math.floor(Date.now() / 1000) + ttl;
  const signature = legacyShareHmac(key, 'image', [token, channel, expires].join(':'));
  return '/api/share/code/image/' + token + '/' + channel + '?expires=' + expires + '&signature=' + signature;
}
async function post(input: unknown, type = 'application/json', suffix = '') {
  const response = await app.request(origin + '/api/image_base64' + suffix, {
    method: 'POST', headers: { 'Content-Type': type, 'CF-Connecting-IP': '192.0.2.11' },
    body: typeof input === 'string' ? input : JSON.stringify(input),
  }, env);
  const body = await response.json() as { status: number; msg: string; data: unknown };
  expect(response.headers.get('Cache-Control')).toContain('no-store');
  expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
  if (body.status !== 200) {
    expect(body.data).toBeNull();
    expect(body.msg).not.toMatch(/signature|attachments\/|data:image/i);
  }
  return { response, body };
}

describe('registered POST /api/image_base64', () => {
  let image: string;
  beforeEach(async () => {
    [image] = await signAttachmentReferences(key, ['/api/assets/37']);
    select.mockReset().mockImplementation(() => rows('attachments/public/37.gif'));
    get.mockReset().mockImplementation(async () => object());
    consume.mockReset().mockResolvedValue({ allowed: true, resetAt: Date.now() + 60000 });
    wiring.container = { db: { select } } as unknown as Container;
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No provider calls'));
  });
  afterEach(() => {
    expect(globalThis.fetch).not.toHaveBeenCalled();
    vi.restoreAllMocks();
    wiring.container = undefined;
  });

  it('reads issued relative and same-origin grants once, with identical original bytes', async () => {
    const result = await post({ image, code: origin + image });
    expect(result.body).toEqual({ status: 200, msg: 'ok', data: { image: data, code: data } });
    expect(select).toHaveBeenCalledOnce();
    expect(get).toHaveBeenCalledExactlyOnceWith('attachments/public/37.gif', undefined);
    expect(consume).not.toHaveBeenCalled();
    expect((await post({ image })).body.data).toEqual({ image: data, code: '' });
  });

  it('keeps PNG bytes unchanged across stream boundaries and rejects a header alone', async () => {
    const png = Uint8Array.from(atob(FOLLOW_BACKGROUND_BASE64), c => c.charCodeAt(0));
    const body = new ReadableStream<Uint8Array>({ start(controller) {
      controller.enqueue(png.subarray(0, 2));
      controller.enqueue(png.subarray(2));
      controller.close();
    } });
    get.mockResolvedValueOnce({ ...object(png, 'image/png'), body });
    expect((await post({ image })).body.data).toEqual({ image: 'data:image/png;base64,' + FOLLOW_BACKGROUND_BASE64, code: '' });
    get.mockResolvedValueOnce(object(png.slice(0, 8), 'image/png'));
    expect((await post({ image })).body.status).toBe(400);
  });

  it('rejects noncanonical Base64url padding bits before looking up an attachment', async () => {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const index = alphabet.indexOf(image.slice(-1));
    expect(index % 4).toBe(0);
    const alias = image.slice(0, -1) + alphabet[index + 1];
    expect((await post({ image: alias })).body.status).toBe(400);
    expect(select).not.toHaveBeenCalled();
  });

  it('converts a freshly issued product QR and denies the same grant after delisting', async () => {
    const db = await financeMemoryPostgres([legacyCache, storeProduct, systemConfig, systemStore, systemSupplier], { namespace: 'public' });
    try {
      expect(db.isMemory).toBe(true);
      wiring.container = createContainerFromDb(db.db);
      await db.db.insert(storeProduct).values({ id: 70, storeName: '分享商品', isShow: 1, isVerify: 1, isDel: 0 });
      await db.db.insert(systemConfig).values([{ menuName: 'site_name', value: '"示例商店"' }, { menuName: 'share_qrcode', value: '0' }]);
      const generated = await app.request(origin + '/api/get_qrcode/0/70', {}, env);
      const body = await generated.json() as { status: number; data: { wechatUrl: string } };
      expect(body.status).toBe(200);
      const code = body.data.wechatUrl;
      const original = await app.request(origin + code, {}, env);
      expect(original.headers.get('Content-Type')).toBe('image/gif');
      const expected = 'data:image/gif;base64,' + Buffer.from(await original.arrayBuffer()).toString('base64');
      expect((await post({ code })).body.data).toEqual({ image: '', code: expected });
      await db.db.update(storeProduct).set({ isShow: 0 }).where(eq(storeProduct.id, 70));
      expect((await post({ code })).body.status).toBe(404);
      expect(get).not.toHaveBeenCalled();
    } finally {
      await db.close();
    }
  }, 30000);

  it.each(['wechat', 'routine'])('verifies %s code, preserves quotas and accepts form encoding', async channel => {
    const read = vi.spyOn(LegacyShareCodeService.prototype, 'image').mockImplementation(async () =>
      new Response(bytes, { headers: { 'Content-Type': qr.mime } }));
    const code = share(channel);
    const result = await post(new URLSearchParams({ image: '', code }).toString(), 'application/x-www-form-urlencoded; charset=UTF-8');
    expect(result.body.data).toEqual({ image: '', code: data });
    expect(read).toHaveBeenCalledExactlyOnceWith(code.split('/')[5], channel, new URL(origin + code).searchParams);
    expect(consume).toHaveBeenCalledTimes(2);
    expect(select).not.toHaveBeenCalled();
    expect((await post({ image, code })).body.data).toEqual({ image: data, code: data });
  });

  it('preserves share expiry, channel binding, revocation and throttling without returning partial results', async () => {
    const read = vi.spyOn(LegacyShareCodeService.prototype, 'image').mockRejectedValue(new NotFoundException());
    for (const code of [share('wechat', -1), share('wechat', 1200), share().replace('/wechat?', '/routine?')])
      expect((await post({ image, code })).body.status).not.toBe(200);
    expect(consume).not.toHaveBeenCalled();
    expect(select).not.toHaveBeenCalled();
    consume.mockResolvedValueOnce({ allowed: false, resetAt: Date.now() + 60000 });
    expect((await post({ code: share() })).response.status).toBe(429);
    consume.mockResolvedValueOnce({});
    expect((await post({ code: share() })).response.status).toBe(503);
    expect(read).not.toHaveBeenCalled();
    expect((await post({ image, code: share() })).body.status).toBe(404);
    expect(read).toHaveBeenCalledOnce();
  });

  it('rejects unsigned, transformed, noncanonical or foreign references before accessing storage', async () => {
    const [variant] = await signAttachmentVariantReferences(key, ['/api/assets/37'], { name: 'mid', width: 20, height: 30 });
    for (const code of ['/api/assets/37', '37', data, 'file:///tmp/image', 'https://other.example' + image,
      'https://user@shop.example.test' + image, '//shop.example.test' + image, 'http://shop.example.test' + image,
      origin + ':8443' + image, '/x/..' + image, image + '#x', image + '&expires=10', image + '&size=20',
      image.replace('37?', '037?'), image.replace('/api/', '/%61pi/'), image.replace('/api/', '/api\\'),
      image.replace(/expires=\d+/, 'expires=1'), variant, share() + '&signature=x']) {
      expect((await post({ image, code })).body.status).toBe(400);
    }
    expect(select).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
  });

  it('validates HMAC before SQL and the attachment namespace before R2', async () => {
    const [otherKey] = await signAttachmentReferences(crypto.randomUUID(), ['/api/assets/37']);
    for (const ref of [otherKey, image.replace('/37?', '/38?')])
      expect((await post({ image: ref })).body.status).toBe(404);
    expect(select).not.toHaveBeenCalled();
    select.mockReturnValueOnce(rows('private/documents/37'));
    expect((await post({ image })).body.status).toBe(404);
    expect(get).not.toHaveBeenCalled();
  });

  it('rejects ambiguous fields, duplicate decoded names, oversized bodies, URL queries and unsupported formats', async () => {
    for (const body of [null, [], {}, { code: '' }, { image: [image] }, { image, code: 0 }, { image, url: image },
      '{', '{"image":"x","im\\u0061ge":' + JSON.stringify(image) + '}', ' '.repeat(4096) + JSON.stringify({ image })])
      expect((await post(body)).body.status).toBe(400);
    expect((await post('image=x&%69mage=' + encodeURIComponent(image), 'application/x-www-form-urlencoded')).body.status).toBe(400);
    expect((await post({ image }, 'text/plain')).body.status).toBe(400);
    expect((await post({ image }, 'application/json', '?url=1')).body.status).toBe(400);
    expect(select).not.toHaveBeenCalled();
  });

  it('rejects mislabeled, ranged, truncated and oversized binary input and cancels unread streams', async () => {
    for (const item of [object(bytes, 'image/svg+xml'), object(bytes, 'image/png'), object(new Uint8Array(8)),
      object(bytes, qr.mime, bytes.length + 1), object(bytes, qr.mime, bytes.length - 1),
      { ...object(), range: { offset: 0, length: bytes.length } }]) {
      get.mockResolvedValueOnce(item);
      expect((await post({ image })).body.status).toBe(400);
    }
    const cancel = vi.fn();
    const stream = new ReadableStream({ cancel });
    get.mockResolvedValueOnce({ ...object(), size: LEGACY_SHARE_IMAGE_LIMIT + 1, body: stream });
    expect((await post({ image })).body.status).toBe(400);
    expect(cancel).toHaveBeenCalledOnce();
    expect(stream.locked).toBe(false);
  });

  it('enforces the streaming cap even when a response has no declared length', async () => {
    const cancel = vi.fn();
    const stream = new ReadableStream({
      start(controller) { controller.enqueue(bytes); controller.enqueue(new Uint8Array(LEGACY_SHARE_IMAGE_LIMIT)); }, cancel,
    });
    vi.spyOn(LegacyShareCodeService.prototype, 'image').mockResolvedValue(new Response(stream, { headers: { 'Content-Type': qr.mime } }));
    expect((await post({ code: share() })).body.status).toBe(400);
    expect(cancel).toHaveBeenCalledOnce();
  });
});
