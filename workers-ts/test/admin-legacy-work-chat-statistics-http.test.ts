import { eq, sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { systemAdmin, systemConfig, systemMenus, systemRole, workGroupChat, workGroupChatCurrent, workGroupChatMember, workGroupChatStatistic,
  workGroupChatProjectionFence, workGroupChatMemberCurrent, workMemberCurrent, workMemberIdentityAlias } from '@/models/schema';
import { runtimeBusinessPrivilegePlan } from '@/migrations/runtimeBusinessPrivilegePlan';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const path = '/adminapi/work/group_chat/statistics';
const history = 'work_history.view', view = 'enterprise_wechat.view', all = history + ',' + view;
const division = all + ',config.view', numeric = view + ',7447';
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const epoch = (date: string) => Date.parse(date + '+08:00') / 1000;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No remote reads'));
  f = await adminLegacyHttp([systemConfig, workGroupChat, workGroupChatMember, workGroupChatStatistic, workGroupChatCurrent,
    workGroupChatProjectionFence, workGroupChatMemberCurrent, workMemberCurrent, workMemberIdentityAlias], [all, view, history, division, numeric]);
  session.mockReturnValue(f.session);
  await f.exec('ALTER TABLE work_group_chat_current ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY');
  await f.db.update(systemAdmin).set({ divisionId: 7 }).where(eq(systemAdmin.id, 8103));
  await f.db.insert(systemMenus).values({ id: 7447, type: 1, authType: 2, access: 1,
    apiUrl: 'work/group_chat/statisticsList', methods: 'GET' });
  await f.db.insert(systemConfig).values({ menuName: 'wechat_work_corpid', value: '"private-corp"' });
  await f.db.insert(workGroupChat).values(['one', 'two', 'duplicate', 'duplicate', 'foreign'].map((chatId, i) => ({
    id: i + 1, chatId, corpId: i === 4 ? 'other' : 'private-corp', memberNum: 35, retreatGroupNum: 9, name: 'private-group',
  })));
  const row = { groupId: 1, userid: 'private-user', name: 'private-person', status: 1 };
  await f.db.insert(workGroupChatMember).values([
    { ...row, joinTime: epoch('2024-02-28T23:59:59') }, { ...row, joinTime: epoch('2024-02-29T00:00:00') },
    { ...row, joinTime: epoch('2024-02-29T23:59:59') }, { ...row, joinTime: epoch('2024-03-01T01:00:00'), status: 0 },
    { ...row, joinTime: epoch('2024-03-02T00:00:00') }, { ...row, joinTime: epoch('2024-03-01T00:00:00'), groupId: 5 },
    { ...row, joinTime: epoch('2024-03-01T00:00:00'), status: 2 }, { ...row, joinTime: 0 },
  ]);
}, 30000);
afterEach(() => { expect(fetch).not.toHaveBeenCalled(); });
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

async function read(query: string, role: string | null = all) {
  const response = await f.request(path + '?' + query, role);
  expect(response.headers.get('cache-control')).toContain('private, no-store');
  const body = await response.json<{ status: number; msg: string; data: unknown }>();
  expect(JSON.stringify(body)).not.toMatch(/private-|userid|corp_id|chat_id|group_id/iu);
  if (body.status !== 200) expect(body.data).toBeNull();
  return body;
}

it('aligns both PHP status series by Shanghai join date without reading daily snapshots', async () => {
  for (const table of ['work_group_chat', 'work_group_chat_member']) expect(runtimeBusinessPrivilegePlan('admin').tables[table]).toContain('SELECT');
  const result = await read('id=1&time=2024/02/29-2024/03/01');
  expect(result.status, result.msg).toBe(200);
  expect(result.data).toMatchObject({ groupChatSum: 35, groupChatReturnSum: 9, time_basis: 'join_time',
    groupChatList: [{ time: '2024-02-29', sum: 2 }, { time: '2024-03-01', sum: 0 }],
    groupChatReturnList: [{ time: '2024-02-29', sum: 0 }, { time: '2024-03-01', sum: 1 }] });
  expect((await read('id=2&time=')).data).toMatchObject({ groupChatList: [], groupChatReturnList: [] });
});

it('keeps today independent of the selected trend range and uses hourly buckets', async () => {
  await f.db.insert(workGroupChatMember).values([0, 1].map(status => ({ groupId: 2, status,
    joinTime: sql`floor(extract(epoch from transaction_timestamp()))::integer` })));
  try {
    expect((await read('id=2&time=2024/01/01-2024/01/01')).data).toMatchObject({ toDaySum: 1, toDayReturn: 1, groupChatList: [] });
    expect((await read('id=2&time=today')).data).toMatchObject({ groupChatList: [{ time: expect.stringMatching(/^\d{4}-\d\d-\d\d \d\d$/), sum: 1 }] });
  } finally { await f.db.delete(workGroupChatMember).where(eq(workGroupChatMember.groupId, 2)); }
});

it('requires both grants and rejects cross-corp, ambiguous, missing and malformed targets', async () => {
  for (const verb of ['GET', 'HEAD']) expect(requiredAdminPermission(verb, path)).toBe(history);
  for (const role of [null, 'customer', history, view, division]) expect((await read('id=1', role)).data).toBeNull();
  for (const id of [3, 4, 5, 99]) expect((await read('id=' + id)).status).toBe(404);
  for (const query of ['', 'id=01', 'id=1&id=2', 'id=1&corp_id=other', 'id=1&time=2023/02/29-2023/03/01',
    'id=1&time=2024/01/01-2025/01/01', 'id=1&time=tomorrow']) expect((await read(query)).status, query).toBe(400);
  await f.db.update(systemRole).set({ rules: view }).where(eq(systemRole.id, 8100));
  try { expect((await read('id=1')).data).toBeNull(); }
  finally { await f.db.update(systemRole).set({ rules: all }).where(eq(systemRole.id, 8100)); }
});

it('never mixes the imported group with a current projection', async () => {
  await f.db.insert(workGroupChatCurrent).values({ corpId: 'private-corp', chatId: 'one' });
  try { expect((await read('id=1')).status).toBe(404); }
  finally { await f.db.delete(workGroupChatCurrent); }
});

const historyPath = path + 'List';
async function daily(query: string, role: string | null = all, headers?: Record<string,string>) {
  const res = await f.request(historyPath + '?' + query,role,'GET',undefined,headers);
  expect(res.headers.get('cache-control')).toContain('private, no-store');
  const body = await res.json<{ status: number; msg: string; data: unknown }>();
  if (body.status !== 200) expect(body.data).toBeNull();
  expect(JSON.stringify(body)).not.toMatch(/private-|userid|corp_id|chat_id|group_id|work_group_chat|select /iu);
  return body;
}
it('reads actual daily records, including repeated dates, without deriving exits from join times', async () => {
  const at = epoch('2024-02-29T23:59:59');
  const counts = { todaySum: 9, todayReturnSum: 8, chatSum: 73, chatReturnSum: 20 };
  await f.db.insert(workGroupChatStatistic).values([
    { id: 2, ...counts, groupId: 1, createTime: at },
    { id: 3, ...counts, groupId: 1, createTime: at, todaySum: 10 },
    { id: 4, ...counts, groupId: 1, createTime: at + 1 },
    { id: 1, ...counts, groupId: 1, createTime: at - 86399 },
    { id: 5, ...counts, groupId: 5, createTime: at },
  ]);
  const state = () => f.db.select().from(workGroupChatStatistic).orderBy(workGroupChatStatistic.id);
  const before = await state();
  const query = 'id=1&time=2024/02/29-2024/02/29&limit=2';
  const row = { date: '2024-02-29', today_sum: 9, today_return_sum: 8, chat_sum: 73, chat_return_sum: 20, create_time: at, update_time: 0 };
  expect((await daily(query)).data).toEqual({ list: [{ ...row,id:3,today_sum:10 },{ ...row,id:2 }],
    count: 3, page: 1, limit: 2, time_basis: 'create_time', catalog_authority: 'postgresql_imported_history' });
  expect((await daily(query+'&page=2')).data).toMatchObject({ page: 2, count: 3, list: [{ ...row,id:1,create_time:at-86399 }] });
  expect((await daily(query+'&page=3')).data).toMatchObject({ list: [], count: 3 });
  expect((await daily('id=1')).data).toMatchObject({ count: 4, page: 1, limit: 20 });
  expect((await daily('id=2')).data).toMatchObject({ count: 0, list: [] });
  const head = await f.request(historyPath+'?id=1',all,'HEAD');
  expect(head.status).toBe(200);
  expect(await head.text()).toBe('');
  expect(await state()).toEqual(before);
});
it('enforces the same two grants, imported source, local group ID and bounded parameters for daily data', async () => {
  for (const method of ['GET','HEAD']) expect(requiredAdminPermission(method,historyPath)).toBe(history);
  for (const role of [null,'customer',history,view,division,numeric]) expect((await daily('id=1',role)).data).toBeNull();
  for (const id of [3,4,5,99]) expect((await daily('id='+id)).status).toBe(404);
  for (const input of ['', 'id=1&id=1', 'id=0','id=01','id=1&group_id=1','id=1&limit=101','id=1&page=002',
    'id=1&limit=100&page=102','id=1&time=2023/02/29-2023/03/01','id=1&time=2020/01/01-2024/01/01'])
    expect((await daily(input)).status,input).toBe(400);
  expect((await daily('id=1',all,{ 'X-Corp-Id':'other' })).status).toBe(400);
  await f.db.update(systemRole).set({ rules: view }).where(eq(systemRole.id,8100));
  try { expect((await daily('id=1')).data).toBeNull(); }
  finally { await f.db.update(systemRole).set({ rules: all }).where(eq(systemRole.id,8100)); }
  await f.db.insert(workGroupChatCurrent).values({ corpId: 'private-corp', chatId: 'one' });
  try { expect((await daily('id=1')).status).toBe(404); }
  finally { await f.db.delete(workGroupChatCurrent); }
});
it('never substitutes the trend or an empty result for a damaged or unavailable daily source', async () => {
  await f.db.insert(workGroupChatStatistic).values({ groupId: 2, id: 20, todayReturnSum: -1, createTime: 1000 });
  expect((await daily('id=2&page=2')).status).toBe(503);
  await f.exec('ALTER TABLE work_group_chat_statistic RENAME TO hidden_daily_fixture');
  try {
    expect((await daily('id=1')).status).toBe(503);
    expect((await read('id=1')).status).toBe(200);
  } finally { await f.exec('ALTER TABLE hidden_daily_fixture RENAME TO work_group_chat_statistic'); }
});

it('only returns daily rows once the isolated reader can actually SELECT the source', async () => {
  await f.db.insert(workGroupChatStatistic).values({ groupId: 1, id: 100, todaySum: 5, createTime: 1000 });
  // All grants here apply only to this in-memory database. Exercise the real
  // Admin JWT and database queries under a non-owner, non-inheriting role.
  await f.exec('CREATE ROLE daily_scope NOINHERIT');
  await f.exec(`GRANT SELECT ON system_admin, system_role, system_menus, system_config, work_group_chat,
    work_member_current, work_member_identity_alias, work_group_chat_current, work_group_chat_projection_fence,
    work_group_chat_member_current TO daily_scope`);
  async function scopedRead() {
    await f.exec('SET ROLE daily_scope');
    try { return await daily('id=1&time=1970/01/01-1970/01/01'); }
    finally { await f.exec('RESET ROLE'); }
  }
  expect((await scopedRead()).status).toBe(503);
  await f.exec('GRANT SELECT ON work_group_chat_statistic TO daily_scope');
  expect((await scopedRead()).data).toMatchObject({ list: [{ id: 100, today_sum: 5 }], count: 1 });
  await f.exec('REVOKE SELECT ON work_group_chat_statistic FROM daily_scope');
  expect((await scopedRead()).status).toBe(503);
});
