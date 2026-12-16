import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Env } from '@/env';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { createContainerFromDb } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { deliveryService, systemAdmin, systemMenus, systemRole, systemSupplier } from '@/models/schema';
import { supplierapiRoutes } from '@/routes/supplierapi';
import { SupplierPermissionService, requiredSupplierPermissions } from '@/services/supplier/SupplierPermissionService';
import { createToken, md5 } from '@/utils/jwt';
import { financeMemoryPostgres } from './helpers/financePostgres';

const app = new Hono<AppHonoEnv>();
const env = { APP_KEY: crypto.randomUUID(), UPSTASH_REDIS_URL: '', UPSTASH_REDIS_TOKEN: '' } as Env;
const path = '/supplierapi/order/delivery/list';
let f: Awaited<ReturnType<typeof financeMemoryPostgres>>;
const tokens = new Map<number, string>();
const own = { type: 2, relationId: 7, uid: 102, nickname: '配送乙', phone: '000002', avatar: 'private' };

beforeAll(async () => {
  f = await financeMemoryPostgres([systemAdmin, systemRole, systemMenus, systemSupplier, deliveryService], { namespace: 'public' });
  await f.db.insert(systemSupplier).values([{ id: 7, adminId: 71 }, { id: 8, adminId: 81 }]);
  await f.db.insert(systemRole).values(['supplier.order.manage', 'supplier.order.view'].map((rules, i) =>
    ({ id: 72 + i, type: 4, relationId: 7, rules })));
  for (const id of [71, 72, 73, 81]) {
    await f.db.insert(systemAdmin).values({ id, account: 'fixture-' + id, adminType: 4, roles: String(id), level: 1,
      relationId: id === 81 ? 8 : 7 });
    tokens.set(id, (await createToken(id, 'supplier', md5(''), env.APP_KEY)).token);
  }
  tokens.set(1, (await createToken(71, 'admin', md5(''), env.APP_KEY)).token);
  await f.db.insert(deliveryService).values([
    { ...own, id: 1, uid: 101, nickname: '配送甲', phone: '000001' }, { ...own, id: 2 },
    { ...own, id: 3, relationId: 8, uid: 103, nickname: '另一店', phone: '000003' },
    { ...own, id: 4, type: 1 }, { ...own, id: 5, type: 0 }, { ...own, id: 6, isDel: 1 },
    { ...own, id: 7, status: 0 }, { ...own, id: 8, uid: 0 },
  ]);
  const container = createContainerFromDb(f.db);
  app.use('*', async (c, next) => { c.set('container', container); await next(); });
  app.onError(errorHandler);
  app.route('/supplierapi', supplierapiRoutes);
}, 30000);
afterAll(async () => { await f?.close(); });

async function get(id: number, query = '', extra = {}) {
  const headers = new Headers(extra);
  if (id) headers.set('Authorization', 'Bearer ' + tokens.get(id));
  const res = await app.request(path + query, { headers }, env);
  expect(res.headers.get('cache-control')).toContain('private, no-store');
  expect(res.headers.get('referrer-policy')).toBe('no-referrer');
  return res.json<{ status: number; data: unknown }>();
}

it('scopes count and rows before pagination, returning only dispatch selector fields', async () => {
  const list = [{ id: 2, uid: 102, wx_name: '配送乙', phone: '000002' }, { id: 1, uid: 101, wx_name: '配送甲', phone: '000001' }];
  expect((await get(71)).data).toEqual({ count: 2, list });
  expect((await get(72, '?page=2&limit=1')).data).toEqual({ count: 2, list: list.slice(1) });
  expect((await get(72, '?page=3&limit=1')).data).toEqual({ count: 2, list: [] });
  expect((await get(81)).data).toEqual({ count: 1, list: [{ id: 3, uid: 103, wx_name: '另一店', phone: '000003' }] });
});

it('rejects tenant selectors, malformed pagination and declared bodies', async () => {
  for (const query of ['?supplier_id=8', '?relation_id=8', '?uid=103', '?page=01', '?limit=0', '?limit=101',
    '?page=102&limit=100', '?limit=1&limit=1']) expect(await get(71, query)).toMatchObject({ status: 400, data: null });
  expect(await get(71, '', { 'X-Supplier-Id': '8' })).toMatchObject({ status: 400, data: null });
  expect(await get(71, '', { 'Content-Length': '1' })).toMatchObject({ status: 400, data: null });
});

it('does not expose phone numbers to anonymous, platform, view-only or revoked accounts', async () => {
  for (const id of [0, 1, 73]) expect((await get(id)).data).toBeNull();
  await f.db.update(systemRole).set({ rules: 'supplier.order.view' }).where(eq(systemRole.id, 72));
  try { expect((await get(72)).data).toBeNull(); }
  finally { await f.db.update(systemRole).set({ rules: 'supplier.order.manage' }).where(eq(systemRole.id, 72)); }
});

it('never turns existing numeric order reader menus into fulfillment managers', async () => {
  expect(requiredSupplierPermissions('POST', path)).toBeNull();
  expect(requiredSupplierPermissions('HEAD', path)).toEqual(['supplier.order.view', 'supplier.order.manage']);
  await f.db.insert(systemMenus).values([path, '/supplierapi/order/expr/temp'].map((apiUrl, i) => ({
    id: 400 + i, type: 4, authType: 2, access: 1, apiUrl, methods: 'GET|HEAD',
  })));
  expect(await new SupplierPermissionService(f.db).resolveManyRulePermissionKeys(['400', '401']))
    .toEqual([['supplier.order.view'], ['supplier.order.view']]);
});
