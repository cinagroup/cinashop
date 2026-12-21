import { eq, getTableName } from 'drizzle-orm';
import { runtimeBusinessPrivilegePlan } from '@/migrations/runtimeBusinessPrivilegePlan';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { systemAdmin, systemConfig, systemMenus, systemRole, workClient, workClientCurrent, workClientFollow,
  workClientFollowCurrent, workClientFollowProjectionFence, workClientFollowTagCurrent, workClientProjectionFence,
  workMember, workMemberCurrent, workMemberIdentityAlias } from '@/models/schema';
import { countWorkClients } from '@/services/admin/AdminLegacyWorkClientCount';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { md5 } from '@/utils/jwt';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { open } = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: open,
}));

const path = '/adminapi/work/client/count', history = 'work_history.view', view = 'enterprise_wechat.view';
const both = history + ',' + view, managed = history + ',enterprise_wechat.manage', menu = '91675,' + view;
const division = both + ',user.view', foreign = both + ',config.view';
const corpId = 'private-corp', other = 'private-other';
const unavailable = { status: 404, data: null, msg: '无法核对企微成员和客户范围' };
const tables = [systemConfig, workMember, workMemberCurrent, workMemberIdentityAlias, workClient, workClientCurrent,
  workClientProjectionFence, workClientFollow, workClientFollowCurrent, workClientFollowProjectionFence, workClientFollowTagCurrent];
const selection = { member_ids: [11, 12] };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
let actor: { id: number; authVersion: string; expiresAt: number };

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No Work network'));
  f = await adminLegacyHttp(tables, [both, division, foreign, history, view, managed, menu, 'enterprise_wechat.manage']);
  open.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values({ id: 91675, authType: 2, access: 1, type: 1, apiUrl: path, methods: 'POST', uniqueAuth: history });
  await f.db.update(systemAdmin).set({ divisionId: 2 }).where(eq(systemAdmin.id, 8101));
  await f.db.update(systemAdmin).set({ relationId: 3 }).where(eq(systemAdmin.id, 8102));
  const [admin] = await f.db.select().from(systemAdmin).where(eq(systemAdmin.id, 8100));
  actor = { id: admin.id, authVersion: md5(admin.pwd), expiresAt: Math.floor(Date.now() / 1000) + 3600 };
  await f.db.insert(systemConfig).values([
    { id: 1, menuName: 'wechat_work_corpid', value: JSON.stringify(corpId) },
    { id: 2, menuName: 'wechat_work_corpid', isStore: 1, value: other },
  ]);
  await f.db.insert(workMember).values([11, 12, 13, 14, 15, 16].map(id => ({
    id, userid: 'private-agent-' + id, name: '员工' + id, corpId: id === 15 ? other : corpId,
    status: id === 13 ? 4 : 1, enable: id === 14 ? 0 : 1,
  })));
  await f.db.insert(workClient).values([21, 22, 23, 24, 25, 26, 27].map(id => ({
    id, corpId: id === 25 ? other : corpId, externalUserid: 'private-person-' + id,
    deleteTime: id === 24 ? 5 : null, uid: 123, name: 'private-name',
  })));
  const pairs = [[11, 21], [12, 21], [11, 22], [12, 23], [11, 24], [12, 25], [12, 26], [15, 27]];
  await f.db.insert(workClientFollow).values(pairs.map(([id, clientId], i) => ({
    id: i + 1, clientId, userid: 'private-agent-' + id, isDelUser: clientId === 26 ? 1 : 0,
  })));
}, 30_000);
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(open.mock.calls.length);
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });

async function request(role: string | null = both, body: unknown = selection, query = '', headers?: Record<string, string>) {
  const response = await f.request(path + query, role, 'POST', typeof body === 'string' ? body : JSON.stringify(body), headers);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const data = await response.json();
  expect(JSON.stringify(data)).not.toContain('private-');
  return data;
}

it('uses only the two live Work read grants and denies numeric menus and non-platform scopes', async () => {
  const permissions = runtimeBusinessPrivilegePlan('admin').tables;
  for (const table of tables) expect(permissions[getTableName(table)], getTableName(table)).toContain('SELECT');
  expect(requiredAdminPermission('POST', path)).toBe(history);
  for (const method of ['GET', 'HEAD', 'PUT', 'DELETE', 'PATCH']) expect(requiredAdminPermission(method, path)).toBeNull();
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys(menu)).not.toContain(history);
  for (const role of [null, 'customer', history, view, menu, 'enterprise_wechat.manage', division, foreign]) {
    const status = role === null ? ApiErrorCode.ERR_LOGIN : role === 'customer' || role === foreign ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
    expect(await request(role), role ?? 'anonymous').toMatchObject({ status, data: null });
  }
  expect(await request(managed)).toMatchObject({ status: 200, data: { count: 3 } });
  expect((await f.request('/api/admin/work/client/count', both, 'POST', JSON.stringify(selection))).status).toBe(404);
  for (const [url, method] of [['/adminapi/work/client/batchLabel', 'POST'], ['/adminapi/work/client/synch', 'GET']]) {
    expect(await (await f.request(url, managed, method)).json()).toMatchObject({ status: 501 });
  }
});

it('accepts directory IDs, counts distinct clients across employees and does not mutate the directory', async () => {
  const snapshot = () => Promise.all(tables.map(t => f.db.select().from(t)));
  const before = await snapshot();
  const members = await (await f.request('/adminapi/work/member', view)).json() as { data: { list: { name: string; id: number }[] } };
  const ids = members.data.list.filter(m => ['员工11', '员工12'].includes(m.name)).map(m => m.id);
  expect(ids.sort()).toEqual([11, 12]);
  expect(await request(both, { member_ids: ids })).toMatchObject({ status: 200 });
  expect((await request() as { data: unknown }).data).toEqual({ count: 3, member_count: 2, catalog_authority: 'postgresql_imported_history' });
  for (const id of ['11', 12, 16]) {
    expect(await request(both, { member_ids: [id] })).toMatchObject({ status: 200, data: { count: id === 16 ? 0 : 2, member_count: 1 } });
  }
  expect(await snapshot()).toEqual(before);
});

it('rejects an entire mixed scope, even if one member is valid', async () => {
  for (const id of [13, 14, 15, 99]) expect(await request(both, { member_ids: [11, id] })).toEqual(unavailable);
});

it('will not silently drop filters, accept duplicate keys or default to all clients', async () => {
  for (const body of [{}, null, [], '{"member_ids":[11],"member_ids":[12]}', { ...selection, tags: [] },
    { ...selection, corp_id: other }, { ...selection, time: 'today' }, { ...selection, padding: ' '.repeat(4096) },
    ...[[], [0], [1.2], [-1], ['011'], [true], [11, '11'], ['2147483648'], '11', Array.from({ length: 101 }, (_, i) => i + 1)]
      .map(member_ids => ({ member_ids }))]) {
    expect(await request(both, body)).toMatchObject({ status: 400, data: null });
  }
  expect(await request(both, selection, '?member_ids=1')).toMatchObject({ status: 400 });
  const rejectedHeaders: Record<string, string>[] = [{ 'x-corp-id': other }, { 'x-store-id': '7' }, { 'content-type': 'text/plain' }];
  for (const headers of rejectedHeaders) {
    expect(await request(both, selection, '', headers)).toMatchObject({ status: 400 });
  }
});

it('checks expiry, revoked grants and authority changes in the read snapshot', async () => {
  const read = (a = actor) => countWorkClients(f.session.container, a, {}, selection);
  await expect(read({ ...actor, expiresAt: 1 })).rejects.toMatchObject({ code: ApiErrorCode.ERR_EXPIRED });
  try {
    for (const rules of [view, history]) {
      await f.db.update(systemRole).set({ rules }).where(eq(systemRole.id, 8100));
      await expect(read()).rejects.toMatchObject({ code: ApiErrorCode.ERR_AUTH });
    }
  } finally { await f.db.update(systemRole).set({ rules: both }).where(eq(systemRole.id, 8100)); }
  for (const source of [{ WECHAT_WORK_MEMBER_CURRENT_AUTHORITY: 'verified' }, { WECHAT_WORK_CLIENT_CURRENT_AUTHORITY: ' verified ' }]) {
    await expect(countWorkClients(f.session.container, actor, source, selection)).rejects.toMatchObject({ code: 404 });
  }
  await f.db.insert(workClientFollowProjectionFence).values({ corpId, userid: 'private-agent-11', clientId: 21, lastEventId: 7,
    lastEventKey: 'private-key', lastEventSubjectKeyHash: 'private-hash', lastEventTime: 7, lastSequenceRank: 1 });
  try { expect(await request()).toEqual(unavailable); } finally { await f.db.delete(workClientFollowProjectionFence); }
  await f.db.update(systemConfig).set({ isStore: 0 }).where(eq(systemConfig.id, 2));
  try { expect(await request()).toEqual(unavailable); } finally {
    await f.db.update(systemConfig).set({ isStore: 1 }).where(eq(systemConfig.id, 2));
  }
});
