import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { systemAdmin, systemConfig, systemMenus, systemRole, workGroupChat, workGroupChatCurrent, workGroupChatMemberCurrent,
  workGroupChatProjectionFence, workMember, workMemberCurrent, workMemberIdentityAlias } from '@/models/schema';
import { runtimeBusinessPrivilegePlan } from '@/migrations/runtimeBusinessPrivilegePlan';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ownerChats } from '@/services/admin/AdminLegacyWorkOwnerChats';
import { ApiErrorCode } from '@/utils/errors';
import { md5 } from '@/utils/jwt';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const path = '/adminapi/work/group_template_chat/getOwnerChatList';
const history = 'work_history.view', view = 'enterprise_wechat.view', all = history + ',' + view;
const denied = [history, view, 'enterprise_wechat.manage', view + ',91651', all + ',config.view'];
const corpId = 'private-corp', owner = 'private-user', other = 'private-user2';
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const snapshot = async () => [await f.db.select().from(workMember).orderBy(workMember.id),
  await f.db.select().from(workGroupChat).orderBy(workGroupChat.id), await f.db.select().from(systemConfig).orderBy(systemConfig.id)];
let before: Awaited<ReturnType<typeof snapshot>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No providers'));
  f = await adminLegacyHttp([systemConfig, workMember, workGroupChat, workMemberCurrent, workMemberIdentityAlias,
    workGroupChatCurrent, workGroupChatProjectionFence, workGroupChatMemberCurrent], [all, ...denied]);
  session.mockReturnValue(f.session);
  await f.exec('ALTER TABLE work_group_chat_current ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY');
  await f.db.update(systemAdmin).set({ divisionId: 17 }).where(eq(systemAdmin.id, 8105));
  await f.db.insert(systemMenus).values({ id: 91651, authType: 2, access: 1, type: 1, apiUrl: path, methods: 'GET', uniqueAuth: history });
  await f.db.insert(systemConfig).values([
    { id: 1, menuName: 'wechat_work_corpid', value: JSON.stringify(corpId) },
    { id: 2, menuName: 'wechat_work_corpid', value: 'private-store', isStore: 1 },
  ]);
  const member = { corpId, enable: 1, status: 1, mobile: '13800001234', name: 'private-owner' };
  await f.db.insert(workMember).values([
    { ...member, id: 11, userid: owner }, { ...member, id: 12, userid: other }, { ...member, id: 13, userid: 'empty' },
    { ...member, id: 14, userid: 'foreign', corpId: 'different' }, { ...member, id: 15, userid: 'disabled', enable: 0 },
    { ...member, id: 16, userid: 'pending', status: 0 },
  ]);
  const chat = { corpId, owner, memberNum: 9, updateTime: 7, notice: 'private-notice', adminList: 'private-admin' };
  await f.db.insert(workGroupChat).values([
    { name: '咨询群' }, { name: '138-0000-1234', status: 1 }, { name: owner }, { owner: other, name: '售后群', updateTime: 9 },
    { owner: 'pending' }, { owner: 'disabled' }, { owner: 'foreign' }, { owner: 'missing' }, { corpId: 'different' },
    { chatId: '' }, { chatId: 'same' }, { chatId: 'same', owner: other }, { memberNum: -1 }, { status: -1 },
  ].map((patch, i) => ({ ...chat, id: 21 + i, chatId: 'private-chat-' + i, ...patch })));
  before = await snapshot();
}, 30000);
afterEach(async () => {
  expect(await snapshot()).toEqual(before);
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
async function get(query = '', role: string | null = all) {
  const response = await f.request(path + query, role);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const body = await response.json<{ status: number; data: unknown }>();
  if (body.status !== 200) expect(body.data).toBeNull();
  expect(JSON.stringify(body)).not.toMatch(/private|1380000|userid|chat_id|corp_id|notice|SELECT |work_member/i);
  return body;
}
it('resolves the literal selector before template IDs and requires both grants', async () => {
  for (const table of ['work_member', 'work_group_chat', 'work_member_current', 'work_member_identity_alias',
    'work_group_chat_current', 'work_group_chat_member_current', 'work_group_chat_projection_fence', 'system_config'])
    expect(runtimeBusinessPrivilegePlan('admin').tables[table]).toContain('SELECT');
  for (const method of ['HEAD', 'GET']) expect(requiredAdminPermission(method, path)).toBe(history);
  expect((await get('', null)).status).toBe(ApiErrorCode.ERR_LOGIN);
  expect((await get('', 'customer')).status).toBe(ApiErrorCode.ERR_BANNED);
  for (const role of denied) expect((await get('', role)).status).toBe(ApiErrorCode.ERR_AUTH);
  const head = await f.request(path, all, 'HEAD');
  expect(head.headers.get('cache-control')).toContain('no-store');
  expect(await head.text()).toBe('');
  expect((await f.request(path.replace('/adminapi/', '/api/admin/'), all)).status).toBe(404);
});
it('pairs employees and unambiguous chats in the same corporation, before counting and paging', async () => {
  expect((await get()).data).toEqual({ count: 4, owner_count: 2, page: 1, limit: 20, list: [
    { id: 24, owner_id: 12, status: 0, member_num: 9, update_time: 9, name: '售后群' },
    { id: 23, owner_id: 11, status: 0, member_num: 9, update_time: 7, name: '' },
    { id: 22, owner_id: 11, status: 1, member_num: 9, update_time: 7, name: '' },
    { id: 21, owner_id: 11, status: 0, member_num: 9, update_time: 7, name: '咨询群' },
  ], catalog_authority: 'postgresql_imported_history', pii_display: 'masked',
  remote_write_authority: 'not_migrated_requires_idempotent_outbox' });
  expect((await get('?owner_id=11&status=0&page=2&limit=1')).data).toMatchObject({ count: 2, owner_count: 1, list: [{ id: 21 }] });
  expect((await get('?owner_id=13')).data).toMatchObject({ count: 0, owner_count: 0, list: [] });
  for (const id of [14, 15, 16, 99]) expect((await get('?owner_id=' + id)).status).toBe(404);
  for (const query of ['owner_id=01', 'owner_id=11&owner_id=12', 'userid=22', 'corp_id=1', 'page=0', 'limit=101', 'status=256'])
    expect((await get('?' + query)).status).toBe(400);
});
it('refuses two possible corporations and never falls back once either directory has current data', async () => {
  const [admin] = await f.db.select().from(systemAdmin).where(eq(systemAdmin.id, 8100));
  const actor = { id: 8100, authVersion: md5(admin.pwd), expiresAt: Math.floor(Date.now() / 1000) + 3600 };
  for (const source of [{ WECHAT_WORK_GROUP_CHAT_CURRENT_AUTHORITY: 'verified' }, { WECHAT_WORK_MEMBER_CURRENT_AUTHORITY: 'verified' }])
    await expect(ownerChats(f.session.container, actor, source, new URLSearchParams())).rejects.toThrow('历史目录不可用');
  await f.db.insert(systemConfig).values({ id: 3, menuName: 'wechat_work_corpid', value: corpId });
  try { expect((await get()).status).toBe(404); }
  finally { await f.db.delete(systemConfig).where(eq(systemConfig.id, 3)); }
  await f.db.insert(workGroupChatCurrent).values({ corpId, chatId: 'current' });
  try { expect((await get()).status).toBe(404); }
  finally { await f.db.delete(workGroupChatCurrent); }
  await f.db.update(systemRole).set({ rules: view }).where(eq(systemRole.id, 8100));
  try { await expect(ownerChats(f.session.container, actor, {}, new URLSearchParams())).rejects.toThrow(); }
  finally { await f.db.update(systemRole).set({ rules: all }).where(eq(systemRole.id, 8100)); }
  await f.exec('ALTER TABLE work_member RENAME TO absent_member');
  try { expect((await get()).status).toBe(500); }
  finally { await f.exec('ALTER TABLE absent_member RENAME TO work_member'); }
});
