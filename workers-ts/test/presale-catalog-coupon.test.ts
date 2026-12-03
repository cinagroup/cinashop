import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { Hono } from 'hono';
import type { Env, AppVariables } from '@/env';
import { v1Routes } from '@/routes/v1';
import * as cache from '@/utils/cache';
import { PublicCatalogService } from '@/services/product/PublicCatalogService';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DbClient } from '@/lib/di';
import { readPresaleCatalogCoupons } from '@/services/activity/PresaleCatalogCoupons';

describe('presale coupon page projection', () => {
  afterEach(() => { vi.restoreAllMocks(); });
  it('keeps invalid bearer reads anonymous without deleting a token bucket', async () => {
    const clear = vi.spyOn(cache, 'clearToken').mockResolvedValue(true);
    const presale = vi.spyOn(PublicCatalogService.prototype, 'presale').mockResolvedValue({ list: [], count: 0 });
    const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
    app.route('/api', v1Routes);
    const res = await app.request('/api/presale/list?uid=77', { headers: { Authorization: 'malformed' } },
      { APP_KEY: 'test-readonly-presale' } as Env);
    expect(await res.json()).toMatchObject({ status: 200, data: { list: [], count: 0 } });
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(presale).toHaveBeenCalledWith(0, 0, undefined, undefined);
    expect(clear).not.toHaveBeenCalled();
  });
  const stamp = 1796322600;
  it('skips an empty product page and returns the preview keyed by the visible product', async () => {
    const preview = { id: 112, type: 1, coupon_type: 2, coupon_title: '品牌礼券', coupon_price: '8.50',
      use_min_price: '18.00', used: null };
    const execute = vi.fn(async (_: SQL) => [{ product_id: 42, ...preview }]);
    const db = { execute } as unknown as DbClient;
    expect(await readPresaleCatalogCoupons(db, [], 0, stamp)).toEqual(new Map());
    expect(execute).not.toHaveBeenCalled();
    expect(await readPresaleCatalogCoupons(db, [12, 42], 0, stamp)).toEqual(new Map([[42, preview]]));
    expect(execute).toHaveBeenCalledTimes(1);
    const { sql, params } = new PgDialect().sqlToQuery(execute.mock.calls[0][0]);
    expect(params).toEqual([12, 42, stamp, stamp, stamp]);
    expect(sql).not.toContain('store_coupon_user');
    expect(sql).toContain('ORDER BY i.coupon_price DESC, i.sort DESC, i.id DESC LIMIT 1');
  });
  it('binds the member only to the selected issue wallet read and returns the scoped used fields', async () => {
    const used = { id: 51, uid: 90, cid: 88, status: '已使用', start_time: 8, end_time: 14, use_time: 9, is_fail: 0 };
    const execute = vi.fn(async (_: SQL) => [{ product_id: 17, id: 88, used }]);
    expect((await readPresaleCatalogCoupons({ execute } as unknown as DbClient, [17], 90, stamp)).get(17)?.used).toEqual(used);
    const { sql, params } = new PgDialect().sqlToQuery(execute.mock.calls[0][0]);
    expect(sql).toMatch(/w\.uid = \$\d+ AND w\.issue_coupon_id = issue\.id/);
    expect(params).toEqual([17, 90, stamp, stamp, stamp]);
  });
});
