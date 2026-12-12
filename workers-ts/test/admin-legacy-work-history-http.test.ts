import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { legacyCategory as category, systemAdmin, systemMenus, systemRole,
  workChannelCode as channel, workGroupChatAuth as group } from '@/models/schema';
import { runtimeBusinessPrivilegePlan } from '@/migrations/runtimeBusinessPrivilegePlan';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { createToken } from '@/utils/jwt';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const code = '/adminapi/work/channel/code/', chat = '/adminapi/work/group_chat_auth/';
const routes = [code, chat];
const action = 'work_history.view', view = 'enterprise_wechat.view', manage = 'enterprise_wechat.manage';
const grant = view + ',' + action, manager = manage + ',' + action;
const bound = grant + ',config.view', foreign = grant + ',order.view';
const roles = [grant, manager, bound, action, view, manage, 'wechat_content.manage', view + ',7321,7322', 'work_channel_category.manage,' + view, foreign];
const key = crypto.randomUUID();
const metadata = { catalog_authority: 'postgresql_imported_history', remote_write_authority: 'not_migrated_requires_idempotent_outbox',
  pii_display: 'masked' };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const snapshot = async () => [await f.db.select().from(category).orderBy(category.id),
  await f.db.select().from(channel).orderBy(channel.id), await f.db.select().from(group).orderBy(group.id)];
let before: Awaited<ReturnType<typeof snapshot>>;

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external services'));
  // Neither the roster, per-member limits nor any live corp/credential table
  // exists in this isolated backend.
  f = await adminLegacyHttp([category, channel, group], roles, key);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 18 }).where(eq(systemAdmin.id, 8102));
  await f.db.update(systemAdmin).set({ relationId: 18 }).where(eq(systemAdmin.id, 8109));
  await f.db.insert(systemMenus).values(routes.map((path, n) => ({ id: 7321 + n, type: 1, access: 1, authType: 2,
    apiUrl: path.slice('/adminapi/'.length) + '<id>', methods: 'GET', uniqueAuth: action })));
  await f.db.insert(category).values([
    { id: 11, group: 4, name: '平台咨询', other: 'PRIVATE-category-data' },
    { id: 12, group: 3, name: 'PRIVATE-wrong-group' }, { id: 13, group: 4, type: 1, name: 'PRIVATE-store' },
    { id: 14, group: 4, ownerId: 31, name: 'PRIVATE-owner' }, { id: 15, group: 4, relationId: 51, name: 'PRIVATE-relation' },
  ]);
  const imported = { createTime: 111, updateTime: 222, configId: 'PRIVATE-config' };
  const source = { ...imported, name: '售前渠道', type: 2, status: 1, cateId: 11, skipVerify: 1, addUpperLimit: 1,
    welcomeType: 2, clientNum: 18, welcomeWords: 'PRIVATE-welcome', qrcodeUrl: 'https://example.invalid/PRIVATE-channel',
    userids: '["PRIVATE-actor","PRIVATE-actor","PRIVATE-second"]', reserveUserid: 'PRIVATE-reserve', labelId: 'PRIVATE-label' };
  await f.db.insert(channel).values([
    { ...source, id: 1 }, { ...source, id: 2, deleteTime: 0 }, { ...source, id: 3, deleteTime: 100 },
    ...[0, 12, 13, 14, 15, 99].map((cateId, index) => ({ ...source, id: index + 4, cateId })),
    { ...source, id: 10, name: 'https://example.invalid/PRIVATE-name', status: 0,
      userids: 'PRIVATE-a, ,PRIVATE-b,', reserveUserid: ' ', welcomeWords: '', labelId: '' },
    { ...source, id: 11, userids: '[{"userid":"PRIVATE-id"}]' },
    { ...source, id: 12, userids: '{"userid":"PRIVATE-id"}' },
    { ...source, id: 13, userids: '[1,1,"PRIVATE-id"]' },
  ]);
  const selection = { ...imported, name: '自动邀请', authGroupChat: 1, groupName: '咨询群', groupNum: 12,
    chatId: 'PRIVATE-chat-group', label: 'PRIVATE-label', qrCode: 'https://example.invalid/PRIVATE-group' };
  await f.db.insert(group).values([
    { ...selection, id: 1 }, { ...selection, id: 2, deleteTime: 0 }, { ...selection, id: 3, deleteTime: 100 },
    { ...selection, id: 4, name: 'PRIVATE://credential', groupName: '13800009999', chatId: ' ', label: '', authGroupChat: 0 },
    { ...selection, id: 5, name: 'ＰＲＩＶＡＴＥ ticket', groupName: '138 0000-9999' },
  ]);
  before = await snapshot();
}, 30000);
beforeEach(() => { session.mockClear(); f.session.close.mockClear(); });
afterEach(async () => {
  expect(await snapshot()).toEqual(before);
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

async function get(base: string, id = '1', role: string | null = grant, headers?: Record<string, string>) {
  const response = await f.request(base + id, role, 'GET', undefined, headers);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const result = await response.json<{ status: number; data: Record<string, unknown> | null }>();
  if (result.status !== 200) expect(result.data).toBeNull();
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|https?:|13800009999|"(?:id|userid|userids|chat_id|config_id|qrcode_url|qr_code|welcome_words|label|corp_id|cate_id)"|SELECT |work_channel_code/);
  return result;
}

it('limits reads to platform administrators with both explicit history and directory access', async () => {
  const supplier = await createToken(8100, 'supplier', 'synthetic', key);
  for (const route of routes) {
    for (const method of ['HEAD', 'GET']) for (const suffix of ['1', ':id'])
      expect(requiredAdminPermission(method, route + suffix)).toBe(action);
    for (const role of [null, 'customer', ...roles.slice(2)]) {
      const { status } = await get(route, '1', role);
      if (role === foreign) expect(status).toBe(ApiErrorCode.ERR_BANNED);
      else expect(status, String(role)).toBe(role === null ? ApiErrorCode.ERR_LOGIN :
        role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH);
    }
    expect((await get(route, '1', null, { authorization: 'Bearer ' + supplier.token })).status).toBe(ApiErrorCode.ERR_BANNED);
    expect((await get(route, '1', manager)).status).toBe(200);
    const head = await f.request(route + '1', grant, 'HEAD');
    expect(head.headers.get('cache-control')).toBe('private, no-store');
    expect(await head.text()).toBe('');
    expect((await f.request(route.replace('/adminapi/', '/api/admin/') + '1', grant)).status).toBe(404);
  }
});

it('reads the permitted channel header and category only, counting the historical assignment entries', async () => {
  const profile = runtimeBusinessPrivilegePlan('admin').tables;
  for (const table of ['work_channel_code', 'work_group_chat_auth', 'category']) expect(profile[table]).toContain('SELECT');
  expect((await get(code)).data).toEqual({ ...metadata, name: '售前渠道', category_name: '平台咨询', type: 2,
    status: 1, assigned_member_count: 3, has_reserve_member: true, skip_verify: 1, add_upper_limit: 1,
    welcome_type: 2, welcome_configured: true, labels_configured: true, client_num: 18, create_time: 111, update_time: 222 });
  expect((await get(code, '10')).data).toMatchObject({ status: 0, name: '', assigned_member_count: 2,
    has_reserve_member: false, welcome_configured: false, labels_configured: false });
  for (const id of ['11', '12']) expect((await get(code, id)).data).toMatchObject({ assigned_member_count: null });
  expect((await get(code, '13')).data).toMatchObject({ assigned_member_count: 3 });
  for (const id of [4, 5, 6, 7, 8, 9]) expect((await get(code, String(id))).status).toBe(404);
});

it('reports automatic group settings without joining chat identities or including QR codes', async () => {
  expect((await get(chat)).data).toEqual({ ...metadata, name: '自动邀请', auth_group_chat: 1, group_name: '咨询群',
    group_num: 12, chat_selection_configured: true, labels_configured: true, create_time: 111, update_time: 222 });
  expect((await get(chat, '4')).data).toMatchObject({ name: '', group_name: '', chat_selection_configured: false,
    labels_configured: false, auth_group_chat: 0 });
  expect((await get(chat, '5')).data).toMatchObject({ name: '', group_name: '' });
  for (const method of ['PUT', 'DELETE']) {
    const original = await f.request(chat + '1', manager, method);
    expect(await original.json()).toMatchObject({ status: 501, data: {
      catalog_authority: metadata.catalog_authority, remote_write_authority: 'disabled',
      runtime_status: metadata.remote_write_authority,
    } });
  }
});

it('refuses malformed, deleted, foreign and body-bearing detail requests', async () => {
  for (const route of routes) {
    for (const id of ['0', '-1', '01', '2147483648', '%31', '1?corp_id=12', '1?id=1&id=1', '1?x=%ff'])
      expect((await get(route, id)).status, route + id).toBe(400);
    expect((await get(route, '1', grant, { 'content-length': '1' })).status).toBe(400);
    for (const id of ['2', '3', '999']) expect((await get(route, id)).status).toBe(404);
  }
});

it('rechecks each grant in the database snapshot and hides missing-source errors', async () => {
  for (const route of routes) for (const rules of [action, view]) {
    const db = f.session.container.db, run = db.transaction.bind(db);
    const gate = vi.spyOn(db, 'transaction').mockImplementationOnce(async callback => {
      await f.db.update(systemRole).set({ rules }).where(eq(systemRole.id, 8100));
      return run(callback);
    });
    try { expect((await get(route)).status).toBe(ApiErrorCode.ERR_AUTH); }
    finally { gate.mockRestore(); await f.db.update(systemRole).set({ rules: grant }).where(eq(systemRole.id, 8100)); }
  }
  await f.exec('ALTER TABLE work_channel_code RENAME TO missing_channels');
  try { expect((await get(code)).status).toBe(500); }
  finally { await f.exec('ALTER TABLE missing_channels RENAME TO work_channel_code'); }
});
