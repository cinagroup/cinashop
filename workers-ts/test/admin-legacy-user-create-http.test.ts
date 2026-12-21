import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { communityUser, legacyCategory, systemAdmin, systemConfig, systemLog, systemMenus, systemRole,
  user, userLabel, userLabelRelation } from '@/models/schema';
import { loadRegistrationState } from '@/services/activity/StoreNewcomerService';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const path = '/adminapi/user/user', form = path + '/create';
const grant = 'user_registration.manage', manage = 'user.manage', full = manage + ',' + grant;
const alternate = full + ',level.manage', denied = [full + ',config.manage', grant, manage, 'user.view,' + grant, manage + ',9552,9553'];
const infoForm = form + '?target=save_info', saveInfo = path + '/save', infoMenu = manage + ',9554';
const phone = '13800000001', nickname = '合成建档';
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const snapshot = async () => ({
  users: await f.db.select().from(user).orderBy(user.uid), profiles: await f.db.select().from(communityUser).orderBy(communityUser.id),
  logs: await f.db.select().from(systemLog).orderBy(systemLog.id), settings: await f.db.select().from(systemConfig).orderBy(systemConfig.id),
});
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No registration calls'));
  f = await adminLegacyHttp([user, communityUser, systemLog, systemConfig, userLabel, userLabelRelation, legacyCategory],
    [full, alternate, ...denied, infoMenu]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 7 }).where(eq(systemAdmin.id, 8102));
  await f.db.insert(systemMenus).values([form, path, saveInfo].map((apiUrl, index) => ({
    id: 9552 + index, type: 1, authType: 2, access: 1, apiUrl, uniqueAuth: grant, methods: index ? 'POST' : 'GET',
  })));
  await f.exec('CREATE UNIQUE INDEX user_active_phone_uq ON "user"(phone) WHERE is_del=0 AND delete_time IS NULL AND phone<>\'\'');
}, 30000);
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  for (const table of [user, communityUser, systemConfig, systemLog]) await f.db.delete(table);
  await f.db.update(systemRole).set({ rules: full }).where(eq(systemRole.id, 8100));
  await f.db.insert(systemConfig).values([
    { menuName: 'member_func_status', value: '"1"' }, { menuName: 'level_activate_status', value: '0' },
    { menuName: 'newcomer_status', value: '1' }, { menuName: 'register_price_status', value: 'on' },
    { menuName: 'first_order_status', value: '0' }, { menuName: 'register_money_status', value: '1', isStore: 1 },
  ]);
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
type Result = { status: number; msg: string; data: { uid: number; rules: { field: string; value: string }[] } };
async function call(data?: unknown, role: string | null = full, url = data === undefined ? form : path, headers = {}) {
  const res = await f.request(url, role, data === undefined ? 'GET' : 'POST', typeof data === 'string' ? data : JSON.stringify(data), headers);
  expect(res.headers.get('cache-control')).toContain('no-store');
  const value = await res.json<Result>();
  if (value.status !== 200) expect(value.data).toBeNull();
  expect(JSON.stringify(value)).not.toMatch(/13800000001|合成建档|password|pwd|token|PRIVATE/u);
  return value;
}
async function input() {
  const result = await call();
  expect(result.status, result.msg).toBe(200);
  const fields = Object.fromEntries(result.data.rules.map(row => [row.field, row.value]));
  return { request_id: fields.request_id, revision: fields.revision, phone, nickname };
}
it('generates a per-form request, creates a login-free platform record and returns the same uid once committed', async () => {
  expect(requiredAdminPermission('GET', path)).toBe('user.view');
  expect(requiredAdminPermission('GET', form)).toBe(grant);
  expect(requiredAdminPermission('POST', path)).toBe(grant);
  const before = await snapshot();
  expect(await call()).toMatchObject({ status: 200, data: { action: 'user/user', method: 'POST', level_status: 1,
    is_newcomer: 0, is_first_order: -1, rules: [{ field: 'request_id' }, { field: 'revision' }, { field: 'phone' }, { field: 'nickname' }] } });
  const data = await input(), other = await input();
  expect(other.request_id).not.toBe(data.request_id);
  expect(await snapshot()).toEqual(before);
  const result = await call(data);
  expect(result.status, result.msg).toBe(200);
  const uid = result.data.uid;
  expect(result.data).toEqual({ uid, replayed: false });
  const after = await snapshot();
  expect(after.users).toMatchObject([{ uid, nickname, phone, account: phone, userType: 'h5', spreadUid: 0, lastTime: 0, isDel: 0,
    levelStatus: 1, level: 0, status: 1, integral: 0, nowMoney: '0.00', isFirstOrder: -1, isNewcomer: 0 }]);
  expect(after.users[0].pwd).toMatch(/^[0-9a-f]{32}$/);
  expect(after.profiles).toMatchObject([{ type: 2, nickname, relationId: uid, status: 1, isDel: 0 }]);
  expect(after.logs).toMatchObject([{ adminId: 8100, type: 'legacy_user_create', method: 'POST' }]);
  expect(JSON.stringify(after.logs)).not.toMatch(/13800000001|合成建档/u);
  expect(JSON.stringify(after.logs)).not.toContain(after.users[0].pwd);
  const res = await f.request(path + '/' + uid, manage);
  expect(await res.json()).toMatchObject({ status: 200, data: { uid, nickname, phone, account: phone, label_id: [] } });
  expect(await call(data)).toMatchObject({ status: 200, data: { uid, replayed: true } });
  expect((await call({ ...data, nickname: '另一个昵称' })).status).toBe(409);
  expect((await call(other)).status).toBe(409);
  expect(await snapshot()).toEqual(after);
});
it('handles disabled defaults and mandatory level activation without issuing credits or signing in', async () => {
  await f.db.delete(systemConfig);
  const data = await input();
  await f.db.insert(systemConfig).values([{ menuName: 'member_func_status', value: '1' }, { menuName: 'level_activate_status', value: '1' }]);
  expect((await call(data)).status).toBe(409);
  const created = await call(await input());
  expect(created.status, created.msg).toBe(200);
  expect((await snapshot()).users).toMatchObject([{ isFirstOrder: -1, isNewcomer: -1, levelStatus: 0 }]);
});
it('requires explicit platform grants, rejects account switching and denies overriding protected identity or financial fields', async () => {
  const data = await input(), before = await snapshot();
  expect((await call(data, null)).status).not.toBe(200);
  for (const role of denied) {
    expect((await call(undefined, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
    expect((await call(data, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
  }
  expect((await call(data, alternate)).status).toBe(409);
  for (const change of [{ password: 'PRIVATE' }, { account: phone }, { uid: 1 }, { level: 1 }, { spread_uid: 45 },
    { phone: 13800000001 }, { phone: '123' }, { nickname: phone }, { nickname: '<p>' }, { nickname: 'a'.repeat(17) },
    { nickname: ' ' }, { status: 1 }, { gift: 1 }, { request_id: 'x' }])
    expect((await call({ ...data, ...change })).status).toBe(400);
  expect((await call(JSON.stringify(data).replace('{', '{"phone":"x",'))).status).toBe(400);
  expect((await call(data, full, path + '?uid=1')).status).toBe(400);
  expect((await call(data, full, path, { 'x-merchant-id': '1' })).status).toBe(400);
  expect((await call({ ...data, request_id: crypto.randomUUID() })).status).toBe(409);
  expect(await snapshot()).toEqual(before);
});
it.each(['register_coupon_status', 'register_money_status', 'register_integral_status', 'member_func_status'])
('blocks enabled gifts or conflicting configuration for %s', async menuName => {
  const data = await input();
  await f.db.insert(systemConfig).values({ menuName, value: '1' });
  const before = await snapshot();
  expect((await call()).status).toBe(409);
  expect((await call(data)).status).toBe(409);
  expect(await snapshot()).toEqual(before);
});
it.each([{ account: phone }, { phone }, { account: phone, isDel: 1 }, { phone, status: 0 }])
('does not take over an existing account or phone %o', async identity => {
  const data = await input();
  await f.db.insert(user).values({ uid: 80, ...identity, pwd: 'PRIVATE' });
  const before = await snapshot();
  expect((await call(data)).status).toBe(409);
  expect(await snapshot()).toEqual(before);
});
it.each(['UPDATE "user" SET integral=60', 'UPDATE "user" SET is_promoter=1', 'DELETE FROM community_user',
  'DELETE FROM system_log', "UPDATE system_role SET rules='user.manage' WHERE id=8100",
  "UPDATE system_config SET value='0' WHERE menu_name='newcomer_status'"])
('rolls back both records and the audit after %s', async change => {
  const data = await input(), before = await snapshot();
  await f.exec('CREATE FUNCTION damage_signup() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ' + change +
    '; RETURN NEW; END $$; CREATE TRIGGER damage_signup AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION damage_signup()');
  try {
    const result = await call(data);
    expect([ApiErrorCode.ERR_AUTH, 409, 500], result.msg).toContain(result.status);
    expect(await snapshot()).toEqual(before);
  } finally { await f.exec('DROP TRIGGER damage_signup ON system_log; DROP FUNCTION damage_signup()'); }
});

it('matches the existing registration flag reader for each non-gift switch combination', async () => {
  for (const newcomer of ['0', '"1"']) for (const first of ['off', 'true']) for (const price of ['no', 'yes']) {
    const switches = { newcomer_status: newcomer, first_order_status: first, register_price_status: price };
    await f.db.delete(systemConfig);
    await f.db.insert(systemConfig).values(Object.entries(switches).map(([menuName, value]) => ({ menuName, value })));
    const cache = new Map(Object.entries(switches).map(([name, value]) => ['cfg_' + name, value]));
    const legacy = await loadRegistrationState(f.session.container, {
      CONFIG_KV: { async get(key) { return cache.get(key) ?? ''; },
        async put() { throw Error('Unexpected cache write'); }, async delete() { throw Error('Unexpected cache deletion'); } },
    });
    expect(await call()).toMatchObject({ status: 200, data: { is_newcomer: legacy.flags.isNewcomer,
      is_first_order: legacy.flags.isFirstOrder } });
  }
});

async function infoInput() {
  const result = await call(undefined, full, infoForm);
  expect(result).toMatchObject({ status: 200, data: { action: 'user/user/save', method: 'POST' } });
  const fields = Object.fromEntries(result.data.rules.map(row => [row.field, row.value]));
  return { request_id: fields.request_id, revision: fields.revision, phone, nickname };
}

it('creates through save_info with a distinct registration form, audit and replay scope', async () => {
  expect(requiredAdminPermission('POST', saveInfo)).toBe(grant);
  for (const verb of ['GET', 'HEAD', 'PUT', 'DELETE']) expect(requiredAdminPermission(verb, saveInfo)).toBeNull();
  expect(requiredAdminPermission('PUT', path + '/5')).toBe(manage);
  const data = await infoInput(), ordinary = await input(), before = await snapshot();
  expect((await call(data)).status).toBe(409);
  expect((await call(ordinary, full, saveInfo)).status).toBe(409);
  expect((await call(data, alternate, saveInfo)).status).toBe(409);
  expect(await snapshot()).toEqual(before);
  const created = await call(data, full, saveInfo);
  expect(created).toMatchObject({ status: 200, data: { replayed: false } });
  const uid = created.data.uid, after = await snapshot();
  expect(after.users).toMatchObject([{ uid, phone, nickname, userType: 'h5', nowMoney: '0.00', level: 0, integral: 0, spreadUid: 0 }]);
  expect(after.profiles).toMatchObject([{ relationId: uid, nickname, type: 2 }]);
  expect(after.logs).toMatchObject([{ adminId: 8100, method: 'POST', type: 'legacy_user_create',
    path: '/user/user/save/request/' + data.request_id }]);
  expect(JSON.stringify(after.logs)).not.toMatch(/合成建档|13800000001/);
  expect(await call(data, full, saveInfo)).toMatchObject({ status: 200, data: { uid, replayed: true } });
  expect((await call(data)).status).toBe(409);
  expect((await call({ ...data, nickname: '不同' }, full, saveInfo)).status).toBe(409);
  expect((await call(await infoInput(), full, saveInfo)).status).toBe(409);
  expect(await snapshot()).toEqual(after);
});

it('does not let an old menu, a caller-selected identity, or a modified form redirect registration', async () => {
  const data = await infoInput(), before = await snapshot();
  for (const role of [...denied, infoMenu]) {
    expect((await call(undefined, role, infoForm)).status).toBe(ApiErrorCode.ERR_AUTH);
    expect((await call(data, role, saveInfo)).status).toBe(ApiErrorCode.ERR_AUTH);
  }
  for (const url of [infoForm + '&x=1', infoForm + '&target=save_info', form + '?target=save', form + '?uid=5'])
    expect((await call(undefined, full, url)).status).toBe(400);
  for (const extra of [{ uid: 5 }, { id: 5 }, { pwd: 'PRIVATE' }, { spread_uid: 1 }, { now_money: '20' }, { target: 'save_info' }])
    expect((await call({ ...data, ...extra }, full, saveInfo)).status).toBe(400);
  expect((await call(data, full, saveInfo + '?uid=1')).status).toBe(400);
  expect((await call(data, full, saveInfo, { 'x-supplier-id': '1' })).status).toBe(400);
  await f.db.update(systemRole).set({ rules: manage }).where(eq(systemRole.id, 8100));
  expect((await call(data, full, saveInfo)).status).toBe(ApiErrorCode.ERR_AUTH);
  expect(await snapshot()).toEqual(before);
});

it('rolls back save_info when the audit disappears and rechecks gifts before retry', async () => {
  const data = await infoInput(), before = await snapshot();
  await f.exec('CREATE FUNCTION lose_receipt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN DELETE FROM system_log; RETURN NEW; END $$;'
    + ' CREATE TRIGGER lose_receipt AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION lose_receipt()');
  try {
    // Loss of a just-inserted audit is a server integrity failure, not a stale form.
    expect((await call(data, full, saveInfo)).status).toBe(500);
    expect(await snapshot()).toEqual(before);
  } finally { await f.exec('DROP TRIGGER lose_receipt ON system_log; DROP FUNCTION lose_receipt()'); }
  await f.db.insert(systemConfig).values({ menuName: 'register_coupon_status', value: '1' });
  const enabled = await snapshot();
  expect((await call(data, full, saveInfo)).status).toBe(409);
  expect((await call(undefined, full, infoForm)).status).toBe(409);
  expect(await snapshot()).toEqual(enabled);
});
