import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { runtimeBusinessPrivilegePlan } from '@/migrations/runtimeBusinessPrivilegePlan';
import { legacyCategory, systemAdmin, systemLog, systemMenus, systemRole, user, userLabel, userLabelRelation } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { outRequestHash } from '@/services/out/OutIdempotency';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const base = '/adminapi/user/user/', edit = base + '1/edit', update = base + '1';
const manage = 'user.manage', view = 'user.view', other = 'label.manage,level.manage,distribution.manage,paid_membership.manage';
const numericView = '1900040731', numericManage = '1900040760';
const roles = [manage, view, other, numericView, numericManage];
const secret = 'private-';
const first = { uid: 1, nickname: '原昵称', userType: 'h5', phone: '13800000001', pwd: secret + 'pwd', account: secret + 'login',
  realName: secret + 'real', cardId: secret + 'card', mark: secret + 'mark', avatar: secret + 'url', extendInfo: '{"private-record":1}',
  levelExtendInfo: 'private-history', nowMoney: '62.39', integral: 31, level: 3, groupId: 18, spreadUid: 90 };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
async function snapshot() {
  return { users: await f.db.select().from(user).orderBy(user.uid), logs: await f.db.select().from(systemLog).orderBy(systemLog.id) };
}

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external requests'));
  f = await adminLegacyHttp([user, systemLog, legacyCategory, userLabel, userLabelRelation], roles);
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values([
    { id: Number(numericView), apiUrl: update, methods: 'GET', authType: 2 },
    { id: Number(numericManage), apiUrl: '/adminapi/user/set_status/0/1', methods: 'PUT', authType: 2 },
  ]);
}, 30000);
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  await f.db.delete(systemLog);
  await f.db.delete(user);
  await f.db.insert(user).values([first, { uid: 2, nickname: first.nickname }, { uid: 3, status: 0 },
    { uid: 4, isDel: 1 }, { uid: 5, deleteTime: new Date(100000) }, { uid: 6, divisionType: 2 }, { uid: 7, divisionId: 3 },
    { uid: 8, agentId: 3 }, { uid: 9, staffId: 8 }, { uid: 10, adminid: 3 }, { uid: 11, partnerId: 12 },
    { uid: 12, nickname: '过'.repeat(17) }, { uid: 13, nickname: first.phone }, { uid: 14, nickname: '<private-tag>' },
    { uid: 15, divisionStatus: 1 }, { uid: 16, nickname: '138-0000-0001' }]);
});
afterEach(() => {
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); }, 30000);

async function send(path: string, role: string | null, method: string, body?: unknown, headers?: Record<string, string>) {
  const res = await f.request(path, role, method, typeof body === 'string' ? body : JSON.stringify(body), headers);
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  expect(res.headers.get('pragma')).toBe('no-cache');
  const parsed = await res.json<{ status: number; data: unknown; msg: string }>();
  if (parsed.status !== 200) expect(parsed.data).toBeNull();
  if ([409, 503].includes(parsed.status)) expect(res.status).toBe(parsed.status);
  expect(JSON.stringify(parsed)).not.toMatch(/private-|13800000001|62\.39|phone|card_id|account|pwd|extend_info|extendInfo|system_log|SELECT |UPDATE /);
  return parsed;
}
const put = (body: unknown, path = update, role: string | null = manage, headers?: Record<string, string>) =>
  send(path, role, 'PUT', body, headers);
async function form(uid = 1, role = manage) {
  const response = await send(base + uid + '/edit', role, 'GET');
  expect(response.status).toBe(200);
  const data = response.data as { action: string; method: string; rules: { field: string; value: string }[] };
  expect(Object.keys(data).sort()).toEqual(['action', 'method', 'rules', 'title']);
  expect(data.action).toBe('user/user/' + uid);
  expect(data.method).toBe('PUT');
  expect(data.rules.map(row => row.field)).toEqual(['version', 'nickname']);
  expect(data.rules[0]).toEqual({ type: 'hidden', field: 'version', value: expect.stringMatching(/^[a-f0-9]{64}$/) });
  expect(data.rules[1]).toMatchObject({ type: 'input', title: '昵称', props: { maxlength: 16 } });
  return { ...data, input: Object.fromEntries(data.rules.map(row => [row.field, row.value])) };
}

it('round-trips the resource form through the real user detail and changes only nickname with one redacted audit', async () => {
  const before = await snapshot(), editor = await form();
  expect(editor.input.nickname).toBe(first.nickname);
  expect((await form()).input).toEqual(editor.input);
  expect(await snapshot()).toEqual(before);
  const nickname = '小雪🌲', body = { ...editor.input, nickname };
  const result = await send('/adminapi/' + editor.action, manage, editor.method, body);
  expect(result).toMatchObject({ status: 200, data: null, msg: '修改成功' });
  const detail = await f.request(update, view);
  expect(await detail.json()).toMatchObject({ status: 200, data: { uid: 1, nickname } });
  const after = await snapshot();
  expect(after.users).toEqual(before.users.map(row => row.uid === 1 ? { ...row, nickname } : row));
  expect(after.logs).toHaveLength(1);
  expect(after.logs[0]).toMatchObject({ adminId: 8100, type: 'user_nickname', method: 'PUT',
    path: '/adminapi/user/user/:id', action: JSON.stringify({ target: await outRequestHash({ uid: 1 }) }) });
  expect(JSON.stringify(after.logs)).not.toMatch(/private-|小雪|原昵称|13800000001/);
  expect((await put(body)).status).toBe(409);
  const fresh = await form();
  expect(fresh.input.version).not.toBe(editor.input.version);
  expect((await put(fresh.input)).status).toBe(200);
  expect((await form()).input).toEqual(fresh.input);
  expect(await snapshot()).toEqual(after);
});

it('preserves the read-only directory and legacy menu inheritance while requiring management for both edit operations', async () => {
  const permissions = new AdminPermissionService(f.session.container);
  expect(new Set(await permissions.resolveRulePermissionKeys(numericView))).toEqual(new Set([view]));
  expect(new Set(await permissions.resolveRulePermissionKeys(numericManage))).toEqual(new Set([view, manage]));
  for (const suffix of ['1', ':id']) {
    for (const method of ['GET', 'HEAD']) {
      expect(requiredAdminPermission(method, base + suffix)).toBe(view);
      expect(requiredAdminPermission(method, base + suffix + '/edit')).toBe(manage);
    }
    expect(requiredAdminPermission('PUT', base + suffix)).toBe(manage);
    expect(requiredAdminPermission('PUT', base + suffix + '/edit')).toBeNull();
    expect(requiredAdminPermission('DELETE', base + suffix)).toBe('user_removal.manage');
    expect(requiredAdminPermission('DELETE', base + suffix + '/edit')).toBeNull();
  }
  const before = await snapshot(), { input } = await form(1, numericManage);
  for (const role of [null, 'customer', numericView, view, other]) {
    const expected = role === null ? ApiErrorCode.ERR_LOGIN : role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
    expect((await send(edit, role, 'GET')).status, String(role)).toBe(expected);
    expect((await put(input, update, role)).status, String(role)).toBe(expected);
  }
  for (const role of [numericView, numericManage, view, manage]) {
    expect((await send(base + '1', role, 'DELETE')).status, role).toBe(ApiErrorCode.ERR_AUTH);
  }
  expect((await put(input, update, numericManage)).status).toBe(200);
  expect((await f.request('/api/admin/user/user/1/edit', manage)).status).toBe(404);
  const head = await f.request(edit, manage, 'HEAD');
  expect(await head.text()).toBe('');
  expect(head.headers.get('cache-control')).toBe('private, no-store');
  expect(await snapshot()).toEqual(before);
});

it('rejects stale, cross-user and cross-author versions even when a nickname has returned to its original value', async () => {
  const { input } = await form(), body = { ...input, nickname: '更新' };
  expect((await put(body, base + '2')).status).toBe(409);
  expect((await put(body, update, numericManage)).status).toBe(409);
  await f.db.update(user).set({ nickname: '其他更新' }).where(eq(user.uid, 1));
  await f.db.update(user).set({ nickname: first.nickname }).where(eq(user.uid, 1));
  const before = await snapshot();
  expect((await put(body)).status).toBe(409);
  expect(await snapshot()).toEqual(before);
});

it('keeps deleted, disabled and foreign accounts inaccessible and rechecks ownership after opening the editor', async () => {
  const before = await snapshot(), { input } = await form();
  for (const uid of [3, 4, 5, 6, 7, 8, 9, 10, 11, 15, 999]) {
    expect((await send(base + uid + '/edit', manage, 'GET')).status, String(uid)).toBe(404);
    expect((await put(input, base + uid)).status, String(uid)).toBe(404);
  }
  expect(await snapshot()).toEqual(before);
  await f.db.update(user).set({ divisionId: 9 }).where(eq(user.uid, 1));
  expect((await put({ ...input, nickname: '禁写' })).status).toBe(404);
  expect((await snapshot()).logs).toHaveLength(0);
});

it('never echoes overlong, contact-like or unsafe old values and requires an explicit nonempty replacement', async () => {
  for (const uid of [12, 13, 14, 16]) {
    const { input } = await form(uid);
    expect(input.nickname).toBe('');
    expect((await put(input, base + uid)).status).toBe(400);
    expect((await put({ ...input, nickname: '雪'.repeat(16) }, base + uid)).status).toBe(200);
  }
  expect((await snapshot()).logs).toHaveLength(4);
});

it('accepts the exact UID echoed by putUserApi while retaining actor, path and version checks', async () => {
  const { input } = await form(), body = { ...input, uid: 1, nickname: '新昵称' };
  const before = await snapshot();
  for (const uid of [2, '2', 0, -1, '01', '+1', '1.0', '1 ', '1e0', '2147483648', null, true, [1], { id: 1 }])
    expect((await put({ ...body, uid })).status, String(uid)).toBe(400);
  for (const invalid of [{ ...body, id: 1 }, { ...body, phone: 'x' }, { uid: '1', nickname: '新昵称' },
    '{"uid":1,"u\\u0069d":1,"version":"' + input.version + '","nickname":"新昵称"}'])
    expect((await put(invalid)).status).toBe(400);
  expect((await put(body, base + '2')).status).toBe(400);
  expect((await put({ ...body, uid: '2' }, base + '2')).status).toBe(409);
  expect((await put(body, update, view)).status).toBe(ApiErrorCode.ERR_AUTH);
  expect((await put(body, update, numericManage)).status).toBe(409);
  expect(await snapshot()).toEqual(before);
  expect((await put(body, base + body.uid)).status).toBe(200);
  expect((await put(body)).status).toBe(409);
  const next = { ...(await form()).input, uid: '1', nickname: '另一个昵称' };
  expect((await put(next, base + next.uid)).status).toBe(200);
  const after = await snapshot();
  expect(after.users).toEqual(before.users.map(row => row.uid === 1 ? { ...row, nickname: next.nickname } : row));
  expect(after.logs).toHaveLength(2);
});

it('refuses alternate targets, ambiguous fields and attempts to write other domains', async () => {
  const before = await snapshot(), { input } = await form();
  for (const suffix of ['0', '01', '%31', '-1', '2147483648']) {
    expect((await send(base + suffix + '/edit', manage, 'GET')).status, suffix).toBe(400);
    expect((await put(input, base + suffix)).status, suffix).toBe(400);
  }
  expect((await send(edit + '?uid=2', manage, 'GET')).status).toBe(400);
  expect((await send(edit, manage, 'GET', undefined, { 'content-length': '1' })).status).toBe(400);
  expect((await put(input, update + '?uid=2')).status).toBe(400);
  for (const key of ['id', 'phone', 'account', 'pwd', 'avatar', 'mark', 'status', 'integral', 'level', 'group_id', 'label_id',
    'real_name', 'card_id', 'now_money', 'spread_uid', 'division_id', 'extend_info', 'extendInfo', 'level_extend_info'])
    expect((await put({ ...input, [key]: 1 })).status, key).toBe(400);
  for (const nickname of ['', ' ', ' leading', 'tail ', 'a\nb', '<b>x', 'a\u202eb', '过'.repeat(17), false, null, {}, ['昵称']])
    expect((await put({ ...input, nickname })).status, String(nickname)).toBe(400);
  for (const body of [null, [], {}, { nickname: '更新' }, { version: input.version }, { ...input, version: 'X'.repeat(64) },
    '{"version":"' + input.version + '","nickname":"名","nick\\u006eame":"名"}', '{"nickname":"n",', ' '.repeat(1050) + JSON.stringify(input)])
    expect((await put(body)).status).toBe(400);
  for (const name of ['content-type', 'content-encoding'])
    expect((await put(input, update, manage, { [name]: name === 'content-type' ? 'text/plain' : 'gzip' })).status).toBe(400);
  expect(await snapshot()).toEqual(before);
});

it('rechecks platform scope and live authorization after middleware admission on both operations', async () => {
  const before = await snapshot(), { input } = await form(), body = { ...input, nickname: '新昵称' };
  const db = f.session.container.db, transaction = db.transaction.bind(db);
  for (const call of [() => send(edit, manage, 'GET'), () => put(body)]) {
    const gate = vi.spyOn(db, 'transaction').mockImplementationOnce(async callback => {
      await f.db.update(systemRole).set({ rules: view }).where(eq(systemRole.id, 8100));
      return transaction(callback);
    });
    try {
      expect((await call()).status).toBe(ApiErrorCode.ERR_AUTH);
      expect(gate).toHaveBeenCalledOnce();
    } finally {
      gate.mockRestore();
      await f.db.update(systemRole).set({ rules: manage }).where(eq(systemRole.id, 8100));
    }
  }
  await f.db.update(systemAdmin).set({ divisionId: 8 }).where(eq(systemAdmin.id, 8100));
  try {
    expect((await send(edit, manage, 'GET')).status).toBe(ApiErrorCode.ERR_AUTH);
    expect((await put(body)).status).toBe(ApiErrorCode.ERR_AUTH);
  } finally { await f.db.update(systemAdmin).set({ divisionId: 0 }).where(eq(systemAdmin.id, 8100)); }
  expect(await snapshot()).toEqual(before);
});

it('rolls back on audit loss, unauthorized side effects, owner changes or an in-transaction permission revocation', async () => {
  const before = await snapshot(), { input } = await form(), body = { ...input, nickname: '新昵称' };
  const cases = [
    ['BEFORE INSERT', 'system_log', 'RETURN NULL;', 500],
    ['BEFORE INSERT', 'system_log', "NEW.action := 'private-replaced'; RETURN NEW;", 500],
    ['BEFORE UPDATE', '"user"', "NEW.phone := '13800000009'; RETURN NEW;", 409],
    ['AFTER INSERT', 'system_log', 'UPDATE "user" SET division_id=5 WHERE uid=1; RETURN NEW;', 409],
    ['AFTER INSERT', 'system_log', "UPDATE system_role SET rules='user.view' WHERE id=8100; RETURN NEW;", ApiErrorCode.ERR_AUTH],
  ] as const;
  for (const [when, table, code, expected] of cases) {
    await f.exec('CREATE FUNCTION fail_profile() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ' + code + ' END $$;'
      + ' CREATE TRIGGER fail_profile ' + when + ' ON ' + table + ' FOR EACH ROW EXECUTE FUNCTION fail_profile()');
    try { expect((await put(body)).status, code).toBe(expected); }
    finally { await f.exec('DROP TRIGGER fail_profile ON ' + table + '; DROP FUNCTION fail_profile()'); }
    expect(await snapshot()).toEqual(before);
    expect((await f.db.select().from(systemRole).where(eq(systemRole.id, 8100)))[0].rules).toBe(manage);
  }
});

it('does not let a deferred trigger invalidate a verified nickname or its audit at commit', async () => {
  const before = await snapshot(), body = { ...(await form()).input, uid: 1, nickname: '新昵称' };
  for (const [statement, status] of [
    ['UPDATE "user" SET integral=integral+1 WHERE uid=1;', 409],
    ["UPDATE system_log SET action='private-late' WHERE id=NEW.id;", 500],
    ["UPDATE system_role SET rules='user.view' WHERE id=8100;", ApiErrorCode.ERR_AUTH],
  ] as const) {
    await f.exec('CREATE FUNCTION late_profile() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ' + statement
      + ' RETURN NEW; END $$; CREATE CONSTRAINT TRIGGER late_profile AFTER INSERT ON system_log'
      + ' DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION late_profile()');
    try { expect((await put(body)).status, statement).toBe(status); }
    finally { await f.exec('DROP TRIGGER late_profile ON system_log; DROP FUNCTION late_profile()'); }
    expect(await snapshot()).toEqual(before);
    expect((await f.db.select().from(systemRole).where(eq(systemRole.id, 8100)))[0].rules).toBe(manage);
  }
});

it('retains the shared conflict and timeout response boundaries without partial data or DML', async () => {
  const before = await snapshot(), { input } = await form();
  for (const [code, expected] of [['55P03', 409], ['57014', 503]] as const) {
    const gate = vi.spyOn(f.session.container.db, 'transaction').mockRejectedValueOnce(
      new Error('private-storage', { cause: Object.assign(new Error('private-detail'), { code }) }));
    try {
      expect((await put({ ...input, nickname: '新昵称' })).status).toBe(expected);
      expect(gate).toHaveBeenCalledOnce();
    } finally { gate.mockRestore(); }
  }
  expect(await snapshot()).toEqual(before);
});

it('works with only nickname update and the established authority and audit permissions', async () => {
  const plan = runtimeBusinessPrivilegePlan('admin').tables;
  expect(plan.user).toEqual(expect.arrayContaining(['SELECT', 'UPDATE']));
  expect(plan.system_log).toEqual(expect.arrayContaining(['SELECT', 'INSERT']));
  await f.exec('CREATE ROLE nickname_writer NOLOGIN; GRANT SELECT, UPDATE ON system_admin, system_role TO nickname_writer;'
    + ' GRANT SELECT ON system_menus, "user" TO nickname_writer; GRANT UPDATE (nickname) ON "user" TO nickname_writer;'
    + ' GRANT SELECT, INSERT ON system_log TO nickname_writer; GRANT USAGE ON SEQUENCE system_log_id_seq TO nickname_writer;');
  try {
    await f.exec('SET ROLE nickname_writer');
    const { input } = await form();
    expect((await put({ ...input, nickname: '新昵称' })).status).toBe(200);
    expect((await form()).input.nickname).toBe('新昵称');
  } finally {
    await f.exec('RESET ROLE; DROP OWNED BY nickname_writer; DROP ROLE nickname_writer');
  }
});
