import { describe, expect, it } from 'vitest';
import { projectSeckillDefaultRequestContext } from '../src/services/activity/SeckillDefaultRequestContext';
import { describeSeckillDefaultQr, renderSeckillDefaultQrImageCandidate } from '../src/services/activity/SeckillDefaultQrContract';

const context = (time: string | number = '08:00', status: string | number = 2, formType = 'wechat', ssl = true) =>
  projectSeckillDefaultRequestContext({ filtered: { time_id: 0, time, status }, formType, trustedTransportSsl: ssl });
const imageInput = { activityId: 20, uid: 11, request: context(), shareQrcodeTruthy: false, admittedSiteOrigin: 'http://shop.example' };

describe('source-specific seckill share QR descriptors', () => {
  it('uses image branch when sharing is disabled or the terminal is not WeChat', () => {
    const image = describeSeckillDefaultQr(imageInput);
    expect(image).toMatchObject({
      kind: 'image', attachmentName: '20_product_seckill_detail_wap.jpg', cacheKey: '20_product_seckill_detail_wap.jpg',
      legacyPath: '/pages/activity/goods_seckill_details/index?id=20&spid=11&time=08%3A00&status=2',
      destination: 'https://shop.example/pages/activity/goods_seckill_details/index?id=20&spid=11&time=08%3A00&status=2',
    });
    const other = describeSeckillDefaultQr({ ...imageInput, shareQrcodeTruthy: true, request: context('秒杀 & +', '2', 'h5', false), uid: 0 });
    expect(other.kind).toBe('image');
    if (other.kind !== 'image') throw new Error('wrong branch');
    expect(other.cacheKey).toBe(image.cacheKey);
    const url = new URL(other.destination);
    expect([url.protocol, url.searchParams.get('spid'), url.searchParams.get('time')]).toEqual(['http:', '0', '秒杀 & +']);
    expect(Object.isFrozen(other.requester)).toBe(true);
  });

  it('preserves temporary composite cache identity, lifetime, news path and source scene descriptor', () => {
    const temp = describeSeckillDefaultQr({ ...imageInput, shareQrcodeTruthy: true });
    expect(temp).toEqual({
      kind: 'temporary', requester: { activityId: 20, uid: 11, time: '08:00', status: '2' },
      thirdType: 'seckill-20-11-08:00-2', thirdId: 11, cacheKey: '["seckill-20-11-08:00-2",11]',
      fitsLegacyColumn: true, requestedExpirySeconds: 2592000,
      newsPath: '/pages/activity/goods_details/index?type=1&id=20&spid=11&time=08%3A00&status=2',
      legacyProviderScene: { action: 'QR_SCENE', sceneId: 11 },
    });
    const anon = describeSeckillDefaultQr({ ...imageInput, uid: 0, request: context('a'.repeat(40)), shareQrcodeTruthy: true });
    expect(anon).toMatchObject({ kind: 'temporary', thirdId: 0, fitsLegacyColumn: false, legacyProviderScene: { action: 'QR_STR_SCENE', sceneValue: 0 } });
    expect(anon.cacheKey).not.toBe(temp.cacheKey);
    expect(anon).not.toHaveProperty('ticket');
  });

  it('rejects ambiguous historical temporary cache and callback separators', () => {
    expect(() => describeSeckillDefaultQr({ ...imageInput, request: context('08-00'), shareQrcodeTruthy: true })).toThrow('秒杀二维码');
    expect(() => describeSeckillDefaultQr({ ...imageInput, request: context('08:00', '-2'), shareQrcodeTruthy: true })).toThrow('秒杀二维码');
    expect(describeSeckillDefaultQr({ ...imageInput, request: context('08-00') }).kind).toBe('image');
  });

  it.each(['https://u:p@shop.example', 'https://shop.example/path', 'https://shop.example/?q=x', 'https://shop.example/#x', 'ftp://shop.example', 'https://SHOP.example', undefined])(
    'requires a separately admitted canonical source origin for image candidates (%s)', admittedSiteOrigin => {
      expect(() => describeSeckillDefaultQr({ ...imageInput, admittedSiteOrigin })).toThrow('秒杀二维码');
    },
  );

  it.each([[-1, 11], [0, 11], [20, -1], [20, 1.5], [20, 2_147_483_648]])('rejects invalid trusted identity (%s,%s)', (activityId, uid) => {
    expect(() => describeSeckillDefaultQr({ ...imageInput, activityId, uid })).toThrow('秒杀二维码');
  });

  it('renders real image bytes without pretending to issue an attachment receipt', async () => {
    const descriptor = describeSeckillDefaultQr(imageInput);
    if (descriptor.kind !== 'image') throw new Error('wrong branch');
    const result = await renderSeckillDefaultQrImageCandidate(descriptor);
    expect(result.descriptor).toBe(descriptor);
    expect(result).toMatchObject({ mime: 'image/png', width: 320, height: 320 });
    expect([...result.bytes.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(result).not.toHaveProperty('attachmentId');
  });
});
