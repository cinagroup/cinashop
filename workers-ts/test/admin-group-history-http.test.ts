import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { systemAdmin, systemGroup, systemGroupData, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));

const base = '/adminapi/setting/', permission = 'group_definition.view';
const groups = [
  { domain: 'order', gid: 11, config: 'order_details_images', grant: 'order.view',
    values: { order_status: '1', pic: '/order.png' }, display: { order_status: '待收货/1', pic: ['/order.png'] } },
  { domain: 'poster', gid: 12, config: 'routine_spread_banner', grant: 'distribution.view',
    values: { pic: '/poster.png' }, display: { pic: ['/poster.png'] } },
  { domain: 'seckill', gid: 13, config: 'routine_seckill_time', grant: 'seckill_time.view',
    values: { time: '0', continued: '2' }, display: { time: 0, continued: 2 } },
  { domain: 'usermenu', gid: 14, config: 'routine_my_menus', grant: 'user_center_design.view',
    values: { name: '订单', pic: '/menu.png', url: 'https://example.org/orders', type: '2' },
    display: { name: '订单', pic: ['/menu.png'], url: 'https://example.org/orders', type: 2 } },
];
const access = (grant: string) => permission + ',' + grant;
const division = access('order.view') + ',config.view';
const other = 'config.manage,operational_group.manage,sign_day_config.manage';
const path = (domain: string) => base + domain + '_data';
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const state = async () => [await f.db.select().from(systemGroup).orderBy(systemGroup.id),
  await f.db.select().from(systemGroupData).orderBy(systemGroupData.id)];
let before: Awaited<ReturnType<typeof state>>;

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No external requests'));
  f = await adminLegacyHttp([systemGroup, systemGroupData], [division, permission, other, '9101,order.view',
    ...groups.flatMap(g => [g.grant, access(g.grant)])]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 1 }).where(eq(systemAdmin.id, 8100));
  await f.db.insert(systemMenus).values({ id: 9101, type: 1, authType: 2, methods: 'GET', access: 1,
    apiUrl: 'setting/order_data', uniqueAuth: permission });
  for (const { gid, config, values } of groups) {
    const fields = Object.keys(values).map(title => ({ name: title, title,
      type: title === 'pic' ? 'upload' : title === 'order_status' ? 'select' : 'input',
      param: title === 'order_status' ? '0=>待付款\r\n1=>待收货' : '' }));
    await f.db.insert(systemGroup).values({ id: gid, configName: config, fields: JSON.stringify(fields), info: 'PRIVATE' });
    const value = JSON.stringify({ ...Object.fromEntries(Object.entries(values).map(([k, v]) => [k, { value: v, secret: 'PRIVATE' }])), secret: 'PRIVATE' });
    await f.db.insert(systemGroupData).values([1, 2, 3].map(i => ({ id: gid * 10 + i, gid, sort: i === 3 ? 0 : 2,
      status: i === 2 ? 0 : 1, value })));
  }
  before = await state();
}, 30000);
afterEach(async () => { expect(await state()).toEqual(before); expect(fetch).not.toHaveBeenCalled(); });
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

async function get(url: string, role: string | null) {
  const response = await f.request(url, role);
  expect(response.headers.get('cache-control')).toContain('private, no-store');
  const result = await response.json<{ status: number; msg: string; data: unknown }>();
  expect(JSON.stringify(result)).not.toContain('PRIVATE');
  if (result.status !== 200) expect(result.data).toBeNull();
  return result;
}

it.each(groups)('reads only the fixed $domain fields, headers, ordering and status', async g => {
  const url = path(g.domain), role = access(g.grant);
  const response = await get(`${url}?gid=${g.gid}&page=1&limit=1&status=`, role);
  expect(response.status, response.msg).toBe(200);
  expect(response.data).toMatchObject({ gid: g.gid, count: 3, source: 'system_group_data',
    list: [{ id: g.gid * 10 + 2, status: 0, ...g.display }] });
  expect((await get(`${url}?config_name=${g.config}&status=1&page=2&limit=1`, role)).data)
    .toMatchObject({ count: 2, list: [{ id: g.gid * 10 + 3 }] });
  expect((await get(`${url}?gid=${g.gid}&status=0`, role)).data).toMatchObject({ count: 1 });
  const header = await get(`${url}/header?gid=${g.gid}`, role);
  expect(header.data).toMatchObject({ header: [{ key: 'id' }, ...Object.keys(g.values).map(key =>
    key === 'pic' ? { key, type: 'img' } : { key }), { slot: 'status' }, { key: 'sort' }, { slot: 'action' }] });
  expect(await (await f.request(`${url}?gid=${g.gid}`, role, 'HEAD')).text()).toBe('');
});

it.each(groups)('isolates $domain from other groups, generic roles, writes and empty resource reads', async g => {
  const url = path(g.domain), foreign = groups.find(item => item !== g)!;
  for (const suffix of ['', '/header']) {
    expect(requiredAdminPermission('GET', url + suffix)).toBe(permission);
    const target = `${url}${suffix}?gid=${g.gid}`;
    for (const role of [null, 'customer', other, permission, g.grant, access(foreign.grant), division, '9101,order.view']) {
      expect((await get(target, role)).status).toBe(role === null ? ApiErrorCode.ERR_LOGIN : role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH);
    }
    expect((await get(`${url}${suffix}?gid=${foreign.gid}`, access(g.grant))).status).toBe(404);
    expect((await get(`${target}&config_name=${foreign.config}`, access(g.grant))).status).toBe(400);
  }
  for (const [verb, suffix] of [['POST', ''], ['PUT', '/1'], ['DELETE', '/1'], ['GET', '/1'], ['GET', '/create']])
    expect(requiredAdminPermission(verb, url + suffix)).toBe(verb === 'GET' && suffix === '/1' ? null
      : g.domain === 'seckill' ? 'seckill_group.manage' : g.domain === 'usermenu' ? 'user_menu_group.manage'
        : ['order', 'poster'].includes(g.domain) ? `${g.domain}_images.manage` : null);
});

it('retains the historic merchant link without granting access to arbitrary targets', async () => {
  const url = path('usermenu') + '?gid=14&limit=1', role = access('user_center_design.view');
  const [row] = await f.db.select().from(systemGroupData).where(eq(systemGroupData.id, 142));
  const update = (target: string) => f.db.update(systemGroupData).set({ value: JSON.stringify({
    url: target, name: '客服', pic: ['/menu.png'], type: '0',
  }) }).where(eq(systemGroupData.id, 142));
  try {
    await update('/kefu/mobile_list');
    expect((await get(url, role)).data).toMatchObject({ list: [{ url: '/kefu/mobile_list', type: 2 }] });
    await update('/kefu/mobile_list?token=PRIVATE');
    expect((await get(url, role)).status).toBe(400);
  } finally { await f.db.update(systemGroupData).set({ value: row.value }).where(eq(systemGroupData.id, 142)); }
});

it('refuses unreviewed and duplicate header fields without exposing their values', async () => {
  const [group] = await f.db.select().from(systemGroup).where(eq(systemGroup.id, 12));
  const pic = { name: '海报', title: 'pic', type: 'upload' };
  try {
    for (const fields of [[pic, pic], [{ ...pic, title: 'PRIVATE' }], [{ ...pic, type: 'script' }]]) {
      await f.db.update(systemGroup).set({ fields: JSON.stringify(fields) }).where(eq(systemGroup.id, 12));
      for (const suffix of ['', '/header']) expect((await get(path('poster') + suffix + '?gid=12', access('distribution.view'))).status).toBe(409);
    }
  } finally { await f.db.update(systemGroup).set({ fields: group.fields }).where(eq(systemGroup.id, 12)); }
});

it('rejects malformed queries, duplicated definitions, unsafe media and stale permissions', async () => {
  const url = path('order'), role = access('order.view');
  for (const query of ['', 'gid=01', 'gid=11&gid=11', 'gid=11&status=2', 'gid=11&config_name=', 'gid=11&limit=101', 'gid=11&supplier_id=1'])
    expect((await get(`${url}?${query}`, role)).status).toBe(400);
  await f.db.insert(systemGroup).values({ id: 99, configName: ' ORDER_DETAILS_IMAGES ' });
  try { expect((await get(url + '?gid=11', role)).status).toBe(404); }
  finally { await f.db.delete(systemGroup).where(eq(systemGroup.id, 99)); }
  const [row] = await f.db.select().from(systemGroupData).where(eq(systemGroupData.id, 112));
  try {
    for (const value of ['{"pic":"/a","pic":"/b"}', JSON.stringify({ order_status: 1, pic: 'javascript:PRIVATE' })]) {
      await f.db.update(systemGroupData).set({ value }).where(eq(systemGroupData.id, 112));
      expect([400, 409]).toContain((await get(url + '?gid=11', role)).status);
    }
  } finally { await f.db.update(systemGroupData).set({ value: row.value }).where(eq(systemGroupData.id, 112)); }
  await f.db.update(systemRole).set({ rules: permission }).where(eq(systemRole.id, 8105));
  try { expect((await get(url + '?gid=11', role)).status).toBe(ApiErrorCode.ERR_AUTH); }
  finally { await f.db.update(systemRole).set({ rules: role }).where(eq(systemRole.id, 8105)); }
});
