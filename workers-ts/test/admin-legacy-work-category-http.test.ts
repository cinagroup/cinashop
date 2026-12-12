import { eq } from 'drizzle-orm';
import { beforeAll, afterAll, beforeEach, afterEach, expect, it, vi } from 'vitest';
import { legacyCategory as category, systemAdmin, systemLog, systemMenus, systemRole, workChannelCode as code } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const root = '/adminapi/work/channel/cate', move = '/adminapi/work/channel/code/bactch/cate';
const view = 'enterprise_wechat.view', manage = 'enterprise_wechat.manage', author = 'work_channel_category.manage';
const both = manage + ',' + author, other = 'wechat_qrcode.manage,label.manage,product.manage';
const paths = [['GET', root + '/create'], ['GET', root + '/11/edit'], ['POST', root], ['PUT', root + '/11'],
  ['DELETE', root + '/11'], ['POST', move]];
const menus = paths.map(([methods, apiUrl], i) => ({ methods, apiUrl, id: 1900050410 + i, type: 1, access: 1, authType: 2,
  uniqueAuth: i % 2 === 0 ? author : '' }));
const numeric = menus.map(row => row.id).join(',');
type Form = { action: string; method: string; rules: { field: string; value: unknown }[] };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const categories = () => f.db.select().from(category).orderBy(category.id);
const channels = () => f.db.select().from(code).orderBy(code.id);
const logs = () => f.db.select().from(systemLog).orderBy(systemLog.id);
const state = async () => [await categories(), await channels(), await logs()];

beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('No remote work'));
  f = await adminLegacyHttp([category, code, systemLog], [both, view, manage, author, other, numeric, manage + ',' + numeric]);
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values(menus);
}, 30000);

beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  await f.db.delete(systemLog);
  await f.db.delete(category);
  await f.db.delete(code);
  await f.db.insert(category).values([
    { id: 11, group: 4, name: '甲', sort: 7, isShow: 0, other: 'PRIVATE-extra', addTime: 17 },
    { id: 12, group: 4, name: 'beta', sort: 2 },
    { id: 13, group: 4, name: '归档' },
    { id: 14, group: 4, name: '父级' },
    { id: 15, group: 4, name: 'PRIVATE-child', pid: 14 },
    { id: 16, group: 4, name: 'PRIVATE-local', ownerId: 2 },
    { id: 17, group: 4, name: 'PRIVATE-other', relationId: 3 },
    { id: 18, group: 4, name: 'PRIVATE-role', type: 1 },
    { id: 19, group: 1, name: '甲' },
  ]);
  await f.db.insert(code).values([
    { id: 41, cateId: 11, name: 'a', userids: 'PRIVATE-staff', configId: 'PRIVATE-source', createTime: 7, updateTime: 9 },
    { id: 42, cateId: 0, name: 'b', qrcodeUrl: 'PRIVATE-token' },
    { id: 43, cateId: 13, deleteTime: 1 }, { id: 44, cateId: 16 }, { id: 45, cateId: 999 },
  ]);
});
afterEach(async () => {
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  expect(JSON.stringify(await logs())).not.toMatch(/PRIVATE-|beta|甲/);
});
afterAll(async () => { vi.restoreAllMocks(); await f?.close(); });

async function request(method: string, path: string, body?: unknown, role: string | null = both) {
  const response = await f.request(path, role, method, typeof body === 'string' ? body : JSON.stringify(body));
  expect(response.headers.get('cache-control')).toContain('private, no-store');
  const result = await response.json() as { status: number; data: { id: number; changed: number } };
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE-|config_id|other|userids|qrcode_url|INSERT INTO|constraint/i);
  return result;
}
async function form(id?: number) {
  const result = await request('GET', root + (id ? '/' + id + '/edit' : '/create'));
  expect(result.status).toBe(200);
  const data = result.data as unknown as Form;
  const path = '/adminapi/' + data.action;
  expect(path).toBe(root + (id ? '/' + id : ''));
  expect(data.method).toBe(id ? 'PUT' : 'POST');
  expect(data.rules.map(rule => rule.field)).toEqual(id ? ['version', 'name', 'sort'] : ['name', 'sort']);
  const body = Object.fromEntries(data.rules.map(rule => [rule.field, rule.value]));
  if (id) expect(body.version).toMatch(/^[a-f0-9]{64}$/);
  return { path, body, method: data.method };
}

it('separates the existing platform selector, explicit editor and numeric grants', async () => {
  const before = await state();
  const keys = await new AdminPermissionService(f.session.container).resolveRulePermissionKeys(numeric);
  expect(keys).not.toContain(author);
  for (const [method, path] of paths) {
    expect(requiredAdminPermission(method, path)).toBe(method === 'GET' ? author : manage);
    const input = method === 'GET' ? undefined : path === move ? { cate_id: 12, ids: [41] } : { name: 'a', sort: 1 };
    for (const role of [null, 'customer', view, manage, author, numeric, other, manage + ',' + numeric]) {
      expect((await request(method, path, input, role)).status, method + ' ' + path + ' ' + role).toBe(
        role === null ? ApiErrorCode.ERR_LOGIN : role === 'customer' ? ApiErrorCode.ERR_BANNED : ApiErrorCode.ERR_AUTH);
    }
    expect((await f.request(path.replace('/adminapi/', '/api/admin/'), both, method, JSON.stringify(input))).status).toBe(404);
  }
  await f.db.update(systemAdmin).set({ divisionId: 142 }).where(eq(systemAdmin.id, 8100));
  try {
    expect((await request('GET', root + '/create')).status).toBe(ApiErrorCode.ERR_AUTH);
    expect((await request('POST', root, { name: '其他', sort: 1 })).status).toBe(ApiErrorCode.ERR_AUTH);
  } finally { await f.db.update(systemAdmin).set({ divisionId: 0 }).where(eq(systemAdmin.id, 8100)); }
  const header = await f.request(root + '/11/edit', both, 'HEAD');
  expect(header.headers.get('cache-control')).toContain('no-store');
  expect(await header.text()).toBe('');
  expect(await state()).toEqual(before);
});

it('submits real forms, preserves imported fields and rejects stale versions, duplicates and archived references', async () => {
  const before = await categories();
  const create = await form(), edit = await form(11);
  expect(edit.body).toMatchObject({ name: '甲', sort: 7 });
  expect((await request(create.method, create.path, { ...create.body, name: ' BETA ' })).status).toBe(409);
  expect(await logs()).toEqual([]);
  const made = await request(create.method, create.path, { ...create.body, name: ' 新组 ', sort: '9' });
  expect(made).toMatchObject({ status: 200, data: { id: expect.any(Number), changed: 1 } });
  const fresh = await form(made.data.id);
  expect(fresh.body).toMatchObject({ name: '新组', sort: 9 });
  expect((await request(edit.method, edit.path, edit.body)).data.changed).toBe(0);
  expect((await request(edit.method, edit.path, { ...edit.body, name: '调整' })).data.changed).toBe(1);
  expect((await request(edit.method, edit.path, edit.body)).status).toBe(409);
  expect((await request('DELETE', edit.path, { version: edit.body.version })).status).toBe(409);
  for (const id of [11, 13, 14]) {
    const target = await form(id);
    expect((await request('DELETE', target.path, { version: target.body.version })).status).toBe(409);
  }
  const list = await (await f.request(root, view)).json() as { data: {id: number; name: string; sort: number}[] };
  expect(list.data[0]).toEqual({ id: made.data.id, name: '新组', sort: 9 });
  expect((await request('DELETE', fresh.path, { version: fresh.body.version })).status).toBe(200);
  expect((await request('GET', fresh.path + '/edit')).status).toBe(404);
  expect(await categories()).toEqual(before.map(row => row.id === 11 ? { ...row, name: '调整' } : row));
  expect((await logs()).map(row => row.method)).toEqual(['POST', 'PUT', 'DELETE']);
});

it('moves only the category on entire validated explicit batches and keeps the original misspelled route', async () => {
  const before = await state(), codes = await channels();
  for (const id of [43, 44, 45, 888]) expect((await request('POST', move, { ids: [41, id], cate_id: 12 })).status).toBe(404);
  for (const id of [15, 16, 17, 18, 19, 999]) {
    expect((await request('POST', move, { ids: [41], cate_id: id })).status).toBe(404);
    expect((await request('GET', root + '/' + id + '/edit')).status).toBe(404);
  }
  expect(await state()).toEqual(before);
  for (const count of [2, 0]) {
    const result = await request('POST', move, { ids: '42,41,41', cate_id: 12 });
    expect(result).toMatchObject({ status: 200, data: { id: 12, changed: count } });
  }
  expect(await channels()).toEqual(codes.map(row => row.id < 43 ? { ...row, cateId: 12 } : row));
  expect(await logs()).toHaveLength(1);
  const list = await (await f.request('/adminapi/work/channel/code?cate_id=12', view)).json() as { data: { count: number } };
  expect(list.data.count).toBe(2);
  expect((await request('POST', move, { ids: [42], cate_id: 0 })).data.changed).toBe(1);
  const moved = await state();
  const alternate = await f.request(move.replace('bactch', 'batch'), both, 'POST', JSON.stringify({ ids: [41], cate_id: 0 }));
  expect(await alternate.json()).toMatchObject({ status: 501, data: null });
  expect(await state()).toEqual(moved);
});

it('rejects noncanonical identifiers, duplicate keys, unsupported settings and implicit selections', async () => {
  const before = await state();
  for (const suffix of ['/create?gid=1', '/%31/edit', '/01/edit', '/0/edit', '/2147483648/edit'])
    expect((await request('GET', root + suffix)).status).toBe(400);
  for (const data of ['{"name":"a","name":"b","sort":1}', { name: ' ', sort: 0 }, { name: 'a', sort: '01' },
    { name: 'a', sort: -1 }, { name: 'a', sort: 2, group: 4 }, { name: 'a'.repeat(256), sort: 1 }])
    expect((await request('POST', root, data)).status).toBe(400);
  for (const ids of [[], ['01'], [0], '41,,42', Array(101).fill(41), true])
    expect((await request('POST', move, { ids, cate_id: 12 })).status).toBe(400);
  const entry = await form(11);
  expect((await request('PUT', entry.path, { name: 'b', sort: 0 })).status).toBe(400);
  expect((await request('DELETE', entry.path, {})).status).toBe(400);
  expect(await state()).toEqual(before);
});

it('rolls back category mutations and movement on missing audits, late scope changes and authority loss', async () => {
  for (const [statement, result] of [
    ['RETURN NULL;', 500],
    ["UPDATE system_role SET rules='enterprise_wechat.manage' WHERE id=NEW.admin_id; RETURN NEW;", ApiErrorCode.ERR_AUTH],
  ] as const) {
    const before = await state(), edit = await form(12);
    await f.exec('CREATE FUNCTION interfere() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN ' + statement +
      ' END$$; CREATE TRIGGER block_log BEFORE INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION interfere()');
    try {
      for (const [method, path, body] of [['POST', root, { name: '甲2', sort: 2 }],
        ['PUT', edit.path, { ...edit.body, sort: 42 }], ['DELETE', edit.path, { version: edit.body.version }],
        ['POST', move, { ids: [41], cate_id: 12 }]] as const) {
        expect((await request(method, path, body)).status).toBe(result);
        expect(await state()).toEqual(before);
        expect((await f.db.select().from(systemRole).where(eq(systemRole.id, 8100)))[0].rules).toBe(both);
      }
    } finally { await f.exec('DROP TRIGGER block_log ON system_log; DROP FUNCTION interfere()'); }
  }
  const before = await state();
  await f.exec("CREATE FUNCTION mutate() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN UPDATE work_channel_code SET name='bad' WHERE id=41; RETURN NEW; END$$;" +
    ' CREATE CONSTRAINT TRIGGER changed AFTER INSERT ON system_log DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION mutate()');
  try {
    expect((await request('POST', move, { ids: [41], cate_id: 12 })).status).toBe(409);
    expect(await state()).toEqual(before);
  } finally { await f.exec('DROP TRIGGER changed ON system_log; DROP FUNCTION mutate()'); }
});
