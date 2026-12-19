import { eq, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { createContainerFromDb } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { orderWaybillJob, storeOrder, storeOrderStatus, systemAdmin, systemMenus, systemRole, systemSupplier } from '@/models/schema';
import { supplierapiRoutes } from '@/routes/supplierapi';
import { requiredSupplierPermissions, SupplierPermissionService } from '@/services/supplier/SupplierPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken, md5 } from '@/utils/jwt';
import { financeMemoryPostgres } from './helpers/financePostgres';
import { issuedFixture, labelResult, labelSnapshot, labelTables } from './helpers/issuedWaybillFixture';

const app = new Hono<AppHonoEnv>();
const env = { APP_KEY: crypto.randomUUID(), UPSTASH_REDIS_URL: '', UPSTASH_REDIS_TOKEN: '' } as Env;
const base = '/supplierapi/order/order_dump/';
const grants = ['supplier.order.view','supplier.config.view','supplier.waybill.manage'];
const tokens = new Map<number,string>();
let f: Awaited<ReturnType<typeof financeMemoryPostgres>>, reads = 0;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No provider requests'));
  f = await financeMemoryPostgres([...labelTables,systemRole,systemAdmin,systemMenus,systemSupplier], { namespace: 'public' });
  expect(f.isMemory).toBe(true);
  const container = createContainerFromDb(new Proxy(f.db, {
    get(target,name,receiver) {
      if (name !== 'transaction') return Reflect.get(target,name,receiver);
      return (read: Parameters<typeof f.db.transaction>[0]) => f.db.transaction(async tx => {
        const result = await read(tx);
        const [row] = await tx.execute(sql`select current_setting('transaction_isolation') as mode, current_setting('transaction_read_only') as ro`);
        expect(row).toMatchObject({ mode: 'repeatable read', ro: 'on' });
        reads++;
        return result;
      });
    },
  }));
  app.use('*',async(c,next) => { c.set('container',container); await next(); });
  app.onError(errorHandler);
  app.route('/supplierapi',supplierapiRoutes);
  await f.db.insert(systemSupplier).values([7,8].map(id => ({ id, adminId: id * 10 + 1, supplierName: 'PRIVATE' + id })));
  await f.db.insert(systemMenus).values({ id: 208, type: 4, access: 1, authType: 2, apiUrl: 'order/order_dump/<order_id>', methods: 'GET|HEAD' });
  const roles = [grants.join(','), ...grants.map(k => grants.filter(g => g !== k).join(',')), '208', grants.join(',')];
  await f.db.insert(systemRole).values(roles.map((rules,i) => ({ id: 72 + i, type: 4, rules, relationId: i === 5 ? 8 : 7 })));
  const admins = [71,72,73,74,75,76,77,81];
  await f.db.insert(systemAdmin).values(admins.map(id => ({ id, adminType: 4, relationId: id === 81 ? 8 : 7, level: 1,
    roles: String(id), account: 'synthetic-' + id })));
  for (const id of admins) tokens.set(id, (await createToken(id, 'supplier', md5(''), env.APP_KEY)).token);
  tokens.set(1, (await createToken(72,'admin',md5(''),env.APP_KEY)).token);
},30000);
beforeEach(async () => {
  await issuedFixture(f.db);
  await f.db.update(systemRole).set({ rules: grants.join(',') }).where(eq(systemRole.id,72));
  reads = 0;
});
afterEach(() => { expect(fetch).not.toHaveBeenCalled(); });
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });

async function call(value: string, who = 72, extra?: Record<string,string>, method = 'GET') {
  const headers = new Headers(extra);
  if (who) headers.set('Authorization', 'Bearer ' + tokens.get(who));
  const res = await app.request(base + value,{ headers, method },env);
  expect(res.headers.get('cache-control')).toContain('private, no-store');
  expect(res.headers.get('referrer-policy')).toBe('no-referrer');
  if (method === 'HEAD') {
    expect(await res.text()).toBe('');
    return null;
  }
  const body = await res.json<{ status: number; msg: string; data: unknown }>();
  if (body.status !== 200) expect(body.data).toBeNull();
  expect(JSON.stringify(body)).not.toMatch(/PRIVATE|sender|from_tel|supplier_id|tracking_number|request_key|SELECT |order_waybill_job/iu);
  return body;
}
it('does not promote numeric menus, partial grants, unrelated roles or platform tokens', async () => {
  for (const verb of ['GET','HEAD']) expect(requiredSupplierPermissions(verb,base + 'WX21')).toEqual(grants);
  expect(requiredSupplierPermissions('POST',base + '21')).toBeNull();
  const keys = await new SupplierPermissionService(f.db).permissionsFor({ id: 76, roles: '76', isPrimary: false },7);
  expect([...keys]).toEqual(['supplier.order.view']);
  for (const id of [73,74,75,76,77]) expect((await call('21',id))?.status,String(id)).toBe(ApiErrorCode.ERR_AUTH);
  expect((await call('21',0))?.status).toBe(ApiErrorCode.ERR_LOGIN);
  expect((await call('21',1))?.status).toBe(ApiErrorCode.ERR_BANNED);
  expect(reads).toBe(0);
});
it('returns only the selected supplier label, including split and platform-allocated parcels in read-only snapshots', async () => {
  const before = await labelSnapshot(f.db);
  for (const id of [12,21,41]) {
    expect((await call('WX' + id))?.data).toEqual(labelResult(id));
    expect((await call(String(id),71))?.data).toEqual(labelResult(id));
  }
  expect((await call('WX22',81))?.data).toEqual(labelResult(22));
  await call('21',72,undefined,'HEAD');
  expect(reads).toBe(8);
  for (const id of [11,20,22,30,31,40]) expect((await call(String(id)))?.status).toBe(404);
  expect((await call('21',81))?.status).toBe(404);
  expect(await labelSnapshot(f.db)).toEqual(before);
});
it('refuses parameter smuggling, stale issuance, a changed source order and revocation', async () => {
  expect((await call('21?supplier_id=7'))?.status).toBe(400);
  expect((await call('21',72,{ 'x-supplier-id': '7' }))?.status).toBe(400);
  await f.db.update(orderWaybillJob).set({ supplierId: 8 }).where(eq(orderWaybillJob.id,121));
  expect((await call('21'))?.status).toBe(404);
  await f.db.update(storeOrder).set({ isSystemDel: 1 }).where(eq(storeOrder.id,40));
  expect((await call('WX41'))?.status).toBe(404);
  await f.db.update(systemRole).set({ rules: 'supplier.order.view' }).where(eq(systemRole.id,72));
  expect((await call('12'))?.status).toBe(ApiErrorCode.ERR_AUTH);
});

it('binds a later split to the remaining source and its original supplier', async () => {
  await f.db.insert(storeOrder).values({ id: 42, orderId: 'WX42', uid: 51, paid: 1, pid: 40, supplierId: 7, totalNum: 1 });
  const cartSelection = JSON.stringify([{ cartId: 'intermediate', cartNum: 1 }]);
  await f.db.update(orderWaybillJob).set({ orderId: 42, orderNo: 'WX42', cartSelection }).where(eq(orderWaybillJob.id,141));
  expect((await call('41'))?.data).toEqual(labelResult(41));
  await f.db.update(orderWaybillJob).set({ cartSelection: JSON.stringify([{ cartId: 'intermediate', cartNum: 2 }]) })
    .where(eq(orderWaybillJob.id,141));
  expect((await call('41'))?.status).toBe(404);
  await f.db.update(orderWaybillJob).set({ cartSelection }).where(eq(orderWaybillJob.id,141));
  await f.db.update(storeOrderStatus).set({ changeMessage: JSON.stringify({ v: 1, account: 141,
    request: 'd'.repeat(64), split: true, order_id: 41, remaining_order_id: 43 }) }).where(eq(storeOrderStatus.oid,40));
  expect((await call('41'))?.status).toBe(404);
});
