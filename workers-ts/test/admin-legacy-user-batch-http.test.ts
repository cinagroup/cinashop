import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { adminUserWriteReplay, legacyCategory, otherOrder, otherOrderStatus, storeCouponIssue, storeCouponIssueUser,
  storeCouponProduct, storeCouponTemplateIssue, storeCouponUser, systemAdmin, systemLog, systemMenus, systemRole,
  systemUserLevel, user, userGroup, userLabel, userLabelRelation, userLevel } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const base = '/adminapi/user/', path = base + 'batch_process', grant = 'user_batch.manage';
const existing = 'user.manage,label.manage,level.manage,paid_membership.manage,membership_duration.manage,coupon.manage,coupon_record.view,user_coupon_grant.manage';
const full = existing + ',' + grant, second = full + ',order.view', basic = grant + ',user.manage', override = grant + ',user.manage,label.manage';
const denied = [full + ',config.manage', grant, existing, existing + ',9901'];
const group = { type: 4, uid: [2, 1], group_id: 12 }, labels = { type: 5, uid: [1, 2], label_id: [32, 33] };
const tables = [user, userGroup, legacyCategory, userLabel, userLabelRelation, systemLog, systemUserLevel, userLevel,
  adminUserWriteReplay, otherOrder, otherOrderStatus, storeCouponIssue, storeCouponIssueUser, storeCouponUser, storeCouponProduct,
  storeCouponTemplateIssue];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const snapshot = async () => ({
  users: await f.db.select().from(user).orderBy(user.uid), links: await f.db.select().from(userLabelRelation).orderBy(userLabelRelation.id),
  logs: await f.db.select().from(systemLog).orderBy(systemLog.id), receipts: await f.db.select().from(adminUserWriteReplay).orderBy(adminUserWriteReplay.id),
});
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external activity'));
  f = await adminLegacyHttp(tables, [full, second, basic, override, ...denied]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 2 }).where(eq(systemAdmin.id, 8104));
  await f.db.insert(systemMenus).values({ id: 9901, type: 1, authType: 2, access: 1, methods: 'POST', apiUrl: path, uniqueAuth: grant });
}, 30000);
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  for (const table of tables) await f.db.delete(table);
  await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id, 8100));
  await f.db.insert(user).values([{ uid: 1, levelStatus: 1, nickname: 'PRIVATE', groupId: 11 }, { uid: 2, groupId: 12 },
    { uid: 3 }, { uid: 4, isDel: 1 }, { uid: 5, status: 0 }, { uid: 6, divisionId: 1 }]);
  await f.db.insert(userGroup).values([{ id: 11, groupName: '普通' }, { id: 12, groupName: '重点' }]);
  await f.db.insert(legacyCategory).values([{ id: 71 }, { id: 72, isShow: 0 }]);
  await f.db.insert(userLabel).values([31, 32, 33, 34].map(id => ({ id, labelCate: id === 34 ? 72 : 71, name: '标签' + id })));
  await f.db.insert(userLabelRelation).values([{ uid: 1, labelId: 31 }, { uid: 1, labelId: 31, type: 2, relationId: 9 },
    { uid: 2, labelId: 32 }, { uid: 2, labelId: 33 }, { uid: 3, labelId: 31 }]);
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
type Result = { status: number; msg: string; data: { revision: string; rules: { value: string }[]; list: { revision: string }[] } };
async function call(data: unknown, role: string | null = full, url = path, extra = {}) {
  const res = await f.request(url, role, 'POST', typeof data === 'string' ? data : JSON.stringify(data), extra);
  expect(res.headers.get('cache-control')).toContain('no-store');
  const result = await res.json<Result>();
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|phone|now_money|requestHash|nickname/u);
  if (result.status !== 200) expect(result.data).toBeNull();
  return result;
}
async function preview(data: typeof labels | typeof group, role = full) {
  const result = await call({ ...data, mode: 'preview' }, role);
  expect(result.status, result.msg).toBe(200);
  expect(result.data.revision).toMatch(/^[a-f0-9]{64}$/);
  return { ...data, mode: 'commit', confirm_replace: true, revision: result.data.revision };
}
it('previews and replaces only changed groups and leaves unrelated labels and users alone', async () => {
  expect(requiredAdminPermission('POST', path)).toBe(grant);
  const before = await snapshot(), change = await preview(group, basic);
  expect(await call({ ...group, mode: 'preview' }, basic)).toMatchObject({ data: {
    selected: 2, changed: 1, current: [{ uid: 1, values: [11] }, { uid: 2, values: [12] }], replace_with: [12] } });
  expect(await snapshot()).toEqual(before);
  const result = await call({ ...change, uid: [1, 2] }, basic);
  expect(result.status, result.msg).toBe(200);
  expect(result.data).toMatchObject({ type: 4, changed: 1 });
  const after = await snapshot();
  expect(after.users).toEqual([{ ...before.users[0], groupId: 12 }, ...before.users.slice(1)]);
  expect(after.links).toEqual(before.links);
  expect(after.logs).toMatchObject([{ path: '/user/batch_process', method: 'POST', type: 'user_batch_replace' }]);
  expect((await call(change, basic)).status).toBe(409);
  expect(await call(await preview(group))).toMatchObject({ status: 200, data: { changed: 0 } });
  expect(await snapshot()).toEqual(after);
});
it('replaces visible platform labels, preserving foreign, unselected and already-matching relation ids', async () => {
  const before = await snapshot(), change = await preview(labels, override);
  const result = await call(change, override);
  expect(result.status, result.msg).toBe(200);
  expect(result.data).toMatchObject({ selected: 2, changed: 1 });
  const after = await snapshot();
  expect(after.users).toEqual(before.users);
  expect(after.links.slice(0, 4)).toEqual(before.links.slice(1));
  expect(after.links.slice(4)).toMatchObject([{ uid: 1, labelId: 32, type: 0, relationId: 0 }, { uid: 1, labelId: 33, type: 0, relationId: 0 }]);
  expect((await call(change, override)).status).toBe(409);
  expect(await call(await preview(labels))).toMatchObject({ status: 200, data: { changed: 0 } });
  expect(await snapshot()).toEqual(after);
});
it('rejects copied menu grants, role changes, changed selections and unconfirmed writes', async () => {
  const before = await snapshot(), change = await preview(labels);
  for (const role of [...denied, basic]) {
    expect((await call({ ...labels, mode: 'preview' }, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
    expect((await call(change, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
  }
  expect((await call(change, second)).status).toBe(409);
  for (const invalid of [{ type: 0 }, { uid: [] }, { uid: [1, 1] }, { uid: 'all' }, { exclude: [] }, { mode: 'save' },
    { label_id: [] }, { label_id: [32, 32] }, { confirm_replace: false }, { revision: null }])
    expect((await call({ ...change, ...invalid })).status).toBe(400);
  for (const invalid of [{ uid: [1] }, { label_id: [32] }])
    expect((await call({ ...change, ...invalid })).status).toBe(409);
  for (const uid of [4, 5, 6, 90]) expect((await call({ ...change, uid: [1, uid] })).status).toBe(404);
  expect((await call(change, full, path + '?all=1')).status).toBe(400);
  expect((await call(change, full, path, { 'x-supplier-id': '4' })).status).toBe(400);
  expect((await call(JSON.stringify(change).replace('{', '{"type":4,'))).status).toBe(400);
  expect(await snapshot()).toEqual(before);
  await f.db.update(systemRole).set({ rules: existing }).where(eq(systemRole.id, 8100));
  expect((await call(change)).status).toBe(ApiErrorCode.ERR_AUTH);
});
it.each([
  "UPDATE user_label SET name='changed' WHERE id=33",
  'UPDATE user_label SET status=0 WHERE id=31',
  'INSERT INTO user_label_relation(uid,label_id) VALUES (1,31)',
  'INSERT INTO user_label_relation(uid,label_id) VALUES (1,34)',
  'UPDATE "user" SET group_id=0 WHERE uid=2',
])('will not erase hidden, duplicate or changed assignments after %s', async sql => {
  const change = await preview(labels);
  await f.exec(sql);
  const before = await snapshot();
  expect([404, 409]).toContain((await call(change)).status);
  expect(await snapshot()).toEqual(before);
});
it.each(['DELETE FROM system_log', 'DELETE FROM user_label_relation WHERE type=2', 'UPDATE "user" SET integral=20',
  "UPDATE system_role SET rules='user.manage' WHERE id=8100"])
('rolls back every assignment when an audit trigger runs %s', async change => {
  const data = await preview(labels), before = await snapshot();
  await f.exec('CREATE FUNCTION damage_batch() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ' + change +
    '; RETURN NEW; END $$; CREATE TRIGGER damage_batch AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION damage_batch()');
  try {
    expect([409, 500, ApiErrorCode.ERR_AUTH]).toContain((await call(data)).status);
    expect(await snapshot()).toEqual(before);
  } finally { await f.exec('DROP TRIGGER damage_batch ON system_log; DROP FUNCTION damage_batch()'); }
});

it('uses a single ordinary level form and never turns a batch into an unrestricted level setter', async () => {
  await f.db.insert(systemUserLevel).values({ id: 40, grade: 1, expNum: 10, isShow: 1, isForever: 1, name: '银', discount: '96.00' });
  const response = await f.request(base + 'give_level/1', full);
  const opened = await response.json<Result>();
  expect(opened.status, opened.msg).toBe(200);
  const data = { type: 1, uid: [1], level: 40, version: opened.data.rules[0].value };
  expect((await call({ ...data, uid: [1, 2] })).status).toBe(400);
  expect((await call(data, basic)).status).toBe(ApiErrorCode.ERR_AUTH);
  expect((await call(data)).status).toBe(200);
  const result = await snapshot();
  expect(result.users[0]).toMatchObject({ level: 40, exp: '10.00' });
  expect(result.logs).toMatchObject([{ type: 'user_level_grant', method: 'POST', path: '/user/batch_process' }]);
});
it('credits a duration exactly once across the batch and dedicated endpoints', async () => {
  const opened = await (await f.request(base + 'give_level_time/2', full)).json<Result>();
  expect(opened.status, opened.msg).toBe(200);
  const gift = { revision: opened.data.revision, request_id: crypto.randomUUID(), days: 2, confirm_free_claim: true };
  const data = { type: 2, uid: [2], days_status: 1, ...gift };
  expect((await call({ ...data, days_status: 2 })).status).toBe(400);
  expect((await call(data, basic)).status).toBe(ApiErrorCode.ERR_AUTH);
  const result = await call(data);
  expect(result.status, result.msg).toBe(200);
  const res = await f.request(base + 'save_give_level_time/2', full, 'PUT', JSON.stringify(gift));
  expect(await res.json()).toMatchObject({ status: 200, data: { replayed: true } });
  expect(await f.db.select().from(otherOrder)).toHaveLength(1);
  expect((await snapshot()).logs).toMatchObject([{ path: '/user/batch_process', method: 'POST' }]);
});
it('checks dedicated coupon authority on commit and shares the receipt of the original grant', async () => {
  await f.db.insert(storeCouponIssue).values({ id: 51, title: '合成赠送券', couponType: 0, receiveType: 3, receiveLimit: 1,
    couponPrice: '3.00', totalCount: 10, remainCount: 10, day: 7 });
  const prefix = '/adminapi/marketing/coupon/';
  const opened = await (await f.request(prefix + 'grant?receive_type=3', full)).json<Result>();
  const data = { uid: [2, 3], coupon_id: 51, revision: opened.data.list[0].revision, request_id: crypto.randomUUID() };
  expect((await call({ type: 3, ...data }, basic)).status).toBe(ApiErrorCode.ERR_AUTH);
  expect((await call(data, full, prefix + 'user/grant')).status).toBe(200);
  expect(await call({ ...data, type: 3 })).toMatchObject({ status: 200, data: { replayed: true, issued_count: 2 } });
  expect(await f.db.select().from(storeCouponUser)).toHaveLength(2);
  expect((await snapshot()).logs).toHaveLength(1);
});
