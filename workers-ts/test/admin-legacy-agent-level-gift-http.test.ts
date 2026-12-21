import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { agentLevel, agentLevelTask, agentLevelTaskRecord, systemAdmin, systemConfig, systemLog,
  systemMenus, systemRole, user } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { planAgentLevelUpgrade } from '@/services/agent/AgentLevelTaskService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const form = '/adminapi/agent/get_level_form', save = '/adminapi/agent/give_level', page = form + '?uid=17';
const grant = 'agent_level_gift.manage', base = 'distribution.manage,user.manage,agent_level.manage';
const full = base + ',' + grant, other = full + ',order.view';
const denied = [full + ',bill.view', base, 'distribution.manage,user.manage,' + grant, 'user.manage,agent_level.manage,' + grant,
  'distribution.manage,agent_level.manage,' + grant, base + ',1000,1001', 'user.manage,level.manage'];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external calls'));
  f = await adminLegacyHttp([user, agentLevel, agentLevelTask, agentLevelTaskRecord, systemLog, systemConfig],
    [full, other, ...denied]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 7 }).where(eq(systemAdmin.id, 8102));
  await f.db.insert(systemMenus).values([form, save].map((path, i) => ({
    id: 1000 + i, apiUrl: path.slice(10), type: 1, access: 1, authType: 2, methods: i ? 'POST' : 'GET', uniqueAuth: grant,
  })));
}, 30000);
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  for (const table of [user, agentLevel, agentLevelTask, agentLevelTaskRecord, systemLog, systemConfig]) await f.db.delete(table);
  await f.db.insert(user).values([17, 18].map(uid => ({ uid, isPromoter: 1, nickname: 'PRIVATE', agentLevel: uid === 17 ? 7 : 0,
    spreadOpen: 1, spreadUid: 4, level: 11, brokeragePrice: '12.34', nowMoney: '80.00' })));
  await f.db.insert(systemConfig).values(['brokerage_func_status','store_brokerage_ratio','store_brokerage_two']
    .map((menuName, i) => ({ id: i + 1, menuName, status: 1, value: ['1', '"10"', '5'][i] })));
  await f.db.insert(agentLevel).values([
    { id: 7, name: '起步', grade: 2 }, { id: 8, name: '初始', grade: 1 }, { id: 9, name: '暂停', grade: 3, status: 0 },
    { id: 3, name: '优秀', grade: 4, oneBrokerage: 20 }, { id: 2, name: '资深', grade: 5, twoBrokerage: 10 },
    { id: 6, name: '已删除', grade: 6, isDel: 1 },
  ]);
  await f.db.insert(agentLevelTask).values([{ id: 21, levelId: 3, type: 1, number: 10, status: 1 },
    { id: 22, levelId: 2, type: 1, number: 20, status: 1 }]);
  await f.db.insert(agentLevelTaskRecord).values({ id: 40, uid: 17, levelId: 7, taskId: 999, status: 1 });
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
async function call(path: string, role: string | null = full, input?: unknown, extra?: Record<string, string>) {
  const res = await f.request(path, role, input === undefined ? 'GET' : 'POST',
    typeof input === 'string' ? input : JSON.stringify(input), extra);
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  const result = await res.json<{ status: number; msg: string; data: { rules: { field: string; value: unknown }[] } }>();
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|now_money|spread_uid|brokerage_price|xmin|synthetic-/iu);
  return result;
}
async function open() {
  const result = await call(page);
  expect(result, result.msg).toMatchObject({ status: 200, data: { method: 'POST', action: 'agent/give_level', rules: [
    { field: 'uid', value: 17 }, { field: 'revision', value: expect.stringMatching(/^[0-9a-f]{64}$/u) },
    { field: 'level_id', value: '', options: [{ value: 3 }, { value: 2 }] },
  ] } });
  return { uid: 17, level_id: 3, revision: result.data.rules[1].value };
}
async function snapshot() {
  return { users: await f.db.select().from(user).orderBy(user.uid), levels: await f.db.select().from(agentLevel).orderBy(agentLevel.id),
    tasks: await f.db.select().from(agentLevelTask).orderBy(agentLevelTask.id),
    history: await f.db.select().from(agentLevelTaskRecord).orderBy(agentLevelTaskRecord.id),
    logs: await f.db.select().from(systemLog), roles: await f.db.select().from(systemRole).orderBy(systemRole.id) };
}

it('isolates the grant from regular membership, distribution, directory and numeric rules', async () => {
  const before = await snapshot(), input = await open();
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys('1000,1001')).not.toContain(grant);
  for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, form)).toBe(grant);
  expect(requiredAdminPermission('POST', save)).toBe(grant);
  expect(requiredAdminPermission('GET', save)).toBeNull();
  expect(requiredAdminPermission('POST', form)).toBeNull();
  for (const role of denied) {
    expect((await call(page, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
    expect((await call(save, role, input)).status, role).toBe(ApiErrorCode.ERR_AUTH);
  }
  for (const role of [null, 'customer']) expect((await call(save, role, input)).status).not.toBe(200);
  expect(await (await f.request(page, full, 'HEAD')).text()).toBe('');
  expect((await call(save, other, input)).status).toBe(409);
  expect((await call(save, full, { ...input, uid: 18 })).status).toBe(409);
  expect(await snapshot()).toEqual(before);
});

it('advances the assigned grade once, retaining tasks, balances and the ordinary membership level', async () => {
  const before = await snapshot(), input = await open();
  expect(await call(save, full, input)).toEqual({ status: 200, msg: '赠送成功', data: { uid: 17, level_id: 3 } });
  before.users[0].agentLevel = 3;
  const after = await snapshot();
  expect(after).toEqual({ ...before, logs: [expect.objectContaining({ method: 'POST', adminId: 8100,
    action: '{"uid":17,"from":7,"to":3}', type: 'agent_level_gift' })] });
  expect(planAgentLevelUpgrade(after.users[0].agentLevel, after.levels, after.tasks, new Set(), {
    inviteCount: 0, ownOrderCents: 0, ownOrderCount: 0, downlineOrderCents: 0, downlineOrderCount: 0,
  })).toEqual({ currentGrade: 4, levelId: 3, newRecords: [] });
  expect((await call(save, full, input)).status).toBe(409);
  const offered = await call(page);
  expect(offered.data.rules[2]).toMatchObject({ options: [{ value: 2 }] });
  expect((await call(save, full, { ...input, revision: offered.data.rules[1].value })).status).toBe(400);
  expect(await snapshot()).toEqual(after);
});

it('allows an initial gift and serializes competing forms for one promoter', async () => {
  const page18 = form + '?uid=18';
  const result = await call(page18);
  expect(result).toMatchObject({ status: 200, data: { rules: [
    { field: 'uid', value: 18 }, { field: 'revision' },
    { field: 'level_id', options: [{ value: 8 }, { value: 7 }, { value: 3 }, { value: 2 }] },
  ] } });
  const input = { uid: '18', revision: result.data.rules[1].value };
  const results = await Promise.all(['8', '3'].map(level_id => call(save, full, { ...input, level_id })));
  expect(results.map(row => row.status).sort()).toEqual([200, 409]);
  const after = await snapshot();
  expect(after.users[1].agentLevel).toBe(results[0].status === 200 ? 8 : 3);
  expect(after.logs).toHaveLength(1);
  expect(after.history.filter(row => row.uid === 18)).toEqual([]);
});

it('rejects arrays, optional extras, duplicate fields and an ineligible choice', async () => {
  const before = await snapshot(), input = await open();
  for (const path of [form, page + '&uid=17', page + '&type=1', form + '?uid=017', form + '?uid=17,18'])
    expect((await call(path)).status).toBe(400);
  for (const patch of [{ uid: [17] }, { level_id: 7 }, { level_id: 8 }, { level_id: 9 }, { level_id: 6 },
    { level_id: '03' }, { revision: undefined }, { price: 0 }, { is_promoter: 1 }])
    expect((await call(save, full, { ...input, ...patch })).status).toBe(400);
  expect((await call(save, full, JSON.stringify(input).replace('{', '{"uid":17,'))).status).toBe(400);
  expect((await call(save + '?uid=17', full, input)).status).toBe(400);
  expect((await call(save, full, input, { 'X-Store-Id': '1' })).status).toBe(400);
  expect(await snapshot()).toEqual(before);
});

it.each(['is_del=1', 'is_promoter=0', 'division_id=1', 'spread_open=0', 'partner_id=7', 'status=0'])(
  'excludes users outside the platform roster %s', async change => {
    const input = await open();
    await f.exec('UPDATE public."user" SET ' + change + ' WHERE uid=17');
    const before = await snapshot();
    expect((await call(page)).status).toBe(404);
    expect((await call(save, full, input)).status).toBe(404);
    expect(await snapshot()).toEqual(before);
  });
it.each(['UPDATE agent_level SET grade=4 WHERE id=2', 'UPDATE agent_level SET one_brokerage=999 WHERE id=3',
  'UPDATE agent_level_task SET number=12 WHERE id=21', 'UPDATE agent_level_task_record SET status=0 WHERE id=40',
  "UPDATE system_config SET value='0' WHERE id=1", 'UPDATE public."user" SET agent_level=2 WHERE uid=17'])(
  'refuses stale or invalid source %s', async sql => {
    const input = await open();
    await f.exec(sql);
    const before = await snapshot();
    expect((await call(save, full, input)).status).toBe(409);
    expect(await snapshot()).toEqual(before);
  });
it.each(['DELETE FROM system_log', 'UPDATE agent_level_task_record SET status=0 WHERE id=40',
  'UPDATE public."user" SET level=0 WHERE uid=17', "UPDATE system_role SET rules='user.manage' WHERE id=8100"])(
  'rolls back gift, history and audit if a trigger interferes %s', async sql => {
    const before = await snapshot(), input = await open();
    await f.exec(`CREATE FUNCTION alter_gift() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ${sql}; RETURN NEW; END $$;
      CREATE TRIGGER mutate AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION alter_gift()`);
    try {
      expect((await call(save, full, input)).status).not.toBe(200);
      expect(await snapshot()).toEqual(before);
    } finally { await f.exec('DROP TRIGGER mutate ON system_log; DROP FUNCTION alter_gift()'); }
  });
