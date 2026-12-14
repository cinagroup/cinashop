import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { queueAuxiliary as line, queueList as job, storeOrder as order, storeOrderCartInfo as cart,
  systemAdmin, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const path = '/adminapi/export/batchOrderDelivery/', action = 'order_delivery.export';
const keys = [action, 'order.view', 'order_tracking.view', 'legacy_runtime.view'];
const grant = keys.join(','), other = grant + ',order.manage', division = grant + ',user.view';
const denied = [...keys.map(key => keys.filter(k => k !== key).join(',')), action, grant.replace(action, 'order.export'),
  grant.replace(action, '9265'), grant.replace('order_tracking.view', 'supplier_order_tracking.view'), division];
const header = { id: 21, type: 7, source: 'admin', status: 2, addTime: 100, finishTime: 200, totalNum: 3, surplusNum: 1,
  executeKey: 'PRIVATE key', queueInValue: 'PRIVATE instructions', title: 'PRIVATE queue' };
const parcel = { uid: 56, totalNum: 1, paid: 1, status: 1, shippingType: 1, deliveryType: 'express',
  deliveryName: '顺丰速运', deliveryCode: 'SF', realName: 'PRIVATE name', userAddress: 'PRIVATE address',
  userPhone: '13912341234', verifyCode: '121212', tradeNo: 'PRIVATE-id' };
const detail = { bindingId: 21, type: 3, status: 1, addTime: 140, other: 'PRIVATE raw error' };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No remote queue or carrier reads'));
  f = await adminLegacyHttp([job, line, order, cart], [grant, other, ...denied]);
  session.mockReturnValue(f.session);
  // financeMemoryPostgres creates column-level constraints only.
  await f.exec('ALTER TABLE queue_list ADD PRIMARY KEY (id,type,status)');
  await f.db.update(systemAdmin).set({ divisionId: 2 }).where(eq(systemAdmin.id, 8101 + denied.length));
  await f.db.insert(systemMenus).values({ id: 9265, authType: 2, methods: 'GET', apiUrl: path + '21/7/3', uniqueAuth: action });
}, 30000);
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  await f.db.delete(line); await f.db.delete(job); await f.db.delete(cart); await f.db.delete(order);
  await f.db.update(systemRole).set({ rules: grant }).where(eq(systemRole.id, 8100));
  await f.db.insert(job).values(header);
  await f.db.insert(line).values([{ ...detail, id: 1, relationId: 11, addTime: 150 },
    { ...detail, id: 2, relationId: 12, status: 2 }, { ...detail, id: 3, relationId: 13 }]);
  await f.db.insert(order).values([{ ...parcel, id: 11, orderId: 'SN11', deliveryId: 'SF78901' },
    { ...parcel, id: 12, orderId: 'SN12', deliveryName: 'PRIVATE', deliveryId: 'PRIVATE-next-shipment' },
    { ...parcel, id: 13, orderId: '-SN13', status: 3, deliveryId: 'SF78903', deliveryName: '-测试快递' }]);
  await f.db.insert(cart).values([11, 12, 13].map(oid => ({ oid, uid: parcel.uid, cartId: 'item', productId: 16,
    cartNum: 1, cartInfo: '{"product":{"id":16},"notes":"PRIVATE detail"}' })));
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
const snapshot = async () => [await f.db.select().from(job), await f.db.select().from(line).orderBy(line.id),
  await f.db.select().from(order).orderBy(order.id), await f.db.select().from(cart).orderBy(cart.id)];
type Manifest = { export: Record<string, string>[]; snapshot: string; header: string[]; filekey: string[]; csv_bytes: number };
async function get(suffix = '21/7/3', role: string | null = grant, extra?: Record<string, string>) {
  const res = await f.request(path + suffix, role, 'GET', undefined, extra);
  expect(res.headers.get('cache-control')).toContain('no-store');
  const result = await res.json<{ status: number; msg: string; data: Manifest }>();
  if (result.status !== 200) expect(result.data).toBeNull();
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|13912341234|121212|payload|queue_in_value|execute_key|fictitious_content/u);
  return result;
}

it('requires all four grants, checks live ownership and never converts menu IDs or supplier tracking to access', async () => {
  for (const role of denied) expect((await get(undefined, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
  expect((await get(undefined, null)).status).toBe(ApiErrorCode.ERR_LOGIN);
  expect((await get(undefined, 'customer')).status).not.toBe(200);
  expect((await get(undefined, grant, { 'X-Supplier-ID': '9' })).status).toBe(400);
  await f.db.update(systemRole).set({ rules: grant.replace(',legacy_runtime.view', '') }).where(eq(systemRole.id, 8100));
  expect((await get()).status).toBe(ApiErrorCode.ERR_AUTH);
});

it('only accepts literal carrier pairs and rejects filters, other formats and pagination', async () => {
  for (const suffix of ['21/7/3', '21/8/4']) {
    for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, path + suffix)).toBe(action);
    expect(requiredAdminPermission('PUT', path + suffix)).toBeNull();
  }
  for (const suffix of ['21/9/5', '21/10/6', '21/8/3', '21/7/4', '21/07/3', '21/7/03', '0/7/3',
    '021/7/3', '2147483648/7/3', '21/%37/3', '%32%31/7/3']) {
    expect(requiredAdminPermission('GET', path + suffix)).toBeNull();
    expect((await get(suffix)).status, suffix).toBe(400);
  }
  for (const query of ['ids=11', 'source=admin', 'type=7', 'page=2', 'limit=1', 'snapshot=x', 'limit=10&limit=10'])
    expect((await get('21/7/3?' + query)).status, query).toBe(400);
  expect((await get('21/8/4')).status).toBe(404);
  expect((await get('22/7/3')).status).toBe(404);
});

it('exports both carrier formats in task order and omits later shipments on failed details', async () => {
  for (const [type, cache] of [[7, 3], [8, 4]]) {
    await f.db.update(job).set({ type });
    await f.db.update(line).set({ type: cache });
    const suffix = '21/' + type + '/' + cache;
    const before = await snapshot();
    const result = await get(suffix);
    expect(result, result.msg).toMatchObject({ status: 200, data: { filename: '批量任务发货记录', count: 3, has_more: false,
      header: ['订单ID', '物流公司', '物流单号', '处理状态', '异常原因'],
      filekey: ['order_id', 'delivery_name', 'delivery_id', 'status_cn', 'error'] } });
    const data = result.data;
    expect(data.export).toEqual([
      { order_id: 'SN11', delivery_name: '顺丰速运', delivery_id: 'SF78901', status_cn: '成功', error: '无' },
      { order_id: "'-SN13", delivery_name: "'-测试快递", delivery_id: 'SF78903', status_cn: '成功', error: '无' },
      { order_id: 'SN12', delivery_name: '', delivery_id: '', status_cn: '失败', error: '队列异常' },
    ]);
    const csv = '\ufeff' + [data.header, ...data.export.map(row => data.filekey.map(key => row[key]))]
      .map(row => row.map(value => '"' + value.replaceAll('"', '""') + '"').join(',') + '\r\n').join('');
    expect(new TextEncoder().encode(csv).byteLength).toBe(data.csv_bytes);
    const retry = suffix + '?snapshot=' + data.snapshot;
    expect((await get(retry)).data).toEqual(data);
    expect((await get(retry, other)).status).toBe(400);
    expect(await snapshot()).toEqual(before);
    await f.db.update(line).set({ updateTime: 181 + type }).where(eq(line.id, 1));
    expect((await get(retry)).status).toBe(400);
  }
});

it('rejects ambiguous IDs even when the colliding header is deleted or foreign, and rejects partial tasks', async () => {
  for (const collision of [{ source: 'store', type: 8 }, { status: 3, isDel: 1 }]) {
    await f.db.insert(job).values({ ...header, ...collision });
    expect((await get()).status).toBe(404);
    await f.db.delete(job); await f.db.insert(job).values(header);
  }
  for (const patch of [{ status: 1 }, { status: 4 }, { isDel: 1 }, { source: 'store' }, { totalNum: 2 }, { totalNum: 4 },
    { totalNum: 1001 }, { surplusNum: 0 }, { finishTime: 0 }, { finishTime: 145 }]) {
    await f.db.update(job).set({ ...header, isDel: 0, ...patch });
    expect((await get()).status, JSON.stringify(patch)).toBe(404);
  }
  await f.db.update(job).set({ ...header, status: 3 });
  expect((await get()).status).toBe(200);
  for (const patch of [{ type: 4 }, { relationId: 11 }, { relationId: 99 }, { status: 0 }, { status: 3 }]) {
    await f.db.update(line).set({ ...detail, relationId: 13, ...patch }).where(eq(line.id, 3));
    expect((await get()).status, JSON.stringify(patch)).toBe(404);
  }
});

it('rejects mixed scope including failed orders, unsafe tracking, cart mismatch and historical delegation', async () => {
  for (const patch of [{ supplierId: 2 }, { divisionId: 1 }, { pid: -1 }, { storeId: 4 }, { paid: 0 }, { isDel: 1 }]) {
    await f.db.update(order).set(patch).where(eq(order.id, 12));
    expect((await get()).status, JSON.stringify(patch)).toBe(404);
    await f.db.update(order).set({ supplierId: 0, divisionId: 0, pid: 0, storeId: 0, paid: 1, isDel: 0 }).where(eq(order.id, 12));
  }
  for (const deliveryId of [parcel.userPhone, parcel.verifyCode, parcel.tradeNo, '13812345678', '']) {
    await f.db.update(order).set({ deliveryId }).where(eq(order.id, 11));
    expect((await get()).status).toBe(404);
  }
  await f.db.update(order).set({ deliveryId: 'SF78901' }).where(eq(order.id, 11));
  await f.db.update(cart).set({ uid: 2 }).where(eq(cart.oid, 12));
  expect((await get()).status).toBe(404);
  await f.db.update(cart).set({ uid: 56 }).where(eq(cart.oid, 12));
  await f.exec('CREATE TABLE public.store_order_fulfillment_assignment (root_order_id int, order_id int)');
  try {
    expect((await get()).status).toBe(200);
    await f.exec('INSERT INTO public.store_order_fulfillment_assignment VALUES (12,412)');
    expect((await get()).status).toBe(404);
  } finally { await f.exec('DROP TABLE public.store_order_fulfillment_assignment'); }
});
