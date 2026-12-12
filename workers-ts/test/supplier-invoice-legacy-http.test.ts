import { eq, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { createContainerFromDb } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { storeOrder, storeOrderCartInfo, storeOrderInvoice, systemAdmin, systemMenus, systemRole, systemSupplier } from '@/models/schema';
import { supplierapiRoutes } from '@/routes/supplierapi';
import { requiredSupplierPermissions } from '@/services/supplier/SupplierPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken, md5 } from '@/utils/jwt';
import { financeMemoryPostgres } from './helpers/financePostgres';

const base = '/supplierapi/order/invoice', list = base + '/list', chart = base + '/chart', info = base + '_order_info/';
const paths = [chart, list, info + '511'];
const owner = { uid: 6, supplierId: 7, storeId: 2, paid: 1, payType: 'yue', totalNum: 1, payPrice: '6.75' };
const mixed = { ...owner, pid: -1, supplierId: 0, storeId: 0, supplierAllocationStatus: 2 };
const app = new Hono<AppHonoEnv>();
const env = { APP_KEY: crypto.randomUUID(), UPSTASH_REDIS_URL: '', UPSTASH_REDIS_TOKEN: '' } as Env;
const tokens = new Map<number, string>();
type Result = { status: number; data: unknown };

describe('supplier invoice reads through the mounted JWT, role and SQL boundaries', () => {
  let f: Awaited<ReturnType<typeof financeMemoryPostgres>>;
  let beforeSnapshot: (() => Promise<void>) | undefined;
  let snapshots = 0;
  async function state() {
    return {
      invoices: await f.db.select().from(storeOrderInvoice).orderBy(storeOrderInvoice.id),
      orders: await f.db.select().from(storeOrder).orderBy(storeOrder.id),
      carts: await f.db.select().from(storeOrderCartInfo).orderBy(storeOrderCartInfo.id),
    };
  }
  let initial: Awaited<ReturnType<typeof state>>;
  beforeAll(async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No tax, mail or payment calls'));
    // In particular there is no user, user_invoice or provider table in this database.
    f = await financeMemoryPostgres([systemAdmin, systemSupplier, systemRole, systemMenus,
      storeOrder, storeOrderCartInfo, storeOrderInvoice], { namespace: 'public' });
    expect(f.isMemory).toBe(true);
    const db = new Proxy(f.db, {
      get(target, key, receiver) {
        if (key !== 'transaction') return Reflect.get(target, key, receiver);
        return async (read: Parameters<typeof f.db.transaction>[0]) => {
          await beforeSnapshot?.();
          return f.db.transaction(async tx => {
            const result = await read(tx);
            const [proof] = await tx.execute(sql`SELECT current_setting('transaction_read_only') AS ro,
              current_setting('transaction_isolation') AS mode`);
            expect(proof).toMatchObject({ ro: 'on', mode: 'repeatable read' });
            snapshots++;
            return result;
          });
        };
      },
    });
    const container = createContainerFromDb(db);
    app.use('*', async (c, next) => { c.set('container', container); await next(); });
    app.onError(errorHandler); app.route('/supplierapi', supplierapiRoutes);
    await f.db.insert(systemSupplier).values([{ id: 7, adminId: 71 }, { id: 8, adminId: 81 }]);
    await f.db.insert(systemMenus).values([
      { id: 102, type: 4, authType: 2, access: 1, apiUrl: 'order/list', methods: 'GET' },
      { id: 103, type: 1, authType: 2, access: 1, apiUrl: list, methods: 'GET' },
    ]);
    const roles = ['supplier.order.view', 'supplier.order.manage', 'supplier.finance.manage,supplier.refund.manage',
      '102', '103', 'supplier.order.view'];
    await f.db.insert(systemRole).values(roles.map((rules, i) => ({
      id: 72 + i, type: 4, relationId: i === 5 ? 8 : 7, rules,
    })));
    const actors = [71, 72, 73, 74, 75, 76, 77, 81];
    await f.db.insert(systemAdmin).values(actors.map(id => ({
      id, adminType: 4, relationId: id === 81 ? 8 : 7, roles: String(id), level: 1, account: 'test-' + id,
    })));
    for (const id of actors) tokens.set(id, (await createToken(id, 'supplier', md5(''), env.APP_KEY)).token);
    tokens.set(1, (await createToken(72, 'admin', md5(''), env.APP_KEY)).token);
    tokens.set(2, (await createToken(72, 'supplier', md5('old'), env.APP_KEY)).token);
    const orders = [
      { ...mixed, id: 10 }, { ...owner, id: 11, pid: 10 }, { ...owner, id: 12, pid: 10, supplierId: 8 },
      { ...owner, id: 13 }, { ...owner, id: 14 }, { ...owner, id: 15 }, { ...owner, id: 16 },
      { ...owner, id: 17, isDel: 1 }, { ...owner, id: 18, isSystemDel: 1 }, { ...owner, id: 19, paid: 0 },
      { ...owner, id: 20, supplierId: 0 }, { ...owner, id: 21, pid: 10, uid: 1 }, { ...owner, id: 22, pid: 10, payType: 'cash' },
      { ...owner, id: 23, pid: -1, supplierId: 8 }, { ...owner, id: 24, pid: 23 },
      { ...owner, id: 25, pid: -1 }, { ...owner, id: 26, pid: 25 }, { ...owner, id: 27, pid: 25, storeId: 3 },
      { ...mixed, id: 28, supplierAllocationStatus: 1 }, { ...owner, id: 29, pid: 28 },
      { ...owner, id: 30, pid: 999 }, { ...owner, id: 31, totalNum: 2 }, { ...owner, id: 32, totalNum: 2 },
      ...Array.from({ length: 15 }, (_, i) => ({ ...owner, id: 33 + i })),
    ];
    await f.db.insert(storeOrder).values(orders.map(o => ({ ...o, orderId: 'number-' + o.id,
      realName: 'private-recipient', userPhone: 'private-phone', userAddress: 'private-address',
      virtualInfo: 'private-code', mark: 'private-mark' })));
    const carts = orders.filter(o => o.id !== 33).map(o => ({
      id: o.id, uid: o.id === 34 ? 1 : o.uid, oid: o.id, cartId: 'cart-' + o.id, productId: o.id, cartNum: 1,
      type: o.id === 13 ? 0 : 2, relationId: o.id === 13 ? 0 : o.id === 35 ? 8 : o.supplierId,
      cartInfo: o.id === 36 ? '' : o.id === 37 ? 'x'.repeat(65537) : JSON.stringify({
        productInfo: { id: o.id, store_name: '商品' + o.id, attrInfo: { suk: '黑色', disk_info: 'private-disk' } },
        secret: 'private-cart',
      }),
    }));
    await f.db.insert(storeOrderCartInfo).values([...carts, { ...carts[0], oid: 32, id: 90, type: 0, relationId: 0 }]);
    await f.db.insert(storeOrderInvoice).values([
      ...orders.filter(o => ![10, 28].includes(o.id)).map(o => ({
        id: o.id + 500, orderId: o.id, invoiceId: o.id + 1000, uid: o.id === 38 ? 2 : o.uid,
        isPay: o.id === 39 ? 0 : 1, category: o.id === 40 ? 'user' : 'order',
        isDel: o.id === 41 ? 1 : 0, type: o.id === 42 ? 3 : 1, headerType: o.id === 43 ? 0 : 2,
        isRefund: o.id === 16 ? 1 : 0, invoiceTime: o.id === 15 ? 123 : 0,
        isInvoice: o.id === 13 || o.id === 16 ? 1 : o.id === 14 ? -1 : o.id === 44 ? 2 : 0,
        invoiceAmount: o.id === 45 ? '-1.00' : '6.75', addTime: 1000 + o.id,
        name: o.id === 11 ? '抬头%_' : o.id === 47 ? '坏\u0001抬头' : '名称' + o.id,
        bank: '冻结银行', email: 'test@example.invalid', dutyNumber: '税号', cardNumber: 'private-bank',
        tell: 'private-tell', remark: 'private-remark', invoiceNumber: 'private-number',
      })),
      { id: 600, uid: 6, orderId: 46, isPay: 1 }, // ambiguous active application
      { id: 601, uid: 6, orderId: 11, isPay: 1, isDel: 1, name: 'private-archive' },
    ]);
    initial = await state();
  }, 30000);
  afterEach(async () => {
    beforeSnapshot = undefined;
    expect(await state()).toEqual(initial);
    expect(fetch).not.toHaveBeenCalled();
  });
  afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

  async function request(path: string, actor = 72, method = 'GET', extra?: Record<string, string>) {
    const headers = new Headers(extra);
    if (actor) headers.set('Authorization', 'Bearer ' + tokens.get(actor));
    return app.request(path, { method, headers }, env);
  }
  async function read(path: string, actor = 72, headers?: Record<string, string>) {
    const response = await request(path, actor, 'GET', headers);
    expect(response.headers.get('cache-control')).toContain('private, no-store');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    const result = await response.json<Result>();
    expect(JSON.stringify(result)).not.toMatch(/private-|card_number|invoice_id|template_id|user_phone|cart_info|disk_info|supplier_id|revision|can_process/);
    if (result.status !== 200) expect(result.data).toBeNull();
    return result;
  }

  it('requires the existing order grant in the JWT tenant, including matching and unrelated numeric menus', async () => {
    for (const path of paths) {
      for (const method of ['GET', 'HEAD']) expect(requiredSupplierPermissions(method, path)).toEqual(['supplier.order.view']);
      for (const [actor, status] of [[0, ApiErrorCode.ERR_LOGIN], [1, ApiErrorCode.ERR_BANNED], [2, ApiErrorCode.ERR_EXPIRED],
        [74, ApiErrorCode.ERR_AUTH], [76, ApiErrorCode.ERR_AUTH], [77, ApiErrorCode.ERR_AUTH]]) {
        expect((await read(path, actor)).status, path).toBe(status);
      }
      expect(await (await request(path, 73, 'POST')).json()).toMatchObject({ status: 501, data: null });
      const head = await request(path, 75, 'HEAD');
      expect(head.headers.get('cache-control')).toContain('no-store');
      expect(await head.text()).toBe('');
    }
    expect(await (await request(base + '/set/511', 73, 'POST')).json()).toMatchObject({ status: 501, data: null });
    expect((await read(chart, 75)).status).toBe(200);
    expect((await read(list, 71)).status).toBe(200);
  });

  it('applies complete tenant, allocation, cart and invoice checks before totals, sorting and pagination', async () => {
    const before = snapshots;
    const page = await read(list + '?page=2&limit=2');
    expect(page).toMatchObject({ status: 200, data: {
      page: 2, limit: 2, count: 5, list: [{ id: 514, issuance_state: -1 }, { id: 513, order_id: 13, recorded_amount: '6.75' }],
    } });
    expect(JSON.stringify(page)).not.toMatch(/冻结银行|税号|example.invalid|名称12/);
    expect((await read(chart + '?page=3&limit=1', 73)).data).toEqual({
      all: 5, pending: 1, unissued: 2, issued: 1, rejected: 1, refunded: 1,
    });
    expect((await read(list, 81)).data).toMatchObject({ count: 1, list: [{ id: 512, order_number: 'number-12' }] });
    expect((await read(chart, 81)).data).toMatchObject({ all: 1, pending: 1 });
    expect(snapshots - before).toBe(4);
  });

  it('uses inclusive application time and literal order/header filters for both list and counters', async () => {
    for (const query of ['?field=invoice_name&keyword=%25_', '?status=pending', '?field=order_number&keyword=number-11',
      '?start_time=1011&end_time=1011']) {
      expect((await read(list + query)).data).toMatchObject({ count: 1, list: [{ id: 511 }] });
      expect((await read(chart + query)).data).toMatchObject({ all: 1, pending: 1 });
    }
    for (const query of ['?keyword=number-12', '?keyword=名称12', '?keyword=example.invalid', '?keyword=private-bank']) {
      expect((await read(list + query)).data).toMatchObject({ count: 0, list: [] });
      expect((await read(chart + query)).data).toMatchObject({ all: 0 });
    }
    for (const [status, id] of [['-1', 514], ['1', 513], ['refunded', 516]]) {
      expect((await read(list + '?status=' + status)).data).toMatchObject({ count: 1, list: [{ id }] });
    }
    expect((await read(chart + '?status=0')).data).toMatchObject({ all: 2, pending: 1 });
  });

  it('returns only the exact owned application and its frozen goods, with no template, sibling or buyer lookup', async () => {
    const result = await read(info + '511');
    expect(result).toMatchObject({ status: 200, data: {
      invoice: { id: 511, order_id: 11, archived: false, name: '抬头%_', duty_number: '税号',
        bank: '冻结银行', email: 'test@example.invalid', recorded_amount: '6.75' },
      order: { id: 11, order_number: 'number-11', pay_price: '6.75' },
      cart_items: [{ product_id: 11, product_name: '商品11', sku: '黑色', quantity: 1, is_gift: 0 }],
    } });
    expect((await read(info + '512', 81)).data).toMatchObject({ invoice: { id: 512 }, order: { id: 12 } });
    expect((await read(info + '513', 73)).data).toMatchObject({ invoice: { id: 513 }, order: { id: 13 } });
    const missing = await read(info + '999');
    expect(missing.status).toBe(404);
    expect(await read(info + '511', 81)).toEqual(missing);
    for (const id of [11, 1011, 512, 600, 601, ...Array.from({ length: 31 }, (_, i) => i + 517)]) {
      expect(await read(info + id), String(id)).toEqual(missing);
    }
  });

  it('does not expose corrupt cart snapshots or substitute product identities from untrusted JSON', async () => {
    const original = initial.carts.find(row => row.id === 11)!;
    try {
      for (const cartInfo of ['{', '[]', 'null']) {
        await f.db.update(storeOrderCartInfo).set({ cartInfo }).where(eq(storeOrderCartInfo.id, 11));
        expect((await read(info + '511')).status).toBe(404);
        expect((await read(chart + '?status=pending')).data).toMatchObject({ all: 0 });
        expect((await read(list + '?status=pending')).data).toMatchObject({ count: 0, list: [] });
      }
      const cartInfo = JSON.stringify({ productInfo: { id: 12, store_name: 'private-wrong-product' } });
      await f.db.update(storeOrderCartInfo).set({ cartInfo }).where(eq(storeOrderCartInfo.id, 11));
      expect((await read(info + '511')).status).toBe(400);
    } finally {
      await f.db.update(storeOrderCartInfo).set({ cartInfo: original.cartInfo }).where(eq(storeOrderCartInfo.id, 11));
    }
  });

  it('rejects caller identities, malformed paths, body, query aliases, UTF-8 errors and excessive searches', async () => {
    for (const path of paths) {
      expect((await read(path, 72, { 'content-length': '1' })).status).toBe(400);
      for (const query of ['?supplier_id=8', '?uid=6', '?supplierId=7', '?store_id=2', '?id=511', '?keyword=%FF', '?status=%xx'])
        expect((await read(path + query)).status, path + query).toBe(400);
    }
    for (const path of [info + '01', info + '%35%31%31', info + '2147483648', info + '511?status=0',
      list + '?field=user_phone', chart + '?keyword=a&key%77ord=b', list + '?page=0', chart + '?limit=101',
      list + '?limit=100&page=102', chart + '?status=2', chart + '?start_time=1',
      chart + '?start_time=2&end_time=1', list + '?start_time=0&end_time=31622400',
      list + '?keyword=' + 'x'.repeat(101)]) expect((await read(path)).status, path).toBe(400);
  });

  it('refuses a grant revoked or tenant moved after the routing checks and before the business snapshot', async () => {
    for (const path of paths) {
      beforeSnapshot = async () => { await f.db.update(systemRole).set({ status: 0 }).where(eq(systemRole.id, 72)); };
      try { expect((await read(path)).status).toBe(ApiErrorCode.ERR_AUTH); }
      finally { await f.db.update(systemRole).set({ status: 1 }).where(eq(systemRole.id, 72)); }
      beforeSnapshot = async () => { await f.db.update(systemAdmin).set({ relationId: 8 }).where(eq(systemAdmin.id, 72)); };
      try { expect((await read(path)).status).toBe(ApiErrorCode.ERR_BANNED); }
      finally { await f.db.update(systemAdmin).set({ relationId: 7 }).where(eq(systemAdmin.id, 72)); }
    }
  });
});
