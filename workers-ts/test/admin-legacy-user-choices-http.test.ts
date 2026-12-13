import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import { systemAdmin, systemLog, systemConfig, systemRole, systemMenus, user } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { CustomerProfileService } from '@/services/user/CustomerProfileService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const root = '/adminapi/user/user/extend_info/', grant = 'user_profile_choices.manage';
const all = grant + ',user.manage', other = all + ',config.view', appKey = crypto.randomUUID();
const denied = [grant, grant + ',user.view', 'user.manage', 'level.manage,user.manage,91641,91642', all + ',order.view'];
const option = { info: '颜色', format: 'radio', tip: 'PRIVATE', use: 1, user_show: 1, singlearr: ['红', '绿', '蓝'] };
const template = [option, { info: '尺码', format: 'radio', use: '1', user_show: true, singlearr: ['S', 'M', 'L'] },
  { ...option, info: '隐藏项', user_show: 0 }, { ...option, info: '停用项', use: 0 }, { ...option, info: '激活字段' },
  { ...option, info: '性别', param: 'sex', singlearr: ['男', '女', '保密'] }, { info: '自由项', format: 'text', use: 1, user_show: 1 },
  { ...option, info: '必填项', required: true }, { ...option, info: '链接项', singlearr: ['https://PRIVATE.invalid', '甲'] }];
const history = '[{"info":"隐藏项","extra":9007199254740993,"value":"PRIVATE"},' +
  '{"info":"颜色","format":"radio","value":"1","other":{"PRIVATE":42}},{"info":"已删除","value":"PRIVATE"}]';
const owner = { uid: 1, pwd: 'PRIVATE-password', account: 'PRIVATE-account', phone: '13800001234',
  realName: 'PRIVATE姓名', sex: 2, mark: 'PRIVATE-mark', avatar: '/static/logo.png', extendInfo: history,
  levelExtendInfo: '[{"info":"激活字段","value":"1"}]', integral: 55, nowMoney: '2.14' };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const snapshot = async () => ({ users: await f.db.select().from(user).orderBy(user.uid), logs: await f.db.select().from(systemLog),
  config: await f.db.select().from(systemConfig).orderBy(systemConfig.id) });
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No network'));
  f = await adminLegacyHttp([user, systemConfig, systemLog], [all, other, ...denied], appKey);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 3 }).where(eq(systemAdmin.id, 8106));
  await f.db.insert(systemMenus).values(['GET', 'POST'].map((methods, i) => ({
    id: 91641 + i, type: 1, access: 1, authType: 2, apiUrl: 'user/user/extend_info/<id>', methods, uniqueAuth: grant })));
}, 30000);
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  await f.db.delete(systemLog); await f.db.delete(user); await f.db.delete(systemConfig);
  await f.db.insert(user).values([owner, { uid: 2 }, { uid: 3, isDel: 1 }, { uid: 4, status: 0 },
    { uid: 5, deleteTime: new Date(1000) }, { uid: 6, agentId: 2 }, { uid: 7, divisionType: 1 }, { uid: 8, adminid: 3 }]);
  await f.db.insert(systemConfig).values([
    { id: 1, menuName: 'user_extend_info', value: '[]', sort: 2 },
    { id: 2, menuName: 'user_extend_info', value: JSON.stringify(template), sort: 2 },
    { id: 3, menuName: 'user_extend_info', value: '[]', sort: 3, isStore: 1 },
    { id: 4, menuName: 'level_extend_info', value: JSON.stringify([template[4]]) },
  ]);
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
async function send(id = '1', role: string | null = all, body?: unknown) {
  const res = await f.request(root + id, role, body === undefined ? 'GET' : 'POST',
    typeof body === 'string' ? body : JSON.stringify(body));
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  const result = await res.json<{ status: number; data: { rules: { field: string; value: string }[] } }>();
  if (result.status !== 200) expect(result.data).toBeNull();
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|1380000|隐藏项|必填项|激活字段|自由项|性别|已删除|链接项|停用项|SELECT |system_config/);
  return result;
}
const form = async () => Object.fromEntries((await send()).data.rules.map(row => [row.field, row.value]));

it('requires both explicit grants in each direction and excludes foreign or invalid identities', async () => {
  const before = await snapshot();
  for (const method of ['GET', 'HEAD', 'POST']) expect(requiredAdminPermission(method, root + '1')).toBe(grant);
  expect(await (await f.request(root + '1', all, 'HEAD')).text()).toBe('');
  for (const body of [undefined, { version: 'a'.repeat(64) }]) {
    for (const role of denied) expect((await send('1', role, body)).status, role).toBe(ApiErrorCode.ERR_AUTH);
    expect((await send('1', null, body)).status).toBe(ApiErrorCode.ERR_LOGIN);
    expect((await send('1', 'customer', body)).status).toBe(ApiErrorCode.ERR_BANNED);
    for (const id of ['%31', '01', '1?uid=1', '2147483648']) expect((await send(id, all, body)).status).toBe(400);
    for (const id of ['3', '4', '5', '6', '7', '8', '999']) expect((await send(id, all, body)).status).toBe(404);
    expect((await f.request(root.replace('/adminapi/', '/api/admin/') + '1', all, body ? 'POST' : 'GET')).status).toBe(404);
  }
  expect(await snapshot()).toEqual(before);
});

it('projects active optional custom choices and preserves unrelated JSON, account columns and customer display', async () => {
  const before = await snapshot(), result = await send();
  expect(result).toMatchObject({ status: 200, data: { method: 'POST', action: 'user/user/extend_info/1', rules: [
    { type: 'hidden', field: 'version', value: expect.stringMatching(/^[a-f0-9]{64}$/u) },
    { type: 'radio', field: 'choice_0', title: '颜色', value: '1',
      options: [{ label: '红', value: '0' }, { label: '绿', value: '1' }, { label: '蓝', value: '2' }] },
    { type: 'radio', field: 'choice_1', title: '尺码', value: '' },
  ] } });
  const payload = await form();
  expect((await send('1', all, payload)).status).toBe(200);
  expect(await snapshot()).toEqual(before);
  expect((await send('1', all, { ...payload, choice_0: '0', choice_1: '2' })).status).toBe(200);
  expect((await send('1', all, payload)).status).toBe(409);
  const after = await snapshot();
  const raw = after.users[0].extendInfo!;
  expect(raw).toContain('9007199254740993');
  const expected = JSON.parse(history);
  expected[1].value = '0'; expected.push({ info: '尺码', value: '2' });
  expect(JSON.parse(raw)).toEqual(expected);
  before.users[0].extendInfo = raw;
  expect(after.users).toEqual(before.users);
  expect(after.config).toEqual(before.config);
  expect(after.logs).toEqual([expect.objectContaining({ type: 'user_choices', method: 'POST', adminId: 8100,
    action: expect.stringMatching(/^\{"target":"[a-f0-9]{64}"\}$/u) })]);
  const customer = new CustomerProfileService(f.session.container, { APP_KEY: appKey } as Env);
  expect(await customer.read({ uid: 1, pwd: owner.pwd }, true)).toMatchObject({ profile: {
    register_extend_info: expect.arrayContaining([expect.objectContaining({ info: '颜色', value: '0' }),
      expect.objectContaining({ info: '尺码', value: '2' })]) } });
});

it('rejects injected fields, ambiguous data, lost updates, choice clearing and stale template or actor versions', async () => {
  const before = await snapshot(), data = await form();
  for (const patch of [{ choice_0: '3' }, { choice_0: '01' }, { choice_0: '' }, { choice_0: 1 }, { choice_1: 'S' },
    { choice_2: '1' }, { choice_1: undefined }, { uid: 1 }, { param: 'sex' }, { version: '' }])
    expect((await send('1', all, { ...data, ...patch })).status).toBe(400);
  expect((await send('1', all, '{"choice_1":"0","choice_1":"1"}')).status).toBe(400);
  expect((await send('1', other, data)).status).toBe(409);
  expect((await send('2', all, data)).status).toBe(409);
  expect(await snapshot()).toEqual(before);
  await f.db.update(systemConfig).set({ sort: 5 }).where(eq(systemConfig.id, 2));
  expect((await send('1', all, data)).status).toBe(409);
  const newer = await form();
  await f.db.update(user).set({ mark: 'PRIVATE-new' }).where(eq(user.uid, 1));
  expect((await send('1', all, newer)).status).toBe(409);
  for (const value of [JSON.stringify([...template, option]), JSON.stringify([{ ...option, singlearr: ['红', '红'] }]), 'bad']) {
    await f.db.update(systemConfig).set({ value }).where(eq(systemConfig.id, 2));
    expect((await send()).status).toBe(400);
  }
  await f.db.update(systemConfig).set({ value: '[]' }).where(eq(systemConfig.id, 2));
  expect((await send()).status).toBe(404);
  expect((await snapshot()).logs).toEqual([]);
});

it('does not reinterpret ambiguous history, exceed capacity or lose protected data on failed audit', async () => {
  const before = await snapshot(), patch = { ...await form(), choice_1: '1' };
  for (const code of ["UPDATE system_role SET rules='user.manage' WHERE id=8100", "DELETE FROM system_log WHERE id=NEW.id",
    "UPDATE \"user\" SET level_extend_info='tampered' WHERE uid=1"]) {
    await f.exec('CREATE FUNCTION sabotage() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ' + code +
      '; RETURN NEW; END $$; CREATE TRIGGER break_choices AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION sabotage()');
    try { expect((await send('1', all, patch)).status).toBe(code.startsWith('DELETE') ? 500 :
      code.startsWith('UPDATE system_role') ? ApiErrorCode.ERR_AUTH : 409); }
    finally { await f.exec('DROP TRIGGER break_choices ON system_log; DROP FUNCTION sabotage()'); }
    expect(await snapshot()).toEqual(before);
    expect((await f.db.select().from(systemRole).where(eq(systemRole.id, 8100)))[0].rules).toBe(all);
  }
  for (const extendInfo of ['bad', '[{"info":"颜色","value":2,"value":1}]', '[{"info":"颜色","value":"9"}]',
    '[{"info":"颜色","param":"sex"}]', '[{"info":"颜色"},{"info":"颜色"}]', '[{"info":"颜色","singlearr":["蓝","红"]}]']) {
    await f.db.update(user).set({ extendInfo }).where(eq(user.uid, 1));
    expect((await send()).status).toBe(400);
  }
  await f.db.update(user).set({ extendInfo: JSON.stringify(Array.from({ length: 128 }, (_, i) => ({ info: String(i) }))) })
    .where(eq(user.uid, 1));
  expect((await send('1', all, { ...await form(), choice_0: '0' })).status).toBe(400);
});
