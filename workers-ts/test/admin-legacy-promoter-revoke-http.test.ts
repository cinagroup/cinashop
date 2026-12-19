import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { agentLevelTaskRecord, promoterApply, storeOrder, systemAdmin, systemConfig, systemLog,
  systemMenus, user, userBrokerage, userSpread } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const index = '/adminapi/agent/index', form = index + '?action=revoke&uid=';
const target = '/adminapi/agent/stair/delete_system_spread/';
const grant = 'promoter_revoke.manage', manage = 'user.manage,distribution.manage,promoter_directory.view';
const full = manage + ',' + grant, second = full + ',order.view', divided = full + ',order.manage';
const denied = [manage, grant, manage + ',92612', divided, 'user.view,distribution.view,promoter_directory.view,' + grant];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external effects'));
  const roles = [full, second, ...denied];
  f = await adminLegacyHttp([user, systemConfig, promoterApply, systemLog, userSpread, userBrokerage,
    storeOrder, agentLevelTaskRecord], roles);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 4 }).where(eq(systemAdmin.id, 8100 + roles.indexOf(divided)));
  await f.db.insert(systemMenus).values({ id: 92612, type: 1, access: 1, authType: 2, methods: 'PUT',
    uniqueAuth: grant, apiUrl: target + ':uid' });
  await f.db.insert(systemConfig).values(['brokerage_func_status','store_brokerage_statu']
    .map((menuName, i) => ({ id: i + 1, menuName, status: 1, value: i ? '"1"' : '1' })));
  await f.db.insert(user).values(Array.from({ length: 20 }, (_, i) => ({ uid: i + 1, nickname: '非公开',
    spreadOpen: 1, spreadUid: 30, isPromoter: 1, nowMoney: '27.45', integral: 100 })));
  await f.db.insert(user).values({ uid: 30, isPromoter: 1, spreadCount: 20 });
}, 30000);
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
async function call(path: string, role: string | null = full, body?: unknown, headers?: Record<string,string>) {
  const res = await f.request(path, role, body === undefined ? 'GET' : 'PUT',
    typeof body === 'string' ? body : JSON.stringify(body), headers);
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  const value = await res.json<{ status: number; msg: string; data: { revision: string; confirm: string } }>();
  if (value.status !== 200) expect(value.data).toBeNull();
  expect(JSON.stringify(value)).not.toMatch(/非公开|select |brokerage_price|promoter_apply/iu);
  return value;
}
async function preview(uid: number) {
  const result = await call(form + uid);
  expect(result.status, result.msg).toBe(200);
  expect(result.data).toEqual({ uid, action: 'agent/stair/delete_system_spread/' + uid, method: 'PUT',
    revision: expect.stringMatching(/^[a-f0-9]{64}$/u), confirm: '取消推广资格' });
  return { revision: result.data.revision, confirm: result.data.confirm };
}
const snapshot = async () => ({ users: await f.db.select().from(user).orderBy(user.uid),
  logs: await f.db.select().from(systemLog).orderBy(systemLog.id) });

it('requires direct authority alongside both management rights and keeps unlinking separate', async () => {
  expect(requiredAdminPermission('PUT', target + ':uid')).toBe(grant);
  expect(requiredAdminPermission('PUT', target + '1')).toBe(grant);
  expect(requiredAdminPermission('PUT', target + '01')).toBeNull();
  const unlink = '/adminapi/agent/stair/delete_spread/1';
  expect(requiredAdminPermission('PUT', unlink)).toBe('promoter_unlink.manage');
  expect((await call(unlink, full, { revision: '0'.repeat(64) })).status).toBe(ApiErrorCode.ERR_AUTH);
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys('92612')).not.toContain(grant);
  const before = await snapshot(), input = await preview(1);
  for (const [path, data] of [[form + '1', undefined], [target + '1', input]] as const) {
    expect((await call(path, null, data)).status).toBe(ApiErrorCode.ERR_LOGIN);
    expect((await call(path, 'customer', data)).status).toBe(ApiErrorCode.ERR_BANNED);
    for (const role of denied) expect((await call(path, role, data)).status, role).toBe(ApiErrorCode.ERR_AUTH);
    expect((await f.request(path.replace('/adminapi/', '/api/admin/'), full, data ? 'PUT' : 'GET')).status).toBe(404);
  }
  expect(await snapshot()).toEqual(before);
}, 15000);

it('clears only qualification once, retaining the upstream link, balances and membership', async () => {
  const body = await preview(1), before = await snapshot();
  expect((await call(target + '1', second, body)).status).toBe(409);
  expect((await call(target + '2', full, body)).status).toBe(409);
  for (const patch of [{ confirm: true }, { revision: 'a' }, { uid: 1 }, { spread_uid: 0 }])
    expect((await call(target + '1', full, { ...body, ...patch })).status).toBe(400);
  expect((await call(target + '1', full, body, { 'x-tenant-id': '2' })).status).toBe(400);
  expect((await call(form + '1&uid=2')).status).toBe(400);
  const result = await call(target + '1', full, body);
  expect(result.status, result.msg).toBe(200);
  expect((await call(target + '1', full, body)).status).toBe(404);
  expect((await call(form + '1')).status).toBe(404);
  before.users[0].isPromoter = 0;
  expect(await snapshot()).toEqual({ users: before.users, logs: [expect.objectContaining({ adminId: 8100,
    method: 'PUT', type: 'promoter_revoke', path: target + ':uid', action: '{"uid":1,"is_promoter":0}' })] });
});

it('rejects universal, threshold and drifted configurations and stale account revisions', async () => {
  const body = await preview(2);
  for (const value of ['2','3','1']) {
    await f.db.update(systemConfig).set({ value }).where(eq(systemConfig.id, 2));
    if (value !== '1') expect((await call(form + '2')).status).toBe(409);
    expect((await call(target + '2', full, body)).status).toBe(409);
  }
  const next = await preview(2);
  await f.db.update(user).set({ integral: 1 }).where(eq(user.uid, 2));
  expect((await call(target + '2', full, next)).status).toBe(409);
  await f.db.update(user).set({ divisionId: 2 }).where(eq(user.uid, 2));
  expect((await call(form + '2')).status).toBe(404);
});

it('blocks related applications, direct and historical referrals, commissions, orders and tasks appearing after preview', async () => {
  const add = [
    () => f.db.insert(promoterApply).values({ uid: 3, status: 0 }),
    () => f.db.insert(userSpread).values({ uid: 50, spreadUid: 4 }),
    () => f.db.insert(userBrokerage).values({ uid: 5 }),
    () => f.db.insert(storeOrder).values({ uid: 50, spreadTwoUid: 6, unique: 'test', orderId: 'test' }),
    () => f.db.insert(agentLevelTaskRecord).values({ uid: 7 }),
    () => f.db.insert(user).values({ uid: 51, spreadUid: 8 }),
    () => f.db.insert(promoterApply).values({ uid: 9, status: 1 }),
  ];
  for (const [i, insert] of add.entries()) {
    const uid = i + 3, body = await preview(uid);
    await insert();
    const before = await snapshot();
    expect((await call(target + uid, full, body)).status, String(uid)).toBe(409);
    expect((await call(form + uid)).status, String(uid)).toBe(409);
    expect(await snapshot()).toEqual(before);
  }
}, 15000);

it('rolls back audit-trigger drift and late revocation', async () => {
  await f.exec(`CREATE FUNCTION corrupt_revocation() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN UPDATE "user" SET spread_uid=0 WHERE uid=10 AND is_promoter=0;
    IF EXISTS(SELECT 1 FROM "user" WHERE uid=11 AND is_promoter=0) THEN UPDATE system_role SET rules='' WHERE id=8100; END IF;
    RETURN NEW; END $$;
    CREATE TRIGGER corrupt_after_log AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION corrupt_revocation();`);
  const before = await snapshot();
  expect((await call(target + '10', full, await preview(10))).status).toBe(409);
  expect((await call(target + '11', full, await preview(11))).status).toBe(ApiErrorCode.ERR_AUTH);
  expect(await snapshot()).toEqual(before);
});
