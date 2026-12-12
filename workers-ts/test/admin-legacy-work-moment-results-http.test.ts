import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemConfig, systemMenus, systemRole, workClient, workClientCurrent, workClientProjectionFence,
  workMember, workMemberCurrent, workMemberIdentityAlias, workMoment, workMomentSendResult } from '@/models/schema';
import { readMomentResults } from '@/services/admin/AdminLegacyWorkMomentResultService';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { md5 } from '@/utils/jwt';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { open } = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: open,
}));

const path = '/adminapi/work/moment_list', history = 'work_history.view', view = 'enterprise_wechat.view';
const both = history + ',' + view, managed = history + ',enterprise_wechat.manage', menu = '7101,7102,' + view;
const roles = [both, history, view, managed, menu, 'enterprise_wechat.manage', both + ',config.view', both + ',user.view'];
const corpId = 'private-corp', momentId = 'private-moment', external = '?moment_id=' + momentId;
const uid = ['private-employee1', 'private-employee2', 'private-employee3', 'private-employee4'];
const clients = ['private-client1', 'private-client2'];
const unavailable = { status: 404, data: null, msg: '朋友圈历史明细不可用' };
const tables = [workMember, workMemberCurrent, workMemberIdentityAlias, workClient, workClientCurrent,
  workClientProjectionFence, workMoment, workMomentSendResult, systemConfig];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
let actor: { id: number; authVersion: string; expiresAt: number };

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No Work network'));
  f = await adminLegacyHttp(tables, roles);
  open.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values([
    { id: 7101, authType: 2, apiUrl: path, methods: 'GET' },
    { id: 7102, authType: 2, apiUrl: 'work/moment_list', methods: 'GET' },
  ]);
  await f.db.update(systemAdmin).set({ divisionId: 5 }).where(eq(systemAdmin.id, 8106));
  await f.db.update(systemAdmin).set({ relationId: 3 }).where(eq(systemAdmin.id, 8107));
  const [admin] = await f.db.select().from(systemAdmin).where(eq(systemAdmin.id, 8100));
  actor = { id: admin.id, authVersion: md5(admin.pwd), expiresAt: Math.floor(Date.now() / 1000) + 3600 };
}, 30_000);

beforeEach(async () => {
  open.mockClear(); f.session.close.mockClear();
  await f.exec('TRUNCATE work_member, work_member_current, work_member_identity_alias, work_client, work_client_current, ' +
    'work_client_projection_fence, work_moment, work_moment_send_result, system_config');
  await f.db.insert(systemConfig).values([
    { id: 1, menuName: 'wechat_work_corpid', value: JSON.stringify(corpId) },
    { id: 2, isStore: 1, menuName: 'wechat_work_corpid', value: 'private-store' },
  ]);
  await f.db.insert(workMember).values(uid.map((userid, i) =>
    ({ id: i + 11, userid, corpId, name: 'private-name', email: 'private-mail' })));
  await f.db.insert(workClient).values(clients.map((externalUserid, i) =>
    ({ id: i + 21, externalUserid, corpId, name: 'private-client-name' })));
  await f.db.insert(workMoment).values([
    { id: 7, momentId, userIds: JSON.stringify(uid), jobid: 'private-job', welcomeWords: 'private-media',
      name: 'private-campaign', invalidSenderList: 'private-failures', invalidExternalContactList: 'private-data' },
    { id: 8, momentId: 'private-other', userIds: uid.join(',') },
    { id: 9, momentId: '0', userIds: uid.join(',') },
  ]);
  await f.db.insert(workMomentSendResult).values([
    { id: 31, momentId, userId: uid[0], createTime: 100, status: 1, externalUserid: JSON.stringify(clients) },
    { id: 32, momentId, userId: uid[1], createTime: 100, status: 0, externalUserid: '0' },
    { id: 33, momentId, userId: uid[2], createTime: 110, status: 2, externalUserid: JSON.stringify(clients) },
    { id: 34, momentId: 'private-other', userId: uid[0], createTime: 200, status: 1 },
  ]);
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(open.mock.calls.length);
});
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

async function request(query = '?id=7', role: string | null = both, headers?: Record<string, string>) {
  const response = await f.request(path + query, role, 'GET', undefined, headers);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get('pragma')).toBe('no-cache');
  const body = await response.json();
  expect(JSON.stringify(body)).not.toContain('private-');
  return body;
}

it('requires both explicit history and existing Work visibility, and rejects scoped admins and numeric menu escalation', async () => {
  for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, path)).toBe(history);
  expect(requiredAdminPermission('GET', '/adminapi/work/moment/7')).toBe(view);
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys(menu)).not.toContain(history);
  for (const role of [null, 'customer', history, view, menu, roles[5], roles[6], roles[7]]) {
    const status = role === null ? ApiErrorCode.ERR_LOGIN : ['customer', roles[7]].includes(role) ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
    expect(await request(external, role), role ?? 'missing').toMatchObject({ status, data: null });
  }
  expect(await request(external, managed)).toMatchObject({ status: 200 });
  const head = await f.request(path + external, both, 'HEAD');
  expect(head.headers.get('cache-control')).toBe('private, no-store');
  expect(await head.text()).toBe('');
  expect((await f.request('/api/admin/work/moment_list?id=7', both)).status).toBe(404);
  const unsupported = await f.request(path + external, both, 'POST', '{}');
  expect(unsupported.status).toBe(200);
  expect(await unsupported.json()).toEqual({ status: 501, msg: '接口 ' + path + ' 尚未迁移到 Workers', data: null });
});

it('rechecks real role state and session expiry inside the read path', async () => {
  const read = (a = actor) => readMomentResults(f.session.container, a, new URL('http://unit.invalid' + path + external), {});
  await expect(read({ ...actor, expiresAt: 1 })).rejects.toMatchObject({ code: ApiErrorCode.ERR_EXPIRED });
  try {
    for (const rules of [view, history]) {
      await f.db.update(systemRole).set({ rules }).where(eq(systemRole.id, 8100));
      await expect(read()).rejects.toMatchObject({ code: ApiErrorCode.ERR_AUTH });
    }
  } finally { await f.db.update(systemRole).set({ rules: both }).where(eq(systemRole.id, 8100)); }
});

it('supports the legacy external selector and the local detail selector without echoing external identifiers', async () => {
  const before = await Promise.all(tables.map(t => f.db.select().from(t)));
  const data = {
    count: 3, limit: 20, page: 1, catalog_authority: 'postgresql_imported_history', pii_display: 'masked',
    remote_write_authority: 'not_migrated_requires_idempotent_outbox',
    list: [
      { id: 33, member_id: 13, create_time: 110, status: 2, external_user_count: 0 },
      { id: 32, member_id: 12, create_time: 100, status: 0, external_user_count: 0 },
      { id: 31, member_id: 11, create_time: 100, status: 1, external_user_count: 2 },
    ],
  };
  for (const selector of ['?id=7', external]) {
    const body = await request(selector);
    expect(body).toMatchObject({ status: 200 });
    expect((body as { data: unknown }).data).toEqual(data);
    expect(await request(selector + '&page=2&limit=1')).toMatchObject({ data: { list: [data.list[1]], count: 3, page: 2, limit: 1 } });
    expect(await request(selector + '&page=4&limit=1')).toMatchObject({ data: { list: [], count: 3 } });
  }
  expect(await request('?id=8')).toMatchObject({ data: { list: [{ id: 34, external_user_count: 0 }], count: 1 } });
  expect(await Promise.all(tables.map(t => f.db.select().from(t)))).toEqual(before);
  await f.db.delete(workMomentSendResult).where(eq(workMomentSendResult.momentId, momentId));
  expect(await request()).toMatchObject({ status: 200, data: { count: 0, list: [] } });
});

it('matches modern status-1 detail counts including repeated recipients with one proven identity', async () => {
  await f.db.update(workMomentSendResult).set({ externalUserid: JSON.stringify([...clients, clients[0]]) })
    .where(eq(workMomentSendResult.id, 31));
  const detail = await (await f.request('/adminapi/work/moment/7', view)).json();
  expect(detail).toMatchObject({ status: 200, data: {
    id: 7, info: { userCount: 3, sendUserCount: 1, unSendUserCount: 1, externalUserCount: 3 },
  } });
  expect(JSON.stringify(detail)).not.toContain(momentId);
  expect(await request()).toMatchObject({ status: 200, data: { count: 3, list: [
    { status: 2, external_user_count: 0 }, { status: 0, external_user_count: 0 }, { status: 1, external_user_count: 3 },
  ] } });
});

it('rejects ambiguous encodings, selector collisions and filters with no contract', async () => {
  for (const raw of ['', '?', '?id=07', '?id=2147483648', '?id=-1', '?id=7&id=7', '?id=7&moment_id=A', '?moment_id=A&moment_id=B',
    '?moment_id=0', '?moment_id=', '?moment_id=' + 'a'.repeat(65), '?moment_id=%41', '?moment_id=%2F', '?moment_id=bad%zz',
    '?moment_id=%EF%BF', '?moment_id=a+b', '?moment_id=A&', '?id=7&limit=101', '?id=7&page=0', '?id=7&page=1001',
    '?id=7&corp_id=other', '?id=7&status=1', '?id=7&user_id=1', '?id=7&limit[]=1']) {
    expect(await request(raw), raw).toMatchObject({ status: 400, data: null });
  }
  expect(await request('?id=7', both, { 'content-length': '1' })).toMatchObject({ status: 400, data: null });
});

it('does not distinguish unavailable, missing or duplicate task ownership through either selector', async () => {
  for (const raw of ['?id=9', '?id=100', '?moment_id=unknown']) expect(await request(raw)).toEqual(unavailable);
  await f.db.insert(workMoment).values({ id: 10, momentId, userIds: uid.join(',') });
  for (const raw of ['?id=7', '?id=10', external]) expect(await request(raw)).toEqual(unavailable);
});

it('does not infer tenant from configuration alone or allow an assigned employee outside the requested page to be unverified', async () => {
  for (const userIds of [null, '', '[]', '["11"]', '[11]', '[', JSON.stringify([...uid, uid[0]]), uid.slice(1).join(','),
    uid.join(',') + ',private-unknown', JSON.stringify(Array(1001).fill(uid[0]))]) {
    await f.db.update(workMoment).set({ userIds }).where(eq(workMoment.id, 7));
    expect(await request('?id=7&limit=1')).toEqual(unavailable);
  }
  await f.db.update(workMoment).set({ userIds: uid.join(',') }).where(eq(workMoment.id, 7));
  await f.db.update(workMember).set({ corpId: 'private-foreign' }).where(eq(workMember.id, 14));
  expect(await request('?id=7&limit=1')).toEqual(unavailable);
  await f.db.update(workMember).set({ corpId }).where(eq(workMember.id, 14));
  await f.db.insert(workMomentSendResult).values({ id: 35, momentId, userId: uid[0], status: 1 });
  expect(await request('?id=7&limit=1')).toEqual(unavailable);
});

it('validates the full delivery set before slicing, including malformed, cross-corp, duplicate and deleted recipients', async () => {
  for (const externalUserid of ['null', '1', '{}', '{', '[{}]', '[1]', '["private-missing"]',
    ' '.repeat(65537) + '[]']) {
    await f.db.update(workMomentSendResult).set({ externalUserid }).where(eq(workMomentSendResult.id, 31));
    expect(await request('?id=7&limit=1')).toEqual(unavailable);
  }
  await f.db.update(workMomentSendResult).set({ externalUserid: JSON.stringify(clients) }).where(eq(workMomentSendResult.id, 31));
  await f.db.update(workClient).set({ corpId: 'private-foreign' }).where(eq(workClient.id, 21));
  expect(await request('?id=7&limit=1')).toEqual(unavailable);
  await f.db.update(workClient).set({ corpId, deleteTime: 30 }).where(eq(workClient.id, 21));
  expect(await request('?id=7&limit=1')).toEqual(unavailable);
  await f.db.update(workClient).set({ deleteTime: null }).where(eq(workClient.id, 21));
  await f.db.insert(workClient).values({ id: 25, corpId: 'private-foreign', externalUserid: clients[0] });
  expect(await request('?id=7&limit=1')).toEqual(unavailable);
});

it('requires a single platform corporation and refuses fallback after current data or current authority appears', async () => {
  for (const source of [{ WECHAT_WORK_MEMBER_CURRENT_AUTHORITY: 'verified' }, { WECHAT_WORK_CLIENT_CURRENT_AUTHORITY: ' verified ' }]) {
    await expect(readMomentResults(f.session.container, actor, new URL('http://unit.invalid' + path + external), source))
      .rejects.toMatchObject({ code: 404 });
  }
  await f.db.insert(workMemberIdentityAlias).values({ corpId, userid: uid[0], canonicalUserid: uid[0], lifecycleState: 'UNRESOLVED' });
  expect(await request()).toEqual(unavailable);
  await f.db.delete(workMemberIdentityAlias);
  await f.exec("INSERT INTO work_client_current (id, corp_id, external_userid) VALUES (1, 'private-corp', 'private-client1')");
  expect(await request()).toEqual(unavailable);
  await f.db.delete(workClientCurrent);
  await f.db.update(systemConfig).set({ isStore: 0 }).where(eq(systemConfig.id, 2));
  expect(await request()).toEqual(unavailable);
  await f.db.delete(systemConfig);
  expect(await request()).toEqual(unavailable);
});
