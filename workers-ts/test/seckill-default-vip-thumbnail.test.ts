import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { renderSeckillDefaultSmallImages, type SeckillDefaultThumbnailEntry } from '../src/services/activity/SeckillDefaultVipThumbnail';

const appKey = 'seckill-test-only-key';
const ref = '/api/assets/100';
const r2 = { reference: ref, sourceHasQuestion: false, provider: 'target-r2' } as const;
const config = { imageThumbStatus: 1, imageWatermarkStatus: 0, thumbSmallWidth: '160', thumbSmallHeight: 120 };
function ticket(value: string, variant: boolean) {
  const url = new URL(value, 'https://example.test');
  expect(url.pathname).toBe(ref);
  const fields = url.searchParams;
  const expires = fields.get('expires');
  expect(Number(expires)).toBeGreaterThan(Math.floor(Date.now() / 1000));
  const transform = variant ? '\nvariant=mid&width=160&height=120' : '';
  const signed = createHmac('sha256', appKey).update(`GET\n${ref}${transform}\n${expires}`).digest('base64url');
  expect(fields.get('signature')).toBe(signed);
  if (variant) {
    expect(fields.get('variant')).toBe('mid');
    expect(fields.get('width')).toBe('160');
    expect(fields.get('height')).toBe('120');
  } else expect(fields.get('variant')).toBeNull();
}

describe('default seckill admitted small image rendering', () => {
  it('only signs original ownership-admitted references when PHP thumbnail config is falsey', async () => {
    const [empty, external, plain] = await renderSeckillDefaultSmallImages(appKey,
      [{ reference: '' }, { reference: 'https://cdn.example/x.jpg' }, { reference: ref }],
      { imageThumbStatus: '0' });
    expect(empty).toBe('');
    expect(external).toBe('https://cdn.example/x.jpg');
    ticket(plain, false);
  });

  it('keeps the no-image branch without inventing a missing config', async () => {
    expect(await renderSeckillDefaultSmallImages(undefined, [])).toEqual([]);
    expect(await renderSeckillDefaultSmallImages(undefined, [{ reference: '' }])).toEqual(['']);
    await expect(renderSeckillDefaultSmallImages(appKey, [{ reference: ref }])).rejects.toThrow();
  });

  it('uses real existing signed dimensions only for admitted R2 target, skips source question-mark and admitted unchanged legacy provider outcomes', async () => {
    const entries: SeckillDefaultThumbnailEntry[] = [r2, { reference: ref, sourceHasQuestion: true },
      { reference: 'https://cdn.example/external.jpg?x=1', sourceHasQuestion: true },
      { reference: 'https://cdn.example/fallback.jpg', sourceHasQuestion: false, provider: 'legacy-unchanged' },
      { reference: '' }];
    const result = await renderSeckillDefaultSmallImages(appKey, entries, config);
    ticket(result[0], true);
    // The original source contained a question-mark even though its prior R2
    // credential was stripping during admission. Do NOT transform it.
    ticket(result[1], false);
    expect(result.slice(2)).toEqual(['https://cdn.example/external.jpg?x=1', 'https://cdn.example/fallback.jpg', '']);
  });

  it('returns normal fresh signature if an admitted no-watermark R2 source has no configured small dimensions', async () => {
    const [plain] = await renderSeckillDefaultSmallImages(appKey, [r2], { ...config, thumbSmallWidth: '0' });
    ticket(plain, false);
  });

  it('never signs noncanonical or unsafe media inputs as though they were already admitted', async () => {
    for (const reference of [
      'javascript:alert(1)', '//other.example/x.jpg', 'http://cdn.example/x.jpg', '/api/assets/100?old=secret',
      '/api/assets/999999999999999999999', 'https://user:secret@cdn.example/x.jpg',
    ]) {
      await expect(renderSeckillDefaultSmallImages(appKey, [{ reference }], { imageThumbStatus: false })).rejects.toThrow();
    }
  });

  it('does not substitute original URI when an enabled provider is unknown, unsupported, or watermark/dimension observation is missing', async () => {
    for (const input of [
      { reference: ref }, { reference: ref, sourceHasQuestion: false },
      { reference: 'https://cdn.example/x.jpg', sourceHasQuestion: false, provider: 'target-r2' },
      { reference: 'https://cdn.example/x.jpg?x=1', sourceHasQuestion: false, provider: 'legacy-unchanged' },
    ] as const) await expect(renderSeckillDefaultSmallImages(appKey, [input], config)).rejects.toThrow();
    for (const observation of [
      { imageThumbStatus: 1 },
      { ...config, imageWatermarkStatus: 1 },
      { ...config, thumbSmallWidth: 2_049 },
      { ...config, thumbSmallHeight: 1.5 },
      { ...config, thumbSmallWidth: 'unknown' },
    ]) await expect(renderSeckillDefaultSmallImages(appKey, [r2], observation)).rejects.toThrow();
  });
});
