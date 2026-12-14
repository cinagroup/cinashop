import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { adminUserWriteReplay, memberShip, otherOrder, otherOrderStatus,
  systemAdmin, systemLog, systemMenus, systemRole, user } from '@/models/schema';
import { AdminMobileUserService } from '@/services/admin/AdminMobileUserService';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const form = '/adminapi/user/give_level_time/', save = '/adminapi/user/save_give_level_time/';
const grant = 'membership_duration.manage', users = 'user.manage', paid = 'paid_membership.manage';
const full = [grant, users, paid].join(','), ordinary = users + ',' + paid, other = full + ',level.manage';
const denied = [full + ',config.manage', ordinary, grant, grant + ',' + users, grant + ',' + paid, ordinary + ',9521,9522'];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const now = () => Math.floor(Date.now() / 1000);
const day = 86400;
const expires = now() + 5 * day;
const current = { uid: 9, nickname: 'PRIVATE', phone: '13800000001', integral: 127, nowMoney: '6.50', level: 1 };
const snapshot = async () => ({
  accounts: await f.db.select().from(user).orderBy(user.uid), orders: await f.db.select().from(otherOrder).orderBy(otherOrder.id),
  statuses: await f.db.select().from(otherOrderStatus).orderBy(otherOrderStatus.oid),
  receipts: await f.db.select().from(adminUserWriteReplay).orderBy(adminUserWriteReplay.id),
  logs: await f.db.select().from(systemLog).orderBy(systemLog.id),
});
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external membership activity'));
  f = await adminLegacyHttp([user, otherOrder, otherOrderStatus, adminUserWriteReplay, systemLog, memberShip], [full, other, ...denied, paid]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 4 }).where(eq(systemAdmin.id, 8102));
  await f.db.insert(systemMenus).values([form, save].map((url, index) => ({
    id: 9521 + index, type: 1, access: 1, authType: 2, uniqueAuth: grant, methods: index ? 'PUT' : 'GET', apiUrl: url + '9',
  })));
}, 30000);
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  for (const table of [user, otherOrderStatus, otherOrder, adminUserWriteReplay, systemLog]) await f.db.delete(table);
  await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id, 8100));
  await f.db.insert(user).values([current, { uid: 10, isMoneyLevel: 2, overdueTime: expires },
    { uid: 11, isMoneyLevel: 1, overdueTime: 1000 }, { uid: 12, isMoneyLevel: 1, isEverLevel: 1 },
    { uid: 13, isDel: 1 }, { uid: 14, status: 0 }, { uid: 15, divisionId: 4 }, { uid: 16, deleteTime: new Date() },
    { uid: 17, isMoneyLevel: 2, overdueTime: 2147483600 }, { uid: 18, overdueTime: expires }]);
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
type ResponseBody = { status: number; msg: string; data: { revision: string; order_id: string; overdue_time: number } };
async function call(path: string, role: string | null = full, body?: unknown, headers = {}) {
  const res = await f.request(path, role, body === undefined ? 'GET' : 'PUT',
    typeof body === 'string' ? body : JSON.stringify(body), headers);
  expect(res.headers.get('cache-control')).toContain('no-store');
  const value = await res.json<ResponseBody>();
  expect(JSON.stringify(value)).not.toMatch(/PRIVATE|13800000001|integral|now_money|request_hash/);
  if (value.status !== 200) expect(value.data).toBeNull();
  return value;
}
async function input(uid = 9) {
  const opened = await call(form + uid);
  expect(opened.status, opened.msg).toBe(200);
  return { revision: opened.data.revision, days: 12, confirm_free_claim: true, request_id: crypto.randomUUID() };
}
it('records one free adjustment, reports the effect on free claims and replays once across the HTTP boundary', async () => {
  const before = await snapshot();
  expect(await call(form + 9)).toMatchObject({ status: 200, data: { action: save + 9, method: 'PUT', uid: 9, free_claim_used: false,
    fields: [{ field: 'days', min: 1 }, { field: 'confirm_free_claim', required: true }] } });
  const data = await input();
  expect(await snapshot()).toEqual(before);
  const saved = await call(save + 9, full, data);
  expect(saved.status, saved.msg).toBe(200);
  const after = await snapshot(), order = after.orders[0];
  expect(after.orders).toMatchObject([{ type: 4, paid: 1, isFree: 1, memberType: '0', payType: 'admin', vipDay: 12,
    uid: 9, payPrice: '0.00', memberPrice: '0.00', money: '0.00', orderId: saved.data.order_id }]);
  expect(after.statuses).toMatchObject([{ oid: order.id, changeType: 'admin_adjust' }]);
  expect(after.accounts[0]).toMatchObject({ ...current, isMoneyLevel: 3, isEverLevel: 0, overdueTime: order.addTime + 12 * day });
  expect(after.accounts.slice(1)).toEqual(before.accounts.slice(1));
  expect(after.receipts).toMatchObject([{ operation: 'membership', userId: 9, requestKey: data.request_id, otherOrderId: order.id }]);
  expect(after.logs).toMatchObject([{ adminId: 8100, method: 'PUT', type: 'legacy_user_grant' }]);
  expect(await call(form + 9)).toMatchObject({ data: { free_claim_used: true, overdue_time: order.overdueTime } });
  const list = await f.request('/adminapi/user/member/record', paid);
  expect(await list.json()).toMatchObject({ status: 200, data: { count: 1, list: [{ order_id: order.orderId }] } });
  expect(await call(save + 9, full, data)).toMatchObject({ status: 200, data: { replayed: true, order_id: order.orderId } });
  for (const change of [{ days: 1 }, { request_id: crypto.randomUUID() }]) {
    expect((await call(save + 9, full, { ...data, ...change })).status).toBe(409);
  }
  await expect(new AdminMobileUserService(f.session.container).update({ id: 8100, name: '', ip: '' },
    { type: 2, uid: [9], days_status: 1, days: 12 }, data.request_id)).rejects.toThrow('用于不同请求');
  expect(await snapshot()).toEqual(after);
});

it('extends a current card from its expiry and an expired subscription from the grant timestamp', async () => {
  for (const uid of [10, 11]) {
    const data = await input(uid);
    const results = await Promise.all([data, { ...data, request_id: crypto.randomUUID() }].map(value => call(save + uid, full, value)));
    expect(results.map(r => r.status).sort()).toEqual([200, 409]);
  }
  const result = await snapshot();
  expect(result.orders).toHaveLength(2);
  expect(result.accounts[1]).toMatchObject({ isMoneyLevel: 2, overdueTime: expires + 12 * day });
  expect(result.accounts[2]).toMatchObject({ isMoneyLevel: 1, overdueTime: result.orders[1].addTime + 12 * day });
});

it('requires independent authority, an active non-permanent account and a fresh operator-bound form', async () => {
  const data = await input(), before = await snapshot();
  expect(requiredAdminPermission('GET', form + 9)).toBe(grant);
  expect(requiredAdminPermission('PUT', save + 9)).toBe(grant);
  for (const role of denied) {
    expect((await call(form + 9, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
    expect((await call(save + 9, role, data)).status, role).toBe(ApiErrorCode.ERR_AUTH);
  }
  expect((await call(save + 9, other, data)).status).toBe(409);
  expect((await call(save + 10, full, data)).status).toBe(409);
  for (const uid of [12, 13, 14, 15, 16, 17, 18, 404]) {
    expect([400, 404]).toContain((await call(form + uid)).status);
  }
  expect(await snapshot()).toEqual(before);
  await f.db.insert(otherOrder).values({ uid: 9, orderId: 'pending', type: 1, paid: 0 });
  expect((await call(form + 9)).status).toBe(409);
  expect((await call(save + 9, full, data)).status).toBe(409);
});

it('rejects deduction, shadow pricing, duplicate fields, mixed request identities and integer overflow', async () => {
  const data = await input(), before = await snapshot();
  for (const change of [{ days_status: 2 }, { days: 0 }, { days: -1 }, { days: '1' }, { days: 1.5 }, { days: 999999 },
    { pay_type: 'admin' }, { confirm_free_claim: false }, { request_id: 'x' }, { revision: 'x' }])
    expect((await call(save + 9, full, { ...data, ...change })).status, JSON.stringify(change)).toBe(400);
  expect((await call(save + 9, full, JSON.stringify(data).replace('{', '{"days":1,'))).status).toBe(400);
  expect((await call(save + 9, full, data, { 'idempotency-key': crypto.randomUUID() })).status).toBe(400);
  expect((await call(form + '9?days=2')).status).toBe(400);
  expect((await call(save + '09', full, data)).status).toBe(400);
  expect(await snapshot()).toEqual(before);
});

it.each(['UPDATE "user" SET integral=0', 'UPDATE other_order SET money=300', 'DELETE FROM other_order_status',
  'DELETE FROM admin_user_write_replay', 'DELETE FROM system_log', "UPDATE system_role SET rules='user.manage' WHERE id=8100"])
('rolls back membership, adjustments and receipts together for %s', async change => {
  const before = await snapshot(), data = await input();
  await f.exec('CREATE FUNCTION alter_gift() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ' + change +
    '; RETURN NEW; END $$; CREATE TRIGGER alter_gift AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION alter_gift()');
  try {
    const result = await call(save + 9, full, data);
    expect([ApiErrorCode.ERR_AUTH, 409, 500], result.msg).toContain(result.status);
    expect(await snapshot()).toEqual(before);
  } finally { await f.exec('DROP TRIGGER alter_gift ON system_log; DROP FUNCTION alter_gift()'); }
});
