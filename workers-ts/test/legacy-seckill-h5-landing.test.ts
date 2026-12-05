import { describe, expect, it } from 'vitest';
import { onRequest as dedicated } from '../../view/uniapp-ts/functions/pages/activity/goods_seckill_details/index/index';
import { onRequest as generic } from '../../view/uniapp-ts/functions/pages/activity/goods_details/index/index';

const root = 'https://storefront.example';
const dedicatedPath = '/pages/activity/goods_seckill_details/index';
const genericPath = '/pages/activity/goods_details/index';
const fallback = () => new Response('existing non-seckill route', { status: 200 });

describe('legacy seckill H5 QR paths through actual Pages Functions handlers', () => {
  it('redirects the old website QR path to the registered Uni hash route without external navigation', async () => {
    const response = dedicated({ request: new Request(`${root}${dedicatedPath}?id=20&spid=11&time=08%3A00&status=2`) });
    expect(response.status).toBe(302);
    expect(response.headers.get('Location')).toBe('/#/pages/activity/seckillDetail?id=20&spid=11&time=08%3A00&status=2');
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(response.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(await response.text()).toBe('');
  });

  it('handles the distinct official-account news path and preserves only this activity type', async () => {
    const hit = await generic({ request: new Request(`${root}${genericPath}?type=1&id=20&spid=0&time=0&status=0`), next: fallback });
    expect(hit.status).toBe(302);
    expect(hit.headers.get('Location')).toBe('/#/pages/activity/seckillDetail?id=20&time=0&status=0');
    const other = await generic({ request: new Request(`${root}${genericPath}?type=3&id=20`), next: fallback });
    expect(await other.text()).toBe('existing non-seckill route');
    expect(other.headers.get('Location')).toBeNull();
    const largeOther = await generic({ request: new Request(`${root}${genericPath}?type=3&id=20&other=${'x'.repeat(2100)}`), next: fallback });
    expect(await largeOther.text()).toBe('existing non-seckill route');
  });

  it('keeps display text as bounded encoded parameters, not URL or identity control', () => {
    const response = dedicated({ request: new Request(`${root}${dedicatedPath}/?id=20&time=${encodeURIComponent('上午 + 08:00')}&status=02&time_id=5`) });
    expect(response.status).toBe(302);
    expect(response.headers.get('Location')).toBe('/#/pages/activity/seckillDetail?id=20&time=%E4%B8%8A%E5%8D%88%20%2B%2008%3A00&status=02&time_id=5');
  });

  it.each(['id=0', 'id=020', 'id=2147483648', 'id=20&id=21', 'id=20&%69d=21', 'id=20&spid=01',
    'id=20&time=%', 'id=20&time=%00', 'id=20&status=%ED%A0%80', 'id=20&other=1', 'id=20&type=1'])(
    'rejects ambiguous or malformed old links: %s', search => {
      const response = dedicated({ request: new Request(`${root}${dedicatedPath}?${search}`) });
      expect(response.status).toBe(400); expect(response.headers.get('Location')).toBeNull();
    },
  );

  it('rejects duplicate type1 selectors and non-read HTTP methods without invoking the unchanged fallback', async () => {
    let calls = 0;
    const next = () => { calls++; return fallback(); };
    const ambiguous = await generic({ request: new Request(`${root}${genericPath}?type=1&type=3&id=20`), next });
    expect(ambiguous.status).toBe(400);
    const post = await generic({ request: new Request(`${root}${genericPath}?type=1&id=20`, { method: 'POST' }), next });
    expect(post.status).toBe(405); expect(post.headers.get('Allow')).toBe('GET, HEAD');
    expect(calls).toBe(0);
    const head = dedicated({ request: new Request(`${root}${dedicatedPath}?id=20`, { method: 'HEAD' }) });
    expect(head.status).toBe(302);
  });
});
