import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { notificationTemplate as templates, systemMenus, systemRole } from '@/models/schema';
import { AdminPermissionService, assertDelegablePermissions, normalizeRoleRules, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession: session,
}));

const mini = '/adminapi/app/routine', official = '/adminapi/app/wechat/template';
const routine = 'routine_template.view', wechat = 'wechat_template.view', manage = 'notification.manage';
const author = (channel: string) => manage + ',' + channel;
const adjacent = 'notification.view,wechat_routine.manage,wechat_content.manage,wechat_base.manage,config.manage';
const channels = [
  { path: mini, permission: routine, id: 31, other: wechat, foreign: 32, type: 0 },
  { path: official, permission: wechat, id: 32, other: routine, foreign: 31, type: 1 },
] as const;
const menus = channels.flatMap(({ path, permission }, index) => [
  { apiUrl: path, uniqueAuth: '' }, { apiUrl: path + '/<id>', uniqueAuth: permission },
  { apiUrl: path.slice('/adminapi/'.length), uniqueAuth: '' }, { apiUrl: path + '/create', uniqueAuth: '' },
].map((data, n) => ({ ...data, id: 1900041111 + 4 * index + n, type: 1, access: 1, authType: 2, methods: 'GET' })));
const numeric = menus.map(row => row.id).join(',');
let f: Awaited<ReturnType<typeof adminLegacyHttp>>, initial: (typeof templates.$inferSelect)[];
const snapshot = () => f.db.select().from(templates).orderBy(templates.id);
beforeAll(async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('Provider calls forbidden for a local template catalog'));
  // Neither the notification event catalog nor message deliveries are present.
  f = await adminLegacyHttp([templates], [routine, wechat, manage, adjacent, numeric, author(routine), author(wechat)]);
  session.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values(menus);
  const secrets = {
    tempid: 'SECRET-template-id', content: 'SECRET-free-text', notificationId: 'SECRET-event-id',
    example: 'SECRET-example', kid: 'SECRET-keywords',
  };
  await f.db.insert(templates).values([
    // Import leaves type at its "wechat" default. Only legacy_type carries channel authority.
    { ...secrets, id: 31, legacyType: 0, mark: '3098', title: '小程序拼团', status: 1, addTime: 120 },
    { ...secrets, id: 32, legacyType: 1, mark: '3098', title: '公众号拼团', status: 0, addTime: 121 },
    { ...secrets, id: 33, legacyType: 0, mark: '3098', title: '停用的拼团模板', status: 0, tempid: ' \t', addTime: 122 },
    { ...secrets, id: 34, legacyType: 0, mark: '1458', title: '订单', status: 1 },
    { ...secrets, id: 35, legacyType: 2, type: 'wechat', mark: 'SECRET-unknown' },
    { ...secrets, id: 36, type: 'routine', mark: 'SECRET-unclassified' },
    { ...secrets, id: 0, legacyType: 1, mark: 'SECRET-nonpositive' },
  ]);
  initial = await snapshot();
}, 30000);
afterEach(async () => {
  expect(await snapshot()).toEqual(initial);
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
  expect(fetch).not.toHaveBeenCalled();
});
afterAll(async () => { await f?.close(); vi.restoreAllMocks(); }, 30000);

async function read(path: string, role: string | null, headers?: Record<string, string>) {
  const r = await f.request(path, role, 'GET', undefined, headers);
  expect(r.headers.get('cache-control'), path).toBe('private, no-store');
  const body = await r.json<{ status: number; data: unknown }>();
  expect(JSON.stringify(body)).not.toMatch(/SECRET-|"(?:tempid|kid|example|content|notification_id|notificationId)"|SELECT |UPDATE |notification_template/u);
  if (body.status !== 200) expect(body.data).toBeNull();
  return body;
}

it('requires each explicit action on its own channel and never infers it from a role group or numeric menu', async () => {
  const service = new AdminPermissionService(f.session.container);
  const tree = service.permissionTree();
  for (const { path, permission, other, id } of channels) {
    expect(normalizeRoleRules(permission)).toBe(permission);
    expect(tree.filter(parent => parent.children.some(child => child.key === permission)).map(parent => parent.key)).toEqual(['notification']);
    expect(await service.resolveRulePermissionKeys(numeric)).not.toContain(permission);
    expect(() => assertDelegablePermissions(new Set([other, manage, 'notification.view']), [permission])).toThrow();
    expect(() => assertDelegablePermissions(new Set([permission]), [permission])).not.toThrow();
    for (const url of [path, path + '/:id', path + '/' + id]) {
      for (const verb of ['GET', 'HEAD']) expect(requiredAdminPermission(verb, url)).toBe(permission);
      for (const verb of ['POST', 'DELETE', 'PUT', 'PATCH'])
        expect(requiredAdminPermission(verb, url)).toBe(verb === 'DELETE' && url !== path
          ? (path === mini ? 'routine_template_delete.manage' : 'wechat_template_delete.manage')
          : verb === (url === path ? 'POST' : 'PUT') ? manage : null);
    }
    for (const url of [path, path + '/' + id]) {
      for (const role of [other, manage, adjacent, numeric]) expect((await read(url, role)).status).toBe(ApiErrorCode.ERR_AUTH);
      expect((await read(url, null)).status).toBe(ApiErrorCode.ERR_LOGIN);
      expect((await read(url, 'customer')).status).toBe(ApiErrorCode.ERR_BANNED);
      expect((await f.request(url.replace('/adminapi/', '/api/admin/'), permission)).status).toBe(404);
      const head = await f.request(url, permission, 'HEAD');
      expect(head.headers.get('cache-control')).toBe('private, no-store');
      expect(await head.text()).toBe('');
    }
    expect((await (await f.request('/adminapi/notification/list', permission)).json())).toMatchObject({ status: ApiErrorCode.ERR_AUTH });
  }
});

it('keeps imported rows, duplicate short codes and disabled entries, without exposing body, samples or provider IDs', async () => {
  const a = { id: 31, type: 0, tempkey: '3098', name: '小程序拼团', status: 1, tempid_configured: true };
  const b = { id: 32, type: 1, tempkey: '3098', name: '公众号拼团', status: 0, tempid_configured: true };
  const old = { id: 33, type: 0, tempkey: '3098', name: '停用的拼团模板', status: 0, tempid_configured: false };
  const order = { id: 34, type: 0, tempkey: '1458', name: '订单', status: 1, tempid_configured: true };
  expect((await read(mini, routine)).data).toEqual({ list: [order, old, a], count: 3 });
  expect((await read(official, wechat)).data).toEqual({ list: [b], count: 1 });
  expect((await read(mini + '?page=2&limit=1', routine)).data).toEqual({ list: [old], count: 3 });
  expect((await read(mini + '?page=10001&limit=1', routine)).data).toEqual({ list: [], count: 3 });
  expect((await read(mini + '/31', routine)).data).toEqual({ ...a, add_time: 120 });
  expect((await read(official + '/32', wechat)).data).toEqual({ ...b, add_time: 121 });
  for (const { path, permission, foreign } of channels)
    for (const id of [foreign, 35, 36, 999]) expect((await read(path + '/' + id, permission)).status).toBe(404);
});

it('reflects each modern local template saved via the existing notification editor, even when marks coincide', async () => {
  for (const { path, permission, other, type } of channels) {
    const input = { title: '编辑器模板', type: type ? 'wechat' : 'routine', mark: 'local_template', status: 1,
      tempid: 'SECRET-provider', content: 'SECRET-content', example: 'SECRET-sample' };
    const r = await f.request('/adminapi/notification/save', manage, 'POST', JSON.stringify(input));
    const result = await r.json<{ status: number; data: { id: number; legacyType: number } }>();
    expect(result).toMatchObject({ status: 200, data: { legacyType: type } });
    const id = result.data.id;
    try {
      const created = await snapshot();
      const row = { id, type, tempkey: input.mark, name: input.title, status: 1, tempid_configured: true };
      expect((await read(path, permission)).data).toMatchObject({ list: expect.arrayContaining([row]) });
      expect((await read(path + '/' + id, permission)).data).toEqual({ ...row, add_time: expect.any(Number) });
      expect((await read((type ? mini : official) + '/' + id, other)).status).toBe(404);
      expect(await snapshot()).toEqual(created);
    } finally { await f.db.delete(templates).where(eq(templates.id, id)); }
  }
});

it('rejects unsupported filters, malformed IDs and reserved actions without treating neighboring requests as operations', async () => {
  for (const { path, permission, id } of channels) {
    for (const suffix of ['?type=1', '?legacy_type=0', '?status=1', '?page=', '?page=01', '?limit=101', '?limit=1&limit=2',
      '?page=102&limit=100', '?tempkey=%ff', '/0', '/01', '/-1', '/%31', '/2147483648', '/%63reate', '/' + id + '?id=32'])
      expect((await read(path + suffix, permission)).status, suffix).toBe(400);
    for (const url of [path, path + '/' + id])
      expect((await read(url, permission, { 'Content-Length': '1' })).status).toBe(400);
    for (const [verb, url] of [['POST', path], ['PUT', path + '/set_status/' + id + '/1'],
        ['PUT', path + '/' + id], ['GET', path + '/' + id + '/edit']]) {
      expect(requiredAdminPermission(verb, url)).toBe(manage);
      expect(await (await f.request(url, permission, verb)).json()).toMatchObject({ status: ApiErrorCode.ERR_AUTH, data: null });
    }
    expect(await (await f.request(path + '/' + id, permission, 'DELETE')).json()).toMatchObject({ status: ApiErrorCode.ERR_AUTH, data: null });
  }
  for (const action of ['syncSubscribe', 'download'])
    expect((await read(mini + '/' + action, routine)).status).toBe(400);
  // The two static package routes now have their own permissions. Neither
  // the template reader nor a notification manager may access either one.
  for (const permission of [routine, manage, author(routine), numeric]) {
    expect(await read(mini + '/info', permission)).toMatchObject({ status: ApiErrorCode.ERR_AUTH, data: null });
    for (const body of [undefined, JSON.stringify({live: 0, revision: '0'.repeat(64)})]) {
      const result = await f.request(mini + '/download', permission, 'POST', body);
      expect(result.headers.get('cache-control')).toContain('private, no-store');
      expect(await result.json()).toMatchObject({ status: ApiErrorCode.ERR_AUTH, data: null });
    }
  }
  expect(await (await f.request('/adminapi/app/wechat/syncSubscribe', wechat)).json()).toMatchObject({ status: 400, data: null });
});

type CreationForm = {
  action: string; method: string; title: string;
  rules: { field: string; type: string; value: string | number; props?: { maxlength?: number } }[];
};
async function createRequest(path: string, role: string | null, suffix = '', headers?: Record<string, string>) {
  const r = await f.request(path + '/create' + suffix, role, 'GET', undefined, headers);
  expect(r.headers.get('cache-control')).toBe('private, no-store');
  const body = await r.json<{ status: number; data: CreationForm | null }>();
  expect(JSON.stringify(body)).not.toMatch(/SECRET-|notification_template|SELECT |UPDATE /u);
  if (body.status !== 200) expect(body.data).toBeNull();
  return body;
}

it('reserves the static create paths for notification writers who also hold the exact channel grant', async () => {
  for (const { path, permission, other } of channels) {
    const url = path + '/create', writer = author(permission);
    for (const verb of ['GET', 'HEAD']) expect(requiredAdminPermission(verb, url)).toBe(manage);
    for (const verb of ['PUT', 'POST', 'DELETE']) expect(requiredAdminPermission(verb, url)).toBeNull();
    for (const role of [numeric, permission, other, adjacent, manage, author(other)])
      expect((await createRequest(path, role)).status, role).toBe(ApiErrorCode.ERR_AUTH);
    expect((await createRequest(path, null)).status).toBe(ApiErrorCode.ERR_LOGIN);
    expect((await createRequest(path, 'customer')).status).toBe(ApiErrorCode.ERR_BANNED);
    for (const suffix of ['?id=31', '?type=routine', '?mark=3098', '?tempid=SECRET-override', '?id=31&id=32', '?x=%ff'])
      expect((await createRequest(path, writer, suffix)).status, suffix).toBe(400);
    expect((await createRequest(path, writer, '', { 'content-length': '1' })).status).toBe(400);
    const head = await f.request(url, writer, 'HEAD');
    expect(head.headers.get('cache-control')).toBe('private, no-store');
    expect(await head.text()).toBe('');
    expect((await f.request(url.replace('/adminapi/', '/api/admin/'), writer)).status).toBe(404);
    expect(await (await f.request(url, writer, 'POST')).json()).toMatchObject({ status: 501, data: null });
  }
});

it('builds blank forms without reading existing records and rechecks both grants in the live snapshot', async () => {
  const db = f.session.container.db, run = db.transaction.bind(db);
  await f.exec('ALTER TABLE notification_template RENAME TO unavailable_templates');
  try {
    for (const { path, permission, type } of channels) {
      const writer = author(permission);
      expect((await createRequest(path, writer)).status).toBe(200);
      for (const retained of [manage, permission]) {
        const gate = vi.spyOn(db, 'transaction').mockImplementationOnce(async callback => {
          await f.db.update(systemRole).set({ rules: retained }).where(eq(systemRole.id, 8105 + type));
          return run(callback);
        });
        try {
          expect((await createRequest(path, writer)).status).toBe(ApiErrorCode.ERR_AUTH);
          expect(gate).toHaveBeenCalledOnce();
        } finally {
          gate.mockRestore();
          await f.db.update(systemRole).set({ rules: writer }).where(eq(systemRole.id, 8105 + type));
        }
      }
    }
  } finally { await f.exec('ALTER TABLE unavailable_templates RENAME TO notification_template'); }
});

it('posts the actual blank form through the editor and reads a new disabled row in only the selected channel', async () => {
  for (const { path, permission, type, other } of channels) {
    const writer = author(permission);
    const response = await createRequest(path, writer);
    expect(response.status).toBe(200);
    const { title, action, method, rules } = response.data!;
    expect(title).toBe(type ? '添加公众号消息模板' : '添加小程序订阅模板');
    expect([action, method]).toEqual(['notification/save', 'POST']);
    expect(rules.map(rule => rule.field)).toEqual(['type', 'title', 'mark', 'tempid', 'content', 'example', 'status']);
    expect(rules[0]).toEqual({ type: 'hidden', field: 'type', value: type ? 'wechat' : 'routine' });
    expect(rules.slice(1, 6).map(rule => rule.props?.maxlength)).toEqual([128, 128, 100, 4000, 300]);
    const defaults = Object.fromEntries(rules.map(({ field, value }) => [field, value]));
    expect(defaults).toEqual({ type: type ? 'wechat' : 'routine', title: '', mark: '', tempid: '', content: '', example: '', status: 0 });
    const submit = async (patch: Record<string, string>, role = writer) => {
      const result = await f.request('/adminapi/' + action, role, method, JSON.stringify({ ...defaults, ...patch }));
      return result.json<{ status: number; data: { id: number; legacyType: number; status: number } }>();
    };
    const values = { title: '本地模板', mark: 'template_form', tempid: 'SECRET-local-id' };
    expect((await submit({})).status).toBe(400);
    expect((await submit({ ...values, mark: '3098' })).status).toBe(400);
    expect((await submit(values, permission)).status).toBe(ApiErrorCode.ERR_AUTH);
    const saved = await submit(values);
    expect(saved).toMatchObject({ status: 200, data: { legacyType: type, status: 0 } });
    const { id } = saved.data;
    try {
      expect(initial.some(row => row.id === id)).toBe(false);
      expect((await read(path + '/' + id, permission)).data).toMatchObject({
        id, type, tempkey: values.mark, name: values.title, tempid_configured: true, status: 0,
      });
      expect((await read((type ? mini : official) + '/' + id, other)).status).toBe(404);
    } finally { await f.db.delete(templates).where(eq(templates.id, id)); }
  }
});

it('rechecks the precise channel grant in each real snapshot, then hides database errors', async () => {
  const db = f.session.container.db, run = db.transaction.bind(db);
  for (const { path, permission, other, id, type } of channels) {
    for (const url of [path, path + '/' + id]) {
      const gate = vi.spyOn(db, 'transaction').mockImplementationOnce(async callback => {
        await f.db.update(systemRole).set({ rules: other }).where(eq(systemRole.id, 8100 + type));
        return run(callback);
      });
      try {
        expect((await read(url, permission)).status).toBe(ApiErrorCode.ERR_AUTH);
        expect(gate).toHaveBeenCalledOnce();
      } finally {
        gate.mockRestore();
        await f.db.update(systemRole).set({ rules: permission }).where(eq(systemRole.id, 8100 + type));
      }
    }
  }
  await f.exec('ALTER TABLE notification_template RENAME TO unavailable_templates');
  try {
    for (const { path, permission, id } of channels)
      for (const url of [path, path + '/' + id])
        expect(await read(url, permission)).toEqual({ status: 500, msg: '系统繁忙,请稍后再试', data: null });
  } finally { await f.exec('ALTER TABLE unavailable_templates RENAME TO notification_template'); }
});
