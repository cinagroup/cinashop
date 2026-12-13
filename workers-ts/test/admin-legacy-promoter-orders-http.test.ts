import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { storeOrder, systemAdmin, systemMenus, systemRole, user } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const path = '/adminapi/agent/stair/order', badges = path + '/statistics';
const action = 'promoter_orders.view', grants = [action, 'promoter_directory.view', 'order.view', 'distribution.view', 'user.view'];
const all = grants.join(','), inherited = grants.slice(0, 2).join(',') + ',user.manage,order.manage,distribution.manage';
const denied = [...grants.map(key => grants.filter(item => item !== key).join(',')),
  '91631,91632,' + grants.slice(1).join(','), all + ',config.view'];
const start = Date.parse('2026-07-02T00:00:00+08:00') / 1000, stop = start + 86399;
const interval = '&start=' + start + '&stop=' + stop;
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const snapshot = async () => [await f.db.select().from(user).orderBy(user.uid), await f.db.select().from(storeOrder).orderBy(storeOrder.id)];
let before: Awaited<ReturnType<typeof snapshot>>;
function order(id: number, patch: Partial<typeof storeOrder.$inferInsert> = {}) {
  return { id, uid: 11, unique: 'PRIVATE' + id, orderId: 'PRIVATE' + id, userPhone: '13800001234',
    realName: 'PRIVATE', userAddress: 'PRIVATE', tradeNo: 'PRIVATE', spreadUid: 10, addTime: 2, paid: 1, payTime: start,
    payPrice: '0.10', oneBrokerage: '1.00', ...patch };
}
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No providers'));
  f = await adminLegacyHttp([storeOrder, user], [all, inherited, ...denied]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 3 }).where(eq(systemAdmin.id, 8108));
  await f.db.insert(systemMenus).values([path, badges].map((apiUrl, i) =>
    ({ id: 91631 + i, apiUrl, methods: 'GET', type: 1, access: 1, authType: 2, uniqueAuth: action })));
  await f.db.insert(user).values([
    { uid: 10, isPromoter: 1, spreadUid: 1 }, { uid: 11, spreadUid: 10, nickname: '甲%' },
    { uid: 12, spreadUid: 10, nickname: '13800001234', status: 0 }, { uid: 13, spreadUid: 11, nickname: '乙' },
    { uid: 14, spreadUid: 10, isDel: 1 }, { uid: 15, spreadUid: 10, agentId: 1 }, { uid: 16, spreadUid: 15 },
    { uid: 17, spreadUid: 9 }, { uid: 18, isPromoter: 1, status: 0 }, { uid: 19, isPromoter: 1 },
    { uid: 1, spreadUid: 10 }, { uid: 20, spreadUid: 10, deleteTime: new Date(1000) },
  ]);
  const excluded = [{ uid: 1 }, { uid: 10 }, { uid: 14 }, { uid: 15 }, { uid: 17 }, { uid: 20 }, { uid: 99 },
    { type: 1 }, { supplierId: 2 }, { merId: 1 }, { storeId: 1 }, { divisionId: 3 }, { divisionStaffId: 3 },
    { divisionAgentId: 2 }, { staffId: 3 }, { clerkId: 1 }, { isChannel: 1 }, { supplierAllocationStatus: 2 },
    { refundStatus: 2 }, { refundPrice: '0.01' }, { refundType: 6 }, { status: -1 }, { isDel: 1 }, { isSystemDel: 1 },
    { paid: 0 }, { payTime: 0 }, { payPrice: '-0.01' }, { spreadUid: 9 }, { spreadTwoUid: 10 }, { pid: 777 }, { pid: -1 },
    { uid: 13, spreadUid: 12, spreadTwoUid: 10 }, { uid: 13, spreadUid: 11 }, { uid: 16, spreadUid: 15, spreadTwoUid: 10 }];
  const splits = [{ supplierId: 1 }, { uid: 12 }, { refundStatus: 1 }, { isDel: 1 }, { spreadUid: 12 },
    { spreadTwoUid: 3 }, { payPrice: '0.11' }, { isSystemDel: 1 }, { storeId: 9 }, { paid: 0 }];
  await f.db.insert(storeOrder).values([
    order(1), order(2, { uid: 12, payTime: stop, payPrice: '0.20', status: 3, refundStatus: 3, refundType: 3 }),
    order(3, { payTime: stop + 1, payPrice: '1000000000.01' }),
    order(4, { uid: 13, spreadUid: 11, spreadTwoUid: 10, payPrice: '6.75' }),
    order(5, { pid: -1, payPrice: '0.30' }), order(6, { pid: 5 }), order(7, { pid: 5, payPrice: '0.20' }),
    ...excluded.map((item, i) => order(100 + i, item)),
    ...splits.flatMap((item, i) => [order(200 + i, { pid: -1 }), order(300 + i, { pid: 200 + i, ...item })]),
    order(401), order(402, { pid: 401 }), order(403, { pid: -1 }), order(404, { pid: 403 }), order(405, { pid: 404 }),
  ]);
  before = await snapshot();
}, 30000);
afterEach(async () => {
  expect(await snapshot()).toEqual(before);
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
async function get(route: string, query = '?uid=10', role: string | null = all) {
  const response = await f.request(route + query, role);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const body = await response.json<{ status: number; data: unknown }>();
  if (body.status !== 200) expect(body.data).toBeNull();
  expect(JSON.stringify(body)).not.toMatch(/PRIVATE|1380000|phone|brokerage|address|store_order|SELECT |trade_no/i);
  return body;
}
it('requires independent promotion, order and directory rights on both routes', async () => {
  const service = new AdminPermissionService(f.session.container);
  expect(await service.resolveRulePermissionKeys('91631,91632')).not.toContain(action);
  for (const route of [path, badges]) {
    for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, route)).toBe(action);
    expect((await get(route, undefined, null)).status).toBe(ApiErrorCode.ERR_LOGIN);
    expect((await get(route, undefined, 'customer')).status).toBe(ApiErrorCode.ERR_BANNED);
    for (const role of denied) expect((await get(route, undefined, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
    expect((await get(route, undefined, inherited)).status).toBe(200);
    const head = await f.request(route + '?uid=10', all, 'HEAD');
    expect(head.headers.get('cache-control')).toBe('private, no-store');
    expect(await head.text()).toBe('');
    expect((await f.request(route.replace('/adminapi/', '/api/admin/') + '?uid=10', all)).status).toBe(404);
  }
});
it('counts each consistent platform payment once and sums exact decimals before pagination', async () => {
  const meta = { owner_uid: 10, grade: 0, date_field: 'pay_time', count: 4 };
  expect((await get(badges, '?uid=10&limit=1&page=5')).data).toEqual({ ...meta, buyer_count: 2,
    pay_price: '1000000000.61', split_count: 1 });
  const row = { uid: 11, nickname: '甲%', pay_time: start, refund_status: 0, status: 0, child_count: 0 };
  expect((await get(path)).data).toEqual({ ...meta, page: 1, limit: 20, list: [
    { ...row, id: 3, pay_time: stop + 1, pay_price: '1000000000.01' },
    { ...row, id: 2, uid: 12, pay_time: stop, nickname: '', pay_price: '0.20', status: 3, refund_status: 3 },
    { ...row, id: 5, pay_price: '0.30', child_count: 2 }, { ...row, id: 1, pay_price: '0.10' },
  ] });
  expect((await get(path, '?uid=10&limit=1&page=5')).data).toEqual({ ...meta, page: 5, limit: 1, list: [] });
  expect((await get(path, '?uid=10&limit=1&page=3')).data).toMatchObject({ list: [{ id: 5 }] });
});
it('matches both relationship hops, payment dates and safe literal name filters on list and badges', async () => {
  for (const [suffix, count, money] of [[interval, 3, '0.60'], [interval + '&nickname=%25', 2, '0.40'],
    ['&keyword=138', 0, '0.00'], ['&grade=1', 1, '6.75']] as const) {
    const query = '?uid=10' + suffix;
    expect((await get(path, query)).data).toMatchObject({ count });
    expect((await get(badges, query)).data).toMatchObject({ count, pay_price: money });
  }
  expect((await get(path, '?uid=10&grade=1')).data).toMatchObject({ list: [{ uid: 13, id: 4, nickname: '乙' }] });
  expect((await get(badges, '?uid=19')).data).toMatchObject({ count: 0, pay_price: '0.00', buyer_count: 0, split_count: 0 });
});
it('rejects ambiguous scope, invalid periods and inaccessible owners and rechecks permission at snapshot time', async () => {
  for (const route of [path, badges]) {
    for (const query of ['', '?uid=0', '?uid=10&uid=10', '?uid=10&grade=2', '?uid=10&start=1&stop=2',
      '?uid=10&order_id=x', '?uid=10&limit=101', '?uid=10&supplier_id=1'])
      expect((await get(route, query)).status).toBe(400);
    for (const uid of [11, 18, 99]) expect((await get(route, '?uid=' + uid)).status).toBe(404);
    const db = f.session.container.db, run = db.transaction.bind(db);
    const spy = vi.spyOn(db, 'transaction').mockImplementationOnce(async cb => {
      await f.db.update(systemRole).set({ rules: grants.filter(key => key !== 'order.view').join(',') }).where(eq(systemRole.id, 8100));
      return run(cb);
    });
    try { expect((await get(route)).status).toBe(ApiErrorCode.ERR_AUTH); }
    finally { spy.mockRestore(); await f.db.update(systemRole).set({ rules: all }).where(eq(systemRole.id, 8100)); }
  }
  await f.exec('ALTER TABLE store_order RENAME TO absent_order');
  try { expect((await get(path)).status).toBe(500); }
  finally { await f.exec('ALTER TABLE absent_order RENAME TO store_order'); }
});
