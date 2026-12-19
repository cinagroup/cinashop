import { eq, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { createContainerFromDb } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { storeOrder as order, storeOrderCartInfo as line, supplierFlowingWater as flow, supplierTransactions as trade,
  systemAdmin, systemMenus, systemRole, systemSupplier, user } from '@/models/schema';
import { supplierapiRoutes } from '@/routes/supplierapi';
import { recordSupplierPayment } from '@/services/supplier/SupplierFinanceService';
import { assertSupplierDelegablePermissions, normalizeSupplierRoleRules, requiredSupplierPermissions,
  SupplierPermissionService } from '@/services/supplier/SupplierPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken, md5 } from '@/utils/jwt';
import { financeMemoryPostgres } from './helpers/financePostgres';

const detail = '/supplierapi/user/user/', summary = '/supplierapi/user/one_info/';
const grants = ['supplier.customer.view', 'supplier.order.view', 'supplier.finance.view'];
const spread = '/supplierapi/user/spread_list/', referral = 'supplier.referral.view';
const full = grants.join(','), typical = 'supplier.order.manage,supplier.finance.manage';
const app = new Hono<AppHonoEnv>();
const tokens = new Map<number, string>();
const env = { APP_KEY: crypto.randomUUID(), UPSTASH_REDIS_URL: '', UPSTASH_REDIS_TOKEN: '' } as Env;
let f: Awaited<ReturnType<typeof financeMemoryPostgres>>;
let beforeSnapshot: (() => Promise<void>) | undefined, reads = 0;

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No provider traffic'));
  f = await financeMemoryPostgres([systemAdmin, systemMenus, systemRole, systemSupplier, user, order, line, flow, trade],
    { namespace: 'public' });
  expect(f.isMemory).toBe(true);
  // The lightweight fixture creates columns, not the two payment replay indexes.
  await f.exec('CREATE UNIQUE INDEX sfw_order_id_uq ON supplier_flowing_water(order_id);' +
    'CREATE UNIQUE INDEX stx_order_id_uq ON supplier_transactions(order_id)');
  const db = new Proxy(f.db, {
    get(target, key, receiver) {
      if (key !== 'transaction') return Reflect.get(target, key, receiver);
      return async (read: Parameters<typeof f.db.transaction>[0]) => {
        await beforeSnapshot?.();
        return f.db.transaction(async tx => {
          const result = await read(tx);
          const [proof] = await tx.execute(sql`SELECT current_setting('transaction_read_only') AS ro,
            current_setting('transaction_isolation') AS mode`);
          expect(proof).toEqual({ ro: 'on', mode: 'repeatable read' });
          reads++;
          return result;
        });
      };
    },
  });
  const container = createContainerFromDb(db);
  app.use('*', async (c, next) => { c.set('container', container); await next(); });
  app.onError(errorHandler); app.route('/supplierapi', supplierapiRoutes);
  await f.db.insert(systemSupplier).values([{ id: 7, adminId: 71 }, { id: 8, adminId: 81 }]);
  await f.db.insert(systemMenus).values([detail + ':id', summary + '6', 'user/user/<id>'].map((apiUrl, i) =>
    ({ id: i + 101, type: 4, authType: 2, access: 1, apiUrl, methods: 'GET', uniqueAuth: grants[0] })));
  const rules = [full, typical, grants[0], grants.slice(0, 2).join(','), [grants[0], grants[2]].join(','),
    '101,102,103,' + typical, full, grants[0] + ',' + typical];
  await f.db.insert(systemRole).values(rules.map((rules, i) => ({ id: i + 72, type: 4, relationId: i === 6 ? 8 : 7, rules })));
  const actors = [71, 72, 73, 74, 75, 76, 77, 78, 79, 81];
  await f.db.insert(systemAdmin).values(actors.map(id => ({ id, adminType: 4, relationId: id === 81 ? 8 : 7,
    roles: String(id), level: 1, account: 'synthetic-' + id })));
  for (const id of actors) tokens.set(id, (await createToken(id, 'supplier', md5(''), env.APP_KEY)).token);
  tokens.set(1, (await createToken(72, 'admin', md5(''), env.APP_KEY)).token);
  tokens.set(2, (await createToken(72, 'supplier', md5('old'), env.APP_KEY)).token);
}, 30000);
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });
afterEach(() => { beforeSnapshot = undefined; expect(fetch).not.toHaveBeenCalled(); });

async function seed(id: number, uid: number, supplierId: number, amount: string, payTime: number, pid = 0) {
  const [row] = await f.db.insert(order).values({ id, uid, supplierId, pid, orderId: 'wx' + id, unique: 'nonce' + id,
    paid: 1, totalNum: 2, payPrice: amount, totalPrice: amount, payTime, payType: 'yue', supplierAllocationStatus: 2,
    userAddress: 'PRIVATE address', userPhone: '13900000000', realName: 'PRIVATE recipient' }).returning();
  if (pid < 0) return;
  await f.db.insert(line).values({ oid: id, uid, cartId: String(id), type: 2, relationId: supplierId, productId: 500 + id,
    cartNum: 2, settlePrice: '0.05', cartInfo: JSON.stringify({ uid, product: { id: 500 + id, relationId: supplierId },
      sku: { disk_info: 'PRIVATE material' } }) });
  await recordSupplierPayment(f.db, row, payTime);
}
beforeEach(async () => {
  for (const table of [line, order, flow, trade, user]) await f.db.delete(table);
  await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id, 72));
  await f.db.update(systemAdmin).set({ pwd: '', relationId: 7 }).where(eq(systemAdmin.id, 72));
  await f.db.insert(user).values([6, 7, 8, 9, 1_000_000_001].map(uid => ({ uid, account: 'PRIVATE' + uid,
    realName: 'PRIVATE name', nickname: '小林', phone: String(13000000000 + uid), payCount: 501, spreadUid: 991,
    nowMoney: '999.99', avatar: 'https://private.invalid', pwd: 'PRIVATE pwd' })));
  await seed(10, 6, 0, '23.84', 101, -1);
  await seed(11, 6, 7, '3.14', 101, 10);
  await seed(12, 6, 8, '20.70', 101, 10);
  await seed(13, 6, 7, '5.03', 200);
  await seed(14, 7, 8, '42.99', 209);
  await seed(15, 8, 7, '1.01', 12);
});
async function request(path: string, id = 72, extra?: Record<string, string>, method = 'GET') {
  const headers = new Headers(extra);
  if (id) headers.set('Authorization', 'Bearer ' + tokens.get(id));
  return app.request(path, { headers, method }, env);
}
async function read(path: string, actor = 72, headers?: Record<string, string>) {
  const res = await request(path, actor, headers);
  expect(res.headers.get('cache-control')).toContain('private, no-store');
  expect(res.headers.get('referrer-policy')).toBe('no-referrer');
  const body = await res.json<{ status: number; data: unknown }>();
  expect(JSON.stringify(body)).not.toMatch(/PRIVATE|account|address|avatar|is_promoter|spread_uid|phone|disk_info|999\.99|supplier_id|wx1\d|1300000|1390000/i);
  if (body.status !== 200) expect(body.data).toBeNull();
  return body;
}
const state = async () => ({
  users: await f.db.select().from(user).orderBy(user.uid),
  orders: await f.db.select().from(order).orderBy(order.id),
  lines: await f.db.select().from(line).orderBy(line.id),
  flows: await f.db.select().from(flow).orderBy(flow.id),
  transactions: await f.db.select().from(trade).orderBy(trade.id),
});

it('matches the paired supplier payment receipts, hides siblings and ignores global account totals', async () => {
  const before = await state(), start = reads;
  const basic = { uid: 6, nickname: '小林', pay_count: 2 };
  expect((await read(summary + '6')).data).toStrictEqual(basic);
  for (const actor of [71, 72, 79]) expect((await read(detail + '6', actor)).data).toStrictEqual({ ...basic,
    first_pay_time: 101, last_pay_time: 200, order_count: 2, paid_amount: '8.17' });
  expect((await read(detail + '6', 81)).data).toStrictEqual({ ...basic, pay_count: 1,
    first_pay_time: 101, last_pay_time: 101, order_count: 1, paid_amount: '20.70' });
  expect(reads - start).toBe(5);
  expect(await state()).toEqual(before);
  expect((await read(summary + '7')).status).toBe(404);
  expect((await read(summary + '7', 81)).status).toBe(200);
  for (const id of [9, 999]) expect((await read(detail + id)).status).toBe(404);
});

it('uses explicit, non-delegable-beyond-self grants and never upgrades historical numeric menus', async () => {
  const service = new SupplierPermissionService(f.db);
  expect(service.permissionTree().find(row => row.key === 'customer')?.children).toEqual([{ key: grants[0], label: '查看' }]);
  expect(normalizeSupplierRoleRules(grants).split(',').sort()).toEqual([...grants].sort());
  expect(() => assertSupplierDelegablePermissions(new Set(grants.slice(1)), grants)).toThrow();
  expect(await service.resolveManyRulePermissionKeys(['101', '102', '103'])).toEqual([[], [], []]);
  for (const prefix of [detail, summary]) {
    for (const suffix of [':id', '6']) {
      for (const method of ['GET', 'HEAD']) expect(requiredSupplierPermissions(method, prefix + suffix)).toEqual(grants);
      for (const method of ['POST', 'PUT', 'DELETE']) expect(requiredSupplierPermissions(method, prefix + suffix)).toBeNull();
    }
    for (const [actor, status] of [[0, ApiErrorCode.ERR_LOGIN], [1, ApiErrorCode.ERR_BANNED], [2, ApiErrorCode.ERR_EXPIRED],
      ...[73, 74, 75, 76, 77, 78].map(id => [id, ApiErrorCode.ERR_AUTH])])
      expect((await read(prefix + '6', actor)).status, String(actor)).toBe(status);
    const head = await request(prefix + '6', 72, undefined, 'HEAD');
    expect(head.headers.get('cache-control')).toContain('no-store');
    expect(await head.text()).toBe('');
  }
  expect(requiredSupplierPermissions('GET', '/supplierapi/user/visit_list/6')).toBeNull();
  expect(requiredSupplierPermissions('GET', spread + '6')).toEqual([...grants, referral]);
  expect(requiredSupplierPermissions('HEAD', spread + ':id')).toEqual([...grants, referral]);
  for (const method of ['POST', 'PUT', 'DELETE']) expect(requiredSupplierPermissions(method, spread + '6')).toBeNull();
});

it('rejects unexpected selectors and alternative account or store identifiers', async () => {
  const prior = reads;
  for (const path of [detail, summary]) {
    for (const suffix of ['6?uid=7', '6?supplier_id=8', '6?limit=1', '6?foo=x&foo=x'])
      expect((await read(path + suffix)).status).toBe(400);
    for (const name of ['X-Supplier-Id', 'X-Store-Id', 'X-Uid', 'X-Merchant-Id', 'X-Tenant-Id'])
      expect((await read(path + '6', 71, { [name]: '8' })).status).toBe(400);
    // Hono decodes %36 before the permission check. Require the literal raw path in the controller.
    expect((await read(path + '%36')).status).toBe(400);
    expect((await read(path + '6', 72, { 'content-length': '1' })).status).toBe(400);
    for (const suffix of ['0', '06', '-1', '2147483648'])
      expect((await read(path + suffix)).status, suffix).toBe(ApiErrorCode.ERR_AUTH);
  }
  expect(reads).toBe(prior);
});

it('excludes visitors, disabled and deleted accounts as well as contact or login-derived nicknames', async () => {
  await seed(20, 1_000_000_001, 7, '1.00', 20);
  for (const prefix of [detail, summary]) expect((await read(prefix + '1000000001')).status).toBe(404);
  for (const nickname of ['13900000000', 'PRIVATE8', '  private8 ', 'ＰＲＩＶＡＴＥ８', '名字@联系', '微信号', '138一二三四五六七八']) {
    await f.db.update(user).set({ nickname }).where(eq(user.uid, 8));
    expect((await read(summary + '8')).data).toEqual({ uid: 8, nickname: '', pay_count: 1 });
  }
  for (const patch of [{ isDel: 1 }, { deleteTime: new Date() }, { status: 0 }]) {
    await f.db.update(user).set({ isDel: 0, status: 1, deleteTime: null, ...patch }).where(eq(user.uid, 8));
    for (const prefix of [detail, summary]) expect((await read(prefix + '8')).status).toBe(404);
  }
});

it('will not authorize from a recipient, a mismatched receipt, a deleted payment or a stale allocation', async () => {
  const lost = async () => expect((await read(summary + '8')).status).toBe(404);
  const initial = await state();
  const payment = initial.flows.find(row => row.uid === 8)!;
  const paired = initial.transactions.find(row => row.uid === 8)!;
  const source = initial.orders.find(row => row.id === 15)!;
  for (const patch of [{ supplierId: 8 }, { linkId: 'wx13' }, { isDel: 1 }, { status: -1 }, { payPrice: '19.99' }]) {
    await f.db.update(flow).set(patch).where(eq(flow.id, payment.id));
    await lost();
    await f.db.update(flow).set(payment).where(eq(flow.id, payment.id));
  }
  for (const patch of [{ supplierId: 8 }, { uid: 7 }, { isDel: 1 }, { tradeTime: 121 }, { payPrice: '19.99' }]) {
    await f.db.update(trade).set(patch).where(eq(trade.id, paired.id));
    await lost();
    await f.db.update(trade).set(paired).where(eq(trade.id, paired.id));
  }
  for (const patch of [{ paid: 0 }, { isSystemDel: 1 }, { isDel: 1 }, { pid: 10 }, { pid: -1 }, { uid: 6 },
    { supplierAllocationStatus: 1 }, { supplierId: 8 }, { storeId: 8 }, { merId: 7 }]) {
    await f.db.update(order).set(patch).where(eq(order.id, source.id));
    await lost();
    await f.db.update(order).set(source).where(eq(order.id, source.id));
  }
  expect((await read(summary + '8')).status).toBe(200);
  await f.db.delete(trade).where(eq(trade.id, paired.id));
  await lost();
});

it('counts two local fulfillments of one payment once and never sums the other supplier share', async () => {
  await f.db.update(order).set({ payPrice: '24.85', totalPrice: '24.85', totalNum: 6 }).where(eq(order.id, 10));
  await seed(16, 6, 7, '1.01', 101, 10);
  expect((await read(detail + '6')).data).toStrictEqual({ uid: 6, nickname: '小林', pay_count: 2,
    order_count: 3, first_pay_time: 101, last_pay_time: 200, paid_amount: '9.18' });
});

it('fails closed on inconsistent item ownership, totals and malformed or oversized snapshots', async () => {
  const item = (await state()).lines.find(row => row.oid === 11)!;
  for (const patch of [{ uid: 7 }, { relationId: 8 }, { type: 0 }, { cartNum: 1 }, { cartInfo: '{' },
    { cartInfo: '{"oid":12}' }, { cartInfo: '{"productInfo":{"supplier_id":8}}' },
    { cartInfo: '{"product_id":512}' }, { cartInfo: '{"storeId":7}' }]) {
    await f.db.update(line).set(patch).where(eq(line.id, item.id));
    expect((await read(detail + '6')).status).toBe(404);
    await f.db.update(line).set(item).where(eq(line.id, item.id));
  }
  await f.db.update(line).set({ cartInfo: JSON.stringify({ text: '中'.repeat(22000) }) }).where(eq(line.id, item.id));
  expect((await read(detail + '6')).status).toBe(503);
  await f.db.delete(line).where(eq(line.id, item.id));
  expect((await read(summary + '6')).status).toBe(404);
});

it('rechecks live role membership at the read boundary', async () => {
  beforeSnapshot = async () => { await f.db.update(systemRole).set({ rules: typical }).where(eq(systemRole.id, 72)); };
  expect((await read(summary + '6')).status).toBe(ApiErrorCode.ERR_AUTH);
});

it('detects password rotation between middleware and the read', async () => {
  beforeSnapshot = async () => { await f.db.update(systemAdmin).set({ pwd: 'changed' }).where(eq(systemAdmin.id, 72)); };
  expect((await read(detail + '6')).status).toBe(ApiErrorCode.ERR_EXPIRED);
});

async function referred() {
  await seed(16, 6, 7, '1.01', 101, 10);
  await seed(17, 9, 7, '1.50', 200);
  await f.db.update(user).set({ spreadUid: 8, spreadTime: 1 });
  await f.db.update(order).set({ spreadUid: 8, addTime: 7 });
  await f.db.update(order).set({ payPrice: '24.85', totalPrice: '24.85', totalNum: 6 }).where(eq(order.id, 10));
  await f.db.update(systemRole).set({ rules: full + ',' + referral }).where(eq(systemRole.id, 72));
}

it('lists only direct paid referrals of this merchant and counts shared payment roots once before paging', async () => {
  await referred();
  const before = await state(), start = reads;
  const a = { uid: 9, pay_count: 1, last_pay_time: 200 }, b = { uid: 6, pay_count: 2, last_pay_time: 200 };
  expect((await read(spread + '8')).data).toStrictEqual({ list: [a, b], count: 2, page: 1, limit: 20 });
  expect((await read(spread + '8?limit=1&page=2', 71)).data).toStrictEqual({ list: [b], count: 2, page: 2, limit: 1 });
  expect((await read(spread + '8?page=3&limit=1')).data).toStrictEqual({ list: [], count: 2, page: 3, limit: 1 });
  expect(reads - start).toBe(3);
  expect(await state()).toEqual(before);
  expect((await read(spread + '8', 81)).status).toBe(404);
  expect((await read(spread + '7')).status).toBe(404);
  expect((await read(spread + '6')).data).toStrictEqual({ list: [], count: 0, page: 1, limit: 20 });
  await f.db.update(order).set({ spreadUid: 7 }).where(eq(order.id, 10));
  expect((await read(spread + '8')).data).toMatchObject({ list: [a, { ...b, pay_count: 1 }] });
  await f.db.update(order).set({ spreadUid: 0, spreadTwoUid: 8 }).where(eq(order.id, 13));
  expect((await read(spread + '8')).data).toMatchObject({ list: [a], count: 1 });
});

it('excludes transferred, newly rebound and disabled buyers, stale receipts and invalid customer anchors', async () => {
  await referred();
  await f.db.update(user).set({ spreadUid: 7 }).where(eq(user.uid, 6));
  for (const change of [{ spreadTime: 8 }, { isDel: 1 }, { status: 0 }, { deleteTime: new Date() }]) {
    await f.db.update(user).set({ spreadTime: 1, isDel: 0, status: 1, deleteTime: null, ...change }).where(eq(user.uid, 9));
    expect((await read(spread + '8')).data).toMatchObject({ list: [], count: 0 });
  }
  await f.db.update(user).set({ deleteTime: null }).where(eq(user.uid, 9));
  await f.db.update(line).set({ relationId: 8 }).where(eq(line.oid, 17));
  expect((await read(spread + '8')).status).toBe(404);
  await f.db.update(line).set({ relationId: 7 }).where(eq(line.oid, 17));
  await f.db.delete(trade).where(eq(trade.uid, 9));
  expect((await read(spread + '8')).data).toMatchObject({ list: [], count: 0 });
  await f.db.delete(flow).where(eq(flow.uid, 8));
  expect((await read(spread + '8')).status).toBe(404);
});

it('requires explicit referral scope with all three customer grants and rechecks before reading', async () => {
  await f.db.insert(systemMenus).values({ id: 104, type: 4, authType: 2, access: 1, methods: 'GET',
    apiUrl: 'user/spread_list/:id', uniqueAuth: referral });
  expect(await new SupplierPermissionService(f.db).resolveManyRulePermissionKeys(['104'])).toEqual([[]]);
  for (const key of [referral, ...grants]) {
    const rules = [referral, ...grants].filter(k => k !== key).concat('104').join(',');
    await f.db.update(systemRole).set({ rules }).where(eq(systemRole.id, 72));
    expect((await read(spread + '8')).status).toBe(ApiErrorCode.ERR_AUTH);
  }
  await referred();
  for (const suffix of ['%38', '8?page=0', '8?limit=101', '8?page=1&page=2', '8?limit=01',
    '8?grade=2', '8?supplier_id=8', '8?uid=9', '8?%70age=2'])
    expect((await read(spread + suffix)).status, suffix).toBe(400);
  expect((await read(spread + '8', 72, { 'X-Supplier-Id': '8' })).status).toBe(400);
  beforeSnapshot = async () => { await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id, 72)); };
  expect((await read(spread + '8')).status).toBe(ApiErrorCode.ERR_AUTH);
});
