import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createApp } from '@/app';
import * as erp from '@/controllers/erp/ErpController';
import type { Env } from '@/env';
import { createContainerFromDb } from '@/lib/di';
import { storeOrderPurchaseOrigin, storeOrderPurchasePhysicalOrigin, expressCompany, storeOrder as order, storeOrderCartInfo as cart, storeOrderFulfillmentBranch,
  storeOrderOutbox as outbox, storeOrderRefund, storeOrderStatus as history, orderWaybillJob, systemConfig } from '@/models/schema';
import { erpOperation } from '@/models/erp';
import { ErpOperationService, erpOperationDto, type ErpRuntimeSnapshot } from '@/services/erp/ErpOperationService';
import { ERP_CALLBACK_METHODS, erpOrderedQuery, erpPushSign, type ErpCallbackKind } from '@/services/erp/ErpProtocol';
import { reserveRefundQuantities } from '@/services/order/RefundQuantityReservation';
import { ErpStockService } from '@/services/erp/ErpStockService';
import { ErpProviderClient } from '@/services/erp/ErpProviderPolicy';
import { systemAdmin, systemMenus, systemRole, storeProduct, storeProductAttrValue, storeProductStockRecord } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode, ForbiddenException } from '@/utils/errors';
import { createToken, md5 } from '@/utils/jwt';
import { financeMemoryPostgres } from './helpers/financePostgres';

const { inject, open, close } = vi.hoisted(() => ({ inject: vi.fn(), open: vi.fn(), close: vi.fn(async () => {}) }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: open, createContainer: inject,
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
const app = createApp();
const ledger = JSON.parse(readFileSync(resolve(import.meta.dirname, '../audit/legacy-api-continuation-20261211.json'), 'utf8')) as {
  erpRuntimeReview: Record<string, string[]>;
  surfaces: Record<string, { actionableRemaining: string[]; addedExecutable: Record<string, string> }>;
};
let f: Awaited<ReturnType<typeof financeMemoryPostgres>>;
const pwd = 'erp-inventory-synthetic';
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('ERP inventory forbids provider I/O'));
  f = await financeMemoryPostgres([systemAdmin, systemMenus, systemRole, erpOperation, storeProduct, storeProductAttrValue, storeProductStockRecord,
    order, cart, storeOrderPurchaseOrigin, storeOrderPurchasePhysicalOrigin, storeOrderFulfillmentBranch, outbox, storeOrderRefund, history, orderWaybillJob, systemConfig, expressCompany], { namespace: 'public' });
  await f.exec('CREATE UNIQUE INDEX erp_notice ON store_order_outbox(event_key)');
  await f.db.insert(expressCompany).values({ id: 1, code: 'SF', name: '模拟物流', isShow: 1, status: 1 });
  const container = createContainerFromDb(f.db);
  open.mockReturnValue({ container, close });
  await f.db.insert(systemAdmin).values({ id: 1, pwd, account: 'erp-reader', level: 1, roles: '1' });
  await f.db.insert(systemRole).values({ id: 1, rules: 'erp.connection.manage' });
  inject.mockReturnValue(container);
}, 30_000);
afterAll(async () => {
  try { expect(fetch).not.toHaveBeenCalled(); expect(open.mock.calls.length).toBe(close.mock.calls.length); }
  finally { vi.restoreAllMocks(); await f?.close(); }
});

it('distinguishes static gaps from exact runtime registrations without considering them new work', () => {
  const live = app.routes;
  const surface = ledger.surfaces.erp;
  const authority = JSON.parse(readFileSync(resolve(import.meta.dirname, '../audit/legacy-route-authority.json'),'utf8'))
    .surfaces.erp as Array<{method:string;path:string}>;
  expect(authority.map(row => row.method+' '+row.path).sort()).toEqual(Object.keys(paths).sort());
  const exact = live.filter(row=>row.path.startsWith('/erpapi/') && row.method!=='ALL');
  expect([...new Set(exact.map(row=>row.method+' '+row.path))].sort()).toEqual(Object.keys(paths).sort());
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
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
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
const delivery = { ...logistics, so_id: ref.so_id, o_id: ref.o_id, items };
const cancellation = { so_id: ref.so_id };
const returnReceipt = { ...ref, as_id: 4, action_name: '确认收货', outer_as_id: 'ref-2' };
const platform = { providerShopId: 9, storeId: 0, supplierId: 0 };
const callbackPaths = {
  deliver: '/order/deliver_callback', cancel: '/order/cancel_callback',
  'refund-receive': '/refund/receive_callback', stock: '/stock/callback',
};
function signedCallbackUrl(kind: ErpCallbackKind) {
  const url = new URL('https://erp.invalid/erpapi' + callbackPaths[kind]);
  url.search = new URLSearchParams({
    method: ERP_CALLBACK_METHODS[kind], partnerid: 'erp', ts: String(Math.floor(Date.now() / 1000)),
    connection, cap: Buffer.alloc(32, 6).toString('base64url'),
  }).toString();
  url.searchParams.set('sign', erpPushSign(erpOrderedQuery(url.href)));
  return url.href;
}
function post(kind: ErpCallbackKind, payload: object) {
  return app.request(signedCallbackUrl(kind), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  }, env);
}
async function withConnection(check: (calls: readonly string[]) => Promise<void>, {
  stockCode = 'SAMPLE', orders = [ref], bindings = [platform], received = ref,
} = {}) {
  const runtime = {
    connection: { id: connection, revision: 1, capabilityVersion: 1, scopeRevision: 1, bindings },
    credential: { version: 1 }, config: { defaultShopId: 9, appKey: 'fixture', appSecret: 'fixture' }, accessToken: 'fixture',
  } as ErpRuntimeSnapshot;
  const snapshot = vi.spyOn(ErpOperationService.prototype, 'snapshot').mockResolvedValue(runtime);
  const recheck = vi.spyOn(ErpOperationService.prototype, 'recheck').mockResolvedValue(runtime.connection);
  const calls: string[] = [];
  const provider = vi.spyOn(ErpProviderClient.prototype, 'post').mockImplementation(async operation => {
    calls.push(operation);
    const page = { has_next: false };
    if (operation === 'order') return { ...page, orders: orders.map(order => ({ ...order, ...logistics, status: 'sent', ts: 1 })) };
    if (operation === 'received') return { ...page, datas: [{ ...received, io_id: 3, as_id: 4, status: 'received', ts: 1 }] };
    if (operation === 'inventory') return { ...page, inventorys: [{
      sku_id: stockCode, qty: 8, order_lock: 2, ts: 2, virtual_qty: 0, purchase_qty: 0, in_qty: 0,
      return_qty: 0, lock_qty: 0, customize_qty_1: 0, customize_qty_2: 0, customize_qty_3: 0,
    }] };
    throw Error('Unexpected ERP request');
  });
  try { await check(calls); }
  finally { snapshot.mockRestore(); recheck.mockRestore(); provider.mockRestore(); }
}

it('rejects unbound shops and conflicting order identities before admitting any receipt', async () => {
  const other = { ...ref, o_id: 12, shop_id: 10 };
  const both = [platform, { providerShopId: 10, storeId: 1, supplierId: 0 }];
  const journal = () => f.db.select().from(erpOperation).orderBy(erpOperation.id);
  const before = await journal();
  async function reject(kind: Exclude<ErpCallbackKind, 'stock'>, payload: object, status: number,
    fixture: Parameters<typeof withConnection>[1], expectedCalls = ['order']) {
    await withConnection(async calls => {
      const response = await post(kind, payload);
      const body = await response.json();
      expect(response.status, JSON.stringify(body)).toBe(status);
      expect(body).toMatchObject({ status, data: null });
      expect(body).not.toHaveProperty('operation');
      expect(calls).toEqual(expectedCalls);
      expect(await journal()).toEqual(before);
    }, fixture);
  }
  await reject('cancel', cancellation, 409, { orders: [other] });
  await reject('cancel', cancellation, 409, { orders: [ref, other], bindings: both });
  await reject('deliver', delivery, 409, { orders: [ref, other] });
  await reject('deliver', delivery, 409, { orders: [other], bindings: both });
  await reject('refund-receive', { ...returnReceipt, shop_id: 10 }, 409, {}, []);
  await reject('refund-receive', returnReceipt, 409, { orders: [ref, other] });
  await reject('refund-receive', { ...returnReceipt, o_id: 13 }, 409, {});
  // Both identifiers exist, but never on the same provider order.
  await reject('refund-receive', { ...returnReceipt, shop_id: 10 }, 409, { orders: [ref, other], bindings: both });
  await reject('refund-receive', returnReceipt, 503, { received: other }, ['order', 'received']);
});

it('records pending delivery, cancellation and return receipts without reporting fulfillment or payment', async () => {
  await withConnection(async () => {
    for (const [kind, payload] of [
      ['deliver', { ...logistics, so_id: ref.so_id, o_id: 11, items }],
      ['cancel', { so_id: ref.so_id }],
      ['refund-receive', { ...ref, as_id: 4, action_name: '确认收货', outer_as_id: 'ref-2' }],
    ] as const) {
      const rows = () => f.db.select().from(erpOperation).where(eq(erpOperation.kind, kind));
      for (let attempt = 1; attempt <= 2; attempt++) {
        if (kind === 'refund-receive' && attempt === 2) {
          // Extra corroborating fields must not create a new business key.
          const lines = [{...items[0],so_id:ref.so_id}];
          vi.mocked(ErpProviderClient.prototype.post)
            .mockResolvedValueOnce({has_next:false,orders:[{...ref,...logistics,status:'sent',ts:1,items:lines}]})
            .mockResolvedValueOnce({has_next:false,datas:[{...ref,io_id:3,as_id:4,status:'received',ts:1,
              outer_as_id:'ref-2',items:lines}]});
        }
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
    const snapshot = vi.mocked(ErpOperationService.prototype.snapshot);
    const current = await snapshot.mock.results.at(-1)!.value;
    const before = await f.db.select().from(erpOperation).orderBy(erpOperation.id);
    for (const change of [{ revision: 2 }, { capabilityVersion: 2 }, { scopeRevision: 2 }]) {
      snapshot.mockResolvedValueOnce({ ...current, connection: { ...current.connection, ...change } });
      expect((await post('cancel', { so_id: ref.so_id })).status).toBe(409);
    }
    snapshot.mockResolvedValueOnce({ ...current, credential: { ...current.credential, version: 2 } });
    expect((await post('cancel', { so_id: ref.so_id })).status).toBe(409);
    expect(await f.db.select().from(erpOperation).orderBy(erpOperation.id)).toEqual(before);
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
  }, { stockCode: 'PENDING' });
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
    provider.mockResolvedValueOnce({has_next:false,orders:[{...order,items:[{...items[0],so_id:'wrong-parent'}]}]});
    expect((await post('deliver',delivery)).status).toBe(409);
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

async function seedParcel(id: number) {
  const so_id = 'parcel_' + id, o_id = 1000 + id;
  await f.db.insert(order).values({ id, orderId: so_id, erpId: o_id, erpOrderId: so_id, uid: 11, paid: 1,
    payTime: 101, payType: 'yue', shippingType: 1, supplierAllocationStatus: 2,
    cartId: String(500 + id), payPrice: '20.00', totalPrice: '20.00', totalNum: 2 });
  await f.db.insert(cart).values({ id, oid: id, uid: 11, productId: 71, cartId: String(500 + id),
    skuUnique: 'row-A', cartNum: 2, splitSurplusNum: 2, surplusNum: 2,
    cartInfo: JSON.stringify({ id: String(500 + id), cart_num: 2, product_attr_unique: 'row-A',
      productInfo: { id: 71, supplier_id: 0, attrInfo: { code: 'SAMPLE' } } }) });
  const body = { ...logistics, l_id: 'TEST-' + id, so_id, o_id, items };
  const observed = { ...body, status: 'sent', shop_id: 9, ts: 1 };
  const push = (change = {}, payload = {}, siblings: object[] = []) => {
    vi.mocked(ErpProviderClient.prototype.post).mockResolvedValueOnce({
      has_next: false, orders: [{ ...observed, ...change }, ...siblings],
    });
    return post('deliver', { ...body, ...payload });
  };
  const state = async () => ({
    parcel: (await f.db.select().from(order).where(eq(order.id, id)))[0],
    history: await f.db.select().from(history).where(eq(history.oid, id)).orderBy(history.id),
    events: await f.db.select().from(outbox).where(eq(outbox.aggregateId, id)),
    receipts: (await f.db.select().from(erpOperation)).filter(r => r.scope?.activeOrderId === id),
  });
  return { body, observed, push, state };
}

it('ships one verified whole ERP parcel in the receipt transaction and acknowledges exact replays once', async () => {
  await withConnection(async () => {
    const { push, state } = await seedParcel(21);
    const response = await push();
    const success = await response.json();
    expect(response.status, JSON.stringify(success)).toBe(200);
    expect(success).toEqual({ status: 200, msg: 'ok' });
    const after = await state();
    expect(after.parcel).toMatchObject({ status: 1, paid: 1, deliveryType: 'express',
      deliveryCode: 'SF', deliveryName: '模拟物流', deliveryId: 'TEST-21' });
    expect(after.receipts).toMatchObject([{ state: 'business_committed', attemptCount: 1,
      leaseHash: null, paymentAdmissionId: null, scope: { rootOrderId: 21, activeOrderId: 21, customerUid: 11,
        storeId: 0, supplierId: 0, providerShopId: 9, cartRows: [{ id: 21, quantity: 2, code: 'SAMPLE' }] },
      businessResult: { completed: true, orderId: 21, remainingOrderId: null, providerStatus: 'sent' } }]);
    expect(after.history).toMatchObject([{ changeType: 'delivery_goods' },
      { changeType: 'erp_delivery', changeMessage: after.receipts[0].id }]);
    expect(after.events).toMatchObject([{ status: 'PENDING', eventKey: 'order.delivery.notice:21' }]);
    expect(await (await push()).json()).toEqual(success);
    expect((await push({}, { items: [{ ...items[0], qty: 1 }] })).status).toBe(409);
    expect((await push({ ts: 2, l_id: 'OTHER' }, { l_id: 'OTHER' })).status).toBe(503);
    expect(await state()).toEqual(after);
  });
});

it('keeps partial, unsent, multi-order and missing-row observations pending without shipping', async () => {
  await withConnection(async () => {
    const { push, observed, state } = await seedParcel(22), before = await state();
    const partial = { items: [{ ...items[0], qty: 1 }] };
    const anonymous = { items: [{ sku_id: 'SAMPLE', qty: 2 }] };
    for (const response of [await push({ status: 'waiting' }), await push({ items: [{ ...items[0], item_status: 'waiting' }] }),
      await push({}, partial), await push(anonymous, anonymous), await push({}, {}, [{ ...observed, o_id: 999 }])]) {
      expect(response.status).toBe(503);
      expect(await response.json()).toMatchObject({ operation: { error_code: 'pending_order_mapping', result: null } });
    }
    expect(await state()).toEqual(before);
  });
});

it('rejects hidden aliases, delegated ownership, wrong quantities, stale freight and failed final writes', async () => {
  await withConnection(async () => {
    const { push, state, body } = await seedParcel(23);
    const before = await state();
    await f.db.insert(order).values({ id: 24, orderId: 'hidden', erpOrderId: body.so_id, isDel: 1 });
    expect((await push()).status).toBe(409);
    await f.db.delete(order).where(eq(order.id, 24));
    for (const change of [{ storeId: 7 }, { supplierId: 4 }, { pid: 42 }, { paid: 0 }, { refundStatus: 1 }]) {
      await f.db.update(order).set(change).where(eq(order.id, 23));
      expect((await push()).status).toBe(409);
      await f.db.update(order).set({ storeId: 0, supplierId: 0, pid: 0, paid: 1, refundStatus: 0 }).where(eq(order.id, 23));
    }
    await f.db.update(cart).set({ cartNum: 1 }).where(eq(cart.id, 23));
    expect((await push()).status).toBe(409);
    await f.db.update(cart).set({ cartNum: 2 }).where(eq(cart.id, 23));
    const wrong = { lc_id: 'UNKNOWN' };
    expect((await push(wrong, wrong)).status).toBe(409);
    expect(await state()).toEqual(before);
    const complete = vi.spyOn(ErpOperationService.prototype, 'complete').mockRejectedValueOnce(Error('synthetic receipt failure'));
    try {
      const failed = await push();
      expect(failed.status).toBe(503);
      expect(await failed.json()).toEqual({ status: 503, msg: 'ERP 回调未能确认，请稍后重试', data: null });
      expect(complete).toHaveBeenCalledOnce();
      expect(await state()).toEqual(before);
    } finally { complete.mockRestore(); }
    expect((await push()).status).toBe(200);
  });
});

it('never acknowledges connection failures as a successful ERP push', async () => {
  await withConnection(async () => {
    const before = await f.db.select().from(erpOperation).orderBy(erpOperation.id);
    for (const kind of ['deliver', 'cancel'] as const) {
      vi.mocked(ErpOperationService.prototype.snapshot).mockRejectedValueOnce(Error('private database details'));
      const response = await post(kind, kind === 'cancel' ? { so_id: ref.so_id }
        : { ...logistics, so_id: ref.so_id, o_id: 11, items });
      expect(response.status).toBe(503);
      expect(await response.text()).not.toMatch(/private database details|operation_id|order_2/u);
    }
    expect(await f.db.select().from(erpOperation).orderBy(erpOperation.id)).toEqual(before);
  });
});

it('requires a one-to-one row match for repeated SKU codes and rolls back a modified order write', async () => {
  await withConnection(async () => {
    const { push, state } = await seedParcel(25);
    const second = { ...items[0], outer_oi_id: 'row-B', qty: 1 };
    await f.db.update(order).set({ totalNum: 3, cartId: '525,526' }).where(eq(order.id, 25));
    await f.db.insert(cart).values({ id: 26, oid: 25, uid: 11, productId: 71, cartId: '526',
      skuUnique: 'row-B', cartNum: 1, splitSurplusNum: 1, surplusNum: 1,
      cartInfo: JSON.stringify({ id: '526', cart_num: 1, product_attr_unique: 'row-B',
        productInfo: { id: 71, supplier_id: 0, attrInfo: { code: 'SAMPLE' } } }) });
    const both = { items: [second, ...items] }, before = await state();
    expect((await push()).status).toBe(409);
    const other = { items: [{ ...second, outer_oi_id: 'row-C' }, ...items] };
    expect((await push(other, other)).status).toBe(409);
    await f.exec(`CREATE FUNCTION erp_change_tracking() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN NEW.delivery_id := 'unexpected'; RETURN NEW; END $$;
      CREATE TRIGGER erp_alter_delivery BEFORE UPDATE ON store_order FOR EACH ROW EXECUTE FUNCTION erp_change_tracking()`);
    try {
      expect((await push(both, both)).status).toBe(409);
      expect(await state()).toEqual(before);
    } finally { await f.exec('DROP TRIGGER erp_alter_delivery ON store_order; DROP FUNCTION erp_change_tracking()'); }
    expect((await push(both, both)).status).toBe(200);
    expect((await state()).receipts).toMatchObject([{ scope: { cartRows: [
      { id: 25, code: 'SAMPLE', quantity: 2 }, { id: 26, code: 'SAMPLE', quantity: 1 },
    ] } }]);
  });
});

it('rechecks the connection inside the fulfillment transaction and refuses a late revocation', async () => {
  await withConnection(async () => {
    const { push, state } = await seedParcel(27), before = await state();
    const authorize = ErpOperationService.prototype.authorize;
    const guard = vi.spyOn(ErpOperationService.prototype, 'authorize').mockImplementationOnce(async function (
      this: ErpOperationService, tx, admission,
    ) {
      const [written] = await tx.select().from(order).where(eq(order.id, 27));
      expect(written.status).toBe(1);
      vi.mocked(ErpOperationService.prototype.recheck).mockRejectedValueOnce(new ForbiddenException());
      return authorize.call(this, tx, admission);
    });
    try {
      expect((await push()).status).toBe(403);
      expect(guard).toHaveBeenCalledOnce();
      expect(await state()).toEqual(before);
    } finally { guard.mockRestore(); }
  });
});

it('rejects ambiguous cancellation even when both orders belong to the same authorized shop', async () => {
  await withConnection(async () => {
    const provider = vi.mocked(ErpProviderClient.prototype.post);
    const row = { ...ref, so_id: 'split-cancel', status: 'sent', ts: 3 };
    const before = await f.db.select().from(erpOperation).orderBy(erpOperation.id);
    provider.mockResolvedValueOnce({ has_next: false, orders: [row, { ...row, o_id: 12 }] });
    const response = await post('cancel', { so_id: row.so_id });
    expect(response.status).toBe(409);
    expect(await response.text()).not.toMatch(/split-cancel|SAMPLE|operation_id/);
    expect(await f.db.select().from(erpOperation).orderBy(erpOperation.id)).toEqual(before);
  });
});

it('binds committed stock replays to the full provider snapshot, SKU mapping and authorized scope', async () => {
  const code = 'REPLAY';
  await f.db.insert(storeProduct).values({ id: 61, stock: 1 });
  await f.db.insert(storeProductAttrValue).values({ id: 61, productId: 61, code, stock: 1, sumStock: 1, unique: 'item0061' });
  const stock = () => post('stock', { datas: [{ shop_id: 9, sku_id: code, qty: 6 }] });
  await withConnection(async () => {
    const provider = vi.mocked(ErpProviderClient.prototype.post);
    const snapshot = vi.mocked(ErpOperationService.prototype.snapshot);
    const state = async () => ({
      receipts: await f.db.select().from(erpOperation).orderBy(erpOperation.id),
      ledger: await f.db.select().from(storeProductStockRecord).where(eq(storeProductStockRecord.productId, 61)),
      products: await f.db.select().from(storeProduct).where(eq(storeProduct.id, 61)),
      skus: await f.db.select().from(storeProductAttrValue).where(eq(storeProductAttrValue.productId, 61)).orderBy(storeProductAttrValue.id),
    });
    expect((await stock()).status).toBe(200);
    const before = await state();
    const fact = await provider.mock.results.at(-1)!.value as { inventorys: Record<string, unknown>[] };
    const current = await snapshot.mock.results.at(-1)!.value;
    // Same version, quantity and available count, but a newly unsupported dimension.
    provider.mockResolvedValueOnce({ ...fact, inventorys: [{ ...fact.inventorys[0], purchase_qty: 1 }] });
    expect((await stock()).status).toBe(409);
    snapshot.mockResolvedValueOnce({ ...current, connection: { ...current.connection, scopeRevision: 2 } });
    expect((await stock()).status).toBe(409);
    expect((await stock()).status).toBe(200);
    expect(await state()).toEqual(before);
    await f.db.update(storeProductAttrValue).set({ code: 'OLD' }).where(eq(storeProductAttrValue.id, 61));
    await f.db.insert(storeProductAttrValue).values({ id: 62, productId: 61, code, stock: 6, sumStock: 6, unique: 'item0062' });
    const remapped = await state();
    expect((await stock()).status).toBe(409);
    expect(await state()).toEqual(remapped);
  }, { stockCode: code });
});

it.each([
  ['external refund number', {outer_as_id:'other-refund'}],
  ['receipt order line', {items:[{...items[0],so_id:'other-order'}]}],
  ['conflicting order aliases', {items:[{...items[0],so_id:'other-order',raw_so_id:ref.so_id}]}],
] as const)('rejects a contradictory ERP return %s without claiming a receipt',async (_name,change)=>{
  await withConnection(async()=>{
    const before=await f.db.select().from(erpOperation).orderBy(erpOperation.id);
    const provider=vi.mocked(ErpProviderClient.prototype.post);
    const order={...ref,...logistics,status:'sent',ts:1};
    const receipt={...ref,io_id:3,as_id:4,status:'received',ts:1,outer_as_id:'ref-2',...change};
    provider.mockResolvedValueOnce({has_next:false,orders:[order]}).mockResolvedValueOnce({has_next:false,datas:[receipt]});
    const response=await post('refund-receive',{...ref,as_id:4,action_name:'确认收货',outer_as_id:'ref-2'});
    expect(response.status).toBe(409);
    expect(await response.text()).not.toMatch(/other-refund|other-order|ref-2|operation_id|pending_order_mapping/u);
    expect(await f.db.select().from(erpOperation).orderBy(erpOperation.id)).toEqual(before);
  });
});

it.each([
  ['during the SKU lookup', 71, 'EARLY', 'plan', 31],
  ['after the receipt update', 72, 'LATE', 'complete', 31],
  ['after the clock moves backwards', 73, 'FUTURE', 'complete', -2],
] as const)('rolls stock back when provider facts expire %s', async (_, id, code, stage, jump) => {
  await f.db.insert(storeProduct).values({ id, stock: 1 });
  await f.db.insert(storeProductAttrValue).values({ id, productId: id, code, stock: 1, sumStock: 3, unique: 'item00' + id });
  const state = async () => ({
    ledger: await f.db.select().from(storeProductStockRecord).where(eq(storeProductStockRecord.productId, id)),
    products: await f.db.select().from(storeProduct).where(eq(storeProduct.id, id)),
    skus: await f.db.select().from(storeProductAttrValue).where(eq(storeProductAttrValue.id, id)),
  });
  const stock = () => post('stock', { datas: [{ shop_id: 9, sku_id: code, qty: 6 }] });
  await withConnection(async () => {
    const before = await state();
    const receipts = async () => (await f.db.select().from(erpOperation).where(eq(erpOperation.kind, 'stock')))
      .filter(row => row.scope?.skuRows?.some(sku => sku.id === id));
    const time = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(time);
    const plan = ErpStockService.prototype.plan, complete = ErpOperationService.prototype.complete;
    const step = stage === 'plan'
      ? vi.spyOn(ErpStockService.prototype, 'plan').mockImplementationOnce(async function(this: ErpStockService, ...args) {
        const result = await plan.apply(this, args);
        clock.mockReturnValue(time + jump * 1000);
        return result;
      })
      : vi.spyOn(ErpOperationService.prototype, 'complete').mockImplementationOnce(async function(this: ErpOperationService, ...args) {
        const result = await complete.apply(this, args);
        clock.mockReturnValue(time + jump * 1000);
        return result;
      });
    try {
      const reply = await stock();
      expect(step).toHaveBeenCalledOnce();
      expect(reply.status).toBe(409);
      expect(await state()).toEqual(before);
      if (stage === 'plan') expect(await receipts()).toHaveLength(0);
      else expect(await receipts()).toMatchObject([{state:'observed', completedAt:null, businessResult:null}]);
      clock.mockReturnValue(time + 125000);
      expect((await stock()).status).toBe(200);
      expect((await state()).ledger).toHaveLength(1);
      expect(await receipts()).toMatchObject([{state:'business_committed'}]);
    } finally { step.mockRestore(); clock.mockRestore(); }
  }, { stockCode: code });
});

it.each([
  [74, 'AUDIT-CHANGE', 'UPDATE store_product_stock_record SET number = number + 1 WHERE product_id = NEW.id'],
  [75, 'AUDIT-REMOVE', 'DELETE FROM store_product_stock_record WHERE product_id = NEW.id'],
  [9073, 'DRIFT-LEASE', "UPDATE erp_operation SET attempt_count = attempt_count + 1 WHERE kind = 'stock' AND scope->'skuRows' @> jsonb_build_array(jsonb_build_object('productId', NEW.id))"],
  [9074, 'DEFER-LEDGER', 'UPDATE store_product_stock_record SET number = number + 1 WHERE product_id = NEW.id', true],
  [9075, 'DEFER-SKU', 'UPDATE store_product_attr_value SET stock = stock + 1 WHERE product_id = NEW.id', true],
  [9076, 'DEFER-RECEIPT', "DELETE FROM erp_operation WHERE kind = 'stock' AND scope->'skuRows' @> jsonb_build_array(jsonb_build_object('productId', NEW.id))", true],
] as const)('rolls back a late stock ledger mutation for SKU %i before acknowledging ERP', async (id, code, change, deferred?: boolean) => {
  const unique='item'+String(id).padStart(4,'0');
  await f.db.insert(storeProduct).values({ id, stock: 1 });
  await f.db.insert(storeProductAttrValue).values({ id, productId: id, code, stock: 1, sumStock: 3, unique });
  const state = async () => ({
    ledger: await f.db.select().from(storeProductStockRecord).where(eq(storeProductStockRecord.productId, id)),
    products: await f.db.select().from(storeProduct).where(eq(storeProduct.id, id)),
    skus: await f.db.select().from(storeProductAttrValue).where(eq(storeProductAttrValue.id, id)),
  });
  const receipts = async () => (await f.db.select().from(erpOperation).where(eq(erpOperation.kind, 'stock')))
    .filter(row => row.scope?.skuRows?.some(sku => sku.id === id));
  const stock = () => post('stock', { datas: [{ shop_id: 9, sku_id: code, qty: 6 }] });
  await withConnection(async () => {
    const before = await state();
    await f.exec(`CREATE FUNCTION erp_change_ledger() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN ${change}; RETURN NEW; END $$;
      CREATE ${deferred?'CONSTRAINT ':''}TRIGGER erp_change_ledger AFTER UPDATE ON store_product
      ${deferred?'DEFERRABLE INITIALLY DEFERRED':''} FOR EACH ROW EXECUTE FUNCTION erp_change_ledger()`);
    try {
      expect((await stock()).status).toBe(409);
      expect(await state()).toEqual(before);
      expect(await receipts()).toMatchObject([{state:'observed',completedAt:null,businessResult:null}]);
    } finally { await f.exec('DROP TRIGGER erp_change_ledger ON store_product; DROP FUNCTION erp_change_ledger()'); }
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 125000);
    try {
      expect((await stock()).status).toBe(200);
      expect((await stock()).status).toBe(200);
      expect((await state()).ledger).toMatchObject([{productId:id,unique,number:5,pm:1}]);
      expect(await receipts()).toMatchObject([{state:'business_committed',businessResult:{updated:1}}]);
    } finally { clock.mockRestore(); }
  }, { stockCode: code });
});

it('rejects ambiguous inventory selectors before any ERP lookup or operation', async () => {
  await withConnection(async () => {
    const before = await f.db.select().from(erpOperation).orderBy(erpOperation.id);
    for (const sku_id of ['SKU-A,SKU-B', ',SKU-A', '  ', 'SKU-A ']) {
      const reply = await post('stock', { datas: [{shop_id:9,sku_id:'SAMPLE',qty:6}, {shop_id:9,sku_id,qty:1}] });
      expect(reply.status, sku_id).toBe(400);
    }
    expect(ErpOperationService.prototype.snapshot).not.toHaveBeenCalled();
    expect(ErpProviderClient.prototype.post).not.toHaveBeenCalled();
    expect(await f.db.select().from(erpOperation).orderBy(erpOperation.id)).toEqual(before);
  });
});

it('checks the complete stock ledger for a mixed batch and writes nothing for unchanged counts', async () => {
  const productId = 76;
  const rows = [
    { id: 76, code: 'BATCH-A', stock: 1 },
    { id: 77, code: 'BATCH-B', stock: 8 },
    { id: 78, code: 'BATCH-C', stock: 6 },
  ];
  await f.db.insert(storeProduct).values({id:productId,stock:15});
  await f.db.insert(storeProductAttrValue).values(rows.map(row=>({
    ...row,productId,sumStock:10,unique:'item00'+row.id,
  })));
  await withConnection(async () => {
    const provider = vi.mocked(ErpProviderClient.prototype.post);
    const send = async (ts: number) => {
      provider.mockResolvedValueOnce({has_next:false,inventorys:rows.map(({code})=>({
        sku_id:code,qty:8,order_lock:2,ts,virtual_qty:0,purchase_qty:0,in_qty:0,return_qty:0,
        lock_qty:0,customize_qty_1:0,customize_qty_2:0,customize_qty_3:0,
      })).reverse()});
      return post('stock',{datas:rows.map(({code})=>({shop_id:9,sku_id:code,qty:6}))});
    };
    for (const ts of [5,5,6,6]) expect((await send(ts)).status).toBe(200);
    const receipts=(await f.db.select().from(erpOperation).where(eq(erpOperation.kind,'stock')))
      .filter(row=>row.scope?.skuRows?.some(sku=>sku.productId===productId));
    expect(receipts.map(row=>row.businessResult?.updated).sort()).toEqual([0,2]);
    for(const row of receipts){
      expect(row.scope).toMatchObject({stockLedgerVersion:1});
      expect(erpOperationDto(row).result).toStrictEqual({updated:row.businessResult!.updated});
      expect(row.businessResult).toMatchObject({stockLedger:{ids:expect.any(Array),digest:expect.stringMatching(/^[a-f0-9]{64}$/)}});
    }
    expect(receipts.find(row=>!row.businessResult?.updated)?.businessResult).toMatchObject({stockLedger:{ids:[]}});
    expect(await f.db.select().from(storeProductStockRecord).where(eq(storeProductStockRecord.productId,productId))
      .orderBy(storeProductStockRecord.id)).toMatchObject([
        {unique:'item0076',number:5,pm:1},{unique:'item0077',number:2,pm:0},
      ]);
    expect(await f.db.select().from(storeProduct).where(eq(storeProduct.id,productId))).toMatchObject([{stock:18}]);
  });
});

it('rejects foreign inventory shop claims before mapping, including a mixed page and a replay', async () => {
  const productId=80, codes=['SHOP-A','SHOP-B'];
  await f.db.insert(storeProduct).values({id:productId,stock:2});
  await f.db.insert(storeProductAttrValue).values(codes.map((code,i)=>({
    id:80+i,productId,code,stock:1,sumStock:1,unique:'shop000'+i,
  })));
  await withConnection(async () => {
    const provider=vi.mocked(ErpProviderClient.prototype.post);
    const send=(page:Record<string,unknown>,last:Record<string,unknown>)=>{
      provider.mockResolvedValueOnce({...page,has_next:false,inventorys:codes.map((sku_id,i)=>({
        sku_id,qty:8,order_lock:2,ts:3,virtual_qty:0,purchase_qty:0,in_qty:0,return_qty:0,
        lock_qty:0,customize_qty_1:0,customize_qty_2:0,customize_qty_3:0,...(i===1?last:{}),
      }))});
      return post('stock',{datas:codes.map(sku_id=>({shop_id:9,sku_id,qty:6}))});
    };
    const snapshot=async()=>({
      receipts:await f.db.select().from(erpOperation).orderBy(erpOperation.id),
      ledger:await f.db.select().from(storeProductStockRecord).where(eq(storeProductStockRecord.productId,productId)).orderBy(storeProductStockRecord.id),
      product:await f.db.select().from(storeProduct).where(eq(storeProduct.id,productId)),
      skus:await f.db.select().from(storeProductAttrValue).where(eq(storeProductAttrValue.productId,productId)).orderBy(storeProductAttrValue.id),
    });
    const before=await snapshot();
    expect((await send({shop_id:9},{shop_id:99})).status).toBe(409);
    expect((await send({shop_id:99},{shop_id:9})).status).toBe(409);
    for(const shop_id of ['9',0,null])expect((await send({},{shop_id})).status).toBe(409);
    for(const page of [{page_index:2},{page_count:2},{data_count:3},{page_size:1},{page_size:101}])
      expect((await send(page,{})).status).toBe(503);
    expect((await send({app_key:'foreign'},{})).status).toBe(409);
    expect((await send({app_key:'fixture'},{app_key:'foreign'})).status).toBe(409);
    expect(await snapshot()).toEqual(before);
    expect((await send({shop_id:9},{shop_id:9})).status).toBe(200);
    const done=await snapshot();
    expect(done.ledger).toHaveLength(2);
    expect(done.product).toMatchObject([{stock:12}]);
    expect(done.receipts).toHaveLength(before.receipts.length+1);
    expect((await send({},{shop_id:99})).status).toBe(409);
    expect((await send({},{})).status).toBe(200);
    expect(await snapshot()).toEqual(done);
  });
});

async function seedWarehouse(id:number) {
  const { observed, state }=await seedParcel(id);
  const outer_as_id='after-'+id;
  await f.db.update(order).set({status:1,deliveryType:'express',deliveryId:observed.l_id,deliveryName:observed.logistics_company,
    deliveryCode:observed.lc_id,refundStatus:1,refundType:4}).where(eq(order.id,id));
  const cartInfo=await f.db.transaction(tx=>reserveRefundQuantities(tx as unknown as typeof f.db,
    {id,uid:11},[{cartId:500+id,cartNum:1}]));
  await f.db.insert(storeOrderRefund).values({id,storeOrderId:id,orderId:outer_as_id,uid:11,applyType:2,refundType:5,
    refundNum:1,applyPrice:'10.00',refundPrice:'10.00',refundExpress:'BY-USER-'+id,cartInfo});
  const input={action_name:'确认收货',outer_as_id,so_id:observed.so_id,o_id:observed.o_id,shop_id:9,as_id:2000+id,
    items:[{...items[0],qty:1}]};
  const warehouse={...input,status:'received',io_id:3000+id,ts:2};
  const push=(change:object={},payload:object={},remote:object={})=>{
    vi.mocked(ErpProviderClient.prototype.post).mockReset()
      .mockResolvedValueOnce({has_next:false,orders:[{...observed,...remote}]})
      .mockResolvedValueOnce({has_next:false,datas:[{...warehouse,...change}]});
    return post('refund-receive',{...input,...payload});
  };
  const details=async()=>({
    ...await state(),
    lines:await f.db.select().from(cart).where(eq(cart.oid,id)).orderBy(cart.id),
    refund:(await f.db.select().from(storeOrderRefund).where(eq(storeOrderRefund.id,id)))[0],
  });
  return {input,push,details,warehouse};
}

it('binds a verified warehouse receipt to the exact reserved quantity and leaves money for review',async()=>{
  await withConnection(async()=>{
    const {push,details}=await seedWarehouse(101);
    const before=await details();
    const response=await push();
    expect(response.status).toBe(503);
    const json=await response.json();
    expect(json).toMatchObject({code:503,operation:{state:'observed',error_code:'pending_refund_review',completed_at:null,result:null}});
    expect(JSON.stringify(json)).not.toMatch(/after-101|SAMPLE|BY-USER|row-A|cartRows|customerUid/u);
    const after=await details();
    expect(after.receipts).toMatchObject([{kind:'refund-receive',state:'observed',leaseHash:null,attemptCount:1,
      paymentAdmissionId:null,businessResult:null,scope:{rootOrderId:101,activeOrderId:101,customerUid:11,
        providerShopId:9,storeId:0,supplierId:0,refundId:101,refundNo:'after-101',cartRows:[{id:101,code:'SAMPLE',quantity:1}]}}]);
    expect(after.history).toMatchObject([{oid:101,changeType:'erp_return_received'}]);
    expect(after.history[0].changeMessage).toContain(after.receipts[0].id);
    expect({...after,receipts:[],history:[]}).toEqual(before);
    expect(await (await push()).json()).toEqual(json);
    expect((await push({io_id:99999})).status).toBe(409);
    expect((await push({}, {remark:'changed'})).status).toBe(409);
    expect(await details()).toEqual(after);
  });
});

it('rejects warehouse identity conflicts and stale or out-of-scope local reservations without claiming',async()=>{
  await withConnection(async()=>{
    const id=102,{push,details,input}=await seedWarehouse(id);
    const before=await details();
    const receipts=()=>f.db.select().from(erpOperation).orderBy(erpOperation.id);
    const original=await receipts();
    for(const conflict of [{shop_id:99},{o_id:9},{io_id:50},{as_id:98},{outer_as_id:'foreign'},{raw_so_id:'foreign'}]){
      expect((await push({items:[{...input.items[0],...conflict}]})).status).toBe(409);
    }
    expect((await push({}, {}, {items:[{...items[0],shop_id:99}]})).status).toBe(409);
    expect((await push({}, {}, {l_id:'other-waybill'})).status).toBe(409);
    expect((await push({items},{items})).status).toBe(409);
    for (const change of [{storeId:4},{supplierId:9},{paid:0},{refundType:0},{isDel:1}]) {
      await f.db.update(order).set(change).where(eq(order.id,id));
      expect((await push()).status).toBe(409);
      await f.db.update(order).set(before.parcel).where(eq(order.id,id));
    }
    const originalInfo=JSON.parse(before.lines[0].cartInfo!);
    for (const change of [{refundNum:0},{skuUnique:'other'},{isGift:1},{deliveryId:99},
      {cartInfo:JSON.stringify({...originalInfo,uid:123})},
      {cartInfo:JSON.stringify({...originalInfo,product_info:{supplier_id:9}})}]) {
      await f.db.update(cart).set(change).where(eq(cart.id,id));
      expect((await push()).status).toBe(409);
      await f.db.update(cart).set(before.lines[0]).where(eq(cart.id,id));
    }
    for(const change of [{uid:12},{refundExpress:''},{isCancel:1},{cartInfo:'{"quantityReservation":{}}'}]){
      await f.db.update(storeOrderRefund).set(change).where(eq(storeOrderRefund.id,id));
      expect((await push()).status).toBe(409);
      await f.db.update(storeOrderRefund).set(before.refund).where(eq(storeOrderRefund.id,id));
    }
    await f.db.insert(storeOrderRefund).values({...before.refund,id:902,isDel:1});
    expect((await push()).status).toBe(409);
    expect(await details()).toEqual(before);
    expect(await receipts()).toEqual(original);
  });
});

it('keeps warehouse observations unassigned without a confirmed external number or received state',async()=>{
  await withConnection(async()=>{
    for(const [id,change] of [[103,{outer_as_id:undefined}],[104,{status:'processing'}],[106,{}]] as const){
      const {push,details}=await seedWarehouse(id);
      if(id===106)await f.db.update(storeOrderRefund).set({cartInfo:'[]'}).where(eq(storeOrderRefund.id,id));
      const before=await details();
      const res=await push(change);
      expect(res.status).toBe(503);
      expect(await res.json()).toMatchObject({operation:{error_code:'pending_order_mapping'}});
      expect(await details()).toEqual(before);
    }
  });
});

it('rolls back warehouse history and receipt on trigger drift or an expired observation',async()=>{
  await withConnection(async()=>{
    const {push,details}=await seedWarehouse(105);
    const before=await details();
    await f.exec(`CREATE FUNCTION erp_break_return() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN UPDATE store_order_refund SET remark='changed' WHERE id=105; RETURN NEW; END $$;
      CREATE TRIGGER erp_drift AFTER INSERT ON store_order_status FOR EACH ROW
      WHEN (NEW.change_type='erp_return_received') EXECUTE FUNCTION erp_break_return()`);
    try{
      expect((await push()).status).toBe(409);
      expect(await details()).toEqual(before);
    }finally{await f.exec('DROP TRIGGER erp_drift ON store_order_status;DROP FUNCTION erp_break_return()');}
    const original=ErpOperationService.prototype.pending,time=Date.now(),clock=vi.spyOn(Date,'now').mockReturnValue(time);
    const step=vi.spyOn(ErpOperationService.prototype,'pending').mockImplementationOnce(async function(this:ErpOperationService,...args){
      const result=await original.apply(this,args);
      clock.mockReturnValue(time+31000);
      return result;
    });
    try{
      expect((await push()).status).toBe(409);
      expect(await details()).toEqual(before);
    }finally{step.mockRestore();clock.mockRestore();}
    expect(await (await push()).json()).toMatchObject({operation:{error_code:'pending_refund_review'}});
    const after=await details();
    await f.db.update(history).set({changeTime:1}).where(eq(history.oid,105));
    expect((await push()).status).toBe(409);
    expect((await details()).receipts).toEqual(after.receipts);
  });
});

it('rolls back late delivery changes made while persisting the final ERP receipt', async () => {
  await withConnection(async () => {
    const id=111, { push, state }=await seedParcel(id);
    const snapshot=async()=>({...await state(),lines:await f.db.select().from(cart).where(eq(cart.oid,id))});
    const original=await snapshot();
    for (const statement of [
      "UPDATE store_order SET delivery_id='wrong' WHERE id=111",
      "UPDATE store_order_cart_info SET sku_unique='other' WHERE oid=111",
      "UPDATE store_order_status SET change_message='other' WHERE oid=111 AND change_type='delivery_goods'",
      'DELETE FROM store_order_outbox WHERE aggregate_id=111',
    ]) {
      await f.exec(`CREATE FUNCTION erp_alter_sent() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN ${statement}; RETURN NEW; END $$;
        CREATE TRIGGER erp_late_change AFTER UPDATE ON erp_operation FOR EACH ROW
        WHEN (NEW.kind='deliver' AND NEW.state='business_committed') EXECUTE FUNCTION erp_alter_sent()`);
      try {
        expect((await push()).status,statement).toBe(409);
        expect(await snapshot()).toEqual(original);
      } finally { await f.exec('DROP TRIGGER erp_late_change ON erp_operation; DROP FUNCTION erp_alter_sent()'); }
    }
    const time=Date.now(), clock=vi.spyOn(Date,'now').mockReturnValue(time);
    const complete=ErpOperationService.prototype.complete;
    const step=vi.spyOn(ErpOperationService.prototype,'complete').mockImplementationOnce(async function(this:ErpOperationService,...args){
      const record=await complete.apply(this,args);
      clock.mockReturnValue(time+31000);
      return record;
    });
    try {
      expect((await push()).status).toBe(409);
      expect(await snapshot()).toEqual(original);
    } finally { step.mockRestore();clock.mockRestore(); }
    expect((await push()).status).toBe(200);
    const after=await snapshot();
    expect(after.lines).toEqual(original.lines);
    expect(after.events).toHaveLength(1);
    expect(after.receipts).toHaveLength(1);
    expect((await push()).status).toBe(200);
    expect(await snapshot()).toEqual(after);
  });
});

it('respects the ERP attempt limit while preserving pending receipts and rejecting changed requests',async()=>{
  await withConnection(async()=>{
    const id=112, {observed,body,state}=await seedParcel(id);
    const send=(kind:'deliver'|'cancel'|'refund-receive',change:object={})=>{
      const provider=vi.mocked(ErpProviderClient.prototype.post);
      provider.mockResolvedValueOnce({has_next:false,orders:[{...observed,status:'processing'}]});
      if(kind==='refund-receive')provider.mockResolvedValueOnce({has_next:false,datas:[
        {...observed,io_id:3112,as_id:2112,status:'processing'},
      ]});
      const input=kind==='cancel'?{so_id:body.so_id}:kind==='deliver'?body:{
        so_id:body.so_id,o_id:body.o_id,shop_id:9,as_id:2112,outer_as_id:'ref-limit',action_name:'确认收货',items,
      };
      return post(kind,{...input,...change});
    };
    const before=await state();
    await f.exec('ALTER TABLE erp_operation ADD CONSTRAINT erp_test_attempt_range CHECK (attempt_count BETWEEN 1 AND 100)');
    try {
      for (const kind of ['cancel','deliver','refund-receive'] as const){
        const first=await send(kind);
        expect(first.status).toBe(503);
        const {operation}=await first.json() as {operation:{operation_id:string}};
        const key=eq(erpOperation.id,operation.operation_id);
        await f.db.update(erpOperation).set({attemptCount:99}).where(key);
        const last=await send(kind);
        expect(last.status).toBe(503);
        const receipt=await last.json();
        expect(receipt).toMatchObject({operation:{operation_id:operation.operation_id,error_code:'pending_order_mapping'}});
        const stored=await f.db.select().from(erpOperation).where(key);
        expect(stored).toMatchObject([{attemptCount:100,leaseHash:null}]);
        const replay=await send(kind);
        expect(replay.status).toBe(503);
        expect(await replay.json()).toEqual(receipt);
        if(kind!=='deliver')expect((await send(kind,{remark:'changed'})).status).toBe(409);
        const snapshot=vi.mocked(ErpOperationService.prototype.snapshot);
        const active=await snapshot.mock.results.at(-1)!.value;
        snapshot.mockResolvedValueOnce({...active,credential:{...active.credential,version:2}});
        expect((await send(kind)).status).toBe(409);
        expect(await f.db.select().from(erpOperation).where(key)).toEqual(stored);
      }
    } finally { await f.exec('ALTER TABLE erp_operation DROP CONSTRAINT erp_test_attempt_range'); }
    expect(await state()).toEqual(before);
  });
});

it('preserves an exhausted pending stock receipt without allowing its scope or facts to change',async()=>{
  const id=113,code='ATTEMPT-113';
  await f.db.insert(storeProduct).values({id,stock:1});
  await f.db.insert(storeProductAttrValue).values({id,productId:id,code,stock:1,sumStock:1,unique:'att00113'});
  await withConnection(async()=>{
    const stock=(qty=7)=>post('stock',{datas:[{shop_id:9,sku_id:code,qty}]});
    const first=await stock();
    expect(first.status).toBe(503);
    const {operation}=await first.json() as {operation:{operation_id:string}};
    const key=eq(erpOperation.id,operation.operation_id);
    await f.db.update(erpOperation).set({attemptCount:100}).where(key);
    const read=async()=>({
      receipt:await f.db.select().from(erpOperation).where(key),
      stock:await f.db.select().from(storeProductAttrValue).where(eq(storeProductAttrValue.productId,id)),
      ledger:await f.db.select().from(storeProductStockRecord).where(eq(storeProductStockRecord.productId,id)),
    });
    const before=await read();
    expect((await stock()).status).toBe(503);
    expect((await stock(6)).status).toBe(409);
    expect(await read()).toEqual(before);
    await f.db.update(erpOperation).set({errorCode:null,leaseHash:'0'.repeat(64),leaseExpiresAt:1}).where(key);
    const expired=await read();
    expect((await stock()).status).toBe(503);
    expect(await read()).toEqual(expired);
  }, { stockCode: code });
});

it('accepts a newer warehouse confirmation without rewriting earlier processing observations',async()=>{
  await withConnection(async()=>{
    const {push,details,input}=await seedWarehouse(114);
    const initial=await details();
    const snapshots=async()=>(await f.db.select().from(erpOperation).orderBy(erpOperation.id))
      .filter(row=>(row.providerFacts?.callback as {afterSaleId?:number})?.afterSaleId===input.as_id);
    for(const ts of [1,2]){
      const res=await push({ts,status:'processing'});
      expect(res.status).toBe(503);
      expect(await res.json()).toMatchObject({operation:{error_code:'pending_order_mapping'}});
    }
    const pending=await snapshots();
    expect(pending).toHaveLength(2);
    for(const change of [{ts:1},{ts:2},{ts:3,io_id:99},{ts:0,modified:'unknown'}]){
      expect((await push(change)).status).toBe(409);
    }
    expect((await push({ts:3},{remark:'other'})).status).toBe(409);
    expect(await details()).toEqual(initial);
    expect(await snapshots()).toEqual(pending);
    const result=await push({ts:3});
    expect(result.status).toBe(503);
    const receipt=await result.json();
    expect(receipt).toMatchObject({operation:{error_code:'pending_refund_review'}});
    const after=await details();
    expect(after.history).toHaveLength(1);
    expect(after.receipts).toHaveLength(1);
    expect({...after,history:[],receipts:[]}).toEqual(initial);
    expect(await (await push({ts:3})).json()).toEqual(receipt);
    expect((await push({ts:4})).status).toBe(409);
    expect(await details()).toEqual(after);
    expect((await snapshots()).filter(row=>row.errorCode==='pending_order_mapping')).toEqual(pending);
  });
});

it('rejects merged ERP orders before shipment, cancellation, warehouse lookup and terminal replay',async()=>{
  await withConnection(async()=>{
    const parcel=await seedParcel(121);
    const initial=await parcel.state();
    const provider=vi.mocked(ErpProviderClient.prototype.post);
    const receipts=()=>f.db.select().from(erpOperation).orderBy(erpOperation.id);
    const before=await receipts();
    for(const change of [{merge_so_id:'merged-b'}, {raw_so_id:'other'}, {merge_so_id:[]},
      {items:[{...items[0],merge_so_id:'merged-b'}]}]){
      expect((await parcel.push(change)).status).toBe(409);
    }
    const {so_id}=parcel.observed;
    for (const page of [{shop_id:12},{so_id:'other'},{merge_so_id:'other'}]){
      provider.mockResolvedValueOnce({...page,has_next:false,orders:[parcel.observed]});
      expect((await post('cancel',{so_id})).status).toBe(409);
    }
    const calls=provider.mock.calls.length;
    provider.mockResolvedValueOnce({has_next:false,orders:[{...parcel.observed,merge_so_id:'combined-2'}]});
    expect((await post('refund-receive',{so_id,o_id:parcel.observed.o_id,items,shop_id:9,as_id:121,
      action_name:'确认收货',outer_as_id:'a-121'})).status).toBe(409);
    expect(provider.mock.calls.length-calls).toBe(1);
    expect(await receipts()).toEqual(before);
    expect(await parcel.state()).toEqual(initial);
    expect((await parcel.push({merge_so_id:'',raw_so_id:so_id})).status).toBe(200);
    const done=await parcel.state();
    expect((await parcel.push({merge_so_id:'merged-b'})).status).toBe(409);
    expect((await parcel.push()).status).toBe(200);
    expect(await parcel.state()).toEqual(done);
  });
});

async function seedCancellation(id:number) {
  const {observed,state,push}=await seedParcel(id);
  const cancelled={so_id:observed.so_id,o_id:observed.o_id,shop_id:9,ts:4,status:'Cancelled',items};
  const send=(change:object={},input:object={})=>{
    vi.mocked(ErpProviderClient.prototype.post).mockResolvedValueOnce({has_next:false,orders:[{...cancelled,...change}]});
    return post('cancel',{so_id:observed.so_id,remark:'synthetic cancellation reason',...input});
  };
  const details=async()=>({...await state(),
    lines:await f.db.select().from(cart).where(eq(cart.oid,id)).orderBy(cart.id),
    refunds:await f.db.select().from(storeOrderRefund).where(eq(storeOrderRefund.storeOrderId,id))});
  return {cancelled,send,details,ship:push};
}

it('binds verified ERP cancellation to the paid unshipped parcel once for review, without issuing a refund',async()=>{
  await withConnection(async()=>{
    const {send,details}=await seedCancellation(122);
    const before=await details();
    const response=await send();
    expect(response.status).toBe(503);
    const receipt=await response.json();
    expect(receipt).toMatchObject({code:503,operation:{state:'observed',error_code:'pending_cancellation_review',
      completed_at:null,result:null}});
    expect(JSON.stringify(receipt)).not.toMatch(/parcel_122|SAMPLE|synthetic cancellation reason|row-A|cartRows|customerUid/);
    const after=await details();
    expect(after.receipts).toMatchObject([{kind:'cancel',leaseHash:null,attemptCount:1,paymentAdmissionId:null,
      businessResult:null,scope:{activeOrderId:122,rootOrderId:122,providerShopId:9,customerUid:11,storeId:0,
        supplierId:0,cartRows:[{id:122,code:'SAMPLE',quantity:2}]}}]);
    expect(after.history).toMatchObject([{oid:122,changeType:'erp_cancel_review',changeTime:after.receipts[0].updatedAt}]);
    expect(after.history[0].changeMessage).toContain(after.receipts[0].id);
    expect(after.history[0].changeMessage).not.toContain('synthetic cancellation reason');
    expect({...after,receipts:[],history:[]}).toEqual(before);
    expect(await (await send()).json()).toEqual(receipt);
    expect((await send({},{remark:'different'})).status).toBe(409);
    expect((await send({ts:5})).status).toBe(409);
    expect(await details()).toEqual(after);
  });
});

it('refuses ambiguous or delegated ERP cancellation and keeps nonterminal states unmapped',async()=>{
  await withConnection(async()=>{
    const id=123,{send,details}=await seedCancellation(id);
    const before=await details();
    const receipts=()=>f.db.select().from(erpOperation).orderBy(erpOperation.id);
    const initial=await receipts();
    for (const change of [{l_id:'other'},{items:[{...items[0],qty:1}]},{items:[{...items[0],outer_oi_id:'other'}]}]){
      expect((await send(change)).status).toBe(409);
    }
    for (const change of [{paid:0},{supplierId:9},{storeId:8},{deliveryId:'already-shipped'},{refundStatus:1},{isSystemDel:1}]) {
      await f.db.update(order).set(change).where(eq(order.id,id));
      expect((await send()).status).toBe(409);
      await f.db.update(order).set(before.parcel).where(eq(order.id,id));
    }
    for (const change of [{refundNum:1},{deliveryId:1},{isGift:1},{uid:8}]){
      await f.db.update(cart).set(change).where(eq(cart.oid,id));
      expect((await send()).status).toBe(409);
      await f.db.update(cart).set(before.lines[0]).where(eq(cart.oid,id));
    }
    await f.db.insert(order).values({...before.parcel,id:923,orderId:'hidden-alias',isDel:1});
    expect((await send()).status).toBe(409);
    expect(await receipts()).toEqual(initial);
    for (const change of [{status:'processing'},{status:'Sent'},{items:[{...items[0],item_status:'sent'}]}]){
      const res=await send(change);
      expect(res.status).toBe(503);
      expect(await res.json()).toMatchObject({operation:{error_code:'pending_order_mapping'}});
    }
    expect(await details()).toEqual(before);
  });
});

it('rolls back ERP cancellation on late history drift, stale evidence and revoked authorization',async()=>{
  await withConnection(async()=>{
    const {send,details}=await seedCancellation(124);
    const before=await details();
    await f.exec(`CREATE FUNCTION erp_cancel_drift() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN UPDATE store_order SET paid=0 WHERE id=124; RETURN NEW; END $$;
      CREATE TRIGGER erp_cancel_drift AFTER INSERT ON store_order_status FOR EACH ROW
      WHEN (NEW.change_type='erp_cancel_review') EXECUTE FUNCTION erp_cancel_drift()`);
    try{
      expect((await send()).status).toBe(409);
      expect(await details()).toEqual(before);
    }finally{await f.exec('DROP TRIGGER erp_cancel_drift ON store_order_status; DROP FUNCTION erp_cancel_drift()');}
    const pending=ErpOperationService.prototype.pending;
    for(const expired of [true,false]){
      const time=Date.now(),clock=vi.spyOn(Date,'now').mockReturnValue(time);
      const step=vi.spyOn(ErpOperationService.prototype,'pending').mockImplementationOnce(async function(this:ErpOperationService,...args){
        const record=await pending.apply(this,args);
        if(expired)clock.mockReturnValue(time+31000);
        else vi.mocked(ErpOperationService.prototype.recheck).mockRejectedValueOnce(new ForbiddenException());
        return record;
      });
      try{
        expect((await send()).status).toBe(expired?409:403);
        expect(step).toHaveBeenCalledOnce();
        expect(await details()).toEqual(before);
      }finally{step.mockRestore();clock.mockRestore();}
    }
    expect(await (await send()).json()).toMatchObject({operation:{error_code:'pending_cancellation_review'}});
    await f.db.update(history).set({changeMessage:'tampered'}).where(eq(history.oid,124));
    const changed=await details();
    expect((await send()).status).toBe(409);
    expect(await details()).toEqual(changed);
  });
});

it('does not ship against an ERP cancellation review, even when one piece of evidence is missing',async()=>{
  await withConnection(async()=>{
    const id=125,{ship,send,details}=await seedCancellation(id);
    const receipts=()=>f.db.select().from(erpOperation).orderBy(erpOperation.id);
    expect(await (await send()).json()).toMatchObject({operation:{error_code:'pending_cancellation_review'}});
    const after=await details(), before=await receipts();
    expect((await ship()).status).toBe(409);
    expect(await details()).toEqual(after);
    expect(await receipts()).toEqual(before);
    await f.db.delete(history).where(eq(history.oid,id));
    expect((await ship()).status).toBe(409);
    expect(await details()).toEqual({...after,history:[]});
    expect(await receipts()).toEqual(before);
    const other=await seedCancellation(126);
    await f.db.insert(history).values({oid:126,changeType:'erp_cancel_review',changeMessage:'missing receipt',changeTime:42});
    const local=await other.details();
    expect((await other.ship()).status).toBe(409);
    expect(await other.details()).toEqual(local);
    expect(await receipts()).toEqual(before);
  });
});

it('rejects a contradictory ERP cancellation after shipment without changing delivery replay',async()=>{
  await withConnection(async()=>{
    const {ship,send,details}=await seedCancellation(127);
    expect((await ship()).status).toBe(200);
    const after=await details();
    const receipts=()=>f.db.select().from(erpOperation).orderBy(erpOperation.id);
    const before=await receipts();
    expect((await send()).status).toBe(409);
    expect((await ship()).status).toBe(200);
    expect(await details()).toEqual(after);
    expect(await receipts()).toEqual(before);
  });
});

it('rolls back a delivery if the final receipt introduces conflicting ERP cancellation history',async()=>{
  await withConnection(async()=>{
    const {ship,details,send}=await seedCancellation(128);
    expect(await (await send({status:'processing'})).json()).toMatchObject({operation:{error_code:'pending_order_mapping'}});
    const before=await details();
    await f.exec(`CREATE FUNCTION erp_conflicting_event() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN INSERT INTO store_order_status (oid,change_type,change_message,change_time)
      VALUES (128,'erp_cancel_review','late',1); RETURN NEW; END $$;
      CREATE TRIGGER erp_conflicting_event AFTER UPDATE ON erp_operation FOR EACH ROW
      WHEN (NEW.kind='deliver' AND NEW.state='business_committed') EXECUTE FUNCTION erp_conflicting_event()`);
    try{
      expect((await ship()).status).toBe(409);
      expect(await details()).toEqual(before);
    }finally{await f.exec('DROP TRIGGER erp_conflicting_event ON erp_operation; DROP FUNCTION erp_conflicting_event()');}
    expect((await ship()).status).toBe(200);
  });
});

it('rechecks a committed SKU version across overlapping inventory batches', async () => {
  const productId = 131;
  const codes = ['OVERLAP-A', 'OVERLAP-B', 'OVERLAP-C'];
  await f.db.insert(storeProduct).values({ id: productId, stock: 3 });
  await f.db.insert(storeProductAttrValue).values(codes.map((code, i) => ({
    id: productId + i, productId, code, stock: 1, sumStock: 1, unique: 'overlap' + i,
  })));
  await withConnection(async () => {
    const send = (entries: [number, number, number, number?][]) => {
      vi.mocked(ErpProviderClient.prototype.post).mockResolvedValueOnce({ has_next: false,
        inventorys: entries.map(([index, ts, available, locked = 2]) => ({
          sku_id: codes[index], ts, qty: available + locked, order_lock: locked, virtual_qty: 0,
          purchase_qty: 0, in_qty: 0, return_qty: 0, lock_qty: 0, customize_qty_1: 0, customize_qty_2: 0, customize_qty_3: 0,
        })) });
      return post('stock', { datas: entries.map(([index,,qty]) => ({ shop_id: 9, sku_id: codes[index], qty })) });
    };
    const state = async () => ({
      product: await f.db.select().from(storeProduct).where(eq(storeProduct.id, productId)),
      rows: await f.db.select().from(storeProductAttrValue).where(eq(storeProductAttrValue.productId, productId)).orderBy(storeProductAttrValue.id),
      ledger: await f.db.select().from(storeProductStockRecord).where(eq(storeProductStockRecord.productId, productId)).orderBy(storeProductStockRecord.id),
      committed: (await f.db.select().from(erpOperation).where(eq(erpOperation.state, 'business_committed')).orderBy(erpOperation.id))
        .filter(record => record.scope?.skuRows?.some(row => row.productId === productId)),
    });
    expect((await send([[0,1,6]])).status).toBe(200);
    // An unchanged overlap can accompany a new row without duplicating the first delta.
    expect((await send([[0,1,6],[1,1,3]])).status).toBe(200);
    const before = await state();
    expect(before.ledger).toHaveLength(2);
    expect((await send([[0,1,6,3],[2,1,4]])).status).toBe(409);
    expect(await state()).toEqual(before);

    // A local sale reduces the first SKU after that provider version was applied.
    await f.db.update(storeProductAttrValue).set({ stock: 5 }).where(eq(storeProductAttrValue.id, productId));
    await f.db.update(storeProduct).set({ stock: 9 }).where(eq(storeProduct.id, productId));
    const sold = await state();
    // An exact retry only acknowledges the original event and never restores sold stock.
    expect((await send([[0,1,6]])).status).toBe(200);
    expect(await state()).toEqual(sold);
    expect((await send([[0,1,6],[2,2,4]])).status).toBe(409);
    expect(await state()).toEqual(sold);
    expect((await send([[0,2,5],[2,2,4]])).status).toBe(200);
    const end = await state();
    expect(end.product[0].stock).toBe(12);
    expect(end.rows.map(row => row.stock)).toEqual([5,3,4]);
    expect(end.ledger).toHaveLength(3);
  });
});

const deliveryDrift = [
  'reopened', 'owner', 'provider', 'tracking', 'store', 'alias', 'line', 'audit', 'cancel', 'notice',
  'snapshot', 'delegate', 'cart ids', 'cart owner', 'notice owner',
] as const;
it.each(deliveryDrift)('refuses committed delivery replay after %s drift without changing any local evidence', async change => {
  await withConnection(async () => {
    const id = 201 + deliveryDrift.indexOf(change);
    const { push, state, body } = await seedParcel(id);
    expect((await push()).status).toBe(200);
    if (change === 'reopened') await f.db.update(order).set({status:0}).where(eq(order.id,id));
    if (change === 'owner') await f.db.update(order).set({uid:12}).where(eq(order.id,id));
    if (change === 'provider') await f.db.update(order).set({erpId:0}).where(eq(order.id,id));
    if (change === 'tracking') await f.db.update(order).set({deliveryId:'other'}).where(eq(order.id,id));
    if (change === 'store') await f.db.update(order).set({storeId:1}).where(eq(order.id,id));
    if (change === 'alias') await f.db.insert(order).values({id:299,orderId:'hidden-299',erpOrderId:body.so_id,isDel:1});
    if (change === 'line') await f.db.update(cart).set({skuUnique:'other'}).where(eq(cart.oid,id));
    if (change === 'audit') await f.db.delete(history).where(eq(history.oid,id));
    if (change === 'cancel') await f.db.insert(history).values({oid:id,changeType:'erp_cancel_review',changeMessage:'other'});
    if (change === 'notice') await f.db.delete(outbox).where(eq(outbox.aggregateId,id));
    if (change === 'notice owner') await f.exec(`UPDATE store_order_outbox SET payload=jsonb_set(payload,'{userId}','12') WHERE aggregate_id=${id}`);
    if (change === 'snapshot') await f.exec(`UPDATE store_order_cart_info SET cart_info=jsonb_set(cart_info::jsonb,
      '{productInfo,supplier_id}','9')::text WHERE oid=${id}`);
    if (change === 'delegate') await f.db.update(cart).set({staffId:4}).where(eq(cart.oid,id));
    if (change === 'cart owner') await f.db.update(cart).set({uid:12}).where(eq(cart.oid,id));
    if (change === 'cart ids') await f.db.update(order).set({cartId:'714,714'}).where(eq(order.id,id));
    const before = await state();
    const response = await push();
    expect(response.status).toBe(409);
    expect(await response.text()).not.toContain(body.so_id);
    expect(await state()).toEqual(before);
  });
});

it('acknowledges the same ERP shipment after receipt, notification delivery and later refund activity', async () => {
  await withConnection(async () => {
    const id = 220, { push, state } = await seedParcel(id);
    expect((await push()).status).toBe(200);
    await f.db.update(order).set({status:2}).where(eq(order.id,id));
    await f.db.update(outbox).set({status:'COMPLETED'}).where(eq(outbox.aggregateId,id));
    const received = await state();
    expect((await push()).status).toBe(200);
    expect(await state()).toEqual(received);
    await f.db.update(order).set({status:3,isDel:1}).where(eq(order.id,id));
    await f.db.insert(storeOrderRefund).values({id,storeOrderId:id,uid:11,orderId:'ref-220'});
    await f.db.update(cart).set({refundNum:1,surplusNum:1}).where(eq(cart.oid,id));
    const complete = await state();
    expect((await push()).status).toBe(200);
    expect(await state()).toEqual(complete);
  });
});

const stockReceiptDrift = [
  ['negative result', { businessResult: { updated: -1 } }],
  ['impossible result', { businessResult: { updated: 2 } }],
  ['fractional result', { businessResult: { updated: 0.5 } }],
  ['missing result', { businessResult: {} }],
  ['extra result', { businessResult: { updated: 1, orderId: 888 } }],
  ['active payment', { paymentAdmissionId: 'synthetic-payment' }],
  ['pending error', { errorCode: 'pending_inventory_policy' }],
  ['missing completion', { completedAt: null }],
  ['conflicting lease', { leaseHash: 'a'.repeat(64), leaseExpiresAt: 2147483647 }],
  ['external event', { providerEventId: 'not-from-inventory' }],
  ['future completion', { completedAt: 4102444800 }],
] satisfies Array<[string,Partial<typeof erpOperation.$inferInsert>]>;
it.each(stockReceiptDrift)('refuses committed ERP stock acknowledgement after %s drift',async (name,change) => {
  const productId = 5100 + stockReceiptDrift.findIndex(([label]) => name === label);
  const code = 'DRIFT' + productId;
  await f.db.insert(storeProduct).values({id:productId, stock:1});
  await f.db.insert(storeProductAttrValue).values({id:productId,productId,code,stock:1,sumStock:1,unique:'sku'+productId});
  await withConnection(async () => {
    const send = () => post('stock',{datas:[{shop_id:9,sku_id:code,qty:6}]});
    const state = async () => ({
      sku: await f.db.select().from(storeProductAttrValue).where(eq(storeProductAttrValue.id,productId)),
      product: await f.db.select().from(storeProduct).where(eq(storeProduct.id,productId)),
      log: await f.db.select().from(storeProductStockRecord).where(eq(storeProductStockRecord.productId,productId)),
      receipts: (await f.db.select().from(erpOperation).where(eq(erpOperation.kind,'stock')))
        .filter(row => row.scope?.skuRows?.[0]?.code === code),
    });
    expect((await send()).status).toBe(200);
    const [receipt] = (await state()).receipts;
    // Model a damaged retained record on the synthetic schema, without touching production guards.
    await f.db.update(erpOperation).set(change).where(eq(erpOperation.id,receipt.id));
    const prior = await state();
    const response = await send();
    expect(response.status).toBe(409);
    expect(await response.text()).not.toMatch(/DRIFT|synthetic-payment|not-from-inventory|orderId/);
    expect(await state()).toEqual(prior);
  }, { stockCode: code });
});

it('rejects a policy mismatch relabeled as successful stock without applying the pending quantity', async () => {
  const productId = 5130, code = 'POLICY5130';
  await f.db.insert(storeProduct).values({ id: productId, stock: 1 });
  await f.db.insert(storeProductAttrValue).values({ id: productId, productId, code, stock: 1, sumStock: 1, unique: 'sku5130' });
  await withConnection(async () => {
    const send = (qty: number) => post('stock',{datas:[{shop_id:9,sku_id:code,qty}]});
    const receipts = async () => (await f.db.select().from(erpOperation).where(eq(erpOperation.kind,'stock')))
      .filter(row => row.scope?.skuRows?.[0]?.code === code);
    expect((await send(7)).status).toBe(503);
    const [pending] = await receipts();
    await f.db.update(erpOperation).set({state:'business_committed',completedAt:pending.updatedAt,errorCode:null,
      businessResult:{updated:0}}).where(eq(erpOperation.id,pending.id));
    const damaged = await receipts();
    expect((await send(7)).status).toBe(409);
    expect(await receipts()).toEqual(damaged);
    expect(await f.db.select().from(storeProductStockRecord).where(eq(storeProductStockRecord.productId,productId))).toEqual([]);
  }, { stockCode: code });
});

it.each(['deliver','cancel','refund-receive'] as const)('refuses contradictory unmapped %s receipts without relaying a result or renewing a lease',async kind=>{
  await withConnection(async()=>{
    const id={deliver:251,cancel:252,'refund-receive':253}[kind];
    const {observed,body,state}=await seedParcel(id);
    const send=()=>{
      const provider=vi.mocked(ErpProviderClient.prototype.post);
      provider.mockResolvedValueOnce({has_next:false,orders:[{...observed,status:'processing'}]});
      if(kind==='refund-receive')provider.mockResolvedValueOnce({has_next:false,datas:[
        {...observed,io_id:3000+id,as_id:2000+id,status:'processing'},
      ]});
      return post(kind,kind==='cancel'?{so_id:body.so_id}:kind==='deliver'?body:{
        so_id:body.so_id,o_id:body.o_id,shop_id:9,as_id:2000+id,outer_as_id:'ref-'+id,action_name:'确认收货',items,
      });
    };
    const before=await state();
    const first=await send();
    expect(first.status).toBe(503);
    const {operation}=await first.json() as {operation:{operation_id:string}};
    const key=eq(erpOperation.id,operation.operation_id);
    const read=async()=>(await f.db.select().from(erpOperation).where(key))[0];
    const original=await read();
    expect(original).toMatchObject({state:'observed',scope:{},errorCode:'pending_order_mapping'});
    const businessResult={completed:true,providerStatus:'foreign-result'};
    for(const patch of [
      {businessResult},{completedAt:original.createdAt},{paymentAdmissionId:'unexpected'},
      {providerEventId:'unexpected'},{errorCode:'pending_refund_review'},
      {state:'provider_pending' as const,businessResult,paymentAdmissionId:'unexpected'},
      {state:'business_committed' as const,businessResult,completedAt:original.createdAt},
    ]){
      await f.db.update(erpOperation).set({...original,...patch}).where(key);
      const damaged=await read();
      const response=await send();
      expect(response.status,JSON.stringify(patch)).toBe(409);
      expect(await response.text()).not.toMatch(/foreign-result|operation_id|pending_order_mapping/);
      expect(await read()).toEqual(damaged);
      expect(await state()).toEqual(before);
    }
    await f.db.update(erpOperation).set(original).where(key);
    const replay=await send();
    expect(replay.status).toBe(503);
    expect(await replay.json()).toMatchObject({operation:{operation_id:original.id,result:null,error_code:'pending_order_mapping'}});
    expect(await state()).toEqual(before);
  });
});

it('rechecks the unmapped receipt between claim and release before publishing a pending result',async()=>{
  await withConnection(async()=>{
    const {push,state}=await seedParcel(254);
    const before=await state(), receipts=await f.db.select().from(erpOperation).orderBy(erpOperation.id);
    const authorize=ErpOperationService.prototype.authorize;
    for (const change of [{credentialVersion:2},{businessResult:{completed:true,providerStatus:'foreign-result'}}]) {
      const guard=vi.spyOn(ErpOperationService.prototype,'authorize').mockImplementationOnce(async function(
        this:ErpOperationService,tx,admission,
      ){
        await tx.update(erpOperation).set(change).where(eq(erpOperation.id,admission.operation.id));
        return authorize.call(this,tx,admission);
      });
      try {
        const response=await push({status:'processing'});
        expect(response.status).toBe(409);
        expect(await response.text()).not.toMatch(/foreign-result|operation_id/);
        expect(guard).toHaveBeenCalledOnce();
        expect(await f.db.select().from(erpOperation).orderBy(erpOperation.id)).toEqual(receipts);
        expect(await state()).toEqual(before);
      } finally { guard.mockRestore(); }
    }
  });
});

const cartDrift = [
  { id:'different' }, { cart_num:1 }, { product_attr_unique:['row-A'] }, { cartNum:1 },
  { sku:{ unique:'other',code:'SAMPLE' } }, { sku:{unique:'row-A',code:'other'} },
  { productInfo:{id:71,attrInfo:{code:'SAMPLE',unique:'row-B'}} },
  { productInfo:{id:71,attrInfo:{code:'SAMPLE',product_id:99}} },
];
it.each(['delivery','cancel','replay'] as const)('rejects inconsistent frozen cart identity during ERP %s',async action=>{
  await withConnection(async()=>{
    const id={delivery:271,cancel:272,replay:273}[action];
    const {send,ship,details}=await seedCancellation(id);
    if(action==='replay') expect((await ship()).status).toBe(200);
    const original=JSON.parse((await details()).lines[0].cartInfo!);
    for(const patch of cartDrift){
      await f.db.update(cart).set({cartInfo:JSON.stringify({...original,...patch})}).where(eq(cart.oid,id));
      const before=await details();
      const res=await (action==='cancel'?send():ship());
      expect(res.status,JSON.stringify(patch)).toBe(409);
      expect(await res.text()).not.toMatch(/SAMPLE|row-A|operation_id|parcel_/);
      expect(await details()).toEqual(before);
    }
    await f.db.update(cart).set({cartInfo:JSON.stringify(original)}).where(eq(cart.oid,id));
    expect((await (action==='cancel'?send():ship())).status).toBe(action==='cancel'?503:200);
  });
});

// These are isolated examples of the two purchase-origin projections, not
// commissioning of the native PostgreSQL checkout triggers.
it.each(['deliver','cancel','return'] as const)('uses the frozen checkout SKU and both original quantities for ERP %s',async action=>{
  await withConnection(async()=>{
    const id={deliver:281,cancel:282,return:283}[action];
    const parcel=action==='return'?await seedWarehouse(id):await seedCancellation(id);
    const send='ship' in parcel ? (action==='deliver'?parcel.ship:parcel.send) : parcel.push;
    const line={rowId:id,cartId:String(500+id),productId:71,skuId:412,skuUnique:'row-A',quantity:2,usedPoints:0};
    const common={orderId:id,buyerId:11,orderType:0,totalNum:2,recordedAt:new Date()};
    const saved={id:line.cartId,cart_num:2,use_integral:'0',financial_version:'checkout-line-finance-v1',
      product:{id:71,activityId:0},sku:{id:412,unique:'row-A',code:'SAMPLE'},activitySku:null};
    const set=async(patch:object={})=>f.db.update(cart).set({cartInfo:JSON.stringify({...saved,...patch})}).where(eq(cart.oid,id));
    const unchanged=async()=>{
      const before=await parcel.details();
      const response=await send();
      expect(response.status).toBe(409);
      expect(await response.text()).not.toMatch(/row-A|SAMPLE|operation_id/);
      expect(await parcel.details()).toEqual(before);
    };
    await set();
    await unchanged();
    await f.db.insert(storeOrderPurchaseOrigin).values({...common,version:'purchase-origin-v1',lines:[line],usedPoints:0n});
    await unchanged();
    await f.db.insert(storeOrderPurchasePhysicalOrigin).values({...common,version:'purchase-physical-origin-v1',
      lines:[{...line,kind:'charged',gift:null}]});
    for(const change of [{sku:{...saved.sku,code:undefined}},{sku:{...saved.sku,code:'OTHER'}},
      {sku:{...saved.sku,id:413}},{sku:{...saved.sku,unique:'other'}},{use_integral:'1'},
      {productInfo:{id:71,attrInfo:{code:'SAMPLE'}}},{activitySku:{unique:'row-A'}},{refund_order_generation:1}]) {
      await set(change);
      await unchanged();
    }
    await set();
    // Simulate a deferred effect of completing the shipment or recording
    // a review. Both the receipt and its effects must be rolled back.
    await f.exec(`CREATE FUNCTION erp_drift_physical() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN UPDATE store_order_purchase_physical_origin SET buyer_id=12 WHERE order_id=${id}; RETURN NEW; END $$;
      CREATE CONSTRAINT TRIGGER erp_drift_physical AFTER UPDATE ON erp_operation
      DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION erp_drift_physical()`);
    try {
      await unchanged();
      expect(await f.db.select().from(storeOrderPurchasePhysicalOrigin)
        .where(eq(storeOrderPurchasePhysicalOrigin.orderId,id))).toMatchObject([{buyerId:11}]);
    } finally {
      await f.exec('DROP TRIGGER erp_drift_physical ON erp_operation; DROP FUNCTION erp_drift_physical()');
    }
    const response=await send();
    expect(response.status).toBe(action==='deliver'?200:503);
    const after=await parcel.details();
    expect(after.receipts).toHaveLength(1);
    expect(after.receipts[0]).toMatchObject(action==='deliver'?{state:'business_committed'}:
      {state:'observed',errorCode:action==='cancel'?'pending_cancellation_review':'pending_refund_review'});
    expect((await send()).status).toBe(response.status);
    expect(await parcel.details()).toEqual(after);
    await f.db.update(storeOrderPurchasePhysicalOrigin).set({buyerId:12}).where(eq(storeOrderPurchasePhysicalOrigin.orderId,id));
    await unchanged();
  });
});

it('rechecks the exact stock ledger on replay without restoring an older stock count',async()=>{
  const productId=5180, code='HISTORY5180';
  await f.db.insert(storeProduct).values({id:productId,stock:1});
  await f.db.insert(storeProductAttrValue).values({id:productId,productId,code,stock:1,sumStock:1,unique:'item5180'});
  await withConnection(async()=>{
    const send=()=>post('stock',{datas:[{shop_id:9,sku_id:code,qty:6}]});
    const state=async()=>({
      product:await f.db.select().from(storeProduct).where(eq(storeProduct.id,productId)),
      sku:await f.db.select().from(storeProductAttrValue).where(eq(storeProductAttrValue.id,productId)),
      logs:await f.db.select().from(storeProductStockRecord).where(eq(storeProductStockRecord.productId,productId)).orderBy(storeProductStockRecord.id),
      receipts:(await f.db.select().from(erpOperation).where(eq(erpOperation.kind,'stock')))
        .filter(row=>row.scope?.skuRows?.[0]?.code===code),
    });
    expect((await send()).status).toBe(200);
    const {logs:[original],receipts:[receipt]}=await state();
    // Later sales and unrelated records must not invalidate the original event.
    await f.db.update(storeProductAttrValue).set({stock:4}).where(eq(storeProductAttrValue.id,productId));
    await f.db.update(storeProduct).set({stock:4}).where(eq(storeProduct.id,productId));
    const {id,...copy}=original;
    await f.db.insert(storeProductStockRecord).values(copy);
    const later=await state();
    expect(await (await send()).json()).toEqual({code:'0',msg:'执行成功'});
    expect(await state()).toEqual(later);
    const rejected=async()=>{
      const before=await state();
      const res=await send();
      expect(res.status).toBe(409);
      expect(await res.text()).not.toMatch(/item5180|HISTORY5180|operation_id|ledger|digest/i);
      expect(await state()).toEqual(before);
    };
    const record=eq(storeProductStockRecord.id,id);
    for(const patch of [{number:4},{pm:0},{unique:'changed'},{costPrice:'1.20'},{addTime:original.addTime+1},{storeId:2}]){
      await f.db.update(storeProductStockRecord).set({...copy,...patch}).where(record);
      await rejected();
    }
    await f.db.update(storeProductStockRecord).set(copy).where(record);
    expect((await send()).status).toBe(200);
    await f.db.delete(storeProductStockRecord).where(record);
    await rejected();
    // An identical row at a new ID must never substitute for the original.
    await f.db.insert(storeProductStockRecord).values(original);
    expect((await send()).status).toBe(200);
    const operation=eq(erpOperation.id,receipt.id);
    const proof=receipt.businessResult as {updated:number;stockLedger:{digest:string;ids:number[]}};
    expect(proof.stockLedger.ids).toEqual([original.id]);
    const duplicate=later.logs[1];
    for(const stockLedger of [
      {ids:[id],digest:'f'.repeat(64)}, {...proof.stockLedger,ids:[duplicate.id]},
      {...proof.stockLedger,ids:[]}, {...proof.stockLedger,ids:[id,id]}, {...proof.stockLedger,extra:true},
    ]){
      const businessResult={updated:1,stockLedger};
      await f.db.update(erpOperation).set({businessResult}).where(operation);
      await rejected();
    }
    await f.db.update(erpOperation).set({businessResult:{updated:1}}).where(operation);
    await rejected();
    // Model the count-only generation before ledger IDs existed. Even a
    // same-count legacy receipt must pass all the other replay checks.
    const legacyScope={...receipt.scope};
    Reflect.deleteProperty(legacyScope,'stockLedgerVersion');
    await f.db.update(erpOperation).set({scope:legacyScope}).where(operation);
    const legacy=await state();
    expect((await send()).status).toBe(200);
    expect(await state()).toEqual(legacy);
    await f.db.update(erpOperation).set({businessResult:proof}).where(operation);
    await rejected();
    await f.db.update(erpOperation).set({scope:receipt.scope}).where(operation);
    expect((await send()).status).toBe(200);
  }, { stockCode: code });
});

it('never acknowledges a wrong verb or unknown ERP callback path through the app fallback',async()=>{
  const before=open.mock.calls.length;
  for(const key of Object.keys(paths)){
    const [expected,path]=key.split(' ');
    for(const method of [expected==='GET'?'POST':'GET','PUT','DELETE','HEAD']){
      const response=await app.request(path,{method},env);
      expect(response.status,method+' '+path).toBe(405);
      expect(response.headers.get('allow')).toBe(expected);
      expect(response.headers.get('cache-control')).toContain('no-store');
      if(method==='HEAD')expect(await response.text()).toBe('');
      else expect(await response.json()).toMatchObject({status:405});
    }
  }
  for(const path of ['/erpapi/stock/callback/','/erpapi/order/unknown','/erpapi/product/syncproduct']){
    const response=await app.request(path,{method:'POST'},env);
    expect(response.status,path).toBe(404);
    expect(response.headers.get('cache-control')).toContain('no-store');
  }
  expect(open.mock.calls.length).toBe(before);
});

it('rejects malformed JSON transport on every signed push before connection lookup or SQL effects', async () => {
  const lookup = vi.spyOn(ErpOperationService.prototype,'snapshot').mockRejectedValue(Error('must not reach connection lookup'));
  const before = await f.db.select().from(erpOperation).orderBy(erpOperation.id);
  try {
    for (const [kind,payload] of [
      ['stock',{datas:[{sku_id:'SAMPLE',shop_id:9,qty:6}]}],
      ['deliver',{...logistics,so_id:ref.so_id,o_id:11,items}],
      ['cancel',{so_id:ref.so_id}],
      ['refund-receive',{...ref,as_id:4,action_name:'确认收货',outer_as_id:'ref-2'}],
    ] as const) {
      const raw = JSON.stringify(payload);
      for (const [type,body,encoding] of [
        ['application/jsonp',raw], ['application/json; charset=gbk',raw], ['application/json; charset=utf-8; charset=utf-8',raw],
        ['application/json','{}' + ' '.repeat(262143)], ['application/json',new Uint8Array([0xff])],
        ['application/json',raw,'gzip'],
        ...(kind === 'stock' ? [['application/json',raw.replace('"qty":6','"qty":6.00000000000000001')] as const] : []),
      ] as const) {
        const headers = new Headers({'content-type':type});
        if (encoding) headers.set('content-encoding',encoding);
        const response = await app.request(signedCallbackUrl(kind),{method:'POST',headers,body},env);
        expect.soft(response.status,kind + ' ' + type).toBe(400);
        expect.soft(await response.json()).toMatchObject({status:400,data:null});
        expect(response.headers.get('cache-control')).toContain('no-store');
      }
    }
    expect(lookup).not.toHaveBeenCalled();
    expect(await f.db.select().from(erpOperation).orderBy(erpOperation.id)).toEqual(before);
  } finally { lookup.mockRestore(); }
});

it('requires one complete provider page from the enrolled application before shipment and replay',async()=>{
  await withConnection(async()=>{
    const parcel=await seedParcel(371), before=await parcel.state();
    const provider=vi.mocked(ErpProviderClient.prototype.post);
    const send=(metadata:object, row:object={})=>{
      provider.mockResolvedValueOnce({has_next:false,orders:[{...parcel.observed,...row}],...metadata});
      return post('deliver',parcel.body);
    };
    const complete={app_key:'fixture',page_index:1,page_size:100,page_count:1,data_count:1};
    for(const metadata of [{page_count:2},{page_index:2},{data_count:2},{data_count:null},{page_size:0},
      {page_index:'1'},{page_size:1.5},{page_count:false}]){
      const response=await send({...complete,...metadata});
      expect(response.status).toBe(503);
      expect(await response.text()).not.toMatch(/parcel_371|fixture|operation/);
    }
    expect((await send({app_key:'foreign'})).status).toBe(409);
    expect((await send(complete,{app_key:'foreign'})).status).toBe(409);
    expect((await send(complete,{items:[{...items[0],app_key:'foreign'}]})).status).toBe(409);
    expect(await parcel.state()).toEqual(before);
    expect((await send(complete,{app_key:'fixture'})).status).toBe(200);
    const done=await parcel.state();
    expect(done.receipts).toHaveLength(1);
    expect(done.events).toHaveLength(1);
    expect((await send({page_count:2})).status).toBe(503);
    expect((await send({app_key:'foreign'})).status).toBe(409);
    expect((await parcel.push()).status).toBe(200);
    expect(await parcel.state()).toEqual(done);
  });
});

it('does not journal ambiguous cancellation or warehouse pages even with has_next false',async()=>{
  await withConnection(async()=>{
    const parcel=await seedParcel(372);
    const {so_id,o_id}=parcel.observed;
    const provider=vi.mocked(ErpProviderClient.prototype.post);
    const receipts=()=>f.db.select().from(erpOperation).orderBy(erpOperation.id);
    const initial=await parcel.state(), before=await receipts();
    const cancelled={so_id,o_id,items,shop_id:9,ts:4,status:'Cancelled'};
    provider.mockResolvedValueOnce({has_next:false,data_count:2,orders:[cancelled]});
    expect((await post('cancel',{so_id})).status).toBe(503);
    expect(await receipts()).toEqual(before);
    expect(await parcel.state()).toEqual(initial);
    const refund={so_id,o_id,items,shop_id:9,as_id:372,action_name:'确认收货',outer_as_id:'refund-372'};
    const orders={has_next:false,orders:[parcel.observed]};
    const calls=provider.mock.calls.length;
    provider.mockResolvedValueOnce({...orders,page_count:2});
    expect((await post('refund-receive',refund)).status).toBe(503);
    expect(provider.mock.calls.length-calls).toBe(1);
    const warehouse={...refund,io_id:3,status:'received',ts:1};
    for(const [metadata,row,status] of [[{page_index:2},{},503],[{page_size:51},{},503],
      [{page_count:2},{},503],[{app_key:'foreign'},{},409],[{},{app_key:'foreign'},409],
      [{},{items:[{...items[0],app_key:'foreign'}]},409]] as const){
      provider.mockResolvedValueOnce(orders).mockResolvedValueOnce({has_next:false,datas:[{...warehouse,...row}],...metadata});
      expect((await post('refund-receive',refund)).status).toBe(status);
    }
    expect(await receipts()).toEqual(before);
    expect(await parcel.state()).toEqual(initial);
  });
});

it('keeps both same-shop parcels as evidence without allowing ambiguous cancellation', async () => {
  const so_id = 'split_example_42';
  const received = { ...ref, so_id };
  const journal = () => f.db.select().from(erpOperation).orderBy(erpOperation.id);
  await withConnection(async () => {
    const before = await journal();
    expect((await post('cancel', { so_id })).status).toBe(409);
    expect(await journal()).toEqual(before);
    for (const [kind, payload] of [['deliver', delivery], ['refund-receive', returnReceipt]] as const) {
      const count = (await journal()).length;
      for (const attempt of [1, 2]) {
        const response = await post(kind, { ...payload, so_id });
        const body = await response.json() as { operation: { operation_id: string } };
        expect(response.status, JSON.stringify(body)).toBe(503);
        expect(body).toMatchObject({ code: 503, operation: {
          kind, state: 'observed', error_code: 'pending_order_mapping', completed_at: null, result: null,
        } });
        const rows = await journal();
        expect(rows).toHaveLength(count + 1);
        expect(rows.find(row => row.id === body.operation.operation_id)).toMatchObject({
          kind, connectionId: connection, attemptCount: attempt, leaseHash: null,
          providerFacts: { provider: { orders: [{ providerOrderId: 10, shopId: 9 }, { providerOrderId: 11, shopId: 9 }] } },
          paymentAdmissionId: null, errorCode: 'pending_order_mapping', businessResult: null, completedAt: null,
        });
      }
    }
  }, { orders: [received, { ...received, o_id: 10 }], received });
});
