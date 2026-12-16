import { eq, sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { systemAdmin, systemConfig, systemRole, workGroupChat, workGroupChatCurrent, workGroupChatMember,
  workGroupChatProjectionFence, workGroupChatMemberCurrent, workMemberCurrent, workMemberIdentityAlias } from '@/models/schema';
import { runtimeBusinessPrivilegePlan } from '@/migrations/runtimeBusinessPrivilegePlan';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const path = '/adminapi/work/group_chat/statistics';
const history = 'work_history.view', view = 'enterprise_wechat.view', all = history + ',' + view;
const division = all + ',config.view';
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const epoch = (date: string) => Date.parse(date + '+08:00') / 1000;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No remote reads'));
  f = await adminLegacyHttp([systemConfig, workGroupChat, workGroupChatMember, workGroupChatCurrent,
    workGroupChatProjectionFence, workGroupChatMemberCurrent, workMemberCurrent, workMemberIdentityAlias], [all, view, history, division]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 7 }).where(eq(systemAdmin.id, 8103));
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
  await f.exec('ALTER TABLE work_group_chat_current ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY');
  await f.db.insert(workGroupChatCurrent).values({ corpId: 'private-corp', chatId: 'one' });
  try { expect((await read('id=1')).status).toBe(404); }
  finally { await f.db.delete(workGroupChatCurrent); }
});