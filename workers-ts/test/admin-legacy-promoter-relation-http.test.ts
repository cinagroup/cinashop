import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { storeOrder, systemAdmin, systemLog, systemMenus, user, userBrokerage, userFriends, userSpread } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const base = '/adminapi/agent/', set = base + 'spread', clear = base + 'stair/delete_spread/';
const form = (uid: number, next: number) => base + 'index?action=' +
  (next ? 'parent&spread_uid=' + next : 'unlink') + '&uid=' + uid;
const manage = 'user.manage,distribution.manage,promoter_directory.view';
const assign = 'promoter_parent.manage', unlink = 'promoter_unlink.manage';
const both = manage + ',' + assign + ',' + unlink, second = both + ',order.view', divided = both + ',order.manage';
const setter = manage + ',' + assign, clearer = manage + ',' + unlink;
const denied = [manage, assign + ',' + unlink, manage + ',270,805', divided, manage + ',promoter_revoke.manage'];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('no external activity'));
  const roles = [both, second, setter, clearer, ...denied];
  f = await adminLegacyHttp([user, userSpread, userFriends, systemLog, storeOrder, userBrokerage], roles);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 1 }).where(eq(systemAdmin.id, 8100 + roles.indexOf(divided)));
  await f.db.insert(systemMenus).values([assign, unlink].map((key, i) => ({ id: i ? 270 : 805, access: 1,
    authType: 2, type: 1, methods: 'PUT', uniqueAuth: key, apiUrl: i ? clear + '<uid>' : set })));
  await f.db.insert(storeOrder).values({ uid: 1, unique: 'private', orderId: 'private', paid: 1,
    spreadUid: 2, spreadTwoUid: 4, oneBrokerage: '4.25' });
  await f.db.insert(userBrokerage).values({ uid: 2, linkId: 'private', number: '4.25' });
}, 30000);
beforeEach(async () => {
  for (const table of [user, userFriends, userSpread, systemLog]) await f.db.delete(table);
  const p = { nickname: 'private', spreadLottery: 2, isPromoter: 1, spreadOpen: 1 };
  await f.db.insert(user).values([
    { ...p, uid: 1, spreadUid: 2, spreadTime: 101, spreadCount: 1, agentLevel: 7 },
    { ...p, uid: 2, spreadUid: 4, spreadCount: 1, brokeragePrice: '4.25' },
    { ...p, uid: 3, spreadUid: 4 }, { ...p, uid: 4, spreadCount: 2 },
    { ...p, uid: 5, spreadUid: 1, spreadCount: 1 }, { ...p, uid: 6, spreadUid: 5 },
    { ...p, uid: 7, spreadUid: 8 }, { ...p, uid: 8, spreadUid: 7 },
    { ...p, uid: 9, divisionId: 4 }, { ...p, uid: 10, spreadOpen: 0 },
    { ...p, uid: 11, status: 0 }, { ...p, uid: 12, isPromoter: 0 },
    { ...p, uid: 13, spreadUid: 99 }, { ...p, uid: 14, spreadUid: 9 },
  ]);
  await f.db.insert(userSpread).values({ uid: 1, spreadUid: 2, spreadTime: 101 });
  await f.db.insert(userFriends).values({ uid: 1, friendsUid: 2, addTime: 101 });
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
async function call(path: string, role: string | null = both, body?: unknown, headers?: Record<string, string>) {
  const res = await f.request(path, role, body === undefined ? 'GET' : 'PUT',
    typeof body === 'string' ? body : JSON.stringify(body), headers);
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  const value = await res.json<{ status: number; msg: string; data: { revision: string } }>();
  if (value.status !== 200) expect(value.data).toBeNull();
  expect(JSON.stringify(value)).not.toMatch(/private|select |user_spread|user_friends|brokerage_price|spread_lottery/iu);
  return value;
}
async function preview(uid: number, next: number, previous: number, role = both) {
  const result = await call(form(uid, next), role);
  expect(result.status, result.msg).toBe(200);
  expect(result.data).toEqual({ uid, previous_uid: previous, spread_uid: next, method: 'PUT',
    action: next ? 'agent/spread' : 'agent/stair/delete_spread/' + uid, revision: expect.stringMatching(/^[a-f0-9]{64}$/u) });
  return result.data.revision;
}
async function snapshot() {
  return { users: await f.db.select().from(user).orderBy(user.uid), links: await f.db.select().from(userSpread).orderBy(userSpread.id),
    friends: await f.db.select().from(userFriends).orderBy(userFriends.id), orders: await f.db.select().from(storeOrder),
    fees: await f.db.select().from(userBrokerage), logs: await f.db.select().from(systemLog).orderBy(systemLog.id) };
}

it('separates reassignment from unlinking and denies old menu grants, revocation and non-platform actors', async () => {
  const before = await snapshot();
  const keys = await new AdminPermissionService(f.session.container).resolveRulePermissionKeys('270,805');
  expect(keys).not.toContain(assign);
  expect(keys).not.toContain(unlink);
  expect(requiredAdminPermission('PUT', clear + ':uid')).toBe(unlink);
  expect(requiredAdminPermission('PUT', clear + '01')).toBeNull();
  for (const next of [3, 0]) {
    const path = next ? set : clear + '1';
    expect(requiredAdminPermission('PUT', path)).toBe(next ? assign : unlink);
    const revision = await preview(1, next, 2);
    const body = next ? { uid: 1, spread_uid: next, revision } : { revision };
    for (const role of [...denied, next ? clearer : setter]) {
      expect((await call(form(1, next), role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
      expect((await call(path, role, body)).status, role).toBe(ApiErrorCode.ERR_AUTH);
    }
    expect((await call(path, null, body)).status).toBe(ApiErrorCode.ERR_LOGIN);
    expect((await call(path, 'customer', body)).status).toBe(ApiErrorCode.ERR_BANNED);
    expect((await f.request(path.replace('/adminapi/', '/api/admin/'), both, 'PUT', JSON.stringify(body))).status).toBe(404);
  }
  expect(await snapshot()).toEqual(before);
}, 20000);

it('moves an entire subtree, preserves historical orders, balances and rewards, then unlinks only the target', async () => {
  const before = await snapshot();
  const input = { uid: 1, spread_uid: 3, revision: await preview(1, 3, 2, setter) };
  const result = await call(set, setter, input);
  expect(result.status, result.msg).toBe(200);
  expect(result.data).toBeNull();
  expect((await call(set, setter, input)).status).toBe(409);
  const moved = await snapshot();
  const now = moved.users[0].spreadTime;
  expect(now).toBeGreaterThan(101);
  Object.assign(before.users[0], { spreadUid: 3, spreadTime: now });
  before.users[1].spreadCount = 0;
  before.users[2].spreadCount = 1;
  expect(moved).toEqual({ ...before, links: [...before.links, expect.objectContaining({
    uid: 1, spreadUid: 3, adminId: 8102, storeId: 0, staffId: 0, spreadTime: now })],
    friends: [...before.friends, expect.objectContaining({ uid: 1, friendsUid: 3, addTime: now })],
    logs: [expect.objectContaining({ adminId: 8102, method: 'PUT', path: set, action: '{"uid":1,"from":2,"to":3}' })] });
  const body = { revision: await preview(1, 0, 3, clearer) };
  expect((await call(clear + '1', clearer, body)).status).toBe(200);
  expect((await call(clear + '1', clearer, body)).status).toBe(409);
  Object.assign(moved.users[0], { spreadUid: 0, spreadTime: 0 });
  moved.users[2].spreadCount = 0;
  expect(await snapshot()).toEqual({ ...moved, logs: [...moved.logs, expect.objectContaining({
    adminId: 8103, path: clear + ':uid', action: '{"uid":1,"from":3,"to":0}' })] });
  expect((await call(set, both, { uid: 1, spread_uid: 2, revision: await preview(1, 2, 0) })).status).toBe(200);
  expect((await snapshot()).friends).toEqual(moved.friends);
});

it('rejects cycles, broken or cross-tenant chains, duplicate inputs, target substitution and stale ancestry', async () => {
  for (const next of [1, 5, 6, 7]) expect((await call(form(1, next))).status, String(next)).toBe(400);
  for (const next of [9, 10, 11, 12, 13, 14, 99]) expect((await call(form(1, next))).status, String(next)).toBe(404);
  expect((await call(form(1, 2))).status).toBe(409);
  expect((await call(form(1, 3) + '&uid=1')).status).toBe(400);
  const body = { uid: 1, spread_uid: 3, revision: await preview(1, 3, 2) };
  for (const patch of [{ spread_uid: 0 }, { uid: '01' }, { revision: '' }, { admin_id: 2 }, { uid: [] }])
    expect((await call(set, both, { ...body, ...patch })).status).toBe(400);
  expect((await call(set, both, body, { 'x-tenant-id': '2' })).status).toBe(400);
  expect((await call(set, second, body)).status).toBe(409);
  expect((await call(set, both, { ...body, spread_uid: 4 })).status).toBe(409);
  expect((await call(clear + '1', both, { revision: body.revision })).status).toBe(409);
  await f.db.update(user).set({ spreadCount: 3 }).where(eq(user.uid, 4));
  expect((await call(set, both, body)).status).toBe(409);
  await f.db.update(user).set({ spreadCount: 0 }).where(eq(user.uid, 2));
  expect((await call(form(1, 0))).status).toBe(409);
  expect((await snapshot()).logs).toEqual([]);
});

it('rolls back user state, new history, friendships and log when a late trigger changes the result', async () => {
  const before = await snapshot();
  await f.exec(`CREATE FUNCTION corrupt_link() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF NEW.type='promoter_parent' THEN UPDATE user_spread SET admin_id=0 WHERE admin_id>0;
    ELSE UPDATE system_role SET rules='' WHERE id=8100; END IF; RETURN NEW; END $$;
    CREATE TRIGGER corrupt_link_after AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION corrupt_link();`);
  const body = { uid: 1, spread_uid: 3, revision: await preview(1, 3, 2) };
  expect((await call(set, both, body)).status).toBe(409);
  expect((await call(clear + '1', both, { revision: await preview(1, 0, 2) })).status).toBe(ApiErrorCode.ERR_AUTH);
  expect(await snapshot()).toEqual(before);
});
