import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import { runtimeBusinessPrivilegePlan } from '@/migrations/runtimeBusinessPrivilegePlan';
import { systemAdmin, systemLog, systemMenus, systemRole, systemUserLevel as definition, user, userLevel as history } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { outRequestHash } from '@/services/out/OutIdempotency';
import { UserLevelService } from '@/services/user/UserLevelService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const formPath = '/adminapi/user/give_level/', savePath = '/adminapi/user/save_give_level/';
const manager = 'user.manage,level.manage', numeric = '1900040760';
const other = 'user.manage,level.view,agent_level.manage,paid_membership.manage';
const second = 'user.manage,level.manage,label.view';
const roles = [manager, 'user.manage', 'level.manage', 'user.view', numeric, other, second];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const current = { uid: 1, levelStatus: 1, level: 10, exp: '125.25', nickname: 'private-name',
  phone: '13800000001', nowMoney: '555.66', integral: 321, extendInfo: 'private-history', levelExtendInfo: 'private-signup' };
const active = { id: 100, uid: 1, levelId: 10, grade: 1, discount: 96, isForever: 1, status: 1,
  mark: 'private-level-record', addTime: 1000, remind: 1 };
function level(id: number, name: string, discount = '75.00') {
  return { id, name, grade: id / 10, expNum: id * 10, discount, isShow: 1, isForever: 1 };
}
async function snapshot() {
  return { users: await f.db.select().from(user).orderBy(user.uid), logs: await f.db.select().from(systemLog).orderBy(systemLog.id),
    history: await f.db.select().from(history).orderBy(history.id), levels: await f.db.select().from(definition).orderBy(definition.id) };
}

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external requests'));
  f = await adminLegacyHttp([user, definition, history, systemLog], roles);
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values({ id: Number(numeric), apiUrl: '/adminapi/user/set_status/0/1', methods: 'PUT', authType: 2 });
}, 30000);
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  for (const table of [systemLog, history, user, definition]) await f.db.delete(table);
  await f.db.insert(user).values([
    current, { uid: 2, levelStatus: 1 }, { uid: 3, levelStatus: 0 }, { uid: 4, levelStatus: 1, status: 0 },
    { uid: 5, levelStatus: 1, isDel: 1 }, { uid: 6, levelStatus: 1, deleteTime: new Date(1000) },
    { uid: 7, levelStatus: 1, divisionType: 1 }, { uid: 8, levelStatus: 1, divisionId: 5 },
    { uid: 9, levelStatus: 1, isMoneyLevel: 1 }, { uid: 10, levelStatus: 1, isEverLevel: 1 },
    { uid: 11, levelStatus: 1, overdueTime: 100 }, { uid: 12, levelStatus: 1, partnerId: 9 },
    { uid: 13, levelStatus: 1, adminid: 3 }, { uid: 14, levelStatus: 1, level: 10, exp: '300.00' },
  ]);
  await f.db.insert(definition).values([
    level(10, '银', '95.50'), level(20, '金', '90.50'), level(30, '钻', '80.00'),
    { ...level(40, 'private-pay'), isPay: 1 }, { ...level(50, 'private-term'), isForever: 0 },
    { ...level(60, 'private-owner'), merId: 2 }, { ...level(70, 'private-hidden'), isShow: 0 },
    { ...level(80, 'private-deleted'), isDel: 1 }, { ...level(90, '经验倒退'), expNum: 120 },
    level(100, '折扣倒退', '99.00'), { ...level(110, 'private-price'), money: '10.00' },
    { ...level(120, 'private-date'), validDate: 21 }, level(130, '级别重复'), { ...level(140, '同级别'), grade: 13 },
  ]);
  await f.db.insert(history).values(active);
});
afterEach(() => {
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); }, 30000);

async function call(path: string, method: string, role: string | null = manager, data?: unknown, headers?: Record<string, string>) {
  const response = await f.request(path, role, method, typeof data === 'string' ? data : JSON.stringify(data), headers);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get('pragma')).toBe('no-cache');
  const body = await response.json<{ status: number; data: unknown; msg: string }>();
  expect(JSON.stringify(body)).not.toMatch(/private-|13800000001|555\.66|321\.00|system_log|system_user_level|SELECT |UPDATE |levelExtendInfo/);
  if (body.status !== 200) expect(body.data).toBeNull();
  if ([409, 503].includes(body.status)) expect(response.status).toBe(body.status);
  return body;
}
const get = (uid: string | number, role: string | null = manager) => call(formPath + uid, 'GET', role);
const put = (data: unknown, uid: string | number = 1, role: string | null = manager) => call(savePath + uid, 'PUT', role, data);
async function form(uid = 1) {
  const result = await get(uid);
  expect(result.status).toBe(200);
  const data = result.data as { action: string; method: string; rules: { field: string; value: string; options?: unknown[] }[] };
  expect(Object.keys(data).sort()).toEqual(['action', 'method', 'rules', 'title']);
  expect(data.action).toBe('user/save_give_level/' + uid);
  expect(data.method).toBe('PUT');
  expect(data.rules.map(rule => rule.field)).toEqual(['version', 'level']);
  expect(data.rules[0]).toEqual({ type: 'hidden', field: 'version', value: expect.stringMatching(/^[a-f0-9]{64}$/) });
  expect(data.rules[1]).toMatchObject({ type: 'select', title: '会员等级', value: '' });
  return { ...data, version: data.rules[0].value, options: data.rules[1].options };
}

it('submits the selected ordinary level, preserves retired history and makes the new discount visible to storefront reads', async () => {
  const before = await snapshot(), editor = await form();
  expect(editor.options).toEqual([{ value: 20, label: '金' }, { value: 30, label: '钻' }]);
  expect(await snapshot()).toEqual(before);
  const body = Object.fromEntries(editor.rules.map(rule => [rule.field, rule.field === 'level' ? 20 : rule.value]));
  expect(await call('/adminapi/' + editor.action, editor.method, manager, body)).toMatchObject({ status: 200, data: null });
  const after = await snapshot();
  expect(after.users).toEqual(before.users.map(row => row.uid === 1 ? { ...row, level: 20, exp: '200.00' } : row));
  expect(after.levels).toEqual(before.levels);
  expect(after.history).toHaveLength(2);
  expect(after.history.find(row => row.id === 100)).toEqual({ ...before.history[0], isDel: 1, status: 0 });
  expect(after.history.find(row => row.levelId === 20)).toMatchObject({ uid: 1, grade: 2, status: 1, discount: 91,
    isDel: 0, isForever: 1, validTime: 0, merId: 0, remind: 0, mark: '管理员设置会员等级：金' });
  expect(after.logs).toHaveLength(1);
  expect(after.logs[0]).toMatchObject({ adminId: 8100, method: 'PUT', path: '/adminapi/user/save_give_level/:id',
    type: 'user_level_grant', action: JSON.stringify({ target: await outRequestHash({ uid: 1 }), previous: 10, level: 20 }) });
  expect(JSON.stringify(after.logs)).not.toMatch(/private-|13800000001|555\.66/);
  const customer = new UserLevelService(f.session.container, {} as Env);
  expect(await customer.getLevel(after.users[0].level)).toMatchObject({ id: 20, grade: 2, discount: 90.5 });
  expect((await put(body)).status).toBe(409);
  const next = await form();
  expect(next.options).toEqual([{ value: 30, label: '钻' }]);
  for (const level of [10, 20]) expect((await put({ version: next.version, level })).status).toBe(400);
  expect(await snapshot()).toEqual(after);
  expect((await put({ version: next.version, level: '30' })).status).toBe(200);
  const final = await snapshot();
  expect(final.logs).toHaveLength(2);
  expect(final.history).toHaveLength(3);
  expect(final.history.find(row => row.id === 100)).toEqual(after.history.find(row => row.id === 100));
  expect((await get(1)).status).toBe(404);
});

it('can make a first grant to an activated ordinary account without any reward or paid-membership tables', async () => {
  const { version } = await form(2);
  expect((await put({ version, level: '10' }, 2)).status).toBe(200);
  const after = await snapshot();
  expect(after.users[1]).toMatchObject({ uid: 2, exp: '100.00', level: 10, levelStatus: 1, isMoneyLevel: 0, isEverLevel: 0, overdueTime: 0 });
  expect(after.history.filter(row => row.uid === 2)).toHaveLength(1);
  const tables = runtimeBusinessPrivilegePlan('admin').tables;
  expect(tables.system_user_level).toContain('SELECT');
  expect(tables.user).toEqual(expect.arrayContaining(['SELECT', 'UPDATE']));
  expect(tables.user_level).toEqual(expect.arrayContaining(['SELECT', 'UPDATE', 'INSERT']));
  expect(tables.system_log).toEqual(expect.arrayContaining(['SELECT', 'INSERT']));
});

it('requires both user and level management without extending a numeric user menu or agent and paid membership permissions', async () => {
  const permissions = new AdminPermissionService(f.session.container);
  expect(new Set(await permissions.resolveRulePermissionKeys(numeric))).toEqual(new Set(['user.view', 'user.manage']));
  for (const uid of ['1', ':id']) {
    for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, formPath + uid)).toBe('user.manage');
    expect(requiredAdminPermission('PUT', savePath + uid)).toBe('user.manage');
    expect(requiredAdminPermission('POST', savePath + uid)).toBeNull();
    expect(requiredAdminPermission('PUT', formPath + uid)).toBeNull();
  }
  const before = await snapshot(), { version } = await form();
  for (const role of [null, 'customer', 'user.manage', 'level.manage', 'user.view', numeric, other]) {
    const code = role === null ? ApiErrorCode.ERR_LOGIN : role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
    expect((await get(1, role)).status, String(role)).toBe(code);
    expect((await put({ level: 20, version }, 1, role)).status, String(role)).toBe(code);
  }
  await f.db.update(systemAdmin).set({ divisionId: 4 }).where(eq(systemAdmin.id, 8100));
  try {
    expect((await get(1)).status).toBe(ApiErrorCode.ERR_AUTH);
    expect((await put({ level: 20, version })).status).toBe(ApiErrorCode.ERR_AUTH);
  } finally { await f.db.update(systemAdmin).set({ divisionId: 0 }).where(eq(systemAdmin.id, 8100)); }
  const head = await f.request(formPath + '1', manager, 'HEAD');
  expect(head.headers.get('cache-control')).toBe('private, no-store');
  expect(await head.text()).toBe('');
  expect((await f.request('/api/admin/user/give_level/1', manager)).status).toBe(404);
  expect(await snapshot()).toEqual(before);
});

it('refuses cross-user and cross-author replay and any stale account, catalog or history row version', async () => {
  const body = { version: (await form()).version, level: 20 };
  expect((await put(body, 2)).status).toBe(409);
  expect((await put(body, 1, second)).status).toBe(409);
  for (const command of ['UPDATE "user" SET exp=exp WHERE uid=1',
    'UPDATE system_user_level SET name=name WHERE id=20', 'UPDATE user_level SET mark=mark WHERE uid=1']) {
    const { version } = await form();
    await f.exec(command);
    const before = await snapshot();
    expect((await put({ level: 20, version })).status).toBe(409);
    expect(await snapshot()).toEqual(before);
  }
});

it('applies at most one of two competing choices issued from the same form version', async () => {
  // This checks version serialization on the single in-memory connection.
  // Native inter-session lock scheduling is outside this fixture.
  const { version } = await form();
  const results = await Promise.all([20, 30].map(level => put({ level, version })));
  expect(results.map(row => row.status).sort()).toEqual([200, 409]);
  const winner = results[0].status === 200 ? 20 : 30;
  const state = await snapshot();
  expect(state.users[0].level).toBe(winner);
  expect(state.logs).toHaveLength(1);
  expect(state.history).toHaveLength(2);
  expect(state.history.filter(row => row.status === 1).map(row => row.levelId)).toEqual([winner]);
});

it('rejects malformed methods, conflicting targets, side-effect requests and ineligible grants instead of substituting a tier', async () => {
  const before = await snapshot(), { version } = await form(), body = { level: 20, version };
  for (const suffix of ['0', '01', '2147483648', '%31', '-1', '1?uid=2', '1?level=30']) {
    expect((await get(suffix)).status, suffix).toBe(400);
    expect((await put(body, suffix)).status, suffix).toBe(400);
  }
  expect((await call(formPath + '1', 'GET', manager, undefined, { 'content-length': '1' })).status).toBe(400);
  expect((await call(savePath + '1', 'PUT', manager, body, { 'content-type': 'text/plain' })).status).toBe(400);
  for (const level of [10, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 999, 0, '', true, '020', [20], '2147483648'])
    expect((await put({ level, version })).status, String(level)).toBe(400);
  for (const field of ['id', 'uid', 'level_id', 'exp', 'level_status', 'grade', 'discount', 'is_forever', 'days', 'days_status',
    'money', 'integral', 'give_integral', 'is_money_level', 'award', 'coupon_id', 'mark'])
    expect((await put({ ...body, [field]: 1 })).status, field).toBe(400);
  for (const raw of [null, [], { level: 20 }, { version }, { ...body, version: 'X'.repeat(64) },
    '{"level":20,"lev\\u0065l":20,"version":"' + version + '"}', ' '.repeat(1100) + JSON.stringify(body)])
    expect((await put(raw)).status).toBe(400);
  expect(await snapshot()).toEqual(before);
});

it('requires active platform customers with prior activation, no paid link and an unambiguous ordinary history', async () => {
  const before = await snapshot(), body = { version: (await form()).version, level: 20 };
  for (const uid of [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 999]) {
    expect((await get(uid)).status, String(uid)).toBe(404);
    expect((await put(body, uid)).status, String(uid)).toBe(404);
  }
  expect((await get(14)).status).toBe(409);
  expect(await snapshot()).toEqual(before);
  await f.db.insert(history).values({ ...active, id: 101 });
  expect((await get(1)).status).toBe(409);
  expect((await put(body)).status).toBe(409);
  await f.db.delete(history).where(eq(history.id, 101));
  for (const patch of [{ merId: 3 }, { validTime: 500 }, { isForever: 0 }, { discount: 5 }, { grade: 8 }, { status: 0 }, { isDel: 1 }]) {
    await f.db.update(history).set({ ...active, ...patch }).where(eq(history.id, 100));
    expect((await get(1)).status, JSON.stringify(patch)).toBe(409);
  }
  await f.db.update(user).set({ levelStatus: 0 }).where(eq(user.uid, 1));
  expect((await put(body)).status).toBe(404);
  expect((await snapshot()).logs).toHaveLength(0);
});

it('rolls back a missing or tampered audit, altered history, unrelated account changes and post-write authority loss', async () => {
  const before = await snapshot(), body = { version: (await form()).version, level: 20 };
  const cases = [
    ['BEFORE INSERT', 'RETURN NULL;', 500],
    ['BEFORE INSERT', "NEW.action := 'private-altered'; RETURN NEW;", 500],
    ['AFTER INSERT', "UPDATE user_level SET mark='private-change' WHERE uid=1 AND level_id=10; RETURN NEW;", 409],
    ['AFTER INSERT', 'UPDATE user_level SET discount=0 WHERE uid=1 AND level_id=20; RETURN NEW;', 409],
    ['AFTER INSERT', 'UPDATE "user" SET integral=integral+1 WHERE uid=1; RETURN NEW;', 409],
    ['AFTER INSERT', 'UPDATE "user" SET is_money_level=1 WHERE uid=1; RETURN NEW;', 404],
    ['AFTER INSERT', 'UPDATE system_user_level SET grade=6 WHERE id=20; RETURN NEW;', 409],
    ['AFTER INSERT', "UPDATE system_role SET rules='user.manage' WHERE id=8100; RETURN NEW;", ApiErrorCode.ERR_AUTH],
    ['AFTER INSERT', "UPDATE system_role SET rules='level.manage' WHERE id=8100; RETURN NEW;", ApiErrorCode.ERR_AUTH],
  ] as const;
  for (const [when, code, expected] of cases) {
    await f.exec('CREATE FUNCTION change_grant() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ' + code + ' END $$;'
      + ' CREATE TRIGGER change_grant ' + when + ' ON system_log FOR EACH ROW EXECUTE FUNCTION change_grant()');
    try { expect((await put(body)).status, code).toBe(expected); }
    finally { await f.exec('DROP TRIGGER change_grant ON system_log; DROP FUNCTION change_grant()'); }
    expect(await snapshot()).toEqual(before);
    expect((await f.db.select().from(systemRole).where(eq(systemRole.id, 8100)))[0].rules).toBe(manager);
  }
});

it('drains delayed audit and history changes before the final verification and before returning success', async () => {
  const before = await snapshot(), body = { version: (await form()).version, level: 20 };
  for (const [statement, status] of [
    ["UPDATE system_log SET action='private-late' WHERE id=NEW.id;", 500],
    ['UPDATE user_level SET status=0 WHERE uid=1 AND level_id=20;', 409],
    ['UPDATE "user" SET now_money=now_money+1 WHERE uid=1;', 409],
    ["UPDATE system_role SET rules='user.manage' WHERE id=8100;", ApiErrorCode.ERR_AUTH],
  ] as const) {
    await f.exec('CREATE FUNCTION deferred_grant() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ' + statement
      + ' RETURN NEW; END $$; CREATE CONSTRAINT TRIGGER deferred_grant AFTER INSERT ON system_log'
      + ' DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION deferred_grant()');
    try { expect((await put(body)).status, statement).toBe(status); }
    finally { await f.exec('DROP TRIGGER deferred_grant ON system_log; DROP FUNCTION deferred_grant()'); }
    expect(await snapshot()).toEqual(before);
    expect((await f.db.select().from(systemRole).where(eq(systemRole.id, 8100)))[0].rules).toBe(manager);
  }
});

it('rechecks the level role on read and write and maps busy or timed-out grant attempts without side effects', async () => {
  const before = await snapshot(), body = { version: (await form()).version, level: 20 };
  const db = f.session.container.db, transaction = db.transaction.bind(db);
  for (const invoke of [() => get(1), () => put(body)]) {
    const gate = vi.spyOn(db, 'transaction').mockImplementationOnce(async callback => {
      await f.db.update(systemRole).set({ rules: 'user.manage' }).where(eq(systemRole.id, 8100));
      return transaction(callback);
    });
    try {
      expect((await invoke()).status).toBe(ApiErrorCode.ERR_AUTH);
      expect(gate).toHaveBeenCalledOnce();
    } finally {
      gate.mockRestore();
      await f.db.update(systemRole).set({ rules: manager }).where(eq(systemRole.id, 8100));
    }
  }
  for (const [code, expected] of [['55P03', 409], ['57014', 503]] as const) {
    const gate = vi.spyOn(db, 'transaction').mockRejectedValueOnce(
      new Error('private-storage', { cause: Object.assign(new Error('private-detail'), { code }) }));
    try { expect((await put(body)).status).toBe(expected); }
    finally { gate.mockRestore(); }
  }
  expect(await snapshot()).toEqual(before);
});
