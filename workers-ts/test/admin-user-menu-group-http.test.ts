import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemAttachment, systemDise, systemGroup, systemGroupData, systemLog, systemMenus } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { cloneUserCenterDesign } from '../../view/common/userCenterDesign';
import { readUserCenterDesignSnapshot } from '@/services/content/UserCenterDesignReadService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const base = '/adminapi/setting/usermenu_data', grant = 'user_menu_group.manage';
const required = ['config.manage', 'group_definition.view', 'user_center_design.manage', grant];
const full = required.join(','), other = full + ',order.view', division = full + ',user.view';
const denied = required.map(remove => required.filter(key => key !== remove).concat('90211').join(','));
const fields = JSON.stringify(['name', 'pic', 'url', 'type'].map(title => ({
  title, name: title, type: title === 'pic' ? 'upload' : title === 'type' ? 'radio' : 'input',
})));
const pic = 'https://static.test/banner.png';
const item = { name: '首页', pic, url: '/pages/index/index', type: 1 };
const merchant = { name: '客服', pic, url: '/kefu/mobile_list', type: 2 };
const original = JSON.stringify({ ...item, name: { value: item.name, type: 'input', extension: 'PRIVATE' }, custom: 'PRIVATE' });
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No network'));
  f = await adminLegacyHttp([systemDise, systemAttachment, systemGroup, systemGroupData, systemLog], [full, other, division, ...denied]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId: 1 }).where(eq(systemAdmin.id, 8102));
  await f.db.insert(systemMenus).values({ id: 90211, authType: 2, methods: 'POST', apiUrl: base, uniqueAuth: grant });
  await f.db.insert(systemGroup).values([{ id: 13, configName: 'routine_my_menus', fields },
    { id: 14, configName: 'other', fields }]);
}, 30000);
beforeEach(async () => {
  await f.db.delete(systemLog);
  await f.db.delete(systemDise);
  const initial = cloneUserCenterDesign();
  await f.db.insert(systemDise).values({ id: 51, type: 3, templateName: 'member', value: JSON.stringify({
    ...initial, metadata: 'PRIVATE', menu: { ...initial.menu, list: [{ ...item, decoration: 'PRIVATE' }] },
    merMenu: { ...initial.merMenu, list: [merchant] },
  }) });
  await f.db.delete(systemGroupData);
  await f.db.insert(systemGroupData).values([{ id: 101, gid: 13, status: 1, value: original, addTime: 11 },
    { id: 103, gid: 13, status: 1, value: JSON.stringify(merchant) },
    { id: 102, gid: 14, status: 1, value: original }]);
});
afterEach(() => { expect(fetch).not.toHaveBeenCalled(); });
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

const state = async () => ({ editor: await f.db.select().from(systemDise), rows: await f.db.select().from(systemGroupData).orderBy(systemGroupData.id),
  logs: await f.db.select().from(systemLog) });
async function call(suffix: string, method = 'GET', body?: unknown, role: string | null = full) {
  const response = await f.request(base + suffix, role, method, typeof body === 'string' ? body : JSON.stringify(body));
  expect(response.headers.get('cache-control')).toContain('no-store');
  const result = await response.json<{ status: number; msg: string; data: {
    id: number; rules: { field: string; value: unknown }[]; source: string; list: unknown[];
  } }>();
  expect(JSON.stringify(result)).not.toContain('PRIVATE');
  if (result.status !== 200) expect(result.data).toBeNull();
  return result;
}
async function form(id = 0) {
  const result = await call((id ? `/${id}/edit` : '/create') + '?gid=13');
  expect(result.status, result.msg).toBe(200);
  expect(result.data.source).toBe('system_group_data');
  return Object.fromEntries(result.data.rules.map(r => [r.field, r.value]));
}
const intent = (record: Record<string, unknown>) => ({ gid: 13, revision: record.revision, request_id: record.request_id });

const visible = async () => {
  const result = await readUserCenterDesignSnapshot(f.db);
  expect(result.snapshot.editable).toBe(true);
  expect(result.snapshot.issues.join(' ')).not.toContain('disagreement');
  return result.snapshot.value!.menu.list.map(row => row.name);
};
it('keeps the explicit editor, public menu source and group aligned through all mutations', async () => {
  const start = await form(), create = { ...start, ...item, name: '第二项', sort: 30, status: 1 };
  const response = await call('', 'POST', create);
  expect(response.status, response.msg).toBe(200);
  const id = response.data.id;
  expect((await call('', 'POST', create)).data).toEqual({ id, request_id: start.request_id, replayed: true });
  expect((await call('', 'POST', create, other)).status).toBe(409);
  expect((await call('', 'POST', { ...create, name: '变更' })).status).toBe(409);
  expect(await visible()).toEqual(['第二项', '首页']);
  const edit = await form(101);
  expect(edit).toMatchObject(item);
  expect((await call('/101', 'PUT', { ...edit, name: '商城', sort: 45 })).status).toBe(200);
  expect(await visible()).toEqual(['商城', '第二项']);
  const hide = intent(await form(id));
  expect((await call('/set_status/' + id + '/0', 'PUT', hide)).status).toBe(200);
  expect((await call('/set_status/' + id + '/0', 'PUT', hide)).data).toMatchObject({ replayed: true });
  expect(await visible()).toEqual(['商城']);
  expect((await call('/set_status/' + id + '/1', 'PUT', intent(await form(id)))).status).toBe(200);
  expect(await visible()).toEqual(['商城', '第二项']);
  const remove = intent(await form(id));
  expect((await call('/' + id, 'DELETE', remove)).status).toBe(200);
  expect((await call('/' + id, 'DELETE', remove)).data).toMatchObject({ replayed: true });
  expect(await visible()).toEqual(['商城']);
  const result = await state();
  expect(result.logs).toHaveLength(5);
  expect(result.rows.map(row => row.id)).toEqual([101, 102, 103]);
  expect(JSON.parse(result.rows[0].value!)).toMatchObject({ name: { value: '商城', extension: 'PRIVATE' }, custom: 'PRIVATE' });
  expect(JSON.parse(result.editor[0].value!)).toMatchObject({ metadata: 'PRIVATE',
    menu: { list: [{ name: '商城', decoration: 'PRIVATE' }] }, merMenu: { list: [merchant] } });
});

it('preserves the group-only fallback without creating a new member template', async () => {
  await f.db.delete(systemDise);
  expect((await call('/101', 'PUT', { ...await form(101), name: '更新' })).status).toBe(200);
  expect(await visible()).toEqual(['更新']);
  expect((await state()).editor).toHaveLength(0);
});

it('requires independent authority and refuses malformed, foreign and stale writes', async () => {
  const edit = await form(101), before = await state();
  for (const role of [...denied, division]) {
    expect((await call('/101/edit?gid=13', 'GET', undefined, role)).status).toBe(ApiErrorCode.ERR_AUTH);
    expect((await call('/101', 'PUT', edit, role)).status).toBe(ApiErrorCode.ERR_AUTH);
  }
  expect(requiredAdminPermission('GET', base + '/101')).toBeNull();
  expect((await call('/102/edit?gid=13')).status).toBe(404);
  expect((await call('/101/edit?gid=14')).status).toBe(404);
  expect((await call('/101/edit?gid=13&gid=13')).status).toBe(400);
  expect((await call('/101', 'PUT', '{"name":"a","name":"b"}')).status).toBe(400);
  for (const patch of [{ name: '' }, { name: '<a>' }, { pic: '/api/assets/1?signature=invalid' },
    { url: 'javascript:alert(1)' }, { url: '/pages/admin/order/index' }, { status: 2 }, { uid: 3 }, { type: 2 }])
    expect((await call('/101', 'PUT', { ...edit, ...patch })).status, JSON.stringify(patch)).toBe(400);
  expect((await call('/101', 'PUT', { ...edit, pic: '/api/assets/120' })).status).toBe(409);
  expect(await state()).toEqual(before);
  await f.db.update(systemDise).set({ version: crypto.randomUUID() });
  const changed = await state();
  expect((await call('/101', 'PUT', edit)).status).toBe(409);
  expect(await state()).toEqual(changed);
});

it('guards merchant entry points and refuses to replace a divergent editor', async () => {
  const record = await form(103), before = await state();
  expect(record).toMatchObject(merchant);
  expect((await call('', 'POST', { ...await form(), ...merchant })).status).toBe(400);
  expect((await call('/103', 'PUT', { ...record, url: item.url })).status).toBe(400);
  expect((await call('/103', 'DELETE', intent(record))).status).toBe(400);
  expect((await call('/set_status/103/0', 'PUT', intent(record))).status).toBe(400);
  expect(await state()).toEqual(before);
  expect((await call('/103', 'PUT', { ...record, name: '商家客服' })).status).toBe(200);
  await f.db.update(systemGroupData).set({ value: JSON.stringify({ ...item, name: '分歧' }) }).where(eq(systemGroupData.id, 101));
  expect((await call('/create?gid=13')).status).toBe(409);
});

it('rolls back both sources and audit on post-write drift or loss of authority', async () => {
  const input = { ...await form(101), name: '更新' }, before = await state();
  for (const [change, status] of [
    ['UPDATE system_group_data SET sort=sort+1 WHERE id=103', 409],
    ['UPDATE system_dise SET update_time=update_time+1 WHERE id=51', 409],
    ["UPDATE system_role SET rules='order.view' WHERE id=8100", ApiErrorCode.ERR_AUTH],
  ] as const) {
    await f.exec(`CREATE FUNCTION change_menu() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN ${change}; RETURN NEW; END $$;
      CREATE TRIGGER change_menu AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION change_menu()`);
    try {
      expect((await call('/101', 'PUT', input)).status).toBe(status);
      expect(await state()).toEqual(before);
    } finally { await f.exec('DROP TRIGGER change_menu ON system_log; DROP FUNCTION change_menu()'); }
  }
});

it('protects editor extensions, bound source IDs and duplicate targets', async () => {
  const edit = await form(101), before = await state();
  expect((await call('/set_status/101/0', 'PUT', intent(edit))).status).toBe(409);
  expect((await call('/101', 'DELETE', intent(edit))).status).toBe(409);
  expect((await call('', 'POST', edit)).status).toBe(409);
  expect((await call('', 'POST', { ...await form(), ...item, status: 1 })).status).toBe(409);
  expect(await state()).toEqual(before);
});
