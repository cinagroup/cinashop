import { eq, getTableName } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { runtimeBusinessPrivilegePlan } from '@/migrations/runtimeBusinessPrivilegePlan';
import { legacyCategory, systemAdmin, systemConfig, systemMenus, systemRole, workChannelCode as channel,
  workClient, workClientCurrent, workClientFollow as follow, workClientFollowCurrent, workClientFollowProjectionFence,
  workClientFollowTagCurrent, workClientProjectionFence, workMember, workMemberCurrent, workMemberIdentityAlias } from '@/models/schema';
import { listChannelClients } from '@/services/admin/AdminLegacyWorkChannelClients';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { md5 } from '@/utils/jwt';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { open } = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: open,
}));
const path = '/adminapi/work/channel/code/client';
const grant = 'work_channel_clients.view', history = 'work_history.view', view = 'enterprise_wechat.view';
const required = [grant, history, view], all = required.join(','), manager = [grant, history, 'enterprise_wechat.manage'].join(',');
const denied = required.map(key => required.filter(other => other !== key).join(','));
const oldMenu = history + ',' + view + ',91817', division = all + ',order.view', store = all + ',config.view';
const corpId = 'private-corp', other = 'private-other', state = 'channelCode-31';
const missing = { status: 404, data: null, msg: '无法核对企微渠道客户范围' };
const tables = [legacyCategory, channel, systemConfig, workMember, workMemberCurrent, workMemberIdentityAlias,
  workClient, workClientCurrent, workClientProjectionFence, follow, workClientFollowCurrent,
  workClientFollowProjectionFence, workClientFollowTagCurrent];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
let actor: { id: number; authVersion: string; expiresAt: number };
const labels = ['顾客甲', '13812345678', '顾客丙', '已删除', '退订', '其他'];
const members = '["private-a","private-b","private-a"]';
const main = { id: 31, name: '渠道甲', status: 1, configId: 'private-config', cateId: 9, clientNum: 999,
  userids: members, reserveUserid: 'private-c', welcomeWords: 'private-welcome' };

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No Work network'));
  f = await adminLegacyHttp(tables, [all, division, store, oldMenu, manager, ...denied]);
  open.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 3 }).where(eq(systemAdmin.id, 8101));
  await f.db.update(systemAdmin).set({ relationId: 4 }).where(eq(systemAdmin.id, 8102));
  const [admin] = await f.db.select().from(systemAdmin).where(eq(systemAdmin.id, 8100));
  actor = { id: 8100, authVersion: md5(admin.pwd), expiresAt: Math.floor(Date.now() / 1000) + 3600 };
  await f.db.insert(systemMenus).values({ id: 91817, type: 1, access: 1, authType: 2,
    apiUrl: path.slice('/adminapi/'.length), methods: 'GET', uniqueAuth: grant });
  await f.db.insert(systemConfig).values([{ id: 1, menuName: 'wechat_work_corpid', value: JSON.stringify(corpId) },
    { id: 2, menuName: 'wechat_work_corpid', value: other, isStore: 1 }]);
  await f.db.insert(legacyCategory).values([{ id: 9, group: 4, name: '渠道' }, { id: 10, group: 4, ownerId: 22 }]);
  await f.db.insert(channel).values([main, { ...main, id: 32, type: 1, userids: '', configId: 'private-rotating' },
    { ...main, id: 33, status: 0, configId: 'private-empty', userids: 'private-a, ,private-b,' }]);
  await f.db.insert(workMember).values(['a', 'b', 'c', 'd'].map((suffix, i) => ({
    id: i + 1, userid: 'private-' + suffix, corpId: i === 3 ? other : corpId, status: 1, enable: 1,
  })));
  await f.db.insert(workClient).values(labels.map((name, i) => ({
    id: i + 1, name, type: 1, externalUserid: 'private-person-' + i, corpId: i === 5 ? other : corpId, uid: 3333,
    unionid: 'private-union', remark: 'private-remark', avatar: 'https://example.invalid', deleteTime: i === 3 ? 5 : null,
  })));
  await f.db.insert(follow).values([
    { clientId: 1, userid: 'private-a', createtime: 17, state },
    { clientId: 1, userid: 'private-b', createtime: 20, state },
    { clientId: 2, userid: 'private-a', createtime: 20, state },
    { clientId: 3, userid: 'private-c', createtime: 15, state },
    { clientId: 4, userid: 'private-a', createtime: 31, state },
    { clientId: 5, userid: 'private-a', createtime: 40, state, isDelUser: 1 },
    { clientId: 5, userid: 'private-b', createtime: 50, state: 'channelCode-310' },
    { clientId: 5, userid: 'private-c', createtime: 51, state: 'channelCode-031' },
    { clientId: 3, userid: 'private-a', createtime: 9, state: 'channelCode-32' },
  ].map((row, i) => ({ ...row, id: i + 1, remarkMobiles: 'private-phone', description: 'private-desc' })));
}, 30000);
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(open.mock.calls.length);
});

async function read(query = '?id=31', role: string | null = all, headers?: Record<string, string>) {
  const res = await f.request(path + query, role, 'GET', undefined, headers);
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  const result = await res.json<{ status: number; data: unknown }>();
  expect(JSON.stringify(result)).not.toMatch(/private-|13812345678|3333|https?:|work_client|external_userid|unionid|config_id|corp_id/);
  return result;
}

it('uses the channel directory ID, exact state, independent deletions and one row per local customer', async () => {
  const profile = runtimeBusinessPrivilegePlan('admin').tables;
  for (const table of tables) expect(profile[getTableName(table)], getTableName(table)).toContain('SELECT');
  const snapshot = async () => [await f.db.select().from(channel), await f.db.select().from(workClient), await f.db.select().from(follow)];
  const before = await snapshot();
  const catalog = await (await f.request('/adminapi/work/channel/code?name=渠道甲', all)).json<{data:{list:{id:number}[]}}>();
  expect(catalog.data.list.map(row => row.id)).toContain(31);
  const list = [
    { id: 2, name: '', type: 1, follow_count: 1, createtime: 20 },
    { id: 1, name: '顾客甲', type: 1, follow_count: 2, createtime: 20 },
    { id: 3, name: '顾客丙', type: 1, follow_count: 1, createtime: 15 },
  ];
  expect((await read()).data).toStrictEqual({ channel_id: 31, count: 3, list, page: 1, limit: 20,
    catalog_authority: 'postgresql_imported_history' });
  expect((await read('?channel_id=31&limit=1&page=2', manager)).data).toMatchObject({ count: 3, list: [list[1]] });
  expect((await read('?id=31&limit=1&page=4')).data).toMatchObject({ count: 3, list: [] });
  expect((await read('?id=32')).data).toMatchObject({ count: 1, list: [{ id: 3, createtime: 9 }] });
  expect((await read('?id=33')).data).toMatchObject({ count: 0, list: [] });
  expect(await snapshot()).toEqual(before);
});

it('keeps the literal GET separate from channel detail, numeric menus and other tenant scopes', async () => {
  for (const method of ['GET', 'HEAD', 'POST', 'PUT', 'DELETE'])
    expect(requiredAdminPermission(method, path)).toBe(['GET', 'HEAD'].includes(method) ? grant : null);
  expect(requiredAdminPermission('GET', '/adminapi/work/channel/code/31')).toBe(history);
  for (const role of [null, 'customer', oldMenu, division, store, ...denied]) {
    const status = role === null ? ApiErrorCode.ERR_LOGIN : role === 'customer' || role === store
      ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH;
    expect(await read('?id=31', role), String(role)).toMatchObject({ status, data: null });
  }
  const response = await f.request(path + '?id=31', all, 'HEAD');
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toContain('no-store');
  expect(await response.text()).toBe('');
  expect((await f.request('/api/admin/work/channel/code/client?id=31', all)).status).toBe(404);
});

it('never broadens malformed selectors to the whole directory', async () => {
  for (const query of ['', '?id=0', '?id=031', '?channel_id=2147483648', '?id=%ff', '?id=31&channel_id=31',
    '?id=31&%69d=32', '?id=31&page=0', '?id=31&limit=101', '?id=31&page=102&limit=100', '?id=31&state=a',
    '?id=31&userid=x', '?id=31&corp_id=x', '?config_id=x'])
    expect(await read(query), query).toMatchObject({ status: 400, data: null });
  for (const key of ['content-length', 'x-store-id', 'x-tenant-id', 'x-corp-id', 'x-merchant-id', 'x-supplier-id', 'x-method-override'])
    expect(await read('?id=31', all, { [key]: '1' })).toMatchObject({ status: 400, data: null });
});

it('rejects ambiguous or foreign ownership across the whole channel before exposing a page', async () => {
  expect(await read('?id=999')).toEqual(missing);
  for (const values of [{ cateId: 10 }, { deleteTime: 1 }, { userids: '["private-a",3]' }, { userids: '42' },
    { userids: 'private-a,private-d' }, { reserveUserid: 'private-d' }, { configId: '' }, { configId: 'private-empty' }]) {
    await f.db.update(channel).set(values).where(eq(channel.id, 31));
    try { expect(await read(), JSON.stringify(values)).toEqual(missing); }
    finally { await f.db.update(channel).set({ ...main, deleteTime: null }).where(eq(channel.id, 31)); }
  }
  await f.db.insert(workMember).values({ id: 99, userid: 'private-b', corpId: other });
  try { expect(await read()).toEqual(missing); } finally { await f.db.delete(workMember).where(eq(workMember.id, 99)); }
  for (const values of [{ clientId: 6, userid: 'private-a' }, { clientId: 3, userid: 'private-d' },
    { clientId: 7, userid: 'private-a' }, { clientId: 3, userid: 'private-missing' }]) {
    await f.db.insert(follow).values({ id: 70, state, createtime: 1, ...values });
    try { expect(await read('?id=31&limit=1')).toEqual(missing); }
    finally { await f.db.delete(follow).where(eq(follow.id, 70)); }
  }
});

it('revalidates all three grants and refuses a switched or ambiguous catalog in the same snapshot', async () => {
  const run = (source = {}) => listChannelClients(f.session.container, actor, source, new URLSearchParams('id=31'));
  for (const rules of denied) {
    await f.db.update(systemRole).set({ rules }).where(eq(systemRole.id, 8100));
    try { await expect(run()).rejects.toMatchObject({ code: ApiErrorCode.ERR_AUTH }); }
    finally { await f.db.update(systemRole).set({ rules: all }).where(eq(systemRole.id, 8100)); }
  }
  for (const source of [{ WECHAT_WORK_MEMBER_CURRENT_AUTHORITY: 'verified' }, { WECHAT_WORK_CLIENT_CURRENT_AUTHORITY: ' verified ' }])
    await expect(run(source)).rejects.toMatchObject({ code: 404 });
  await f.db.insert(workClientFollowProjectionFence).values({ corpId, userid: 'private-a', clientId: 1, lastEventId: 9,
    lastEventKey: 'private-key', lastEventSubjectKeyHash: 'private-hash', lastEventTime: 9, lastSequenceRank: 1 });
  try { expect((await read()).status).toBe(404); } finally { await f.db.delete(workClientFollowProjectionFence); }
  await f.db.update(systemConfig).set({ isStore: 0 }).where(eq(systemConfig.id, 2));
  try { expect((await read()).status).toBe(404); }
  finally { await f.db.update(systemConfig).set({ isStore: 1 }).where(eq(systemConfig.id, 2)); }
});
