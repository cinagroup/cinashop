import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { orderWaybillJob, storeOrder, storeOrderCartInfo, storeOrderStatus, systemAdmin, systemMenus, systemSupplier } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';
import { issuedFixture, labelResult, labelSnapshot, labelTables } from './helpers/issuedWaybillFixture';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const self = '/adminapi/order/order_dump/', managed = '/adminapi/supplier/order/order_dump/';
const orders = 'order.manage,waybill.manage', label = 'waybill_label.view', supplier = 'supplier_waybill_label.view';
const both = orders + ',' + label + ',' + supplier, platform = orders + ',' + label, agent = orders + ',' + supplier;
const division = both + ',user.view', denied = [division, orders, label + ',' + supplier,
  orders + ',800,801', 'waybill.manage,' + label + ',' + supplier, 'order.manage,' + label + ',' + supplier];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No provider access'));
  f = await adminLegacyHttp([...labelTables,systemSupplier], [both,platform,agent,...denied]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 2 }).where(eq(systemAdmin.id,8103));
  await f.db.insert(systemMenus).values([label,supplier].map((key,i) => ({ id: 800 + i, type: 1, access: 1,
    authType: 2, methods: 'GET', apiUrl: (i ? 'supplier/' : '') + 'order/order_dump/<id>', uniqueAuth: key })));
  await f.db.insert(systemSupplier).values([7,8].map(id => ({ id, adminId: id * 10, supplierName: 'PRIVATE' + id })));
},30000);
beforeEach(async () => { await issuedFixture(f.db); });
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });

async function read(path: string, role: string | null = both, extra?: Record<string,string>) {
  const res = await f.request(path,role,'GET',undefined,extra);
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  expect(res.headers.get('referrer-policy')).toBe('no-referrer');
  const value = await res.json<{ status: number; data: unknown; msg: string }>();
  if (value.status !== 200) expect(value.data).toBeNull();
  expect(JSON.stringify(value)).not.toMatch(/PRIVATE|sender|from_addr|carrier_config|request_key|SELECT |waybill_job|tracking_number/iu);
  return value;
}
it('separates direct grants from menu IDs, division users and other waybill permissions', async () => {
  const keys = await new AdminPermissionService(f.session.container).resolveRulePermissionKeys('800,801');
  const before = await labelSnapshot(f.db);
  for (const [prefix,id,grant,other] of [[self,'WX11',label,agent],[managed,'21',supplier,platform]]) {
    const path = prefix + id;
    expect(keys).not.toContain(grant);
    for (const method of ['GET','HEAD']) expect(requiredAdminPermission(method,path)).toBe(grant);
    expect(requiredAdminPermission('POST',path)).toBeNull();
    for (const role of [...denied,other]) expect((await read(path,role)).status,role).toBe(ApiErrorCode.ERR_AUTH);
    expect((await read(path,null)).status).toBe(ApiErrorCode.ERR_LOGIN);
    expect((await read(path,'customer')).status).toBe(ApiErrorCode.ERR_BANNED);
    expect((await f.request(path.replace('/adminapi/', '/api/admin/'),both)).status).toBe(404);
  }
  expect(await labelSnapshot(f.db)).toEqual(before);
},20000);

it('resolves issued parcels by public number or internal ID, including split leaves without signing again', async () => {
  const before = await labelSnapshot(f.db);
  for (const id of [11,12,21,22,31,41]) {
    const isSelf = id === 11 || id === 31, prefix = isSelf ? self : managed;
    for (const value of [String(id),'WX' + id]) {
      const result = await read(prefix + value, isSelf ? platform : agent);
      expect(result.status,result.msg).toBe(200);
      expect(result.data).toEqual(labelResult(id));
    }
    expect((await read((isSelf ? managed : self) + id)).status).toBe(404);
  }
  for (const id of [20,30,40]) expect((await read((id === 40 ? managed : self) + id)).status).toBe(404);
  const head = await f.request(managed + 21,agent,'HEAD');
  expect(head.status).toBe(200);
  expect(await head.text()).toBe('');
  expect(await labelSnapshot(f.db)).toEqual(before);
},20000);

it('refuses noncanonical parameters, duplicate numbers, foreign parents and mixed cart ownership', async () => {
  for (const suffix of ['011','0','%31%31','11?order_id=11','11?refresh=1','a'.repeat(33)])
    expect((await read(self + suffix)).status,suffix).toBe(400);
  expect((await read(managed + '21',both,{ 'X-Supplier-Id': '7' })).status).toBe(400);
  await f.db.insert(storeOrder).values({ id: 61, orderId: '11' });
  expect((await read(self + '11')).status).toBe(404);
  await f.db.update(storeOrder).set({ uid: 99 }).where(eq(storeOrder.id,20));
  expect((await read(managed + '21')).status).toBe(404);
  await f.db.update(storeOrderCartInfo).set({ cartInfo: '{"product":{"supplier_id":8}}' }).where(eq(storeOrderCartInfo.oid,41));
  expect((await read(managed + '41')).status).toBe(404);
});

it('requires a unique sent task and agreement between shipping result, snapshot, carrier, source and actual parcel', async () => {
  const [original] = await f.db.select().from(orderWaybillJob).where(eq(orderWaybillJob.id,111));
  for (const patch of [{ status: 'UNKNOWN' as const }, { orderNo: 'other' }, { trackingNumber: 'changed' }, { actorType: 'customer' as const },
    { senderName: 'tampered' }, { supplierId: 7 }, { rootOrderId: 12 }, { storeId: 4 }, { fulfilledOrderId: 0 }, { sentTime: 0 }]) {
    await f.db.update(orderWaybillJob).set({ ...original, ...patch }).where(eq(orderWaybillJob.id,111));
    expect((await read(self + 11)).status,JSON.stringify(patch)).toBe(404);
  }
  await f.db.update(orderWaybillJob).set(original).where(eq(orderWaybillJob.id,111));
  await f.db.insert(orderWaybillJob).values({ ...original, id: 999, eventKey: 'duplicate', requestKey: crypto.randomUUID() });
  expect((await read(self + 11)).status).toBe(404);
  await f.db.update(storeOrder).set({ expressDump: '{}' }).where(eq(storeOrder.id,12));
  expect((await read(managed + 12)).status).toBe(404);
});
it('never passes through malformed or unsafe stored labels even if both copies agree', async () => {
  for (const labelUrl of ['javascript:alert(1)','https://name:pass@labels.example/x','http://labels.example/x',
    'https://localhost/private','https://127.0.0.1/x','https://labels.example/../x','//labels.example/x','']) {
    await f.db.update(orderWaybillJob).set({ labelUrl }).where(eq(orderWaybillJob.id,111));
    await f.db.update(storeOrder).set({ kuaidiLabel: labelUrl }).where(eq(storeOrder.id,11));
    expect((await read(self + 11)).status).toBe(404);
  }
});

it('requires a unique fulfillment receipt bound to the job, request, root and delivered parcel', async () => {
  const [receipt] = await f.db.select().from(storeOrderStatus).where(eq(storeOrderStatus.oid,40));
  const saved = JSON.parse(receipt.changeMessage);
  for (const patch of [{ order_id: 42 }, { request: 'a'.repeat(64) }, { split: false }, { remaining_order_id: 41 },
    { remaining_order_id: null }, { account: 140 }]) {
    await f.db.update(storeOrderStatus).set({ changeMessage: JSON.stringify({ ...saved, ...patch }) }).where(eq(storeOrderStatus.id,receipt.id));
    expect((await read(managed + 41)).status,JSON.stringify(patch)).toBe(404);
  }
  await f.db.update(storeOrderStatus).set({ changeMessage: receipt.changeMessage }).where(eq(storeOrderStatus.id,receipt.id));
  expect((await read(managed + 41)).data).toEqual(labelResult(41));
  await f.db.insert(storeOrderStatus).values({ oid: 40, changeType: 'waybill_delivery', changeMessage: receipt.changeMessage });
  expect((await read(managed + 41)).status).toBe(404);
  await f.db.delete(storeOrderStatus).where(eq(storeOrderStatus.oid,11));
  expect((await read(self + 11)).status).toBe(404);
});

it('checks split quantities and cart identity, including full selection delivered without a new child', async () => {
  for (const cartSelection of ['[]','[','[{}]',JSON.stringify([{ cartId: '30', cartNum: 2 }]),
    JSON.stringify([{ cartId: 'other', cartNum: 1 }])]) {
    await f.db.update(orderWaybillJob).set({ cartSelection }).where(eq(orderWaybillJob.id,131));
    expect((await read(self + 31)).status,cartSelection).toBe(404);
  }
  const cartSelection = JSON.stringify([{ cartId: '11', cartNum: 1 }]);
  await f.db.update(orderWaybillJob).set({ cartSelection }).where(eq(orderWaybillJob.id,111));
  expect((await read(self + 11)).status).toBe(404);
  await f.db.update(orderWaybillJob).set({ fulfillmentMode: 'split' }).where(eq(orderWaybillJob.id,111));
  expect((await read(self + 11)).data).toEqual(labelResult(11));
  await f.db.update(storeOrderCartInfo).set({ cartId: 'other' }).where(eq(storeOrderCartInfo.oid,11));
  expect((await read(self + 11)).status).toBe(404);
});
