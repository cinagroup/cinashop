import { eq, inArray } from 'drizzle-orm';
import { build } from 'esbuild';
import { resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { divisionApply, systemAdmin, systemMenus, systemRole, user } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const manage = 'division.manage', view = 'division.view', root = 'order.view', unbound = manage + ',order.view';
const next = manage + ',division_statistics.view', copied = '7811,7812,7813', roles = [manage, view, root, unbound, next, copied];
const forms = [
  { path: 'agent/division', uid: 10, type: 1 },
  { path: 'agent/division_agent', uid: 11, type: 2 },
  { path: 'agent/division_staff', uid: 12, type: 3 },
];
const end = Date.parse('2030-10-01T23:59:59+08:00') / 1000;
type Form = { method: string; action: string; rules: {
  field: string; value: unknown; options?: { label: string; value: number }[];
}[] };
type Result = { status: number; data: Form | null };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const state = async () => ({
  users: await f.db.select().from(user).orderBy(user.uid), admins: await f.db.select().from(systemAdmin).orderBy(systemAdmin.id),
  roles: await f.db.select().from(systemRole).orderBy(systemRole.id), applications: await f.db.select().from(divisionApply),
});
let initial: Awaited<ReturnType<typeof state>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('Unexpected external request'));
  f = await adminLegacyHttp([user, divisionApply], roles);
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values(forms.map(({ path }, index) => ({ id: 7811 + index, type: 1, access: 1,
    authType: 2, apiUrl: path + '/form/<uid>', methods: 'GET', uniqueAuth: '' })));
  await f.db.update(systemAdmin).set({ divisionId: 10 }).where(inArray(systemAdmin.id, [8100, 8101, 8105]));
  await f.db.update(systemAdmin).set({ level: 0 }).where(eq(systemAdmin.id, 8102));
  await f.db.update(systemAdmin).set({ divisionId: 20 }).where(eq(systemAdmin.id, 8104));
  await f.db.insert(systemAdmin).values([
    { id: 1, adminType: 4, divisionId: 10, account: 'PRIVATE-supplier', roles: '8100' },
    { id: 2, relationId: 9, divisionId: 10, account: 'PRIVATE-related', roles: '8100' },
    { id: 3, isDel: 1, divisionId: 10, account: 'PRIVATE-deleted', roles: '8100' },
    { id: 4, level: 1, divisionId: 10, account: 'bound-login', phone: '13800000009', roles: '8100', pwd: 'PRIVATE-hash' },
  ]);
}, 30000);
beforeEach(async () => {
  session.mockClear();
  f.session.close.mockClear();
  await f.exec('TRUNCATE "user", division_apply');
  const division = { divisionType: 1, divisionStatus: 1, divisionPercent: 80, divisionEndTime: end };
  const agent = { divisionType: 2, divisionStatus: 1, divisionPercent: 50, divisionId: 10, divisionEndTime: end - 13 };
  const staff = { divisionType: 3, divisionStatus: 1, divisionPercent: 30, divisionId: 10, agentId: 11 };
  await f.db.insert(user).values([
    { ...division, uid: 10, divisionId: 10, divisionName: '东区', divisionInvite: 19001122 },
    { ...agent, uid: 11, agentId: 11, divisionName: '东一' }, { ...staff, uid: 12, staffId: 12 },
    { ...agent, uid: 13, divisionName: '东二' }, { ...agent, uid: 14, divisionStatus: 0 },
    { ...agent, uid: 15, isDel: 1 }, { ...agent, uid: 16, agentId: 21 }, { ...agent, uid: 17, status: 0 },
    { ...staff, uid: 18, agentId: 21 }, { ...staff, uid: 19, staffId: 22 },
    { ...division, uid: 20, divisionName: '西区', divisionInvite: 29001122 },
    { ...agent, uid: 21, agentId: 21, divisionId: 20, divisionName: '西一' },
    { ...staff, uid: 22, staffId: 22, divisionId: 20, agentId: 21 },
    { ...agent, uid: 23, divisionId: 0 }, { ...agent, uid: 24, deleteTime: new Date() },
    { uid: 30, divisionId: 20 }, { uid: 31 }, { ...staff, uid: 32, agentId: 14 },
  ].map(row => ({ ...row, account: 'PRIVATE-account-' + row.uid, pwd: 'PRIVATE-password', phone: '139000000' + row.uid,
    nickname: 'PRIVATE-nickname', avatar: 'PRIVATE-avatar', cardId: 'PRIVATE-identity', mark: 'PRIVATE-mark' })));
  await f.db.insert(divisionApply).values({ id: 1, uid: 21, divisionId: 10, divisionName: '不能调入' });
  initial = await state();
});
afterEach(async () => {
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });

async function get(index: number, role: string | null = manage, id = String(forms[index].uid), headers?: Record<string, string>) {
  const url = '/adminapi/' + forms[index].path + '/form/' + id;
  const response = await f.request(url, role, 'GET', undefined, headers);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const result = await response.json<Result>();
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE-|138000|139000|19001122|bound-login|synthetic-|account|roles|phone|pwd|password|nickname|avatar/);
  if (result.status !== 200) expect(result.data).toBeNull();
  return result;
}
const values = (data: Form) => Object.fromEntries(data.rules.map(rule => [rule.field, rule.value]));
async function post(action: string, data: Record<string, unknown>, role = manage, mount = '/adminapi/') {
  const response = await f.request(mount + action, role, 'POST', JSON.stringify(data));
  return response.json<{ status: number; data: unknown }>();
}

it('requires management of the original division, canonical IDs, a matching existing role and no query or body', async () => {
  for (const [index, item] of forms.entries()) {
    const path = '/adminapi/' + item.path + '/form/';
    for (const suffix of [String(item.uid), ':uid']) {
      for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, path + suffix)).toBe(manage);
      for (const method of ['POST', 'PUT', 'DELETE']) expect(requiredAdminPermission(method, path + suffix)).toBeNull();
    }
    for (const role of [null, 'customer', view, copied]) {
      expect((await get(index, role)).status, String(role))
        .toBe(role === null ? ApiErrorCode.ERR_LOGIN : role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH);
    }
    for (const role of [next, unbound]) expect((await get(index, role)).status).toBe(404);
    for (const id of ['0', '01', '%31', '1.0', '2147483648', item.uid + '?uid=21', item.uid + '?division_id=20'])
      expect((await get(index, manage, id)).status, id).toBe(400);
    for (const id of [forms[(index + 1) % 3].uid, 15, 16, 17, 18, 19, 23, 24, 30, 31, 99])
      expect((await get(index, manage, String(id))).status, item.path + id).toBe(404);
    expect((await get(index, manage, undefined, { 'content-length': '1' })).status).toBe(400);
    expect((await get(index, root, String(item.uid + 10))).status).toBe(200);
    const head = await f.request(path + item.uid, manage, 'HEAD');
    expect(head.headers.get('cache-control')).toBe('private, no-store');
    expect(await head.text()).toBe('');
    expect((await f.request(path.replace('/adminapi/', '/api/admin/') + item.uid, manage)).status).toBe(404);
  }
  expect((await get(2, manage, '32')).status).toBe(404);
  expect(await state()).toEqual(initial);
});

it('submits three real role forms, retaining original timestamps and all login data, with only local agent choices', async () => {
  const formsData: Form[] = [];
  for (const [i, { path }] of forms.entries()) {
    const result = await get(i);
    expect(result).toMatchObject({ status: 200, data: { method: 'POST', action: path + '/save' } });
    formsData.push(result.data!);
  }
  const [division, agent, staff] = formsData.map(values);
  expect(division).toEqual({ uid: 10, division_name: '东区', division_status: 1, division_percent: 80, division_end_time: '2030-10-01' });
  expect(agent).toEqual({ uid: 11, division_name: '东一', division_id: 10, division_status: 1, division_percent: 50, division_end_time: end - 13 });
  expect(staff).toEqual({ uid: 12, agent_id: 11, division_percent: 30, division_status: 1 });
  const options = formsData[2].rules.find(rule => rule.field === 'agent_id')!.options;
  expect(options).toHaveLength(2);
  expect(options).toEqual(expect.arrayContaining([{ label: '东一', value: 11 }, { label: '东二', value: 13 }]));
  expect(await state()).toEqual(initial);
  await f.exec("CREATE FUNCTION protected_credentials() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'unexpected admin edit'; END$$;" +
    'CREATE TRIGGER protected_credentials BEFORE UPDATE OF roles, account, phone, pwd, status, division_id ON system_admin ' +
    'FOR EACH ROW EXECUTE FUNCTION protected_credentials()');
  try {
    for (const [index, body] of [{ ...division, division_name: '东区更新' }, { ...agent, division_percent: 40 },
      { ...staff, agent_id: 13, division_percent: 50 }].entries()) {
      expect(await post(formsData[index].action, body)).toEqual(expect.objectContaining({ status: 200,
        data: { uid: forms[index].uid, divisionId: 10, roleType: index + 1 } }));
    }
  } finally { await f.exec('DROP TRIGGER protected_credentials ON system_admin; DROP FUNCTION protected_credentials()'); }
  const { admins, users } = await state();
  expect(admins).toEqual(initial.admins.map(row => row.id === 4 ? { ...row, realName: '东区更新' } : row));
  expect(users.find(row => row.uid === 10)).toMatchObject({ divisionName: '东区更新', divisionEndTime: end });
  expect(users.find(row => row.uid === 11)).toMatchObject({ divisionPercent: 40, divisionEndTime: end - 13 });
  expect(users.find(row => row.uid === 12)).toMatchObject({ divisionPercent: 50, agentId: 13, spreadUid: 13, divisionEndTime: end - 13 });
  await f.db.update(systemAdmin).set({ realName: initial.admins.find(row => row.id === 4)!.realName }).where(eq(systemAdmin.id, 4));
});

it('rejects moving an existing role into the managed division, even through approval or a forged supervisor', async () => {
  const agent = 'agent/division_agent/save', staff = 'agent/division_staff/save';
  const payload = { division_name: '代理', division_percent: 20, division_id: 10 };
  for (const mount of ['/adminapi/', '/api/admin/']) {
    for (const role of [manage, root]) {
      for (const uid of [21, 23, 30]) expect((await post(agent, { ...payload, uid }, role, mount)).status).toBe(400);
      for (const uid of [18, 19, 22]) expect((await post(staff, { uid, agent_id: 11, division_percent: 20 }, role, mount)).status).toBe(400);
      expect((await post(staff, { uid: 12, agent_id: 21, division_percent: 20 }, role, mount)).status).toBe(400);
      expect((await post('agent/division/apply/examine/save', { id: 1, type: 1, division_percent: 30 }, role, mount)).status).toBe(400);
    }
    for (const agent_id of [12, 14, 15, 16, 17, 23, 24])
      expect((await post(staff, { uid: 12, agent_id, division_percent: 20 }, manage, mount)).status).toBe(400);
    expect((await post(agent, { ...payload, uid: 11, division_percent: 81 }, manage, mount)).status).toBe(400);
    for (const division_end_time of [end + 1, 2147483648, '2030-02-30', '2060-01-01', ['2027-01-01']])
      expect((await post(agent, { ...payload, uid: 11, division_end_time }, manage, mount)).status).toBe(400);
    expect((await post(staff, { uid: 12, agent_id: 11, division_percent: 51 }, manage, mount)).status).toBe(400);
  }
  expect(await state()).toEqual(initial);
  expect((await post(staff, { uid: 31, agent_id: 11, division_percent: 20 })).status).toBe(200);
});

it('uses the signed-in desktop API for the scoped detail and save with only required administrator fields', async () => {
  const base = resolve(import.meta.dirname, '../../view/admin-ts/src');
  const bundle = await build({ stdin: { resolveDir: base, contents:
    "export { apiDivisionRoleDetail, apiDivisionRoleSave } from './api/division'; export { default as request } from './utils/request';" },
    alias: { '@': base }, define: { 'import.meta.env.DEV': 'false' }, bundle: true, write: false, format: 'esm', platform: 'browser' });
  vi.stubGlobal('localStorage', { getItem: () => null });
  try {
    const runtime = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));
    runtime.request.defaults.adapter = async (config: { url: string; baseURL: string; method: string; data?: string }) => {
      const response = await f.request(config.baseURL + config.url, manage, config.method.toUpperCase(), config.data);
      return { config, status: response.status, data: await response.json(), headers: {} };
    };
    const result = await runtime.apiDivisionRoleDetail(10);
    expect(result.admin).toEqual({ account: 'bound-login', phone: '13800000009', roles: '8100' });
    expect(JSON.stringify(result.role)).not.toMatch(/PRIVATE-|phone|pwd|account|divisionInvite/);
    const data = { uid: 10, division_name: '东区', division_percent: 80, division_status: 1,
      division_end_time: '2030-10-01', ...result.admin };
    expect(await runtime.apiDivisionRoleSave(1, data)).toEqual({ uid: 10, divisionId: 10, roleType: 1 });
  } finally { vi.unstubAllGlobals(); }
  for (const prefix of ['/adminapi/', '/api/admin/']) {
    const response = await f.request(prefix + 'agent/division/detail/10', view);
    expect(response.headers.get('cache-control')).toContain('no-store');
    const result = await response.json();
    expect(result).toMatchObject({ status: 200, data: { role: { uid: 10 }, admin: null } });
    expect(JSON.stringify(result)).not.toMatch(/PRIVATE-|bound-login|roles|phone|pwd|account|divisionInvite/);
    const other = await f.request(prefix + 'agent/division/detail/20', manage);
    expect(await other.json()).toMatchObject({ status: 404, data: null });
  }
  await f.db.update(systemAdmin).set({ realName: initial.admins.find(row => row.id === 4)!.realName }).where(eq(systemAdmin.id, 4));
});

it('does not fall through a disabled, super, broader or invalid linked account to another administrator', async () => {
  for (const override of [{ status: 0 }, { level: 0 }, { roles: '8104' }, { roles: 'missing' }]) {
    await f.db.update(systemAdmin).set(override).where(eq(systemAdmin.id, 4));
    try {
      expect((await get(0)).status).toBe(404);
      const detail = await f.request('/adminapi/agent/division/detail/10', manage);
      expect(await detail.json()).toMatchObject({ status: 404, data: null });
      expect((await post('agent/division/save', { uid: 10, division_name: '拒绝变更', division_percent: 50 })).status).toBe(400);
    } finally { await f.db.update(systemAdmin).set({ level: 1, status: 1, roles: '8100' }).where(eq(systemAdmin.id, 4)); }
  }
  await f.db.update(systemAdmin).set({ roles: '8104' }).where(eq(systemAdmin.id, 4));
  await f.db.update(systemRole).set({ rules: 'division.view,unknown.permission' }).where(eq(systemRole.id, 8104));
  try {
    expect((await get(0)).status).toBe(404);
    const response = await f.request('/adminapi/agent/division/detail/10', manage);
    expect(await response.json()).toMatchObject({ status: 404, data: null });
  } finally {
    await f.db.update(systemAdmin).set({ roles: '8100' }).where(eq(systemAdmin.id, 4));
    await f.db.update(systemRole).set({ rules: next }).where(eq(systemRole.id, 8104));
  }
  expect(await state()).toEqual(initial);
});

it('uses live grants and division identity inside a read-only transaction, refusing an incomplete option list', async () => {
  for (const override of [{ divisionId: 20 }, { roles: '8101' }]) {
    const db = f.session.container.db, run = db.transaction.bind(db);
    const gate = vi.spyOn(db, 'transaction').mockImplementationOnce(async callback => {
      await f.db.update(systemAdmin).set(override).where(eq(systemAdmin.id, 8100));
      return run(callback);
    });
    try { expect((await get(2)).status).toBe(ApiErrorCode.ERR_AUTH); }
    finally {
      gate.mockRestore();
      await f.db.update(systemAdmin).set({ divisionId: 10, roles: '8100' }).where(eq(systemAdmin.id, 8100));
    }
  }
  await f.exec('INSERT INTO "user" (uid, division_type, division_id, division_status) SELECT i, 2, 10, 1 FROM generate_series(100,1098) i');
  expect((await get(2)).status).toBe(503);
});

it('rolls back delayed reassignment and authority changes after the role update', async () => {
  for (const [statement, code] of [
    ['UPDATE "user" SET division_id=20 WHERE uid=NEW.uid;', 400],
    ["UPDATE system_role SET rules='division.view' WHERE id=8100;", ApiErrorCode.ERR_AUTH],
  ] as const) {
    await f.exec('CREATE FUNCTION tamper_division() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN ' + statement +
      ' RETURN NEW; END$$; CREATE CONSTRAINT TRIGGER change_actor AFTER UPDATE ON "user" DEFERRABLE INITIALLY DEFERRED ' +
      'FOR EACH ROW WHEN (OLD.division_percent<>NEW.division_percent) EXECUTE FUNCTION tamper_division()');
    try {
      expect((await post('agent/division_staff/save', { uid: 12, agent_id: 11, division_percent: 5 })).status).toBe(code);
      expect(await state()).toEqual(initial);
    } finally { await f.exec('DROP TRIGGER change_actor ON "user"; DROP FUNCTION tamper_division()'); }
  }
});

const application = '/adminapi/agent/division/apply/examine/';
async function review(suffix: string, role: string | null = manage, headers?: Record<string, string>) {
  const response = await f.request(application + suffix, role, 'GET', undefined, headers);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const body = await response.json<Result>();
  expect(JSON.stringify(body)).not.toMatch(/PRIVATE|138000|19001122|password|nickname|avatar|images|division_name|uid|SELECT |division_apply/);
  if (body.status !== 200) expect(body.data).toBeNull();
  return body;
}
const pending = { id: 2, uid: 31, divisionId: 10, divisionInvite: 19001122, divisionName: '新代理',
  phone: '13800001234', name: 'PRIVATE', images: '["PRIVATE"]' };

it('builds an approval form for an eligible applicant and submits the same fields through the real review action', async () => {
  await f.db.insert(divisionApply).values(pending);
  const before = await state();
  const result = await review('2/1');
  expect(result).toMatchObject({ status: 200, data: { action: 'agent/division/apply/examine/save', method: 'POST', rules: [
    { field: 'id', value: 2 }, { field: 'type', value: 1 },
    { field: 'division_percent', value: 0, props: { max: 80, min: 0, precision: 0 } },
    { field: 'division_end_time', value: '2030-10-01' }, { field: 'division_status', value: 1 },
  ] } });
  const head = await f.request(application + '2/1', manage, 'HEAD');
  expect(await head.text()).toBe('');
  expect(head.headers.get('cache-control')).toContain('no-store');
  expect(await state()).toEqual(before);
  const { action } = result.data!, body = values(result.data!);
  expect((await post(action, { ...body, division_percent: 81 })).status).toBe(400);
  expect(await state()).toEqual(before);
  expect(await post(action, { ...body, division_percent: 50 })).toMatchObject({ status: 200, data: { id: 2, uid: 31, status: 1 } });
  expect((await state()).users.find(row => row.uid === 31)).toMatchObject({ divisionId: 10, divisionType: 2,
    agentId: 31, divisionName: '新代理', divisionStatus: 1, divisionEndTime: end, divisionPercent: 50 });
  expect((await review('2/1')).status).toBe(404);
  expect((await post(action, body)).status).toBe(400);
});
it('uses type 0 to refuse without promoting, including for a candidate no longer eligible to transfer', async () => {
  expect((await review('1/1')).status).toBe(404);
  const result = await review('1/0');
  expect(result).toMatchObject({ status: 200, data: { rules: [
    { field: 'id', value: 1 }, { field: 'type', value: 0 }, { field: 'refusal_reason', value: '' },
  ] } });
  expect(await state()).toEqual(initial);
  expect(await post(result.data!.action, { ...values(result.data!), refusal_reason: '资料需更新' }))
    .toMatchObject({ status: 200, data: { id: 1, status: 2 } });
  const after = await state();
  expect(after.users).toEqual(initial.users);
  expect(after.applications[0]).toMatchObject({ status: 2, refusalReason: '资料需更新' });
  expect((await review('1/0')).status).toBe(404);
});
it('checks the original division, live grant, canonical type and pending state without returning applicant data', async () => {
  await f.db.insert(divisionApply).values([pending, { ...pending, id: 3, isDel: 1 }, { ...pending, id: 4, status: 2 },
    { ...pending, id: 5, uid: 24 }, { ...pending, id: 6, uid: 10 }, { ...pending, id: 7, divisionName: '长'.repeat(33) }]);
  const before = await state();
  await f.db.insert(systemMenus).values({ id: 7814, type: 1, access: 1, authType: 2,
    apiUrl: 'agent/division/apply/examine/<id>/<type>', methods: 'GET' });
  await f.db.update(systemRole).set({ rules: copied + ',7814' }).where(eq(systemRole.id, 8105));
  try {
    for (const method of ['GET', 'HEAD']) for (const suffix of ['2/0', '2/1', ':id/:type'])
      expect(requiredAdminPermission(method, application + suffix)).toBe(manage);
    for (const role of [null, 'customer', view, copied])
      expect((await review('2/1', role)).status).toBe(role === null ? ApiErrorCode.ERR_LOGIN
        : role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH);
    for (const role of [unbound, next]) expect((await review('2/0', role)).status).toBe(404);
    expect((await review('2/1', root)).status).toBe(200);
    for (const suffix of ['0/0', '01/1', '2/01', '2/2', '2/%31', '%32/1', '2147483648/1', '2/1?type=0'])
      expect((await review(suffix)).status, suffix).toBe(400);
    for (const suffix of ['3/0', '4/1', '5/1', '6/0', '7/1', '999/1']) expect((await review(suffix)).status).toBe(404);
    expect((await review('2/1', manage, { 'content-length': '1' })).status).toBe(400);
    expect((await f.request('/api/admin/agent/division/apply/examine/2/1', manage)).status).toBe(404);
  } finally {
    await f.db.update(systemRole).set({ rules: copied }).where(eq(systemRole.id, 8105));
    await f.db.delete(systemMenus).where(eq(systemMenus.id, 7814));
  }
  const db = f.session.container.db, run = db.transaction.bind(db);
  const spy = vi.spyOn(db, 'transaction').mockImplementationOnce(async cb => {
    await f.db.update(systemRole).set({ rules: view }).where(eq(systemRole.id, 8100));
    return run(cb);
  });
  try { expect((await review('2/1')).status).toBe(ApiErrorCode.ERR_AUTH); }
  finally { spy.mockRestore(); await f.db.update(systemRole).set({ rules: manage }).where(eq(systemRole.id, 8100)); }
  expect(await state()).toEqual(before);
});
