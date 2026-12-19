import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemConfig, systemMenus, systemLog, systemUserLevel as level, user, userLevel as history, userBill as bill } from '@/models/schema';
import type { Env } from '@/env';
import { UserLevelService } from '@/services/user/UserLevelService';
import { withTx } from '@/lib/di';
import { detectUserLevel } from '@/services/order/OrderRewardService';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const grant = 'user_level_remove.manage', manage = 'user.manage,level.manage', full = manage + ',' + grant;
const other = full + ',product.view', numeric = manage + ',9912';
const previewPath = '/adminapi/user/give_level/', path = '/adminapi/user/del_level/';
const denied = [manage, grant, numeric, 'user.manage,' + grant, 'level.manage,' + grant];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external requests'));
  f = await adminLegacyHttp([user, level, history, bill, systemLog, systemConfig], [full, other, ...denied]);
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values({ id: 9912, type: 1, authType: 2, access: 1,
    methods: 'DELETE', uniqueAuth: grant, apiUrl: 'user/del_level/<id>' });
}, 30000);
afterAll(async () => {
  try { expect(fetch).not.toHaveBeenCalled(); expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length); }
  finally { vi.restoreAllMocks(); await f?.close(); }
});
beforeEach(async () => {
  for (const table of [systemLog, bill, history, user, level, systemConfig]) await f.db.delete(table);
  await f.db.insert(level).values([1, 2].map(grade => ({ id: grade * 10, grade, expNum: grade * 100,
    name: '等级' + grade, isShow: 1, isForever: 1, discount: String(100 - grade * 5) })));
  await f.db.insert(user).values([1, 2].map(uid => ({ uid, level: 20, levelStatus: 1, exp: '226.80',
    integral: 125, nowMoney: '114.00', phone: '1390000000' + uid, levelExtendInfo: 'private-activation' })));
  await f.db.insert(history).values([1, 2].flatMap(uid => [1, 2].map(grade => ({
    id: uid * 10 + grade, uid, levelId: grade * 10, grade, discount: 100 - grade * 5, isForever: 1,
    status: grade - 1, isDel: 2 - grade, mark: 'private-history',
  }))));
  await f.db.insert(bill).values([1, 2].flatMap(uid => ['exp', 'integral', 'exp', 'exp'].map((category, index) => ({
    id: uid * 10 + index, uid, category, status: index === 2 ? -1 : 1, type: 'gain', pm: 1, number: '13.40',
    balance: '226.80', linkId: 'private-link-' + index, eventKey: index === 0 ? 'order_give_exp' : '', mark: 'private-mark',
  }))));
});

type Reply = { status: number; data: { version: string } };
const preview = async (uid = 1, role = full) =>
  (await f.request(previewPath + uid + '?action=remove', role)).json<Reply>();
const remove = async (version: string, key: string = crypto.randomUUID(), role = full, uid = 1, body?: string) =>
  (await f.request(path + uid, role, 'DELETE', body, { 'If-Match': '"' + version + '"', 'Idempotency-Key': key })).json<Reply>();
const snapshot = async () => ({
  accounts: await f.db.select().from(user).orderBy(user.uid), records: await f.db.select().from(history).orderBy(history.id),
  bills: await f.db.select().from(bill).orderBy(bill.id), logs: await f.db.select().from(systemLog).orderBy(systemLog.id),
});

it('confirms the highest level, clears only its ordinary history and active experience, and keeps activation rewards closed', async () => {
  const before = await snapshot();
  const confirm = await preview(), key = crypto.randomUUID();
  expect(confirm).toMatchObject({ status: 200, data: { uid: 1, method: 'DELETE', action: 'user/del_level/1', level_id: 20,
    exp: '226.80', exp_bill_count: 2, version: expect.stringMatching(/^[a-f0-9]{64}$/u) } });
  expect(JSON.stringify(confirm)).not.toMatch(/private-|1390000/);
  expect(await snapshot()).toEqual(before);
  expect(await remove(confirm.data.version, key)).toMatchObject({ status: 200, data: { uid: 1, cleared: true, replayed: false } });
  const after = await snapshot();
  expect(after.accounts).toEqual(before.accounts.map(row => row.uid === 1 ? { ...row, level: 0, exp: '0.00' } : row));
  expect(after.records).toEqual(before.records.map(row => row.uid === 1 ? { ...row, status: 0, isDel: 1 } : row));
  expect(after.bills).toEqual(before.bills.map(row => row.uid === 1 && row.category === 'exp' ? { ...row, status: -1 } : row));
  expect(after.logs).toMatchObject([{ method: 'DELETE', type: 'user_level_remove', adminId: 8100 }]);
  expect(JSON.stringify(after.logs)).not.toMatch(/private-|1390000|226\.80/);
  expect(await remove(confirm.data.version, key)).toMatchObject({ status: 200, data: { replayed: true } });
  expect((await remove(confirm.data.version, key, other)).status).toBe(409);
  expect((await remove(confirm.data.version, key, full, 2)).status).toBe(409);
  expect((await preview()).status).toBe(404);
  expect(await snapshot()).toEqual(after);
});

it('requires three permissions, exact IDs, a matching user and administrator, and a bodyless confirmed DELETE', async () => {
  expect(requiredAdminPermission('DELETE', path + '1')).toBe(grant);
  const version = (await preview()).data.version, key = crypto.randomUUID(), before = await snapshot();
  for (const role of denied) {
    expect((await preview(1, role)).status).toBe(ApiErrorCode.ERR_AUTH);
    expect((await remove(version, key, role)).status).toBe(ApiErrorCode.ERR_AUTH);
  }
  expect((await remove(version, key, other)).status).toBe(409);
  expect((await remove(version, key, full, 2)).status).toBe(409);
  expect((await remove(version, key, full, 1, '{}')).status).toBe(400);
  expect((await remove(version, 'bad')).status).toBe(400);
  for (const url of [path + '01', path + '1', path + '1?uid=2'])
    expect((await (await f.request(url, full, 'DELETE')).json<Reply>()).status).toBe(400);
  expect(await snapshot()).toEqual(before);
});

it('rejects an experience grant after confirmation, unsettled bills, paid membership and contradictory history', async () => {
  const version = (await preview()).data.version;
  await f.db.insert(bill).values({ id: 66, uid: 1, category: 'exp', status: 1, number: '1.00' });
  expect((await remove(version)).status).toBe(409);
  await f.db.update(bill).set({ status: 0 }).where(eq(bill.id, 66));
  expect((await preview()).status).toBe(409);
  await f.db.update(user).set({ isMoneyLevel: 1 }).where(eq(user.uid, 1));
  expect((await preview()).status).toBe(404);
  await f.db.update(history).set({ grade: 1 }).where(eq(history.id, 22));
  expect((await preview(2)).status).toBe(409);
  expect((await snapshot()).logs).toEqual([]);
});

it('rolls back the whole transition after a late bill or wallet mutation', async () => {
  const version = (await preview()).data.version, before = await snapshot();
  for (const statement of ["UPDATE user_bill SET mark='changed' WHERE id=10", 'UPDATE "user" SET integral=0 WHERE uid=1']) {
    await f.exec(`CREATE FUNCTION disturb_level() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN ${statement}; RETURN NEW; END $$;
      CREATE TRIGGER disturb_level AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION disturb_level()`);
    try {
      expect((await remove(version)).status).toBe(409);
      expect(await snapshot()).toEqual(before);
    } finally { await f.exec('DROP TRIGGER disturb_level ON system_log; DROP FUNCTION disturb_level()'); }
  }
});

it('clears all active tiers actually awarded by checkout, including truncated lower tier discounts', async () => {
  await f.db.update(level).set({ discount: '95.90' }).where(eq(level.id, 10));
  await withTx(f.session.container, async tx => detectUserLevel(tx, 1, 'private-name', 22680, 1000));
  const before = await snapshot();
  expect(before.records.filter(row => row.uid === 1 && row.status === 1)).toHaveLength(2);
  expect(before.records.find(row => row.uid === 1 && row.levelId === 10)?.discount).toBe(95);
  await expect((await f.request(previewPath + '1', full)).json<Reply>()).resolves.toMatchObject({ status: 409 });
  const confirm = await preview();
  expect(confirm).toMatchObject({ status: 200, data: { level_id: 20, active_levels: 2 } });
  expect((await remove(confirm.data.version)).status).toBe(200);
  const after = await snapshot();
  expect(after.records).toEqual(before.records.map(row => row.uid === 1 ? { ...row, isDel: 1, status: 0 } : row));
  expect(after.accounts[0]).toMatchObject({ level: 0, exp: '0.00', levelStatus: 1, integral: 125, nowMoney: '114.00' });
});

it('hides invalidated growth, refuses another activation and permits future upgrades only from new experience', async () => {
  await f.db.insert(systemConfig).values(Object.entries({
    member_func_status: '1', level_activate_status: '1', level_integral_status: '1',
    level_give_integral: '300', level_money_status: '1', level_give_money: '100',
  }).map(([menuName, value]) => ({ menuName, value, isStore: 0 })));
  const customer = new UserLevelService(f.session.container, {} as Env);
  expect(await customer.expList(1)).toMatchObject({ count: 2 });
  const confirm = await preview(), key = crypto.randomUUID();
  expect((await remove(confirm.data.version, key)).status).toBe(200);
  const cleared = await snapshot();
  expect(await customer.expList(1)).toEqual({ count: 0, list: [], time: [] });
  expect(await customer.expList(2)).toMatchObject({ count: 2 });
  expect(await customer.getLevel(cleared.accounts[0].level)).toBeNull();
  await expect(customer.activateLevel(1, [])).rejects.toThrow('不需要重复激活');
  expect(await customer.detection(1)).toBe(true);
  expect(await snapshot()).toEqual(cleared);

  await f.db.update(user).set({ exp: '100.00' }).where(eq(user.uid, 1));
  expect(await customer.detection(1)).toBe(true);
  const renewed = await snapshot();
  expect(renewed.accounts[0]).toEqual({ ...cleared.accounts[0], exp: '100.00', level: 10 });
  expect(renewed.records.filter(row => row.uid === 1 && row.status === 1)).toMatchObject([{ levelId: 10, isDel: 0 }]);
  expect(renewed.bills).toEqual(cleared.bills);
  expect((await remove(confirm.data.version, key)).status).toBe(409);
  expect(await snapshot()).toEqual(renewed);
});
