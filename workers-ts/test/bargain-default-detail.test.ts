import { Hono } from 'hono';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bargainDetail } from '../src/controllers/api/v1/UserActivityController';
import { ActivityService } from '../src/services/activity/ActivityService';
import { BargainSkuCatalogService } from '../src/services/activity/BargainSkuCatalogService';
import { BargainHelpViewService } from '../src/services/activity/BargainHelpViewService';
import type { AppVariables, Env } from '../src/env';

// The real controller and service run here. Authentication, DAO storage and
// dedicated SKU/help reads are explicit substitutes; this is no SQL/JWT proof.
function fixture(change: Record<string, unknown> = {}) {
  const row = {
    id: 40, productId: 70, type: 0, relationId: 0, productType: 0,
    title: '公开砍价', storeName: '商品', info: '活动说明', image: '/bargain.png',
    images: '["/bargain.png"]', price: '10.00', minPrice: '2.00', people: 3,
    stock: 7, quota: 6, quotaShow: 8, status: 1, isDel: 0,
    startTime: new Date('2026-12-01T00:00:00Z'),
    cost: 'PRIVATE_COST', customForm: 'PRIVATE_FORM', systemFormId: 91,
    rule: 'PRIVATE_RULE', newPrivateColumn: 'PRIVATE_FUTURE_COLUMN',
    ...change,
  };
  const getById = vi.fn().mockResolvedValue(row);
  const container = { storeBargainDao: { getById } };
  const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
  app.use('*', async (c, next) => {
    c.set('container', container as never);
    c.set('uid', 11);
    await next();
  });
  app.onError((error, c) => c.json({ status: 400, msg: error.message, data: null }));
  app.get('/api/bargain/detail/:id', bargainDetail);
  const request = (suffix = '40') => app.request('/api/bargain/detail/' + suffix, undefined, { APP_KEY: 'owned-test-key' } as Env);
  return { row, getById, request, service: new ActivityService(container as never) };
}

afterEach(() => vi.restoreAllMocks());

describe('default bargain detail public projection', () => {
  it('serves the existing flat display fields while excluding internal and future DAO columns', async () => {
    const f = fixture(), before = structuredClone(f.row);
    const response = await f.request();
    const body = await response.json<{ status: number; data: Record<string, unknown> }>();
    expect(body.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(body.data).toMatchObject({
      id: 40, productId: 70, title: '公开砍价', image: '/bargain.png',
      price: '10.00', minPrice: '2.00', people: 3, stock: 7, quota: 6,
      startTime: '2026-12-01T00:00:00.000Z',
    });
    expect(body.data).not.toHaveProperty('selection_only');
    for (const key of ['cost', 'customForm', 'systemFormId', 'rule', 'newPrivateColumn']) {
      expect(body.data).not.toHaveProperty(key);
    }
    expect(JSON.stringify(body.data)).not.toContain('PRIVATE_');
    expect(f.getById).toHaveBeenCalledExactlyOnceWith(40);
    expect(f.row).toEqual(before);
  });

  it.each([{ status: 0 }, { status: 2 }, { isDel: 1 }, { isDel: 2 }])(
    'does not disclose a disabled or deleted activity %j', async change => {
      const f = fixture(change), response = await f.request();
      expect(await response.json()).toEqual({ status: 400, msg: '砍价商品不存在', data: null });
      expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    },
  );

  it('uses the same missing-item error without returning any data', async () => {
    const f = fixture(); f.getById.mockResolvedValueOnce(null);
    const response = await f.request();
    expect(await response.json()).toEqual({ status: 400, msg: '砍价商品不存在', data: null });
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  });

  it.each([0, -1, 1.5, NaN, Infinity, 2147483648])(
    'rejects invalid numeric activity ID %s before a DAO read', async id => {
      const f = fixture();
      await expect(f.service.bargainDetail(id)).rejects.toThrow('砍价活动ID无效');
      expect(f.getById).not.toHaveBeenCalled();
    },
  );

  it('retains the explicit SKU view and its principal-scoped arguments', async () => {
    const f = fixture();
    const read = vi.spyOn(BargainSkuCatalogService.prototype, 'read').mockResolvedValue({ selection_only: true } as never);
    const response = await f.request('40?view=skus&bargain_user_id=80');
    expect(await response.json()).toMatchObject({ status: 200, data: { selection_only: true } });
    expect(read).toHaveBeenCalledExactlyOnceWith(11, '40', '80');
    expect(f.getById).not.toHaveBeenCalled();
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  });

  it('retains the explicit invitation view without falling back to public detail', async () => {
    const f = fixture();
    const read = vi.spyOn(BargainHelpViewService.prototype, 'read').mockResolvedValue({ invitation_only: true } as never);
    const response = await f.request('40?view=help&bargain_user_id=80');
    expect(await response.json()).toMatchObject({ status: 200, data: { invitation_only: true } });
    expect(read).toHaveBeenCalledExactlyOnceWith(11, '40', '80', undefined);
    expect(f.getById).not.toHaveBeenCalled();
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  });

  it('rejects an invalid view with no default DAO read and a non-cacheable error', async () => {
    const f = fixture(), response = await f.request('40?view=other');
    expect(await response.json()).toMatchObject({ status: 400, data: null });
    expect(f.getById).not.toHaveBeenCalled();
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  });
});
