import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Hono } from 'hono';
import { expect, it, vi } from 'vitest';
import type { AppVariables, Env } from '@/env';
import { errorHandler } from '@/middleware/error';
import { adminapiRoutes } from '@/routes/adminapi';
import { ApiErrorCode } from '@/utils/errors';

const ledger = JSON.parse(readFileSync(resolve(import.meta.dirname, '../audit/legacy-api-continuation-20261211.json'), 'utf8')) as {
  surfaces: { admin: { addedExecutable: Record<string, string> } };
};
const targets = new Map([
  ['/adminapi/order/express/temp', '?com=SF'],
  ['/adminapi/user/member_card/set_status', '?card_batch_id=1&card_id=1&status=1'],
  ['/adminapi/user/member_batch/set_value/:id', '?field=status&value=1'],
  ['/adminapi/user/member_ship/set_ship_status', '?id=1&is_del=0'],
]);
const increment = JSON.parse(readFileSync(resolve(import.meta.dirname, 'fixtures/admin-d336-integration-20261214.json'), 'utf8')) as {
  report: { insertions: { route: { method: string; path: string; handler: string } }[] };
};
const additions = Object.entries({ ...ledger.surfaces.admin.addedExecutable,
  'GET /adminapi/setting/order_data/create': 'AdminOrderImages.createForm',
  'GET /adminapi/setting/order_data/:id/edit': 'AdminOrderImages.editForm',
  'POST /adminapi/setting/order_data': 'AdminOrderImages.create',
  'PUT /adminapi/setting/order_data/:id': 'AdminOrderImages.update',
  'PUT /adminapi/setting/order_data/set_status/:id/:status': 'AdminOrderImages.status',
  'DELETE /adminapi/setting/order_data/:id': 'AdminOrderImages.remove',
  ...Object.fromEntries(['order', 'poster', 'seckill', 'usermenu'].flatMap(name => ['', '/header'].map(suffix =>
    [`GET /adminapi/setting/${name}_data${suffix}`, `AdminGroupHistory.${name}`]))),
  'GET /adminapi/work/group_chat/statistics': 'AdminWorkHistory.statistics',
  'GET /adminapi/export/storeProductCardTemplate': 'AdminLegacyProductExport.storeProductCardTemplate',
  ...Object.fromEntries(increment.report.insertions.map(({ route }) => [`${route.method} /adminapi${route.path}`, route.handler])),
  'GET /adminapi/order/express/temp': 'AdminLegacyWaybill.templates',
  'GET /adminapi/order/expr/temp': 'AdminLegacyWaybill.expr',
  'GET /adminapi/supplier/order/express/temp': 'AdminLegacyWaybill.supplierTemplates',
  'GET /adminapi/supplier/order/expr/temp': 'AdminLegacyWaybill.supplierExpr',
});
const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
app.onError(errorHandler);
app.route('/adminapi', adminapiRoutes);
const adminAuth = adminapiRoutes.routes.find(route => route.method === 'GET' && route.path === '/order/list')!.handler;

it('binds each recorded operation to the shared authentication middleware followed by a callable handler', () => {
  expect(typeof adminAuth).toBe('function');
  expect(additions).toHaveLength(402);
  for (const [key, name] of additions) {
    const [method, path] = key.split(' ');
    const handlers = adminapiRoutes.routes.filter(route => route.method === method && '/adminapi' + route.path === path)
      .map(route => route.handler);
    expect(handlers.length, key).toBeGreaterThanOrEqual(2);
    expect(handlers.filter(handler => handler === adminAuth), key).toHaveLength(1);
    expect(handlers.at(-2), key).toBe(adminAuth);
    for (const handler of handlers) expect(typeof handler, key + ' ' + name).toBe('function');
    expect(handlers.at(-1), key).not.toBe(adminAuth);
  }
});

it('rejects each live request without an Admin token before opening any business or network session', async () => {
  const network = vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No network'));
  try {
    for (const [key] of additions) {
      const [method, template] = key.split(' ');
      const path = template.replace(/:\w+/gu, param => {
        if (template === '/adminapi/export/batchOrderDelivery/:id/:queueType/:cacheType') {
          if (param === ':queueType') return '7';
          if (param === ':cacheType') return '3';
        }
        if (param === ':type' && template === '/adminapi/setting/notification/set_status/:type/:status/:id') return 'is_system';
        if (param === ':type' && template === '/adminapi/setting/config/edit_new_build/:type') return 'city_deliver';
        if (param === ':type' && template === '/adminapi/marketing/promotions/save/:type/:id') return '3';
        if (param === ':type' && template === '/adminapi/setting/config/user/:type') return 'register';
        if (param === ':type' && template.includes('/diy/')) return 'color_change';
        return '1';
      });
      const response = await app.request(path + (targets.get(template) ?? ''), { method }, {} as Env);
      const body = await response.json() as { status: number; data: unknown };
      expect(body.status, key + ' ' + JSON.stringify(body)).toBe(ApiErrorCode.ERR_LOGIN);
      expect(body.data, key).toBeNull();
    }
    expect(network).not.toHaveBeenCalled();
  } finally { network.mockRestore(); }
});
