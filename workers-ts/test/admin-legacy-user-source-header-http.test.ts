import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { systemMenus, systemRole, user, userLabelRelation, wechatUser } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { USER_SOURCE_TABS, applyUserFilters, emptyUserFilters } from '../../view/admin-ts/src/utils/userDirectoryFilters';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { open } = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: open,
}));
const directory = '/adminapi/user/user', header = directory + '/type_header';
const view = 'user.view', manage = 'user.manage', other = 'order.view,distribution.manage', numeric = '1900050120';
const tabs = [['', '全部'], ['wechat', '微信公众号'], ['routine', '微信小程序'], ['h5', 'H5'], ['pc', 'PC'], ['app', 'APP']];
const expected = (counts: number[]) => ({ list: tabs.map(([type, name], index) => ({ type, name, count: counts[index] })) });
const start = Date.parse('2026-02-01T00:00:00+08:00') / 1000;
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const rows = () => f.db.select().from(user).orderBy(user.uid);
let original: Awaited<ReturnType<typeof rows>>;

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external requests'));
  f = await adminLegacyHttp([user, userLabelRelation, wechatUser], [view, manage, other, numeric]);
  open.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values({ id: Number(numeric), authType: 2, apiUrl: header, methods: 'GET' });
  const contact = { phone: '13800000001', nickname: 'PRIVATE-%', account: 'PRIVATE', pwd: 'PRIVATE-credential' };
  await f.db.insert(user).values([
    { uid: 1, userType: 'wechat', ...contact, payCount: 3, isMoneyLevel: 1, lastTime: start + 1, addTime: start },
    { uid: 2, userType: 'routine', payCount: 4, isMoneyLevel: 1, lastTime: start, addTime: start + 1 },
    { uid: 3, userType: 'h5', status: 0, lastTime: start + 86400, addTime: start + 86400 },
    { uid: 4, userType: 'pc', provincials: '苏州', lastTime: start + 86401 },
    { uid: 5, userType: 'app', lastTime: start - 1 },
    { uid: 6, userType: 'wechat', groupId: 1 },
    { uid: 7, userType: 'imported-other' }, { uid: 8, userType: '' },
    { uid: 9, userType: 'wechat', isDel: 1 }, { uid: 10, userType: 'app', deleteTime: new Date() },
  ]);
  await f.db.insert(wechatUser).values([{ uid: 1, openid: 'PRIVATE-1', country: 'China' },
    { uid: 1, openid: 'PRIVATE-2', country: '中国' }]);
  await f.db.insert(userLabelRelation).values([
    { uid: 1, labelId: 41 }, { uid: 1, labelId: 42 }, { uid: 2, labelId: 42 },
    { uid: 3, labelId: 42, type: 1 }, { uid: 4, labelId: 41, relationId: 1 },
  ]);
  original = await rows();
}, 30000);
afterAll(async () => {
  try {
    expect(await rows()).toEqual(original);
    expect(fetch).not.toHaveBeenCalled();
    expect(f.session.close).toHaveBeenCalledTimes(open.mock.calls.length);
  } finally { vi.restoreAllMocks(); await f?.close(); }
});
async function read(query = '', role: string | null = view) {
  const response = await f.request(header + query, role);
  expect(response.headers.get('cache-control')).toContain('private, no-store');
  const body = await response.json<{ status: number; data: unknown }>();
  expect(JSON.stringify(body)).not.toMatch(/PRIVATE|13800000001|imported-other/);
  return body;
}
it('uses the existing user directory authority and keeps the static header separate from user detail', async () => {
  for (const verb of ['GET', 'HEAD']) expect(requiredAdminPermission(verb, header)).toBe(view);
  expect(requiredAdminPermission('PUT', header)).toBeNull();
  for (const role of [null, 'customer', other])
    expect(await read('', role)).toMatchObject({ status: role === null ? ApiErrorCode.ERR_LOGIN :
      role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH, data: null });
  expect(open).not.toHaveBeenCalled();
  expect(new Set(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys(numeric))).toEqual(new Set([view]));
  for (const role of [view, manage, numeric]) {
    expect((await read('?user_type=pc&limit=1&page=5', role)).data).toEqual(expected([8, 2, 1, 1, 1, 1]));
    expect(await (await f.request(header, role, 'HEAD')).text()).toBe('');
  }
  expect((await f.request(header.replace('/adminapi/', '/api/admin/'), view)).status).toBe(404);
});
it('accepts filters serialized by the Admin directory and preserves its exact source choices', async () => {
  expect(USER_SOURCE_TABS.map(({ value, label }) => [value, label])).toEqual(tabs);
  const applied = applyUserFilters({ ...emptyUserFilters(), label_ids: [41, 42], isMember: '1', pay_count: '2' });
  const filters = new URLSearchParams();
  for (const [key, value] of Object.entries(applied)) filters.set(key, String(value));
  for (const { value } of USER_SOURCE_TABS) {
    if (value) filters.set('user_type', value);
    expect((await read('?' + filters)).data).toEqual(expected([2, 1, 1, 0, 0, 0]));
  }
});
it('matches every directory tab under the same filters without relation fanout or hidden accounts', async () => {
  const dates = 'user_time=2026/02/01-2026/02/01&user_time_type=';
  const cases: [string, number[]][] = [
    ['country=domestic&city=苏州', [2, 1, 0, 0, 1, 0]],
    ['label_ids=41,42&isMember=1&pay_count=2', [2, 1, 1, 0, 0, 0]],
    ['status=0', [1, 0, 0, 1, 0, 0]], ['group_id=1', [1, 1, 0, 0, 0, 0]],
    ['field_key=nickname&nickname=%25', [1, 1, 0, 0, 0, 0]],
    [dates + 'visit', [1, 1, 0, 0, 0, 0]], [dates + 'add_time', [1, 0, 1, 0, 0, 0]],
    [dates + 'visitno', [5, 1, 0, 0, 1, 1]], ['uid=9', [0, 0, 0, 0, 0, 0]],
  ];
  for (const [filters, counts] of cases) {
    expect((await read('?' + filters + '&user_type=h5')).data, filters).toEqual(expected(counts));
    for (const [index, [source]] of tabs.entries()) {
      const page = await f.request(directory + '?' + filters + '&limit=1&user_type=' + source, view);
      expect(await page.json(), filters + ' / ' + source).toMatchObject({ status: 200, data: { count: counts[index] } });
    }
  }
}, 20000);
it('validates every filter including the tab and page even when they do not narrow counts', async () => {
  for (const raw of ['user_type=unknown', 'user_type=pc&user_type=h5', 'label_ids=1&label_id=2',
    'nickname=%FF', 'user_time_type=visit', 'limit=101', 'page=0', 'field_key=uid&nickname=0', 'is_del=1'])
    expect(await read('?' + raw), raw).toMatchObject({ status: 400, data: null });
});
it('rechecks the live role at the start of the read transaction', async () => {
  const db = f.session.container.db, run = db.transaction.bind(db);
  const gate = vi.spyOn(db, 'transaction').mockImplementationOnce(async callback => {
    await f.db.update(systemRole).set({ rules: other }).where(eq(systemRole.id, 8100));
    return run(callback);
  });
  try {
    expect((await read()).status).toBe(ApiErrorCode.ERR_AUTH);
    expect(gate).toHaveBeenCalledOnce();
  } finally {
    gate.mockRestore();
    await f.db.update(systemRole).set({ rules: view }).where(eq(systemRole.id, 8100));
  }
});
it('does not silently count the unfiltered directory when the requested geography is unavailable', async () => {
  await f.exec('ALTER TABLE wechat_user RENAME TO temporarily_unavailable');
  try {
    const result = await read('?country=domestic');
    expect(result).toMatchObject({ status: 500, data: null });
    expect(JSON.stringify(result)).not.toMatch(/wechat_user|temporarily_unavailable|select |sqlstate/iu);
  } finally { await f.exec('ALTER TABLE temporarily_unavailable RENAME TO wechat_user'); }
  expect((await read('?country=domestic')).data).toEqual(expected([1, 1, 0, 0, 0, 0]));
});
