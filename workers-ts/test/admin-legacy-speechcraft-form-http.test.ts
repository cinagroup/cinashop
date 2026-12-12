import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { legacyCategory, storeServiceSpeechcraft, systemMenus, systemRole } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const speech = 'app/wechat/speechcraft', category = speech + 'cate', prefix = '/adminapi/';
const add = speech + '/create', create = category + '/create', edit = category + '/31/edit';
const manage = 'speechcraft.manage', view = 'speechcraft.view', other = 'service.manage,wechat_content.manage,wechat_qrcode.manage';
const menuRows = [add, create, category + '/<id>/edit'].map((apiUrl, index) => ({
  id: 1900041021 + index, apiUrl, type: 1, authType: 2, access: 1, methods: 'GET',
}));
const numeric = menuRows.map(row => row.id).join(',');
type Form = { title: string; action: string; method: 'POST' | 'PUT'; rules: Array<{
  field: string; value: string | number; options?: { label: string; value: number }[];
}> };
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('Platform editor must not load remote options'));
  f = await adminLegacyHttp([legacyCategory, storeServiceSpeechcraft], [manage, view, other, numeric]);
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values(menuRows);
}, 30000);
beforeEach(async () => {
  session.mockClear(); f.session.close.mockClear();
  await f.exec('TRUNCATE category, store_service_speechcraft RESTART IDENTITY');
  await f.db.insert(legacyCategory).values([
    { id: 31, name: '售后', sort: 5, group: 1, other: 'SECRET-SYNC' },
    { id: 32, name: '咨询', sort: 5, group: 1, isShow: 0 },
    { id: 33, name: '通用', sort: 9, group: 1 },
    { id: 34, name: 'SECRET-PRIVATE', group: 1, ownerId: 8 },
    { id: 35, name: 'SECRET-GROUP', group: 2 },
    { id: 36, name: 'SECRET-TYPE', group: 1, type: 1 },
  ]);
  await f.db.insert(storeServiceSpeechcraft).values({ id: 42, kefuId: 8, cateId: 34, message: 'SECRET-PHRASE' });
});
afterEach(() => {
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); }, 30000);

async function snapshot() {
  return {
    categories: await f.db.select().from(legacyCategory).orderBy(legacyCategory.id),
    phrases: await f.db.select().from(storeServiceSpeechcraft).orderBy(storeServiceSpeechcraft.id),
  };
}
async function read(path: string, role: string | null = manage, headers?: Record<string, string>) {
  const r = await f.request(prefix + path, role, 'GET', undefined, headers);
  expect(r.headers.get('cache-control')).toBe('private, no-store');
  const body = await r.json<{ status: number; data: Form | null }>();
  expect(JSON.stringify(body)).not.toMatch(/SECRET-|owner_id|kefu_id|relation_id|SELECT |UPDATE /iu);
  if (body.status !== 200) expect(body.data).toBeNull();
  return body;
}
async function form(path: string) {
  const body = await read(path);
  expect(body.status, path).toBe(200);
  return body.data!;
}
async function submit(spec: Form, patch: Record<string, string | number>, role = manage) {
  const defaults = Object.fromEntries(spec.rules.map(({ field, value }) => [field, value]));
  const r = await f.request(prefix + spec.action, role, spec.method, JSON.stringify({ ...defaults, ...patch }));
  expect(r.headers.get('cache-control')).toBe('private, no-store');
  return r.json<{ status: number; data: { id: number } | null }>();
}

it('requires speechcraft.manage without elevating historic menus or exposing another API mount', async () => {
  const before = await snapshot();
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys(numeric)).toEqual([]);
  for (const path of [add, create, edit]) {
    for (const method of ['GET', 'HEAD']) expect(requiredAdminPermission(method, prefix + path)).toBe(manage);
    for (const role of [view, other, numeric]) expect((await read(path, role)).status).toBe(ApiErrorCode.ERR_AUTH);
    expect((await read(path, null)).status).toBe(ApiErrorCode.ERR_LOGIN);
    expect((await read(path, 'customer')).status).toBe(ApiErrorCode.ERR_BANNED);
    expect((await f.request('/api/admin/' + path, manage)).status).toBe(404);
  }
  expect(session).not.toHaveBeenCalled();
  expect(await snapshot()).toEqual(before);
});

it('renders exact editor controls and only live platform categories, with no writes or remote calls', async () => {
  const before = await snapshot();
  const sort = { field: 'sort', title: '排序', value: 0, type: 'inputNumber', props: { min: 0, max: 2147483647, precision: 0 } };
  expect(await form(add)).toEqual({ title: '添加话术', action: speech, method: 'POST', rules: [
    { type: 'select', field: 'cate_id', title: '话术分类', value: 0, options: [
      { label: '未分类', value: 0 }, { label: '通用', value: 33 }, { label: '咨询', value: 32 }, { label: '售后', value: 31 },
    ] },
    { type: 'input', field: 'title', title: '话术标题', value: '', props: { type: 'textarea', rows: 2, maxlength: 100 } },
    { type: 'input', field: 'message', title: '话术内容', value: '', props: { type: 'textarea', rows: 5, maxlength: 255 },
      validate: [{ required: true, whitespace: true, message: '请输入话术内容' }] },
    sort,
  ] });
  const name = { type: 'input', field: 'name', title: '分类名称', value: '', props: { maxlength: 255 },
    validate: [{ required: true, whitespace: true, message: '请输入分类名称' }] };
  expect(await form(create)).toEqual({ title: '添加分类', action: category, method: 'POST', rules: [name, sort] });
  expect(await form(edit)).toEqual({ title: '编辑分类', action: category + '/31', method: 'PUT',
    rules: [{ ...name, value: '售后' }, { ...sort, value: 5 }] });
  for (const path of [add, create, edit]) {
    const head = await f.request(prefix + path, manage, 'HEAD');
    expect(head.headers.get('cache-control')).toBe('private, no-store');
    expect(await head.text()).toBe('');
  }
  expect(await snapshot()).toEqual(before);
});

it('submits the returned methods, actions and defaults through real writes and reads the saved rows', async () => {
  const newCategory = await form(create);
  expect((await submit(newCategory, {}, manage)).status).toBe(400);
  expect((await submit(newCategory, { name: '退货' }, view)).status).toBe(ApiErrorCode.ERR_AUTH);
  const created = await submit(newCategory, { name: '  退货  ' });
  expect(created.status).toBe(200);
  const id = created.data!.id, update = await form(category + '/' + id + '/edit');
  expect(update.rules.map(rule => rule.value)).toEqual(['退货', 0]);
  expect(await submit(update, { name: '换货', sort: 22 })).toMatchObject({ status: 200, data: { id } });
  const phrase = await form(add);
  expect(phrase.rules[0].options?.[1]).toEqual({ label: '换货', value: id });
  expect((await submit(phrase, {})).status).toBe(400);
  const saved = await submit(phrase, { cate_id: id, message: '  请选择换货\n谢谢  ' });
  expect(saved.status).toBe(200);
  for (const path of [prefix + speech + '/' + saved.data!.id, '/adminapi/wechat/speechcraft/' + saved.data!.id])
    expect(await (await f.request(path, view)).json()).toMatchObject({
      status: 200, data: { id: saved.data!.id, kefu_id: 0, cate_id: id, title: '', message: '请选择换货\n谢谢', sort: 0 },
    });
});

it('rejects request overrides and hidden ownership boundaries, including changes after a form was loaded', async () => {
  const before = await snapshot();
  for (const path of [add, create, edit]) {
    for (const query of ['id=31', 'kefu_id=0', 'cate_id=34', 'group=1', 'owner_id=0', 'type=0&type=1', 'key=%ff'])
      expect((await read(path + '?' + query)).status, query).toBe(400);
    expect((await read(path, manage, { 'content-length': '1' })).status).toBe(400);
  }
  for (const id of ['0', '031', '%33%31', '2147483648', '-1']) expect((await read(category + '/' + id + '/edit')).status).toBe(400);
  for (const id of [34, 35, 36, 999]) expect((await read(category + '/' + id + '/edit')).status).toBe(404);
  const stale = await form(edit), phrase = await form(add);
  expect(await snapshot()).toEqual(before);
  await f.db.update(legacyCategory).set({ ownerId: 8 }).where(eq(legacyCategory.id, 31));
  const moved = await snapshot();
  expect((await submit(stale, { name: '越权修改' })).status).toBe(404);
  expect((await submit(phrase, { cate_id: 31, message: '过期分类' })).status).toBe(400);
  expect(await snapshot()).toEqual(moved);
});

it('checks permission inside the snapshot even when a creation form needs no business rows', async () => {
  const before = await snapshot(), db = f.session.container.db, run = db.transaction.bind(db);
  for (const path of [add, create, edit]) {
    const gate = vi.spyOn(db, 'transaction').mockImplementationOnce(async callback => {
      await f.db.update(systemRole).set({ rules: view }).where(eq(systemRole.id, 8100));
      return run(callback);
    });
    try {
      expect((await read(path)).status).toBe(ApiErrorCode.ERR_AUTH);
      expect(gate).toHaveBeenCalledOnce();
    } finally {
      gate.mockRestore();
      await f.db.update(systemRole).set({ rules: manage }).where(eq(systemRole.id, 8100));
    }
  }
  expect(await snapshot()).toEqual(before);
});

it('supports no categories, fails closed on oversize selections and hides SQL failures', async () => {
  await f.exec('DELETE FROM category WHERE owner_id=0 AND type=0 AND "group"=1');
  const uncategorized = await form(add);
  expect(uncategorized.rules[0].options).toEqual([{ label: '未分类', value: 0 }]);
  expect((await submit(uncategorized, { message: '您好' })).status).toBe(200);
  await f.exec('INSERT INTO category (id,"group",name) SELECT n,1,n::text FROM generate_series(100,5100) n');
  expect((await read(add)).status).toBe(503);
  await f.exec('ALTER TABLE category RENAME TO unavailable_category');
  try {
    for (const path of [add, edit]) expect(await read(path)).toEqual({ status: 500, data: null, msg: '系统繁忙,请稍后再试' });
  } finally { await f.exec('ALTER TABLE unavailable_category RENAME TO category'); }
});
