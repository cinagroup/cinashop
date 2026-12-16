import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { storeService as staff, systemAdmin, systemLog, systemMenus, systemRole, user } from '@/models/schema';
import { runtimeBusinessPrivilegePlan } from '@/migrations/runtimeBusinessPrivilegePlan';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { publicKefuIdentity } from '@/services/kefu/KefuAuthService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const root = '/adminapi/app/wechat/kefu', select = root + '/create', edit = root + '/1/edit', save = root + '/1';
const directory = 'service_directory.view', profile = 'service_profile.manage', view = directory + ',service.view';
const editor = directory + ',' + profile + ',service.manage', all = editor + ',user.view';
const denied = ['service.manage,user.manage,feedback.manage,speechcraft.manage', directory, 'service.manage,91621,91622,91623,91624',
  'service.manage,' + profile, all + ',order.view'];
const routes = [[root, 'GET', directory], [select, 'GET', profile], [edit, 'GET', profile], [save, 'PUT', profile]];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
async function snapshot() {
  return { accounts: await f.db.select().from(staff).orderBy(staff.id), users: await f.db.select().from(user).orderBy(user.uid),
    logs: await f.db.select().from(systemLog) };
}
const privateData = { account: 'privateLogin', password: 'privatePassword', avatar: 'https://private.invalid/image',
  phone: '13812345678', uniqid: 'privateId', addTime: 607 };
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No providers'));
  f = await adminLegacyHttp([staff, user, systemLog], [all, editor, view, ...denied]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 5 }).where(eq(systemAdmin.id, 8107));
  await f.db.insert(systemMenus).values(routes.map(([apiUrl, methods, uniqueAuth], i) =>
    ({ id: 91621 + i, apiUrl, methods, uniqueAuth, access: 1, authType: 2, type: 1 })));
  await f.db.insert(user).values([
    ...Array.from({ length: 12 }, (_, i) => ({ uid: 101 + i, nickname: '候选乙', phone: privateData.phone })),
    { uid: 113, status: 0 }, { uid: 114, isDel: 1 }, { uid: 115, deleteTime: new Date(1000) }, { uid: 116, divisionId: 5 },
    { uid: 117, staffId: 9 }, { uid: 118, partnerId: 3 }, { uid: 119, adminid: 1 }, { uid: 120, agentId: 4 },
    { uid: 201, nickname: '候选甲' }, { uid: 202, nickname: '138-1234-5678' },
    { uid: 203, nickname: 'privateLogin', account: 'privateLogin' },
  ]);
}, 30000);
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  await f.db.delete(systemLog); await f.db.delete(staff);
  await f.db.insert(staff).values([
    { online: 1, nickname: '售后甲' }, { nickname: '售前乙', notify: 0 }, { nickname: privateData.phone },
    { nickname: privateData.account }, { status: 0 }, { accountStatus: 0 }, { isDel: 1 }, { merId: 8 },
    { customer: 1 }, { online: 2 }, {}, { uid: 111 },
    ...Array.from({ length: 9 }, () => ({})), { uid: 0 },
  ].map((patch, i) => ({ id: i + 1, uid: i + 101, ...privateData, nickname: 'privateOther', ...patch })));
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
async function request(path: string, role: string | null = all, method = 'GET', body?: unknown) {
  const response = await f.request(path, role, method, typeof body === 'string' ? body : JSON.stringify(body));
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get('pragma')).toBe('no-cache');
  const value = await response.json<{ status: number; data: { rules: { field: string; value: string }[] } }>();
  if (value.status !== 200) expect(value.data).toBeNull();
  expect(JSON.stringify(value)).not.toMatch(/private|138123|https?:|store_service|SELECT |"(account|avatar|phone|uniqid|password)"/iu);
  return value;
}
const form = async (id = 1) => (await request(root + '/' + id + '/edit')).data;
const version = async () => (await form()).rules[0].value;
it('separates staff visibility, user selection and edits from numeric or generic service grants', async () => {
  const before = await snapshot();
  const keys = await new AdminPermissionService(f.session.container).resolveRulePermissionKeys('91621,91622,91623,91624');
  for (const [path, method, key] of routes) {
    expect(keys).not.toContain(key);
    expect(requiredAdminPermission(method, path)).toBe(key);
    expect((await request(path, null, method)).status).toBe(ApiErrorCode.ERR_LOGIN);
    expect((await request(path, 'customer', method)).status).toBe(ApiErrorCode.ERR_BANNED);
    const body = method === 'PUT' ? { nickname: '售后乙', version: 'a'.repeat(64) } : undefined;
    for (const role of denied) expect((await request(path, role, method, body)).status, path + role).toBe(ApiErrorCode.ERR_AUTH);
    if (path !== root) expect((await request(path, view, method, body)).status).toBe(ApiErrorCode.ERR_AUTH);
    if (method === 'GET') {
      const head = await f.request(path, all, 'HEAD');
      expect(head.headers.get('cache-control')).toContain('no-store');
      expect(await head.text()).toBe('');
    }
    expect((await f.request(path.replace('/adminapi/', '/api/admin/'), all, method)).status).toBe(404);
  }
  expect((await request(select, editor)).status).toBe(ApiErrorCode.ERR_AUTH);
  expect(await snapshot()).toEqual(before);
}, 20000);

it('paginates unique active platform staff without exposing account, owner, raw avatar or login fallbacks', async () => {
  const before = await snapshot();
  expect(runtimeBusinessPrivilegePlan('admin').tables.store_service).toContain('UPDATE');
  expect((await request(root, view)).data).toEqual({ count: 4, page: 1, limit: 20, list: [
    { id: 1, online: 1, nickname: '售后甲', add_time: 607 }, { id: 4, online: 0, nickname: '', add_time: 607 },
    { id: 3, online: 0, nickname: '', add_time: 607 }, { id: 2, online: 0, nickname: '售前乙', add_time: 607 },
  ] });
  expect((await request(root + '?online=0&page=3&limit=1')).data).toMatchObject({ count: 3, list: [{ id: 2 }] });
  expect((await request(root + '?id=5')).data).toMatchObject({ count: 0, list: [] });
  for (const i of [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 99])
    expect((await request(root + '/' + i + '/edit')).status).toBe(404);
  expect((await form(4)).rules[1].value).toBe('');
  expect((await request(select)).data).toEqual({ count: 4, page: 1, limit: 20, list: [
    { uid: 203, nickname: '' }, { uid: 202, nickname: '' }, { uid: 201, nickname: '候选甲' }, { uid: 112, nickname: '候选乙' },
  ] });
  expect((await request(select + '?uid=107')).data).toMatchObject({ count: 0, list: [] });
  expect((await request(select + '?uid=201')).data).toMatchObject({ count: 1, list: [{ uid: 201 }] });
  expect(await snapshot()).toEqual(before);
});
it('rejects malformed or unscoped requests before mutation', async () => {
  const before = await snapshot(), valid = { version: await version(), nickname: '新昵称' };
  for (const suffix of ['?id=01', '?online=2', '?uid=201', '?online=1&online=0', '?page=252&limit=20', '?limit=51',
    '/create?uid=0', '/create?mer_id=2', '/1/edit?uid=101', '/%31/edit', '/01/edit'])
    expect((await request(root + suffix)).status, suffix).toBe(400);
  for (const extra of [{ id: 2 }, { uid: 101 }, { account_status: 0 }, { password: 'reset' }, { nickname: '' },
    { nickname: '13812345678' }, { nickname: 'https://example.invalid' }, { nickname: '张\u202e' }, { nickname: '很'.repeat(17) }])
    expect((await request(save, all, 'PUT', { ...valid, ...extra })).status).toBe(400);
  expect((await request(save, all, 'PUT', '{"nickname":"甲","nickname":"乙"}')).status).toBe(400);
  expect(await snapshot()).toEqual(before);
});

it('edits only the transfer display name, binding form versions to actor, row and previous state', async () => {
  const before = await snapshot(), data = await form();
  expect(data).toMatchObject({ method: 'PUT', action: 'app/wechat/kefu/1', rules: [
    { field: 'version', value: expect.stringMatching(/^[a-f0-9]{64}$/u) }, { field: 'nickname', value: '售后甲' },
  ] });
  const body = { id: 1, version: data.rules[0].value, nickname: '售后丙' };
  expect((await request(save, editor, 'PUT', body)).status).toBe(409);
  expect((await request(root + '/2', all, 'PUT', { ...body, id: 2 })).status).toBe(409);
  expect((await request(save, all, 'PUT', body)).status).toBe(200);
  expect((await request(save, all, 'PUT', body)).status).toBe(409);
  expect((await request(save, all, 'PUT', { ...body, version: await version() })).status).toBe(200);
  const after = await snapshot();
  before.accounts[0].nickname = body.nickname;
  expect(publicKefuIdentity(after.accounts[0]).nickname).toBe(body.nickname);
  expect(after.accounts).toEqual(before.accounts);
  expect(after.users).toEqual(before.users);
  expect(after.logs).toEqual([expect.objectContaining({ adminId: 8100, method: 'PUT', action: '{"id":1}', type: 'service_nickname' })]);
});

it('rolls back audit rejection, trigger tampering and late revocation', async () => {
  const before = await snapshot(), body = { version: await version(), nickname: '售后丙' };
  for (const code of ["DELETE FROM system_log WHERE id=NEW.id", "UPDATE store_service SET online=0 WHERE id=1",
    "UPDATE system_role SET rules='service.view' WHERE id=8100"]) {
    await f.exec('CREATE FUNCTION sabotage() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ' + code +
      '; RETURN NEW; END $$; CREATE TRIGGER disrupt AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION sabotage()');
    try { expect((await request(save, all, 'PUT', body)).status).toBe(code.startsWith('DELETE') ? 500 :
      code.startsWith('UPDATE system_role') ? ApiErrorCode.ERR_AUTH : 409); }
    finally { await f.exec('DROP TRIGGER disrupt ON system_log; DROP FUNCTION sabotage()'); }
    expect(await snapshot()).toEqual(before);
    expect((await f.db.select().from(systemRole).where(eq(systemRole.id, 8100)))[0].rules).toBe(all);
  }
});
