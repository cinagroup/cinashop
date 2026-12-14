import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { adminUserWriteReplay, storeCouponIssue, storeCouponProduct, storeCouponTemplateIssue, storeCouponUser,
  storeCouponIssueUser, systemAdmin, systemRole, systemLog, systemMenus, user } from '@/models/schema';
import { AdminMobileUserService } from '@/services/admin/AdminMobileUserService';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const base = '/adminapi/marketing/coupon/', path = base + 'user/grant';
const grant = 'user_coupon_grant.manage', ordinary = 'coupon.manage,coupon_record.view,user.manage', full = ordinary + ',' + grant;
const denied = [full + ',level.manage', ordinary, grant, ordinary + ',8021', grant + ',coupon.manage,user.manage',
  grant + ',coupon_record.view,user.manage,coupon.view', grant + ',coupon_record.view,coupon.manage,user.view'];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const issue = { id: 51, status: 1, title: '合成通用券', type: 1, couponType: 0, receiveType: 3, receiveLimit: 1,
  totalCount: 3, remainCount: 3, couponPrice: '5.10', useMinPrice: '10.00', day: 7 };
const tables = [storeCouponIssue, storeCouponProduct, storeCouponTemplateIssue, storeCouponUser,
  storeCouponIssueUser, user, systemLog, adminUserWriteReplay];
async function snapshot() {
  return { issues: await f.db.select().from(storeCouponIssue), wallets: await f.db.select().from(storeCouponUser).orderBy(storeCouponUser.uid),
    claims: await f.db.select().from(storeCouponIssueUser).orderBy(storeCouponIssueUser.uid),
    users: await f.db.select().from(user).orderBy(user.uid), receipts: await f.db.select().from(adminUserWriteReplay),
    logs: await f.db.select().from(systemLog) };
}
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external coupon service'));
  f = await adminLegacyHttp(tables, [full, ...denied]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 2 }).where(eq(systemAdmin.id, 8101));
  await f.db.insert(systemMenus).values({ id: 8021, type: 1, authType: 2, access: 1, uniqueAuth: grant, apiUrl: path, methods: 'POST' });
}, 30000);
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  for (const table of tables) await f.db.delete(table);
  await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id, 8100));
  await f.db.insert(storeCouponIssue).values(issue);
  await f.db.insert(user).values([{ uid: 5, nickname: 'PRIVATE' }, { uid: 6 }, { uid: 7 }, { uid: 8 },
    { uid: 9, isDel: 1 }, { uid: 10, status: 0 }, { uid: 11, divisionId: 9 }]);
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
const key = () => crypto.randomUUID();
async function input(uid = [6, 5]) {
  const res = await f.request(base + 'grant?receive_type=3', full);
  const value = await res.json<{ status: number; msg: string; data: { list: { id: number; revision: string }[] } }>();
  expect(value.status, value.msg).toBe(200);
  const row = value.data.list[0];
  expect(row.id).toBe(51);
  return { uid, coupon_id: row.id, revision: row.revision, request_id: key() };
}
async function send(data: unknown, role: string | null = full, extra = {}, url = path) {
  const res = await f.request(url, role, 'POST', typeof data === 'string' ? data : JSON.stringify(data), extra);
  expect(res.headers.get('cache-control')).toContain('no-store');
  const value = await res.json<{ status: number; msg: string; data: unknown }>();
  expect(JSON.stringify(value)).not.toMatch(/PRIVATE|request_hash|nickname|phone|uid/u);
  if (value.status !== 200) expect(value.data).toBeNull();
  return value;
}
it('issues from the reviewed catalog, reconciles both histories and blocks repeats through both request namespaces', async () => {
  const before = await snapshot(), data = await input();
  expect(requiredAdminPermission('POST', path)).toBe(grant);
  const result = await send(data);
  expect(result.status, result.msg).toBe(200);
  expect(result.data).toEqual({ coupon_id: 51, issued_count: 2, replayed: false });
  const after = await snapshot();
  expect(after.users).toEqual(before.users);
  expect(after.issues).toEqual([{ ...before.issues[0], remainCount: 1 }]);
  expect(after.wallets).toMatchObject([5, 6].map(uid => ({ uid, issueCouponId: 51, couponTitle: issue.title,
    couponPrice: '5.10', useMinPrice: '10.00', status: 0, type: 1, receiveSource: 'send', isFail: 0 })));
  expect(after.wallets[0].endTime!.getTime() - after.wallets[0].startTime!.getTime()).toBe(7 * 86400000);
  expect(after.claims).toEqual([5, 6].map(uid => ({ uid, issueCouponId: 51, addTime: after.wallets[0].receiveTime })));
  expect(after.receipts).toMatchObject([{ operation: 'coupon_grant', userId: 0, targetCount: 2, couponIssueId: 51, requestKey: data.request_id }]);
  expect(after.logs).toMatchObject([{ method: 'POST', type: 'legacy_user_grant', adminId: 8100 }]);
  const history = await f.request(base + 'released/issue_log/51', full);
  expect(await history.json()).toMatchObject({ status: 200, data: { issue_id: 51, count: 2 } });
  expect(await send({ ...data, uid: [5, 6] })).toMatchObject({ status: 200, data: { replayed: true } });
  expect((await send({ ...data, uid: [7] })).status).toBe(409);
  expect((await send({ ...data, request_id: key(), uid: [5] })).status).toBe(409);
  await expect(new AdminMobileUserService(f.session.container).update({ id: 8100, name: '', ip: '' },
    { type: 3, uid: data.uid, coupon_id: 51 }, data.request_id)).rejects.toThrow('用于不同请求');
  expect(await snapshot()).toEqual(after);
  expect((await send({ ...data, request_id: key(), uid: [7] })).status).toBe(200);
  expect((await snapshot()).issues[0].remainCount).toBe(0);
});
it('preserves fixed validity windows, legacy ordinary category and unbounded stock for explicit recipients', async () => {
  const start = new Date(Math.floor(Date.now() / 1000) * 1000), end = new Date(start.getTime() + 86400000);
  await f.db.update(storeCouponIssue).set({ category: 1, isPermanent: 1, totalCount: 0, remainCount: 0, day: 0,
    type: 2, couponPrice: '85.00', useStartTime: start, useEndTime: end });
  const first = await input([5]);
  const results = await Promise.all([first, { ...first, request_id: key() }].map(body => send(body)));
  expect(results.map(r => r.status).sort()).toEqual([200, 409]);
  const after = await snapshot();
  expect(after.wallets).toMatchObject([{ uid: 5, startTime: start, endTime: end, type: 2, couponPrice: '85.00' }]);
  expect(after.issues[0].remainCount).toBe(0);
  expect(after.receipts).toMatchObject([{ userId: 5, targetCount: 1 }]);
});
it('rejects incomplete permissions, implicit recipients, body aliases and forged revision or issue data', async () => {
  const before = await snapshot(), data = await input();
  for (const role of denied) expect((await send(data, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
  expect((await send(data, null)).status).not.toBe(200);
  expect((await send(data, full, { 'x-store-id': '4' })).status).toBe(400);
  expect((await send(data, full, {}, path + '?all=1')).status).toBe(400);
  for (const change of [{ all: 1 }, { exclude: [] }, { coupon_price: 20 }, { coupon_id: '51' }, { uid: [5, 5] }, { uid: [] },
    { uid: '5,6' }, { uid: [0] }, { uid: Array.from({ length: 101 }, (_, i) => i + 1) }, { revision: '' }, { request_id: 'bad' }])
    expect((await send({ ...data, ...change })).status).toBe(400);
  expect((await send(JSON.stringify(data).replace('{', '{"uid":[7],'))).status).toBe(400);
  for (const uid of [9, 10, 11, 404]) expect((await send({ ...data, uid: [5, uid] })).status).toBe(404);
  expect((await send({ ...data, uid: [5, 6, 7, 8] })).status).toBe(400);
  expect(await snapshot()).toEqual(before);
});
it('rejects altered definitions, restricted audiences and ineligible issue sources', async () => {
  for (const change of [{ title: '新版本' }, { couponPrice: '6.20' }, { appType: 1 }, { category: 2 }, { receiveLimit: 0 },
    { isFullGive: 1 }, { cid: 4 }, { integral: 10 }, { status: 0 }, { isDel: 1 }, { receiveType: 1 },
    { startTime: new Date(Date.now() + 100000), endTime: new Date(Date.now() + 200000) }]) {
    const data = await input();
    await f.db.update(storeCouponIssue).set(change);
    const before = await snapshot();
    expect([400, 404, 409]).toContain((await send(data)).status);
    expect(await snapshot()).toEqual(before);
    await f.db.delete(storeCouponIssue);
    await f.db.insert(storeCouponIssue).values(issue);
  }
});
it('does not reconstruct missing history or reissue to an orphan wallet', async () => {
  const data = await input();
  await f.db.insert(storeCouponUser).values({ uid: 7, issueCouponId: 51 });
  expect((await send(data)).status).toBe(409);
  await f.db.delete(storeCouponUser);
  await f.db.insert(storeCouponIssueUser).values({ uid: 5, issueCouponId: 51 });
  expect((await send(data)).status).toBe(409);
  await f.db.delete(storeCouponIssueUser);
  await f.db.update(storeCouponIssue).set({ remainCount: 1 });
  expect((await send({ ...data, uid: [8] })).status).toBe(409);
  expect((await snapshot()).receipts).toEqual([]);
});
it.each(['UPDATE store_coupon_user SET coupon_price=99', 'DELETE FROM store_coupon_issue_user', 'UPDATE store_coupon_issue SET remain_count=0',
  'UPDATE "user" SET integral=1000', 'DELETE FROM system_log', 'DELETE FROM admin_user_write_replay',
  "UPDATE system_role SET rules='user.manage' WHERE id=8100"])
('reverts both recipients, the stock change and receipt on %s', async change => {
  const before = await snapshot(), data = await input();
  await f.exec('CREATE FUNCTION corrupt_coupon() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ' + change +
    '; RETURN NEW; END $$; CREATE TRIGGER corrupt_coupon AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION corrupt_coupon()');
  try {
    const result = await send(data);
    expect([ApiErrorCode.ERR_AUTH, 409, 500], result.msg).toContain(result.status);
    expect(await snapshot()).toEqual(before);
  } finally { await f.exec('DROP TRIGGER corrupt_coupon ON system_log; DROP FUNCTION corrupt_coupon()'); }
});
