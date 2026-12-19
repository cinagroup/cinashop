import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { systemAdmin, systemConfig, systemMenus, systemRole, workMember, workMemberCurrent, workMemberIdentityAlias,
  workGroupChat, workGroupChatCurrent, workGroupChatMemberCurrent, workGroupChatProjectionFence,
  workGroupTemplate, workGroupMsgRelation, workGroupMsgTask, workGroupMsgSendResult,
  workClient, workClientCurrent, workClientFollowCurrent, workClientFollowProjectionFence, workClientFollowTagCurrent,
  workClientProjectionFence } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const base = '/adminapi/work/group_template';
const members = base + '/memberList/1', clients = base + '/clientList/1';
const owners = base + '_chat/groupChatOwnerList/2', chats = base + '_chat/groupChatList/2';
const history = 'work_history.view', view = 'enterprise_wechat.view', all = history + ',' + view;
const denied = [history, view, 'enterprise_wechat.manage', view + ',91651', all + ',config.view'];
const corpId = 'private-corp', userid = 'private-user', externalUserid = 'private-client', chatId = 'private-chat';
const msgId = 'private-msg', second = 'private-2';
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const snapshot = async () => [await f.db.select().from(workGroupMsgRelation).orderBy(workGroupMsgRelation.templateId),
  await f.db.select().from(workGroupMsgTask).orderBy(workGroupMsgTask.id),
  await f.db.select().from(workGroupMsgSendResult).orderBy(workGroupMsgSendResult.id)];
let before: Awaited<ReturnType<typeof snapshot>>;
beforeAll(async () => {
  vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('No providers'));
  f = await adminLegacyHttp([systemConfig, workMember, workGroupChat, workMemberCurrent, workMemberIdentityAlias,
    workGroupChatCurrent, workGroupChatProjectionFence, workGroupChatMemberCurrent, workClient, workClientCurrent,
    workClientFollowCurrent, workClientFollowProjectionFence, workClientFollowTagCurrent, workClientProjectionFence,
    workGroupTemplate, workGroupMsgRelation, workGroupMsgTask, workGroupMsgSendResult], [all,...denied]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 17 }).where(eq(systemAdmin.id, 8105));
  await f.db.insert(systemMenus).values({ id: 91651, authType: 2, access: 1, type: 1, apiUrl: clients, methods: 'GET', uniqueAuth: history });
  await f.db.insert(systemConfig).values({ id: 1, menuName: 'wechat_work_corpid', value: JSON.stringify(corpId) });
  await f.db.insert(workMember).values({ id: 11, corpId, userid });
  await f.db.insert(workGroupChat).values({ id: 21, corpId, owner: userid, chatId });
  await f.db.insert(workClient).values({ id: 31, corpId, externalUserid });
  await f.db.insert(workGroupTemplate).values([{ id: 1 }, { id: 2, type: 1 }, { id: 3 }]);
  const pair = { templateId: 1, msgId };
  await f.db.insert(workGroupMsgRelation).values([pair, pair, { templateId: 2, msgId: second }]);
  await f.db.insert(workGroupMsgTask).values([{ id: 41, userid, msgId }, { id: 42, userid, msgId, status: 2, sendTime: 17 },
    { id: 43, userid, msgId: second, status: 1 }]);
  await f.db.insert(workGroupMsgSendResult).values([{ id: 51, msgId, userid, externalUserid, status: 1, sendTime: 18 },
    { id: 52, msgId, userid, externalUserid, status: 3, sendTime: 18 }, { id: 53, msgId: second, userid, chatId, status: 2 }]);
  before = await snapshot();
}, 30000);
afterEach(async () => {
  expect(await snapshot()).toEqual(before);
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
async function read(path: string, role: string | null = all) {
  const response = await f.request(path, role);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const body = await response.json<{ status: number; data: unknown }>();
  if (body.status !== 200) expect(body.data).toBeNull();
  expect(JSON.stringify(body)).not.toMatch(/private|userid|chat_id|corp_id|msg_id|SELECT |work_member/i);
  return body;
}
it('requires both grants and a platform session for each protected historical read', async () => {
  for (const path of [members, clients, owners, chats]) {
    for (const method of ['HEAD','GET']) expect(requiredAdminPermission(method,path)).toBe(history);
    expect((await read(path,null)).status).toBe(ApiErrorCode.ERR_LOGIN);
    expect((await read(path,'customer')).status).toBe(ApiErrorCode.ERR_BANNED);
    for (const role of denied) expect((await read(path,role)).status).toBe(ApiErrorCode.ERR_AUTH);
    const head = await f.request(path,all,'HEAD');
    expect(head.headers.get('cache-control')).toContain('no-store');
    expect(await head.text()).toBe('');
    expect((await f.request(path.replace('/adminapi/', '/api/admin/'), all)).status).toBe(404);
  }
  await f.db.update(systemRole).set({ rules: view }).where(eq(systemRole.id,8100));
  try { expect((await read(clients)).status).toBe(ApiErrorCode.ERR_AUTH); }
  finally { await f.db.update(systemRole).set({ rules: all }).where(eq(systemRole.id,8100)); }
});
it('preserves task attempts and recipient results exactly once per primary key', async () => {
  expect((await read(members)).data).toMatchObject({ count: 2, list: [
    { id: 42, member_id: 11, status: 2, send_time: 17 }, { id: 41, status: 0 }] });
  expect((await read(members+'?status=0')).data).toMatchObject({ count: 1, list: [{ id: 41 }] });
  expect((await read(clients+'?limit=1')).data).toEqual({ count: 2, page: 1, limit: 1,
    catalog_authority: 'postgresql_imported_history', remote_write_authority: 'not_migrated_requires_idempotent_outbox',
    list: [{ id: 52, member_id: 11, client_id: 31, status: 3, send_time: 18, create_time: 0, update_time: 0 }] });
  expect((await read(clients+'?limit=1&page=2')).data).toMatchObject({ count: 2, list: [{ id: 51 }] });
  expect((await read(clients+'?page=2')).data).toMatchObject({ count: 2, list: [] });
  expect((await read(owners)).data).toMatchObject({ count: 1, list: [{ id: 43, member_id: 11, status: 1 }] });
  expect((await read(chats)).data).toMatchObject({ count: 1, list: [{ id: 53, group_id: 21, member_id: 11, status: 2 }] });
});
it('distinguishes unknown scope from an authenticated empty result and bounds inputs', async () => {
  for (const path of [members.slice(0,-1)+'2', clients.slice(0,-1)+'3', chats.slice(0,-1)+'1', owners+'0'])
    expect((await read(path)).status).toBe(404);
  expect((await read(chats+'?status=0')).data).toMatchObject({ count: 0, list: [] });
  for (const query of ['page=0','limit=101','status=256','page=102&limit=100','status=0&status=1','msg_id=1','status=01'])
    expect((await read(clients+'?'+query)).status).toBe(400);
});
it('refuses ambiguous or foreign keys, switched projections and mixed templates before paging', async () => {
  for (const [insert, restore, path] of [
    ["insert into work_member(id,corp_id,userid) values(12,'other','private-user')", 'delete from work_member where id=12', members],
    ["insert into work_client(id,corp_id,external_userid) values(32,'other','private-client')", 'delete from work_client where id=32', clients],
    ["update work_client set delete_time=1", 'update work_client set delete_time=null', members],
    ["update work_group_chat set owner='other'", "update work_group_chat set owner='private-user'", owners],
    ["update work_group_chat set corp_id='other'", "update work_group_chat set corp_id='private-corp'", chats],
    ["insert into work_group_msg_relation values(3,'private-msg')", 'delete from work_group_msg_relation where template_id=3', clients],
    ["insert into work_group_msg_relation values(1,'')", "delete from work_group_msg_relation where msg_id=''", members],
    ["update work_group_msg_send_result set userid='other' where id=51", "update work_group_msg_send_result set userid='private-user' where id=51", clients],
    ["update work_group_msg_send_result set chat_id='x' where id=51", "update work_group_msg_send_result set chat_id='' where id=51", clients],
    ["insert into work_group_chat_current(id,corp_id,chat_id) values(1,'a','b')", 'delete from work_group_chat_current', chats],
    ["insert into system_config(id,menu_name,value) values(2,'wechat_work_corpid','other')", 'delete from system_config where id=2', clients],
  ]) {
    await f.exec(insert);
    try { expect((await read(path+'?status=3&limit=1')).status,insert).toBe(404); }
    finally { await f.exec(restore); }
  }
});
it('never reports empty history in place of a missing task or mapping grant', async () => {
  await f.exec('CREATE ROLE delivery_scope NOINHERIT');
  await f.exec(`GRANT SELECT ON system_admin, system_role, system_menus, system_config, work_group_chat, work_member,
    work_member_current, work_member_identity_alias, work_group_chat_current, work_group_chat_projection_fence,
    work_group_chat_member_current, work_group_template, work_group_msg_send_result TO delivery_scope`);
  async function scopedRead() {
    await f.exec('SET ROLE delivery_scope');
    try { return await read(chats); }
    finally { await f.exec('RESET ROLE'); }
  }
  expect((await scopedRead()).status).toBe(503);
  await f.exec('GRANT SELECT ON work_group_msg_task TO delivery_scope');
  expect((await scopedRead()).status).toBe(503);
  await f.exec('GRANT SELECT ON work_group_msg_relation TO delivery_scope');
  expect((await scopedRead()).data).toMatchObject({ count: 1, list: [{ id: 53 }] });
  await f.exec('REVOKE SELECT ON work_group_msg_task FROM delivery_scope');
  expect((await scopedRead()).status).toBe(503);
});
