import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createApp } from '@/app';
import * as erp from '@/controllers/erp/ErpController';
import type { AppVariables, Env } from '@/env';
import { createContainerFromDb } from '@/lib/di';
import { errorHandler } from '@/middleware/error';
import { erpOperation } from '@/models/erp';
import { ErpOperationService, type ErpRuntimeSnapshot } from '@/services/erp/ErpOperationService';
import { ERP_CALLBACK_METHODS, erpOrderedQuery, erpPushSign, type ErpCallbackKind } from '@/services/erp/ErpProtocol';
import { ErpProviderClient } from '@/services/erp/ErpProviderPolicy';
import { systemAdmin, systemMenus, systemRole, storeProduct, storeProductAttrValue, storeProductStockRecord } from '@/models/schema';
import { erpapiRoutes } from '@/routes/erpapi';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken, md5 } from '@/utils/jwt';
import { financeMemoryPostgres } from './helpers/financePostgres';

const { open, close } = vi.hoisted(() => ({ open: vi.fn(), close: vi.fn(async () => {}) }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: open,
}));

const paths = {
  'GET /erpapi/auth': erp.erpAuth,
  'GET /erpapi/auth/call_back': erp.erpAuthCallback,
  'GET /erpapi/auth/access_token': erp.erpAccessToken,
  'GET /erpapi/product/syncProduct': erp.erpProductSync,
  'POST /erpapi/stock/callback': erp.erpStockCallback,
  'POST /erpapi/order/deliver_callback': erp.erpDeliverCallback,
  'POST /erpapi/order/cancel_callback': erp.erpCancelCallback,
  'POST /erpapi/refund/receive_callback': erp.erpRefundReceiveCallback,
};
const env = { APP_KEY: 'synthetic-erp-inventory', UPSTASH_REDIS_URL: '', UPSTASH_REDIS_TOKEN: '' } as Env;
const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
const ledger = JSON.parse(readFileSync(resolve(import.meta.dirname, '../audit/legacy-api-continuation-20261211.json'), 'utf8')) as {
  erpRuntimeReview: Record<string, string[]>;
  surfaces: Record<string, { actionableRemaining: string[]; addedExecutable: Record<string, string> }>;
};
let f: Awaited<ReturnType<typeof financeMemoryPostgres>>;
const pwd = 'erp-inventory-synthetic';
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('ERP inventory forbids provider I/O'));
  f = await financeMemoryPostgres([systemAdmin, systemMenus, systemRole, erpOperation, storeProduct, storeProductAttrValue, storeProductStockRecord], { namespace: 'public' });
  const container = createContainerFromDb(f.db);
  open.mockReturnValue({ container, close });
  await f.db.insert(systemAdmin).values({ id: 1, pwd, account: 'erp-reader', level: 1, roles: '1' });
  await f.db.insert(systemRole).values({ id: 1, rules: 'erp.connection.manage' });
  app.use('*', async (c, next) => { c.set('container', container); await next(); });
  app.route('/erpapi', erpapiRoutes);
  app.onError(errorHandler);
}, 30_000);
afterAll(async () => {
  try { expect(fetch).not.toHaveBeenCalled(); expect(open.mock.calls.length).toBe(close.mock.calls.length); }
  finally { vi.restoreAllMocks(); await f?.close(); }
});

it('distinguishes static gaps from exact runtime registrations without considering them new work', () => {
  const live = createApp().routes;
  const surface = ledger.surfaces.erp;
  expect(surface.addedExecutable).toStrictEqual({});
  expect(ledger.erpRuntimeReview).toStrictEqual({
    authorization: ['GET /erpapi/auth', 'GET /erpapi/auth/access_token', 'GET /erpapi/auth/call_back'],
    inventory: ['POST /erpapi/stock/callback'],
    pendingOrderMapping: ['POST /erpapi/order/cancel_callback', 'POST /erpapi/order/deliver_callback', 'POST /erpapi/refund/receive_callback'],
    disabledProductImport: ['GET /erpapi/product/syncProduct'],
  });
  const registered = new Set(live.map(row => row.method + ' ' + row.path));
  for (const [scope, other] of Object.entries(ledger.surfaces)) {
    if (scope === 'erp') continue;
    for (const key of other.actionableRemaining) expect(registered.has(key), key).toBe(false);
  }
  expect(surface.actionableRemaining).toEqual(Object.keys(paths).sort());
  for (const [key, handler] of Object.entries(paths)) {
    const [method, path] = key.split(' ');
    const handlers = live.filter(row => row.method === method && row.path === path).map(row => row.handler);
    expect(handlers.at(-1), key).toBe(handler);
    expect(handlers.filter(entry => entry === handler), key).toHaveLength(1);
  }
});

it('keeps anonymous OAuth, secret reads, imports and unsigned push requests outside business sessions', async () => {
  for (const [key] of Object.entries(paths)) {
    const [method, path] = key.split(' ');
    const response = await app.request(path, { method }, env);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    const body = await response.json();
    if (path === '/erpapi/auth/call_back') {
      expect(response.status).toBe(400);
      expect(body).toEqual({ code: 504 });
    } else if (method === 'POST') {
      expect(response.status, key).toBe(403);
      expect(body).toMatchObject({ status: 403, data: null });
    } else expect(body).toMatchObject({ status: ApiErrorCode.ERR_LOGIN, data: null });
  }
  expect(open).not.toHaveBeenCalled();
});

it('does not treat ERP management as secret access or the disabled product sync as a queued import', async () => {
  const secret = '/erpapi/auth/access_token', sync = '/erpapi/product/syncProduct';
  expect(requiredAdminPermission('GET', secret)).toBe('erp.connection.secret.read');
  expect(requiredAdminPermission('GET', sync)).toBe('erp.connection.manage');
  const token = (await createToken(1, 'admin', md5(pwd), env.APP_KEY)).token;
  const headers = { Authorization: 'Bearer ' + token };
  const denied = await app.request(secret, { headers }, env);
  expect(await denied.json()).toMatchObject({ status: ApiErrorCode.ERR_AUTH, data: null });
  const result = await app.request(sync, { headers }, env);
  expect(result.status).toBe(503);
  expect(await result.json()).toEqual({ status: 503, msg: 'ERP 商品导入尚未执行' });
});

// Keep the HTTP parser, the provider projections, the SQL operation journal
// and the stock transaction real. Substitute only the enrolled connection and
// provider transport. These synthetic capabilities never leave this process.
const connection = '00000000-0000-4000-8000-000000000011';
const items = [{ sku_id: 'SAMPLE', outer_oi_id: 'row-A', qty: 2 }];
const ref = { o_id: 11, so_id: 'order_2', shop_id: 9, items };
const logistics = { l_id: 'TEST', lc_id: 'SF', logistics_company: '模拟物流' };
const callbackPaths = {
  deliver: '/order/deliver_callback', cancel: '/order/cancel_callback',
  'refund-receive': '/refund/receive_callback', stock: '/stock/callback',
};
function post(kind: ErpCallbackKind, payload: object) {
  const url = new URL('https://erp.invalid/erpapi' + callbackPaths[kind]);
  url.search = new URLSearchParams({
    method: ERP_CALLBACK_METHODS[kind], partnerid: 'erp', ts: String(Math.floor(Date.now() / 1000)),
    connection, cap: Buffer.alloc(32, 6).toString('base64url'),
  }).toString();
  url.searchParams.set('sign', erpPushSign(erpOrderedQuery(url.href)));
  return app.request(url.href, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  }, env);
}
async function withConnection(check: () => Promise<void>, stockCode = 'SAMPLE') {
  const runtime = {
    connection: { id: connection, revision: 1, capabilityVersion: 1, scopeRevision: 1,
      bindings: [{ providerShopId: 9, storeId: 0, supplierId: 0 }] },
    credential: { version: 1 }, config: { defaultShopId: 9, appKey: 'fixture', appSecret: 'fixture' }, accessToken: 'fixture',
  } as ErpRuntimeSnapshot;
  const snapshot = vi.spyOn(ErpOperationService.prototype, 'snapshot').mockResolvedValue(runtime);
  const recheck = vi.spyOn(ErpOperationService.prototype, 'recheck').mockResolvedValue(runtime.connection);
  const provider = vi.spyOn(ErpProviderClient.prototype, 'post').mockImplementation(async operation => {
    const page = { has_next: false };
    if (operation === 'order') return { ...page, orders: [{ ...ref, ...logistics, status: 'sent', ts: 1 }] };
    if (operation === 'received') return { ...page, datas: [{ ...ref, io_id: 3, as_id: 4, status: 'received', ts: 1 }] };
    if (operation === 'inventory') return { ...page, inventorys: [{
      sku_id: stockCode, qty: 8, order_lock: 2, ts: 2, virtual_qty: 0, purchase_qty: 0, in_qty: 0,
      return_qty: 0, lock_qty: 0, customize_qty_1: 0, customize_qty_2: 0, customize_qty_3: 0,
    }] };
    throw Error('Unexpected ERP request');
  });
  try { await check(); }
  finally { snapshot.mockRestore(); recheck.mockRestore(); provider.mockRestore(); }
}

it('records pending delivery, cancellation and return receipts without reporting fulfillment or payment', async () => {
  await withConnection(async () => {
    for (const [kind, payload] of [
      ['deliver', { ...logistics, so_id: ref.so_id, o_id: 11, items }],
      ['cancel', { so_id: ref.so_id }],
      ['refund-receive', { ...ref, as_id: 4, action_name: '确认收货', outer_as_id: 'ref-2' }],
    ] as const) {
      const rows = () => f.db.select().from(erpOperation).where(eq(erpOperation.kind, kind));
      for (let attempt = 1; attempt <= 2; attempt++) {
        const response = await post(kind, payload);
        const body = await response.json();
        expect(response.status, JSON.stringify(body)).toBe(503);
        expect(body).toMatchObject({ code: 503, operation: {
          kind, state: 'observed', error_code: 'pending_order_mapping', completed_at: null, result: null,
        } });
        const receipts = await rows();
        expect(receipts).toHaveLength(1);
        expect(receipts[0]).toMatchObject({ kind, connectionId: connection, attemptCount: attempt, leaseHash: null,
          paymentAdmissionId: null, errorCode: 'pending_order_mapping', businessResult: null, completedAt: null });
      }
    }
    const conflict = await post('cancel', { so_id: ref.so_id, remark: 'changed' });
    expect(conflict.status).toBe(409);
  });
});

it('commits a matching platform SKU once and rejects wrong-shop or conflicting stock replays', async () => {
  await f.db.insert(storeProduct).values({ id: 2, stock: 5 });
  await f.db.insert(storeProductAttrValue).values([
    { id: 1, productId: 2, code: 'SAMPLE', stock: 3, sumStock: 10, unique: 'sample01' },
    { id: 2, productId: 2, code: 'OTHER', stock: 2, sumStock: 2, unique: 'another2' },
  ]);
  const stock = (shop: number, qty: number) => post('stock', { datas: [{ shop_id: shop, sku_id: 'SAMPLE', qty }] });
  const receipts = async () => (await f.db.select().from(erpOperation).where(eq(erpOperation.kind, 'stock')))
    .filter(row => row.scope?.skuRows?.[0]?.code === 'SAMPLE');
  await withConnection(async () => {
    expect((await stock(10, 6)).status).toBe(409);
    expect(await receipts()).toHaveLength(0);
    for (let attempt = 1; attempt <= 2; attempt++) {
      const response = await stock(9, 6);
      expect(await response.json()).toEqual({ code: '0', msg: '执行成功' });
      expect(response.status).toBe(200);
    }
    expect((await stock(9, 7)).status).toBe(409);
    expect(await receipts()).toMatchObject([{ state: 'business_committed', attemptCount: 1, businessResult: { updated: 1 } }]);
    expect(await f.db.select().from(storeProduct).where(eq(storeProduct.id, 2))).toMatchObject([{ id: 2, stock: 8, isSold: 0 }]);
    expect(await f.db.select().from(storeProductAttrValue).where(eq(storeProductAttrValue.productId, 2)).orderBy(storeProductAttrValue.id))
      .toMatchObject([{ stock: 6, sumStock: 13 }, { stock: 2, sumStock: 2 }]);
    expect(await f.db.select().from(storeProductStockRecord)).toMatchObject([{ productId: 2, number: 3, pm: 1 }]);
  });
});

it('keeps mismatched inventory pending and leaves an ambiguous SKU outside the journal', async () => {
  await f.db.insert(storeProduct).values({ id: 3, stock: 1 });
  await f.db.insert(storeProductAttrValue).values({ id: 3, productId: 3, code: 'PENDING', stock: 1, sumStock: 4, unique: 'sample03' });
  const stock = () => post('stock', { datas: [{ shop_id: 9, sku_id: 'PENDING', qty: 7 }] });
  const receipts = async () => (await f.db.select().from(erpOperation).where(eq(erpOperation.kind, 'stock')))
    .filter(row => row.scope?.skuRows?.[0]?.code === 'PENDING');
  await withConnection(async () => {
    const response = await stock();
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ code: 503, operation: { state: 'observed', error_code: 'pending_inventory_policy' } });
    const before = await receipts();
    expect(before).toMatchObject([{ attemptCount: 1, leaseHash: null, completedAt: null, businessResult: null }]);
    await f.db.insert(storeProductAttrValue).values({ id: 4, productId: 3, code: 'PENDING', unique: 'sample04' });
    expect((await stock()).status).toBe(409);
    expect(await receipts()).toEqual(before);
    expect(await f.db.select().from(storeProductAttrValue).where(eq(storeProductAttrValue.id, 3)))
      .toMatchObject([{ stock: 1, sumStock: 4 }]);
    expect(await f.db.select().from(storeProduct).where(eq(storeProduct.id, 3))).toMatchObject([{ stock: 1 }]);
    expect(await f.db.select().from(storeProductStockRecord).where(eq(storeProductStockRecord.productId, 3))).toEqual([]);
  }, 'PENDING');
});

it('rejects shop and item ownership mismatches before provider queries or journal admission', async () => {
  await withConnection(async () => {
    const before=await f.db.select().from(erpOperation).orderBy(erpOperation.id);
    const provider=vi.mocked(ErpProviderClient.prototype.post);
    const refund={...ref,as_id:4,action_name:'确认收货',outer_as_id:'ref-2'};
    const delivery={...logistics,so_id:ref.so_id,o_id:11,items};
    const calls=provider.mock.calls.length;
    expect((await post('refund-receive',{...refund,shop_id:99})).status).toBe(409);
    expect((await post('stock',{datas:[{shop_id:99,sku_id:'SAMPLE',qty:2}]})).status).toBe(409);
    expect((await post('deliver',{...delivery,items:[{...items[0],so_id:'other'}]})).status).toBe(409);
    expect(provider.mock.calls).toHaveLength(calls);
    for(const change of [{o_id:88},{lc_id:'OTHER'},{l_id:'OTHER'},{logistics_company:'其他物流'},
      ...[{qty:3},{sku_id:'OTHER'},{outer_oi_id:'row-B'}].map(part=>({items:[{...items[0],...part}]})),
      {items:[items[0],{sku_id:'SAMPLE',qty:1}]}]) {
      expect((await post('deliver',{...delivery,...change})).status).toBe(409);
    }
    const order={...ref,...logistics,status:'sent',ts:1};
    provider.mockResolvedValueOnce({has_next:false,orders:[order,{...order,o_id:12,shop_id:99}]});
    expect((await post('cancel',{so_id:ref.so_id})).status).toBe(409);
    provider.mockResolvedValueOnce({has_next:false,orders:[{...order,items:[...items,{...items[0],outer_oi_id:'row-B'}]}]});
    expect((await post('deliver',{...delivery,items:[{sku_id:'SAMPLE',qty:1}]})).status).toBe(409);
    const warehouse={...ref,io_id:3,as_id:4,status:'received',ts:1};
    for(const datas of [[warehouse,{...warehouse,io_id:5}],
      ...[{qty:1},{outer_oi_id:'row-B'},{raw_so_id:'other'}].map(part=>[{...warehouse,items:[{...items[0],...part}]}])]){
      provider.mockResolvedValueOnce({has_next:false,orders:[order]}).mockResolvedValueOnce({has_next:false,datas});
      const response=await post('refund-receive',{...refund,items:[{sku_id:'SAMPLE',qty:2}]});
      expect(response.status).toBe(409);
      expect(await response.text()).not.toMatch(/row-B|SAMPLE|order_2|pending_order_mapping/u);
    }
    expect(await f.db.select().from(erpOperation).orderBy(erpOperation.id)).toEqual(before);
  });
});
