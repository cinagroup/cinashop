import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemLog, systemMenus, user, userBill } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { UserFinanceReadService } from '@/services/user/UserFinanceReadService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const base = '/adminapi/marketing/point_record', action = base + '/remark/';
const logs = 'integral_log.view', read = 'point_record.view', write = 'point_record_remark.manage';
const viewer = logs + ',' + read, manager = viewer + ',' + write, other = manager + ',user.view';
const numeric = '6411,6412,6413';
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  f = await adminLegacyHttp([user, userBill, systemLog], [manager, viewer, other, logs, read, write, numeric]);
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values([
    { id: 6411, authType: 2, apiUrl: base, methods: 'GET' },
    { id: 6412, authType: 2, apiUrl: action + ':id', methods: 'POST' },
    { id: 6413, authType: 1, uniqueAuth: read, menuPath: '/admin/marketing/user_point' },
  ]);
  await f.db.insert(user).values({ uid: 8, nickname: '积分会员', phone: 'private-mobile', integral: 5 });
}, 30000);
beforeEach(async () => {
  await f.exec('TRUNCATE user_bill, system_log');
  const row = { uid: 8, category: 'integral', number: '5.00', balance: '10.00', pm: 1,
    addTime: 1700000000, title: '每日签到', mark: '会员说明', type: 'sign', linkId: 'private-link' };
  await f.db.insert(userBill).values([
    { ...row, id: 11 }, { ...row, id: 12, type: 'use', pm: 0, title: '抵扣', balance: '5.00' },
    { ...row, id: 13, category: 'now_money' },
  ]);
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); }, 30000);

async function call(path = base, role: string | null = manager, body?: unknown) {
  const res = await f.request(path, role, body === undefined ? 'GET' : 'POST',
    typeof body === 'string' ? body : JSON.stringify(body));
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  const result = await res.json() as { status: number; msg: string; data: { list: { revision: string; remark: string }[] } };
  expect(JSON.stringify(result)).not.toMatch(/private-|会员说明|SELECT |INSERT |constraint|event_key|xmin/iu);
  if (result.status === 409) expect(res.status).toBe(409);
  return result;
}
async function form(id = 11, role = manager) {
  const result = await call(base + '?id=' + id, role);
  expect(result.status, result.msg).toBe(200);
  expect(result.data.list).toHaveLength(1);
  return result.data.list[0].revision;
}
const save = (revision: string, remark = '已核对，待复查', role: string | null = manager) => call(action + 11, role, { revision, remark });

it('requires direct grants alongside ledger access and refuses tenant and numeric substitutions', async () => {
  const keys = await new AdminPermissionService(f.session.container).resolveRulePermissionKeys(numeric);
  expect(keys).not.toContain(read);
  expect(keys).not.toContain(write);
  for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, base)).toBe(read);
  expect(requiredAdminPermission('POST', action + '11')).toBe(write);
  for (const role of [null, 'customer', logs, read, write, numeric]) {
    const status = !role ? ApiErrorCode.ERR_LOGIN : role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
    expect((await call(base, role)).status).toBe(status);
    expect((await save('0'.repeat(64), '测试', role)).status).toBe(status);
  }
  expect((await save(await form(11, viewer), '测试', viewer)).status).toBe(ApiErrorCode.ERR_AUTH);
  await f.db.update(systemAdmin).set({ divisionId: 5 });
  try {
    expect((await call()).status).toBe(ApiErrorCode.ERR_AUTH);
    expect((await save('0'.repeat(64))).status).toBe(ApiErrorCode.ERR_AUTH);
  } finally { await f.db.update(systemAdmin).set({ divisionId: 0 }); }
  expect((await f.request('/api/admin/marketing/point_record', manager)).status).toBe(404);
});

it('paginates only points, applies the ledger filters and rejects ambiguous selectors', async () => {
  expect((await call(base + '?limit=1', viewer)).data).toMatchObject({ page: 1, limit: 1, count: 2,
    list: [{ id: 12, pm: 0, balance: '5.00', remark: '', revision: expect.stringMatching(/^[a-f0-9]{64}$/) }] });
  expect((await call(base + '?type=sign&keyword=积分会员&start=1700000000&stop=1700000000')).data)
    .toMatchObject({ count: 1, list: [{ id: 11, type: 'sign', pm: 1, number: '5.00' }] });
  for (const query of ['id=13', 'keyword=%25', 'id=11&type=use'])
    expect((await call(base + '?' + query)).data).toMatchObject({ count: 0, list: [] });
  for (const query of ['id=011', 'id=11&id=11', 'merchant_id=1', 'limit=101', 'page=900&limit=100', 'start=2&stop=1'])
    expect((await call(base + '?' + query)).status).toBe(400);
});

it('separates internal notes from public explanations, point balances and exports, replays only the latest exact edit', async () => {
  const before = await f.db.select().from(userBill);
  const member = new UserFinanceReadService(f.session.container, f.env);
  const initial = await member.integralList(8, {});
  expect(JSON.stringify(initial)).toContain('会员说明');
  const revision = await form();
  expect((await save(revision, '错误对象', other)).status).toBe(409);
  expect((await call(action + 12, manager, { revision, remark: '其他行' })).status).toBe(409);
  expect((await call(action + 13, manager, { revision, remark: '其他分类' })).status).toBe(404);
  expect(await save(revision)).toMatchObject({ status: 200, data: { id: 11, replayed: false } });
  expect(await save(revision)).toMatchObject({ status: 200, data: { replayed: true } });
  expect((await save(revision, '其他备注')).status).toBe(409);
  expect((await call(base, viewer)).data.list.map(row => row.remark)).toEqual(['', '已核对，待复查']);
  const audit = await f.db.select().from(systemLog);
  expect(audit).toMatchObject([{ adminId: 8100, path: action + 11, type: 'point_record_remark', method: 'POST' }]);
  expect(JSON.stringify(audit)).not.toContain('已核对');
  expect((await save(await form(11, other), '中'.repeat(40), other)).status).toBe(200);
  expect((await save(revision)).status).toBe(409);
  expect((await call()).data.list[1].remark).toBe('中'.repeat(40));
  expect(await f.db.select().from(userBill)).toEqual(before);
  expect(await member.integralList(8, {})).toEqual(initial);
  expect(JSON.stringify(await (await f.request('/adminapi/marketing/integral', logs)).json())).not.toContain('中中中');
});

it('refuses malformed input, same-value version changes, forged logs and reparenting', async () => {
  const revision = await form();
  for (const remark of [' ', '中'.repeat(41), '<b>', 'token=123', 5, null])
    expect((await call(action + 11, manager, { revision, remark })).status).toBe(400);
  for (const body of [{ revision, remark: '正常', uid: 8 }, '{"remark":"1","remark":"2","revision":"' + revision + '"}'])
    expect((await call(action + 11, manager, body)).status).toBe(400);
  await f.exec('UPDATE user_bill SET mark=mark WHERE id=11');
  expect((await save(revision)).status).toBe(409);
  expect((await save(await form())).status).toBe(200);
  await f.exec('UPDATE user_bill SET uid=9 WHERE id=11');
  expect((await call()).status).toBe(409);
  await f.exec("UPDATE user_bill SET uid=8 WHERE id=11; UPDATE system_log SET action='forged'");
  expect((await call()).status).toBe(409);
});

it('rolls back on deferred ledger drift, note corruption and late permission loss', async () => {
  const revision = await form();
  for (const [change, status] of [
    ["UPDATE user_bill SET number='42' WHERE id=11", 409],
    ["UPDATE system_log SET action='forged' WHERE id=NEW.id", 409],
    ["UPDATE system_role SET rules='integral_log.view' WHERE id=8100", ApiErrorCode.ERR_AUTH],
  ] as const) {
    await f.exec(`CREATE FUNCTION point_shift() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN ${change}; RETURN NEW; END $$;
      CREATE CONSTRAINT TRIGGER point_check AFTER INSERT ON system_log DEFERRABLE INITIALLY DEFERRED
      FOR EACH ROW EXECUTE FUNCTION point_shift()`);
    try {
      expect((await save(revision)).status).toBe(status);
      expect(await f.db.select().from(systemLog)).toEqual([]);
      expect(await form()).toBe(revision);
    } finally { await f.exec('DROP TRIGGER point_check ON system_log; DROP FUNCTION point_shift()'); }
  }
});
