import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAttachment, systemConfig, systemDise, systemGroup, systemGroupData, systemLog, systemMenus, systemRole } from '@/models/schema';
import { AdminUserCenterDesignService } from '@/services/admin/AdminUserCenterDesignService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';
import { cloneUserCenterDesign, type UserCenterDesignValue } from '../../view/common/userCenterDesign';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));
const view = 'user_center_design.view', manage = 'user_center_design.manage';
const other = 'config.manage,dise.manage', numeric = '1284,1285';
const get = '/adminapi/diy/get_member', post = '/adminapi/diy/member_save';
const picture = 'https://static.test/banner.png';
const item = { name: '广告', pic: picture, url: '/pages/index/index' };
const wrap = (row: Record<string, unknown>) => JSON.stringify(Object.fromEntries(Object.entries(row)
  .map(([k, value]) => [k, { type: k === 'pic' ? 'upload' : 'input', value, metadata: 'HIDDEN-WRAPPER' }])));
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('No network'));
  f = await adminLegacyHttp([systemAttachment, systemConfig, systemDise, systemGroup, systemGroupData, systemLog], [view, manage, other, numeric, '1592']);
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values([
    { id: 1592, authType: 1, menuPath: '/admin/setting/pages/home', uniqueAuth: 'admin-setting-pages-home' },
    { id: 1284, apiUrl: get, authType: 2, methods: 'GET' },
    { id: 1285, apiUrl: post, authType: 2, methods: 'POST' },
  ]);
}, 30000);
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  await f.exec('TRUNCATE system_dise,system_config,system_group,system_group_data,system_log RESTART IDENTITY');
  const value = cloneUserCenterDesign();
  value.poster.list = [{ ...item, sourceId: null }];
  await f.db.insert(systemDise).values([
    { id: 88, templateName: 'member', type: 3, value: JSON.stringify({
      ...value, member: { ...value.member, avatar_url: 'HIDDEN-AVATAR' }, metadata: 'HIDDEN-TEMPLATE',
    }) },
    { id: 89, templateName: 'color_change', type: 3, value: '5' },
  ]);
  await f.db.insert(systemConfig).values([
    { menuName: 'h5_avatar', value: JSON.stringify(picture) },
    { menuName: 'h5_avatar', value: '"HIDDEN-STORE"', isStore: 1, sort: 999 },
  ]);
  await f.db.insert(systemGroup).values([
    { id: 60, configName: 'routine_my_banner', name: '广告', fields: '[]' },
    { id: 61, configName: 'routine_my_menus', name: '菜单', fields: '[]' },
  ]);
  await f.db.insert(systemGroupData).values([
    { id: 100, gid: 60, sort: 1, status: 1, value: wrap({ ...item, name: '独立广告' }) },
    { id: 101, gid: 61, sort: 1, status: 1, value: wrap({ ...item, name: '普通菜单', type: '0' }) },
    { id: 102, gid: 61, sort: 3, status: 1, value: wrap({ ...item, name: '核销', url: '/pages/admin/order_cancellation/index' }) },
    { id: 103, gid: 61, sort: 5, status: 0, value: wrap({ ...item, name: 'HIDDEN-INACTIVE' }) },
  ]);
});
afterEach(() => {
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); });
async function read() {
  const r = await f.request(get, view);
  expect(r.headers.get('cache-control')).toContain('no-store');
  const revision = r.headers.get('X-Admin-Revision');
  const body = await r.json() as { status: number; msg: string; data: { member: UserCenterDesignValue } };
  expect(body.status, body.msg).toBe(200);
  expect(JSON.stringify(body)).not.toContain('HIDDEN');
  expect(revision).toMatch(/^[a-f0-9]{64}$/u);
  return { ...body.data, headers: { 'X-Admin-Revision': revision!, 'X-Admin-Operation-Id': crypto.randomUUID() } };
}
const save = async (data: unknown, headers: Record<string, string>) => {
  const r = await f.request(post, manage, 'POST', typeof data === 'string' ? data : JSON.stringify(data), headers);
  expect(r.headers.get('cache-control')).toContain('no-store');
  return await r.json() as { status: number; msg: string; data: { id: number; operationId: string } };
};
async function state() {
  return [await f.db.select().from(systemDise).orderBy(systemDise.id), await f.db.select().from(systemGroupData).orderBy(systemGroupData.id),
    await f.db.select().from(systemLog)];
}
it('returns independently ordered active groups, the member design, theme and platform avatar without writing', async () => {
  const before = await state(), { headers, ...data } = await read();
  expect(Object.keys(data).sort()).toEqual(['color_change', 'h5_avatar', 'member', 'routine_my_banner', 'routine_my_menus']);
  expect(data).toMatchObject({ color_change: 5, h5_avatar: picture, member: { poster: { list: [item] } },
    routine_my_banner: [{ name: '独立广告' }], routine_my_menus: [{ name: '核销', type: 2 }, { name: '普通菜单', type: 1 }] });
  expect(headers['X-Admin-Revision']).toHaveLength(64);
  expect(await state()).toEqual(before);
});
it('keeps missing defaults distinct from duplicate, corrupt and unauthorized sources', async () => {
  await f.exec('TRUNCATE system_dise,system_config,system_group,system_group_data');
  expect(await read()).toMatchObject({ member: cloneUserCenterDesign(), color_change: null, h5_avatar: '', routine_my_banner: [], routine_my_menus: [] });
  expect(await f.db.select().from(systemDise)).toHaveLength(0);
  await f.db.insert(systemConfig).values({ menuName: 'h5_avatar', value: '"/api/assets/99"' });
  expect(await (await f.request(get, view)).json()).toMatchObject({ status: 400, data: null });
  await f.exec('TRUNCATE system_config');
  await f.db.insert(systemDise).values({ templateName: 'member', type: 3, value: '{bad' });
  expect(await (await f.request(get, view)).json()).toMatchObject({ status: 400, data: null });
  await f.db.update(systemDise).set({ value: '{}' });
  await f.db.insert(systemDise).values({ templateName: 'member', type: 3, value: '{}' });
  expect(await (await f.request(get, view)).json()).toMatchObject({ status: 400, data: null });
});
it('rejects generic DIY, config, numeric grants, customer sessions and bad methods and queries', async () => {
  for (const [path, method] of [[get, 'GET'], [post, 'POST']]) {
    for (const role of [other, numeric, ...(path === post ? [view, '1592'] : [])]) {
      const r = await f.request(path, role, method);
      expect(await r.json()).toMatchObject({ status: 400011, data: null });
      expect(r.headers.get('cache-control')).toContain('no-store');
    }
    for (const role of ['customer', null]) expect(await (await f.request(path, role, method)).json()).not.toMatchObject({ status: 200 });
    expect((await f.request(path.replace('/adminapi', '/api/admin'), manage, method)).status).toBe(404);
  }
  expect(await (await f.request(get, '1592')).json()).toMatchObject({ status: 200 });
  expect(await (await f.request(get + '?uid=7', view)).json()).toMatchObject({ status: 400 });
  expect(await (await f.request(get, manage, 'POST')).json()).not.toMatchObject({ status: 200 });
});
it('requires complete mirrors and a current revision, journals once, and preserves server-only fields', async () => {
  const { member, headers } = await read(), before = await state();
  member.order.style = 2;
  const body = { member, routine_my_banner: member.poster.list, routine_my_menus: [] };
  for (const input of [{ ...body, routine_my_banner: [] }, { ...body, h5_avatar: picture },
    { ...body, routine_my_menus: [item] }, '{"member":{},"member":{}}'])
    expect((await save(input, headers)).status).toBe(400);
  expect((await save(body, {})).status).toBe(400);
  expect(await state()).toEqual(before);
  const first = await save(body, headers);
  expect(first.status, first.msg).toBe(200);
  expect(first.data.id).toBe(88);
  expect((await save(body, headers)).data).toEqual(first.data);
  expect((await save(body, { ...headers, 'X-Admin-Operation-Id': crypto.randomUUID() })).status).toBe(409);
  expect((await read()).member.order.style).toBe(2);
  expect((await f.db.select().from(systemDise).where(eq(systemDise.id, 88)))[0].value).toContain('HIDDEN-AVATAR');
  expect(await f.db.select().from(systemLog)).toHaveLength(1);
  const groups = await f.db.select().from(systemGroupData).orderBy(systemGroupData.id);
  expect(groups.filter(row => row.status === 1).map(row => row.gid)).toEqual([60]);
  expect(groups.filter(row => row.id >= 100).map(row => [row.id, row.status])).toEqual([[100, 0], [101, 0], [102, 0], [103, 0]]);
});
it('rolls back all three sources on audit failure', async () => {
  const { member, headers } = await read(), before = await state();
  await f.exec("ALTER TABLE system_log ADD CONSTRAINT reject_design CHECK (type <> 'user_center_design')");
  try {
    const result = await save({ member, routine_my_banner: member.poster.list, routine_my_menus: [] }, headers);
    expect(result.status, result.msg).toBe(500);
    expect(await state()).toEqual(before);
  } finally { await f.exec('ALTER TABLE system_log DROP CONSTRAINT reject_design'); }
});
it('preserves the literal historic merchant target and rejects moving it to another unregistered destination', async () => {
  const stored = { ...cloneUserCenterDesign(), merMenu: {
    ...cloneUserCenterDesign().merMenu, list: [{ ...item, url: '/kefu/mobile_list', type: 2 }],
  } };
  await f.db.update(systemDise).set({ value: JSON.stringify(stored) }).where(eq(systemDise.id, 88));
  const { member, headers } = await read();
  const body = { member, routine_my_banner: member.poster.list, routine_my_menus: member.merMenu.list };
  expect(member.merMenu.list[0].url).toBe('/kefu/mobile_list');
  member.merMenu.list[0].url = '/kefu/unknown';
  expect((await save(body, headers)).status).toBe(400);
  member.merMenu.list[0].url = '/kefu/mobile_list';
  const result = await save(body, headers);
  expect(result.status, result.msg).toBe(200);
});
it('checks a revoked manager inside the write transaction before accepting changes', async () => {
  const { member, headers } = await read(), before = await state();
  const original = AdminUserCenterDesignService.prototype.save;
  const change = vi.spyOn(AdminUserCenterDesignService.prototype, 'save').mockImplementationOnce(
    async function (this: AdminUserCenterDesignService, input, actor) {
      await f.db.update(systemRole).set({ rules: view }).where(eq(systemRole.id, 8101));
      return original.call(this, input, actor);
    });
  try {
    expect((await save({ member, routine_my_banner: member.poster.list, routine_my_menus: [] }, headers)).status).toBe(400011);
    expect(change).toHaveBeenCalledOnce();
    expect(await state()).toEqual(before);
  } finally {
    change.mockRestore();
    await f.db.update(systemRole).set({ rules: manage }).where(eq(systemRole.id, 8101));
  }
});
it('checks independent group media ownership and field limits even when the template list is explicit', async () => {
  await f.db.insert(systemAttachment).values([
    { attId: 41, type: 1, relationId: 0, moduleType: 1, fileType: 1, imageType: 8, name: 'attachments/admin/1/test.png', attDir: '/api/assets/41', attType: 'image/png' },
    { attId: 42, type: 4, relationId: 7, moduleType: 1, fileType: 1, imageType: 8, name: 'attachments/supplier/7/test.png', attDir: '/api/assets/42', attType: 'image/png' },
  ]);
  const replace = (patch: Partial<typeof item>) => f.db.update(systemGroupData).set({ value: wrap({ ...item, ...patch }) }).where(eq(systemGroupData.id, 100));
  await replace({ pic: '/api/assets/41' });
  expect(await read()).toMatchObject({ routine_my_banner: [{ pic: '/api/assets/41' }] });
  for (const invalid of [{ pic: '/api/assets/42' }, { name: 'x'.repeat(101) }, { pic: '' }, { url: 'javascript:alert(1)' }]) {
    await replace(invalid);
    expect(await (await f.request(get, view)).json()).toMatchObject({ status: 400, data: null });
  }
  await replace({});
  await f.db.insert(systemGroupData).values(Array.from({ length: 10 }, (_, i) => ({
    gid: 60, sort: 1, status: 1, value: wrap({ ...item, name: '广告' + i }),
  })));
  expect(await (await f.request(get, view)).json()).toMatchObject({ status: 400, data: null });
});
it('keeps wrapper extensions and category identity on matched menu edits, including disabled rows', async () => {
  const draft = cloneUserCenterDesign();
  const regular = { ...item, name: '普通菜单', type: 1 as const, sourceId: null };
  const manager = { ...item, name: '核销', url: '/pages/admin/order_cancellation/index', type: 2 as const, sourceId: null };
  draft.menu.list = [regular];
  draft.merMenu.list = [manager];
  await f.db.update(systemDise).set({ value: JSON.stringify(draft) }).where(eq(systemDise.id, 88));
  const disabled = await f.db.select().from(systemGroupData).where(eq(systemGroupData.id, 103));
  const { member, headers } = await read();
  member.menu.list[0].name = '更新普通菜单';
  member.merMenu.list[0].name = '更新核销';
  const body = { member, routine_my_banner: [], routine_my_menus: [...member.menu.list, ...member.merMenu.list] };
  const result = await save(body, headers);
  expect(result.status, result.msg).toBe(200);
  const menu = await f.db.select().from(systemGroupData).where(eq(systemGroupData.gid, 61)).orderBy(systemGroupData.id);
  expect(menu.map(row => [row.id, row.status])).toEqual([[101, 1], [102, 1], [103, 0]]);
  expect(menu[2]).toEqual(disabled[0]);
  expect(JSON.parse(menu[0].value ?? '')).toMatchObject({ name: { metadata: 'HIDDEN-WRAPPER', value: '更新普通菜单' } });
  expect((await read())).toMatchObject({ routine_my_menus: [{ name: '更新普通菜单', type: 1 }, { name: '更新核销', type: 2 }] });
});
